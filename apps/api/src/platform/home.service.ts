import { Injectable } from "@nestjs/common";
import { Problem } from "../common/problem.js";
import { audit } from "../db/audit.js";
import { Db, type Actor, type StaffRole, type Tx } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { DiscoveryService } from "../discovery/discovery.service.js";
import { FIRST, linkOf, MODULES, readLink, type Layout, type Ref, type Slide } from "../discovery/layout.js";

const EDITORS: readonly StaffRole[] = ["PCUR", "PSA"];
const NOT_FOUND = new Problem(404, "not_found", "Not found");
const VIEWS = { work: ["listed_works", "title"], show: ["listed_shows", "title"], gallery: ["listed_galleries", "name"] } as const;
const STATE = `CASE WHEN v.goes_live_at IS NULL THEN 'draft' WHEN v.cancelled_at IS NOT NULL THEN 'cancelled' WHEN v.goes_live_at > now() THEN 'scheduled'
  WHEN v.id = (SELECT id FROM home_versions WHERE goes_live_at <= now() AND cancelled_at IS NULL ORDER BY goes_live_at DESC, published_at DESC LIMIT 1) THEN 'live' ELSE 'past' END AS state`;

/** As an editor writes it: what is meant is pasted as a link. */
export interface LayoutInput {
  modules: Layout["modules"];
  categories: string[];
  hero: (Omit<Slide, keyof Ref> & { link: string })[];
  pins: string[];
  excluded: string[];
  note: string | null;
}

/** S-ADM-06: the home page is programmed as versions: one draft, then scheduled or live, and any earlier one again. */
@Injectable()
export class HomeService {
  constructor(
    private readonly db: Db,
    private readonly discovery: DiscoveryService,
  ) {}

  /** shortcut: the newest 30 versions; add pages when editors look further back. */
  list(actor: Actor) {
    return this.db.platform(actor, EDITORS, async (tx) => ({
      versions: (
        await tx.query(
          `SELECT v.id, v.note, v.created_at, v.goes_live_at, v.published_at, v.cancelled_at, ${STATE} FROM home_versions v
            ORDER BY v.goes_live_at IS NOT NULL, v.goes_live_at DESC, v.published_at DESC LIMIT 30`,
        )
      ).rows,
    }));
  }

  get(actor: Actor, id: string) {
    return this.db.platform(actor, EDITORS, async (tx) => {
      const v = await this.find(tx, id);
      const layout = v.layout as Layout;
      const named = async (refs: Ref[]) => {
        const gone = await this.gone(tx, refs);
        return refs.map((r) => ({ ...r, link: linkOf(r), gone: gone.has(r.id) }));
      };
      return {
        ...v,
        layout: { ...layout, hero: await named(layout.hero), pins: await named(layout.pins), excluded: await named(layout.excluded) },
        module_names: MODULES,
        cities: (await tx.query("SELECT DISTINCT initcap(city) AS name FROM listed_galleries WHERE city IS NOT NULL ORDER BY 1")).rows.map((c) => c.name),
      };
    });
  }

  /** The one draft: started from another version, or else from what is live. */
  draft(actor: Actor, from: string | null) {
    return this.db.platform(actor, EDITORS, async (tx) => {
      const layout = from ? (await this.find(tx, from)).layout : ((await tx.query("SELECT home_layout() AS l")).rows[0].l ?? FIRST);
      const id = uuidv7();
      const { rowCount } = await tx.query("INSERT INTO home_versions (id, layout, created_by) VALUES ($1, $2, app_user()) ON CONFLICT DO NOTHING", [id, JSON.stringify(layout)]);
      if (!rowCount) throw new Problem(409, "draft_exists", "There is a draft already", "Finish it or discard it first");
      await audit(tx, "home.draft", "home_version", id, { from });
      return { id };
    });
  }

  save(actor: Actor, id: string, revision: number, input: LayoutInput) {
    return this.db.platform(actor, EDITORS, async (tx) => {
      const before = (await this.find(tx, id)).layout as Layout;
      const known = [...before.hero, ...before.pins, ...before.excluded];
      const hero: Slide[] = [];
      for (const { link, ...slide } of input.hero) hero.push({ ...(await this.resolve(tx, link, known, ["show", "gallery"])), ...slide });
      const refs = async (links: string[], types: Ref["type"][]) => {
        const all: Ref[] = [];
        for (const link of links) all.push(await this.resolve(tx, link, known, types));
        return all.filter((r, i) => all.findIndex((o) => o.id === r.id) === i);
      };
      const layout: Layout = { modules: input.modules, categories: input.categories, hero, pins: await refs(input.pins, ["show", "gallery"]), excluded: await refs(input.excluded, ["work", "show", "gallery"]) };
      const both = layout.pins.find((p) => layout.excluded.some((e) => e.id === p.id));
      if (both) throw new Problem(400, "invalid_request", "The request is not valid", `${linkOf(both)} is both pinned and left out`);
      const { rowCount } = await tx.query("UPDATE home_versions SET layout = $3, note = $4, revision = revision + 1 WHERE id = $1 AND revision = $2 AND goes_live_at IS NULL", [id, revision, JSON.stringify(layout), input.note]);
      if (!rowCount) throw STALE;
      await audit(tx, "home.save", "home_version", id, { before, after: layout });
      return { id, revision: revision + 1 };
    });
  }

  /** `at` null: now. Pages ask for the live version each time, so it shows from that very second. */
  publish(actor: Actor, id: string, revision: number, at: Date | null) {
    return this.db.platform(actor, EDITORS, async (tx) => {
      await this.find(tx, id);
      const { rows } = await tx.query(
        "UPDATE home_versions SET goes_live_at = coalesce($3, now()), published_at = now(), published_by = app_user() WHERE id = $1 AND revision = $2 AND goes_live_at IS NULL RETURNING goes_live_at",
        [id, revision, at],
      );
      if (!rows[0]) throw STALE;
      await audit(tx, at ? "home.schedule" : "home.publish", "home_version", id, { goes_live_at: rows[0].goes_live_at });
      return { id };
    });
  }

  discard(actor: Actor, id: string) {
    return this.db.platform(actor, EDITORS, async (tx) => {
      const { rowCount } = await tx.query("DELETE FROM home_versions WHERE id = $1 AND goes_live_at IS NULL", [id]);
      if (!rowCount) throw NOT_FOUND;
      await audit(tx, "home.discard", "home_version", id);
      return { id };
    });
  }

  cancel(actor: Actor, id: string) {
    return this.db.platform(actor, EDITORS, async (tx) => {
      const { rowCount } = await tx.query("UPDATE home_versions SET cancelled_at = now() WHERE id = $1 AND goes_live_at > now() AND cancelled_at IS NULL", [id]);
      if (!rowCount) throw new Problem(409, "not_scheduled", "This version is not waiting to go live");
      await audit(tx, "home.cancel", "home_version", id);
      return { id };
    });
  }

  /** Roll back: an earlier version goes live again, as a new one, so the history stays whole. */
  again(actor: Actor, id: string) {
    return this.db.platform(actor, EDITORS, async (tx) => {
      const v = await this.find(tx, id);
      if (v.state !== "past") throw new Problem(409, "not_past", "Only an earlier live version can go live again");
      const copy = uuidv7();
      await tx.query("INSERT INTO home_versions (id, layout, note, created_by, goes_live_at, published_at, published_by) VALUES ($1, $2, $3, app_user(), now(), now(), app_user())", [
        copy, JSON.stringify(v.layout), v.note,
      ]);
      await audit(tx, "home.roll_back", "home_version", copy, { to: id });
      return { id: copy };
    });
  }

  preview(actor: Actor, id: string, city: string | null, at: Date) {
    return this.db.platform(actor, EDITORS, async (tx) => this.discovery.compose(tx, (await this.find(tx, id)).layout, city, at));
  }

  private async find(tx: Tx, id: string) {
    const { rows } = await tx.query(`SELECT v.id, v.layout, v.note, v.revision, v.goes_live_at, v.published_at, v.cancelled_at, ${STATE} FROM home_versions v WHERE v.id = $1`, [id]);
    if (!rows[0]) throw NOT_FOUND;
    return rows[0];
  }

  /** Something that is not public can stay when it was there already: it is left out until it is public again. */
  private async resolve(tx: Tx, link: string, known: Ref[], types: Ref["type"][]): Promise<Ref> {
    const read = readLink(link);
    if (!read || !types.includes(read.type)) throw new Problem(400, "invalid_request", "The request is not valid", `"${link.slice(0, 100)}" is not a link to a ${types.join(" or a ")}`);
    const [view, name] = VIEWS[read.type];
    const row = (await tx.query(`SELECT id, slug, ${name} AS name FROM ${view} WHERE slug = $1`, [read.slug])).rows[0];
    const old = known.find((k) => k.type === read.type && k.slug === read.slug);
    if (!row && !old) throw new Problem(400, "invalid_request", "The request is not valid", `${linkOf(read)} is not public`);
    return row ? { type: read.type, id: row.id, slug: row.slug, name: row.name } : { type: old!.type, id: old!.id, slug: old!.slug, name: old!.name };
  }

  private async gone(tx: Tx, refs: Ref[]): Promise<Set<string>> {
    const here = new Set<string>();
    for (const type of ["work", "show", "gallery"] as const) {
      const ids = refs.filter((r) => r.type === type).map((r) => r.id);
      if (ids.length) for (const row of (await tx.query(`SELECT id FROM ${VIEWS[type][0]} WHERE id = ANY ($1)`, [ids])).rows) here.add(row.id);
    }
    return new Set(refs.filter((r) => !here.has(r.id)).map((r) => r.id));
  }
}

const STALE = new Problem(409, "stale_version", "Someone else changed this draft", "Reload the page and make your change again");
