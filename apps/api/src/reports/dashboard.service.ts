import { Injectable } from "@nestjs/common";
import { hasPermission, mayDraft, ownOnly } from "../access/access.js";
import { VISIBLE } from "../crm/contacts.service.js";
import { Db, type Actor, type Tx } from "../db/db.service.js";
import { today } from "../finance/tax.js";
import { LIVE } from "../sales/availability.js";
import { SecurityService } from "../security/security.service.js";
import { ReportsService, type Filter, type ReportKey } from "./reports.service.js";

/** `now` figures are about this moment, the others about the period chosen. `report`: its first figure, and the page that shows what it is made of. */
interface About {
  label: string;
  now?: boolean;
  report?: ReportKey;
  href?: string;
}
export const FIGURES = {
  sales: { label: "Sales before GST", report: "sales" },
  received: { label: "Money received", report: "payments" },
  enquiries: { label: "Enquiries", report: "enquiries" },
  views: { label: "Views of your works", report: "views" },
  owed: { label: "Owed by buyers", now: true, report: "receivables" },
  payouts: { label: "Owed to artists and owners", now: true, report: "consignments" },
  new_enquiries: { label: "New enquiries", now: true, href: "/app/inbox" },
  follow_ups: { label: "People to get back to", now: true, href: "/app/contacts?due=1" },
  holds: { label: "Holds ending within a day", now: true, href: "/app/holds?ending=1" },
  drafts: { label: "Works still in draft", now: true, href: "/app/inventory?status=draft" },
  out: { label: "Challans out", now: true, href: "/app/consignments/challans" },
  posts: { label: "Posts on your page", now: true, href: "/app/posts" },
  post_drafts: { label: "Posts still in draft", now: true, href: "/app/posts?status=draft" },
} satisfies Record<string, About>;
export type FigureKey = keyof typeof FIGURES;
type Counted = Exclude<FigureKey, "sales" | "received" | "enquiries" | "views" | "owed" | "payouts">;

const SHOWN = 4;
/** What each role sees first. Someone with several roles gets the first of theirs here. */
const PRESETS: [string[], FigureKey[]][] = [
  [["OWN", "DIR", "MGR"], ["sales", "received", "enquiries", "owed"]],
  [["FIN", "CA"], ["owed", "payouts", "received", "sales"]],
  [["MKT"], ["views", "posts", "post_drafts", "new_enquiries"]],
  [["REG", "CUR", "TEC", "INT"], ["drafts", "out", "views", "posts"]],
  [["SAL", "FAIR", "FD"], ["follow_ups", "holds", "new_enquiries", "sales"]],
];

/**
 * S-DSH-02: the figures of someone's role, sales by month, the works most looked at, today's events and what was done lately.
 * What needs an answer comes from the lists themselves (the console asks for each).
 * shortcut: worked out on every visit; keep each answer for a minute, as the bible allows, once a gallery's reports get slow.
 */
@Injectable()
export class DashboardService {
  constructor(
    private readonly db: Db,
    private readonly reports: ReportsService,
    private readonly security: SecurityService,
  ) {}

  get(actor: Actor, filter: Filter, chosen: FigureKey[]) {
    return this.db.tx(actor, async (tx) => {
      const may: FigureKey[] = [];
      for (const key of Object.keys(FIGURES) as FigureKey[]) if (await this.allowed(tx, key)) may.push(key);
      const roles = (await tx.query<{ code: string }>("SELECT r.code FROM memberships m JOIN member_roles mr ON mr.membership_id = m.id JOIN roles r ON r.id = mr.role_id WHERE m.user_id = app_user() AND m.tenant_id = app_tenant()")).rows.map((r) => r.code);
      const preset = PRESETS.find(([of]) => of.some((r) => roles.includes(r)))?.[1] ?? [];
      const wanted = chosen.length ? chosen : [...preset, ...may];
      const show = [...new Set(wanted)].filter((k) => may.includes(k)).slice(0, SHOWN);

      const period = new URLSearchParams({ from: filter.from, to: filter.to });
      const figures = [];
      for (const key of show) {
        const f: About = FIGURES[key];
        const { value, kind } = f.report ? (await this.reports.report(tx, f.report, filter)).figures[0]! : { value: await this.count(tx, key as Counted), kind: "count" as const };
        figures.push({ key, label: f.label, now: Boolean(f.now), value, kind, href: f.href ?? `/app/reports/${f.report}${f.now ? "" : `?${period}`}` });
      }
      const year = { from: monthsBefore(filter.to, 11), to: filter.to, location_id: null };
      return {
        from: filter.from,
        to: filter.to,
        today: today(),
        figures,
        choices: may.map((key) => ({ key, label: FIGURES[key].label })),
        /** The twelve months up to the end of the period; null when there is too little to draw. */
        sales: may.includes("sales") ? { trend: (await this.reports.report(tx, "sales", year)).trend, ...year } : null,
        viewed: may.includes("views") ? (await this.reports.report(tx, "views", filter)).tables[0]!.rows.slice(0, 5).map((r) => ({ href: r.href!, title: r.cells[0], artist: r.cells[1], views: r.cells[2] })) : null,
        calendar: await this.calendar(tx),
        activity: await this.activity(tx, actor),
      };
    });
  }

  private async allowed(tx: Tx, key: FigureKey): Promise<boolean> {
    const { report } = FIGURES[key] as About;
    if (report) return this.reports.allowed(tx, report);
    if (key === "posts" || key === "post_drafts") return mayDraft(tx, "marketing.post.publish");
    if (key === "drafts") return mayDraft(tx, "inventory.work.write");
    const needs = { new_enquiries: "crm.contact.read", follow_ups: "crm.contact.read", holds: "sales.hold.write", out: "consignment.challan.read" };
    return hasPermission(tx, needs[key as keyof typeof needs]);
  }

  /** As long as the list behind it. */
  private async count(tx: Tx, key: Counted): Promise<number> {
    const mine = VISIBLE(`${await ownOnly(tx, "crm.contact.read")}::boolean`);
    const from: Record<Counted, string> = {
      new_enquiries: `enquiries e LEFT JOIN contacts o ON o.id = e.contact_id LEFT JOIN contacts c ON c.id = coalesce(o.merged_into, o.id) WHERE e.stage = 'new' AND ${mine}`,
      follow_ups: `contacts c WHERE c.merged_into IS NULL AND c.erasure_requested_at IS NULL AND ${mine} AND c.follow_up_on <= (now() AT TIME ZONE 'Asia/Kolkata')::date`,
      holds: `holds h WHERE ${LIVE} AND upper(h.period) < now() + interval '1 day'`,
      drafts: "artworks WHERE status = 'draft'",
      out: "challans WHERE status IN ('open','part_returned') AND direction = 'outward'",
      posts: "posts WHERE status = 'live'",
      post_drafts: "posts WHERE status = 'draft'",
    };
    return (await tx.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${from[key]}`)).rows[0]!.n;
  }

  /** Shows that open or close today, and works that are due back. shortcut: no visits, shifts or fairs until there are records of them (R2). */
  private async calendar(tx: Tx) {
    const shows = (await hasPermission(tx, "inventory.work.read"))
      ? (
          await tx.query(
            `SELECT '/app/shows/' || s.id AS href, s.title,
                    CASE WHEN d.opening = d.today THEN 'Opening at ' || to_char(s.opening_at AT TIME ZONE s.venue_timezone, 'FMHH12:MI am')
                         WHEN s.starts_on = d.today THEN 'First day' WHEN s.ends_on = d.today THEN 'Last day' ELSE 'Preview for visitors to your page' END AS what
               FROM exhibitions s CROSS JOIN LATERAL (SELECT today_in(s.venue_timezone) AS today, today_in(s.venue_timezone, s.opening_at) AS opening) d
              WHERE s.cancelled_at IS NULL AND d.today IN (s.starts_on, s.ends_on, s.preview_on, d.opening) ORDER BY s.opening_at NULLS LAST, s.id LIMIT 20`,
          )
        ).rows
      : [];
    const back = (await hasPermission(tx, "consignment.challan.read"))
      ? (
          await tx.query(
            `SELECT '/app/consignments/challans/' || c.id AS href, c.number || ', ' || c.party_name AS title, CASE c.direction WHEN 'outward' THEN 'Works due back to you' ELSE 'Works due back to them' END AS what
               FROM challans c WHERE c.status IN ('open','part_returned') AND c.due_back_on = $1 AND EXISTS (SELECT 1 FROM challan_items i WHERE i.challan_id = c.id AND i.awaited) ORDER BY c.id LIMIT 20`,
            [today()],
          )
        ).rows
      : [];
    return [...shows, ...back] as { href: string; title: string; what: string }[];
  }

  /** Everyone's for who may read the log, else one's own. */
  private async activity(tx: Tx, actor: Actor) {
    const all = await hasPermission(tx, "audit.log.read");
    const rows = await this.security.entries(tx, { topic: null, person: all ? null : actor.userId!, from: null, to: null }, null, 8);
    return { all, entries: rows.map(({ id, at, person, action, about }) => ({ id, at, person, action, about })) };
  }
}

/** The first day of the month `n` months before `day`. */
function monthsBefore(day: string, n: number): string {
  const [y, m] = day.split("-").map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 - n, 1)).toISOString().slice(0, 10);
}
