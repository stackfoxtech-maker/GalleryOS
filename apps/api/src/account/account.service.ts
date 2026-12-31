import { Injectable } from "@nestjs/common";
import { GRANTED } from "../access/access.js";
import { audit } from "../db/audit.js";
import { mayRequest } from "../approvals/actions.js";
import { Db, type Actor } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { slugify, withSuffix } from "./slug.js";

const ACTIVE = "m.user_id = app_user() AND m.status = 'active' AND (m.expires_at IS NULL OR m.expires_at > now())";

interface Gallery {
  id: string;
  name: string;
  slug: string;
  status: string;
}

@Injectable()
export class AccountService {
  constructor(private readonly db: Db) {}

  /**
   * S-DSH-01: who is signed in, the galleries they can open and, for the gallery named in X-Tenant-Id, their
   * roles, permissions and locations. The console hides what this omits; the API still checks every request.
   */
  context(actor: Actor) {
    return this.db.tx(actor, async (tx) => {
      const user = (await tx.query("SELECT id, display_name, email, phone FROM users WHERE id = app_user()")).rows[0];
      const galleries = (
        await tx.query<Gallery>(
          `SELECT t.id, t.name, t.slug, t.status FROM memberships m JOIN tenants t ON t.id = m.tenant_id
            WHERE ${ACTIVE} ORDER BY t.name, t.id`,
        )
      ).rows;
      // S-SET-02: invitations waiting for this person's email, from any gallery.
      const invitations = (
        await tx.query(
          `SELECT i.id, t.name AS gallery, r.name AS role, i.expires_at FROM invitations i
             JOIN tenants t ON t.id = i.tenant_id JOIN roles r ON r.id = i.role_id
            WHERE i.status = 'pending' AND i.email = app_user_email() AND i.expires_at > now() ORDER BY i.created_at`,
        )
      ).rows;
      const current = galleries.find((g) => g.id === actor.tenantId);
      if (!current) return { user, galleries, invitations, gallery: null };

      const [roles, permissions, locations] = await Promise.all([
        tx.query(
          `SELECT r.code, r.name FROM memberships m JOIN member_roles mr ON mr.membership_id = m.id
             JOIN roles r ON r.id = mr.role_id WHERE ${ACTIVE} AND m.tenant_id = app_tenant() ORDER BY r.code`,
        ),
        // The same rule as requirePermission.
        tx.query<{ key: string }>(
          `SELECT DISTINCT rp.permission_key AS key FROM memberships m
             JOIN member_roles mr ON mr.membership_id = m.id JOIN role_permissions rp ON rp.role_id = mr.role_id
            WHERE ${ACTIVE} AND m.tenant_id = app_tenant() AND ${GRANTED} ORDER BY 1`,
        ),
        tx.query("SELECT id, name, kind FROM locations WHERE kind IN ('gallery','storage') ORDER BY name, id"),
      ]);
      return {
        user,
        galleries,
        invitations,
        gallery: { ...current, roles: roles.rows, permissions: permissions.rows.map((p) => p.key), may_request: await mayRequest(tx), locations: locations.rows },
      };
    });
  }

  /**
   * J1 step 1 (bible §7.1): someone signs up their gallery and becomes its owner, with one gallery location.
   * shortcut: no cap on galleries per person and no claim check against listed galleries; add both with
   * S-PUB-20 and the verification queue (S-ADM-02).
   */
  createGallery(userId: string, name: string): Promise<Gallery> {
    const id = uuidv7();
    return this.db.tx({ userId, tenantId: id }, async (tx) => {
      let slug = slugify(name);
      for (let attempt = 0; ; attempt++) {
        await tx.query("SAVEPOINT slug");
        try {
          await tx.query("INSERT INTO tenants (id, name, slug) VALUES ($1, $2, $3)", [id, name, slug]);
          break;
        } catch (e) {
          await tx.query("ROLLBACK TO SAVEPOINT slug");
          if ((e as { code?: string }).code !== "23505" || attempt === 4) throw e;
          slug = withSuffix(slugify(name));
        }
      }
      await tx.query("INSERT INTO locations (id, tenant_id, name, kind) VALUES ($1, $2, $3, 'gallery')", [uuidv7(), id, name]);
      const membership = uuidv7();
      await tx.query("INSERT INTO memberships (id, tenant_id, user_id, status) VALUES ($1, $2, app_user(), 'active')", [membership, id]);
      await tx.query(
        `INSERT INTO member_roles (tenant_id, membership_id, role_id)
         SELECT $1, $2, id FROM roles WHERE tenant_id IS NULL AND code = 'OWN'`,
        [id, membership],
      );
      await audit(tx, "tenant.create", "tenant", id, { name, slug });
      return { id, name, slug, status: "active" };
    });
  }
}
