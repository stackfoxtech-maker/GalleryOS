import { Injectable } from "@nestjs/common";
import { GRANTED, mayDraft } from "../access/access.js";
import { audit } from "../db/audit.js";
import { mayRequest } from "../approvals/actions.js";
import { Db, type Actor } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { type Flag, FLAGS, requireFlag } from "../system/flags.js";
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
      let current = galleries.find((g) => g.id === actor.tenantId);
      const visiting = !current && Boolean((await tx.query("SELECT 1 FROM support_session(app_user(), app_tenant())")).rowCount);
      if (visiting) {
        current = (await tx.query<Gallery>("SELECT id, name, slug, status FROM tenants WHERE id = app_tenant()")).rows[0]!;
        galleries.push(current);
      }
      if (!current) return { user, galleries, invitations, gallery: null };

      const second_factor = (await tx.query("SELECT has_second_factor(app_user()) AS on, second_factor_due() AS due")).rows[0];
      const roles = await tx.query(
        `SELECT r.code, r.name FROM memberships m JOIN member_roles mr ON mr.membership_id = m.id
           JOIN roles r ON r.id = mr.role_id WHERE ${ACTIVE} AND m.tenant_id = app_tenant() ORDER BY r.code`,
      );
      // The same rule as requirePermission.
      const permissions = (await tx.query<{ key: string }>(`SELECT DISTINCT rp.permission_key AS key FROM acting_grants rp WHERE ${GRANTED} ORDER BY 1`)).rows.map((p) => p.key);
      // §6.9: everyone in the gallery sees who is let in; only who decides sees what waits.
      const support = (
        await tx.query(
          `SELECT g.id, u.display_name AS agent, g.scopes, g.ends_at, g.emergency, g.agent_user_id = app_user() AS mine, g.starts_at IS NULL AS waiting
             FROM support_grants g JOIN users u ON u.id = g.agent_user_id
            WHERE g.tenant_id = app_tenant() AND g.revoked_at IS NULL AND (g.ends_at > now() OR ($1 AND g.starts_at IS NULL AND NOT g.emergency AND g.requested_at > now() - interval '7 days'))
            ORDER BY g.requested_at`,
          [permissions.includes("settings.access.manage") && !visiting],
        )
      ).rows;
      const off = (await tx.query<{ flag: Flag }>("SELECT flag FROM unnest($1::text[]) flag WHERE flag <> 'new_galleries' AND NOT flag_on(flag, app_tenant())", [Object.keys(FLAGS)])).rows.map((r) => FLAGS[r.flag].label);
      const locations = await tx.query("SELECT id, name, kind FROM locations WHERE kind IN ('gallery','storage') ORDER BY name, id");
      return {
        user,
        galleries,
        invitations,
        gallery: { ...current, roles: roles.rows, permissions, may_request: visiting ? [] : await mayRequest(tx), may_draft_posts: await mayDraft(tx, "marketing.post.publish"), may_draft_works: await mayDraft(tx, "inventory.work.write"), locations: locations.rows, support, visiting, off, second_factor },
      };
    });
  }

  /**
   * J1 step 1 (bible §7.1): someone signs up their gallery and becomes its owner, with one gallery location.
   * shortcut: no cap on galleries per person; add one when people make galleries they do not use.
   */
  createGallery(actor: Actor, name: string): Promise<Gallery> {
    const id = uuidv7();
    return this.db.tx({ ...actor, tenantId: id }, async (tx) => {
      await requireFlag(tx, "new_galleries");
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
