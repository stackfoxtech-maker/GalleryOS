import { randomBytes } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { Problem } from "../common/problem.js";
import { Db, type Actor } from "../db/db.service.js";
import { uuidv7 } from "../db/uuid.js";
import { CARD, card } from "../presence/cards.js";

const PAGE = 24;
const MAX_BOARDS = 100;
const MAX_SAVES = 5000;
const NOT_LISTED = new Problem(404, "not_found", "This work is not listed");
const NO_BOARD = new Problem(404, "not_found", "Board not found");

/** S-ACC-02: what a person keeps. Row-level security leaves only their own rows, so no query names the person. */
@Injectable()
export class SavesService {
  constructor(private readonly db: Db) {}

  /** One page of saved works: of a board, of none ("none"), or all of them. */
  list(actor: Actor, board: string | null, page: number) {
    return this.me(actor, async (tx) => {
      const boards = (
        await tx.query(
          `SELECT b.id, b.name, CASE WHEN b.share_until > now() THEN jsonb_build_object('token', b.share_token, 'until', b.share_until) END AS shared,
                  (SELECT count(*)::int FROM saves s JOIN listed_works w ON w.id = s.artwork_id WHERE s.board_id = b.id) AS works
             FROM boards b ORDER BY lower(b.name), b.id`,
        )
      ).rows as { id: string; name: string; shared: { token: string; until: string } | null; works: number }[];
      if (board && board !== "none" && !boards.some((b) => b.id === board)) throw NO_BOARD;
      const { rows } = await tx.query(
        `SELECT ${CARD}, w.category, s.note, s.board_id, w.status = 'sold' AND NOT s.was_sold AS sold_since
           FROM saves s JOIN listed_works w ON w.id = s.artwork_id
          WHERE $1::text IS NULL OR CASE WHEN $1 = 'none' THEN s.board_id IS NULL ELSE s.board_id::text = $1 END
          ORDER BY s.created_at DESC, s.artwork_id LIMIT ${PAGE + 1} OFFSET $2`,
        [board, (page - 1) * PAGE],
      );
      const gone = (await tx.query("SELECT count(*)::int AS n FROM saves s WHERE NOT EXISTS (SELECT 1 FROM listed_works w WHERE w.id = s.artwork_id)")).rows[0].n as number;
      return {
        boards,
        works: rows.slice(0, PAGE).map((r) => ({ ...card(r), category: r.category, note: r.note, board_id: r.board_id, sold_since: r.sold_since })),
        more: rows.length > PAGE,
        /** Saved works that left the site. */
        gone,
      };
    });
  }

  /** The addresses of everything saved, to mark works in public lists. */
  slugs(actor: Actor) {
    return this.me(actor, async (tx) => (await tx.query("SELECT a.slug FROM saves s JOIN listed_works a ON a.id = s.artwork_id")).rows.map((r) => r.slug as string));
  }

  save(actor: Actor, slug: string) {
    return this.me(actor, async (tx) => {
      const work = (await tx.query("SELECT id, status = 'sold' AS sold FROM listed_works WHERE slug = $1", [slug])).rows[0];
      if (!work) throw NOT_LISTED;
      if ((await tx.query("SELECT count(*)::int AS n FROM saves")).rows[0].n >= MAX_SAVES) throw new Problem(409, "too_many", `You can save ${MAX_SAVES} works`);
      await tx.query("INSERT INTO saves (user_id, artwork_id, was_sold) VALUES (app_user(), $1, $2) ON CONFLICT DO NOTHING", [work.id, work.sold]);
      return { saved: true };
    });
  }

  /** Moves a saved work to a board and keeps a note with it. */
  change(actor: Actor, slug: string, to: { board: string | null; note: string | null }) {
    return this.me(actor, async (tx) => {
      if (to.board && !(await tx.query("SELECT 1 FROM boards WHERE id = $1", [to.board])).rowCount) throw NO_BOARD;
      const done = await tx.query("UPDATE saves SET board_id = $2, note = $3 WHERE artwork_id = (SELECT id FROM listed_works WHERE slug = $1)", [slug, to.board, to.note]);
      if (!done.rowCount) throw NOT_LISTED;
      return { saved: true };
    });
  }

  remove(actor: Actor, slug: string) {
    return this.me(actor, async (tx) => {
      await tx.query("DELETE FROM saves WHERE artwork_id = (SELECT id FROM listed_works WHERE slug = $1)", [slug]);
      return { saved: false };
    });
  }

  removeGone(actor: Actor) {
    return this.me(actor, async (tx) => ({ removed: (await tx.query("DELETE FROM saves s WHERE NOT EXISTS (SELECT 1 FROM listed_works w WHERE w.id = s.artwork_id)")).rowCount }));
  }

  createBoard(actor: Actor, name: string) {
    return this.me(actor, async (tx) => {
      if ((await tx.query("SELECT count(*)::int AS n FROM boards")).rows[0].n >= MAX_BOARDS) throw new Problem(409, "too_many", `You can have ${MAX_BOARDS} boards`);
      const id = uuidv7();
      await tx.query("INSERT INTO boards (id, user_id, name) VALUES ($1, app_user(), $2)", [id, name]);
      return { id, name };
    });
  }

  renameBoard(actor: Actor, id: string, name: string) {
    return this.board(actor, "UPDATE boards SET name = $2 WHERE id = $1 RETURNING id, name", [id, name]);
  }

  /** Its works stay saved, on no board. */
  deleteBoard(actor: Actor, id: string) {
    return this.board(actor, "DELETE FROM boards WHERE id = $1 RETURNING id", [id]);
  }

  /** A new link each time; the one before stops working. */
  share(actor: Actor, id: string, days: number) {
    return this.board(actor, "UPDATE boards SET share_token = $2, share_until = now() + make_interval(days => $3) WHERE id = $1 RETURNING share_token AS token, share_until AS until", [id, randomBytes(24).toString("base64url"), days]);
  }

  unshare(actor: Actor, id: string) {
    return this.board(actor, "UPDATE boards SET share_token = NULL, share_until = NULL WHERE id = $1 RETURNING id", [id]);
  }

  /** The board behind a link: its works, without notes and without whose it is. */
  shared(token: string) {
    return this.db.tx({}, async (tx) => {
      const found = (await tx.query("SELECT name, share_until, works FROM shared_board($1)", [token])).rows[0];
      if (!found) throw new Problem(404, "not_found", "This link has ended");
      // shortcut: the newest 200 works of a shared board; add pages when someone shares a longer one.
      const { rows } = await tx.query(`SELECT ${CARD} FROM listed_works WHERE id = ANY ($1) ORDER BY array_position($1, id) LIMIT 200`, [found.works]);
      return { name: found.name as string, until: found.share_until as Date, works: rows.map(card) };
    });
  }

  private me<T>(actor: Actor, work: Parameters<typeof this.db.tx<T>>[1]) {
    return this.db.tx({ ...actor, tenantId: undefined }, work);
  }

  private board(actor: Actor, sql: string, params: unknown[]) {
    return this.me(actor, async (tx) => {
      const { rows } = await tx.query(sql, params);
      if (!rows[0]) throw NO_BOARD;
      return rows[0];
    });
  }
}
