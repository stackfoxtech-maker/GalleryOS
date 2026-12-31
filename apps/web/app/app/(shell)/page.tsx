import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { words } from "../../../lib/audit";
import { api, getContext } from "../../../lib/console";
import { LABELS, type Label } from "../../../lib/moderation";
import { ActionForm } from "../action-form";
import type { Approval } from "./approvals/page";
import type { ChallanRow } from "./consignments/challans/page";
import { setFollowUp } from "./contacts/actions";
import type { Contact } from "./contacts/contact-fields";
import { FIGURES_COOKIE, type Dashboard } from "./dashboard";
import { chooseFigures, snooze } from "./dashboard-actions";
import { endingSoon, type Hold } from "./holds/hold-table";
import { when, type Enquiry } from "./inbox/enquiry";
import { day, money } from "./invoices/invoice";
import type { Offer } from "./offers/offer";
import type { Due } from "./payments/payment";
import type { PayeeRow } from "./payouts/page";
import { Columns } from "./reports/columns";
import { periods, show } from "./reports/report";

export const metadata: Metadata = { title: "Dashboard · Gallery OS" };

interface Limit {
  title: string;
  effect: "removed" | "restricted" | null;
  label: Label | null;
  case_id: string;
}
/** Things of one sort that wait for this person: the first few, and where the rest are. */
interface Waiting {
  id: string;
  title: string;
  late?: boolean;
  rows: { key: string; content: ReactNode }[];
  href: string;
  all: string;
}

const SHOWN = 5;

/**
 * S-DSH-02: the figures of the person's role, what waits for them, today, sales by month, the works most looked at and what was done lately.
 * A new gallery sees the setup checklist in place of the figures.
 * shortcut: taking on an enquiry happens on its own page; add tasks to the list with S-DSH-04 (R2).
 */
export default async function DashboardPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { user, gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  const get = <T,>(allowed: boolean, path: string) => (allowed ? api<T>(path, { tenant: gallery!.id }) : null);
  const spans = periods(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format()).map((p) => ({ ...p, slug: p.label.toLowerCase().replaceAll(" ", "-") }));
  const asked = (await searchParams).period;
  const span = spans.find((p) => p.slug === asked) ?? spans[0]!;
  const chosen = (await cookies()).get(FIGURES_COOKIE)?.value;

  const [dash, settings, access, works, tax, enquiries, back, held, offers, due, requests, payouts, limits, out, here] = await Promise.all([
    api<Dashboard>(`/v1/dashboard?${new URLSearchParams({ from: span.from, to: span.to, ...(chosen && { show: chosen }) })}`, { tenant: gallery!.id }),
    get<{ missing: string[] }>(can("settings.org.write"), "/v1/settings"),
    get<{ members: unknown[]; invitations: unknown[] }>(can("settings.access.manage"), "/v1/members"),
    get<{ works: unknown[] }>(can("inventory.work.write"), "/v1/artworks"),
    get<{ rates: unknown[]; settings: { gst_unregistered: boolean } | null }>(can("finance.tax.configure"), "/v1/settings/tax"),
    get<{ enquiries: Enquiry[]; next: string | null }>(can("crm.contact.read"), "/v1/enquiries?stage=new"),
    get<{ contacts: Contact[]; more: boolean }>(can("crm.contact.read"), "/v1/contacts?due=1"),
    get<{ holds: Hold[] }>(can("sales.hold.write"), "/v1/holds"),
    get<{ offers: Offer[] }>(can("sales.offer.write"), "/v1/offers"),
    get<{ invoices: Due[] }>(can("finance.payment.record") || can("finance.report.read"), "/v1/payments/due"),
    get<{ approvals: Approval[] }>(can("approvals.decide"), "/v1/approvals"),
    get<{ payees: PayeeRow[] }>(can("finance.payout.prepare") || can("finance.payout.release"), "/v1/payouts"),
    get<Limit[]>(can("marketing.post.publish"), "/v1/decisions"),
    get<{ challans: ChallanRow[] }>(can("consignment.challan.read"), "/v1/challans?tab=out"),
    get<{ challans: ChallanRow[] }>(can("consignment.challan.read"), "/v1/challans?tab=in"),
  ]);

  const sum = <T,>(of: T[], n: (x: T) => number) => of.reduce((total, x) => total + n(x), 0);
  const nextWeek = new Date(Date.parse(dash.today) + 7 * 864e5).toISOString().slice(0, 10);
  const ending = held?.holds.filter(endingSoon) ?? [];
  const toAnswer = offers?.offers.filter((o) => !o.from_gallery) ?? [];
  const overdue = due?.invoices.filter((i) => i.overdue_minor > 0) ?? [];
  const toPay = payouts?.payees.filter((p) => p.due_minor > 0) ?? [];
  const toDecide = requests?.approvals.filter((a) => a.can_decide) ?? [];
  const lateWorks = [...(out?.challans ?? []), ...(here?.challans ?? [])].filter((c) => c.overdue);
  const waiting: Waiting[] = [
    {
      id: "to-approve",
      title: `Waiting for your approval: ${toDecide.length}`,
      rows: toDecide.map((a) => ({ key: a.id, content: a.summary })),
      href: "/app/approvals",
      all: "Decide",
    },
    {
      id: "to-answer",
      title: `Offers waiting for your answer: ${toAnswer.length}`,
      rows: toAnswer.map((o) => ({
        key: o.id,
        content: (
          <>
            <Link href={`/app/offers/${o.id}`}>{o.contact.name}</Link> for {o.artwork.title} <span className="hint">· until {when(o.until)}</span>
          </>
        ),
      })),
      href: "/app/offers",
      all: "See all offers",
    },
    {
      id: "ending-holds",
      title: `Holds ending within a day: ${ending.length}`,
      rows: ending.map((h) => ({
        key: h.id,
        content: (
          <>
            <Link href={`/app/inventory/${h.artwork.id}`}>{h.artwork.title}</Link> for {h.contact?.name ?? "another advisor's collector"} <span className="hint">· until {when(h.until)}</span>
          </>
        ),
      })),
      href: "/app/holds?ending=1",
      all: "See these holds",
    },
    {
      id: "new-enquiries",
      title: `New enquiries: ${enquiries?.enquiries.length}${enquiries?.next ? "+" : ""}`,
      rows: (enquiries?.enquiries ?? []).map((e) => ({
        key: e.id,
        content: (
          <>
            <Link href={`/app/inbox/${e.id}`}>{e.contact.name}</Link>
            {e.artwork && ` about ${e.artwork.title}`} <span className="hint">· {when(e.created_at)}</span>
          </>
        ),
      })),
      href: "/app/inbox",
      all: "Open the inbox",
    },
    {
      id: "get-back",
      title: `People to get back to: ${back?.contacts.length}${back?.more ? "+" : ""}`,
      rows: (back?.contacts ?? []).map((c) => ({
        key: c.id,
        content: (
          <>
            <Link href={`/app/contacts/${c.id}`}>{c.full_name}</Link> {c.follow_up_note} <span className="hint">· {day(c.follow_up_on!)}</span>
            {can("crm.contact.write") && (
              <div className="row-actions">
                <ActionForm action={setFollowUp.bind(null, c.id, true)}>
                  <button type="submit" className="button-quiet">
                    Done<span className="visually-hidden"> with {c.full_name}</span>
                  </button>
                </ActionForm>
                <ActionForm action={snooze.bind(null, c.id, nextWeek, c.follow_up_note)}>
                  <button type="submit" className="button-quiet">
                    In a week<span className="visually-hidden">: {c.full_name}</span>
                  </button>
                </ActionForm>
              </div>
            )}
          </>
        ),
      })),
      href: "/app/contacts?due=1",
      all: "See everyone to get back to",
    },
    {
      id: "overdue",
      title: `Overdue from buyers: ${money(sum(overdue, (i) => i.overdue_minor))}`,
      late: true,
      rows: overdue.map((i) => ({
        key: i.id,
        content: (
          <>
            <Link href={`/app/invoices/${i.id}`}>{i.number}</Link> {i.buyer_name}, {money(i.overdue_minor)}
          </>
        ),
      })),
      href: "/app/payments",
      all: "See payments",
    },
    {
      id: "to-pay",
      title: `Due to artists and owners: ${money(sum(toPay, (p) => p.due_minor))}`,
      late: toPay.some((p) => p.late),
      rows: toPay.map((p) => ({ key: p.id, content: `${p.name}, ${money(p.due_minor)}${p.late ? " (late)" : ""}` })),
      href: "/app/payouts",
      all: "See payouts",
    },
    {
      id: "late-works",
      title: `Works out past their return date: ${lateWorks.length}`,
      late: true,
      rows: lateWorks.map((c) => ({
        key: c.id,
        content: (
          <>
            <Link href={`/app/consignments/challans/${c.id}`}>{c.number}</Link> {c.party_name} <span className="hint">· due {day(c.due_back_on!)}</span>
          </>
        ),
      })),
      href: lateWorks.some((c) => c.direction === "outward") ? "/app/consignments/challans" : "/app/consignments/challans?tab=in",
      all: "See challans",
    },
  ].filter((w) => w.rows.length > 0);

  // Only the steps this person can do; one they cannot look into would always say "To do".
  const steps = [
    settings && { label: "Create your gallery", done: true, href: "" },
    settings && { label: "Add your gallery's details and locations", done: settings.missing.length === 0, href: "/app/settings" },
    tax && { label: "Set up tax and invoicing", done: Boolean(tax.rates.length || tax.settings?.gst_unregistered), href: "/app/settings/finance" },
    access && { label: "Invite your staff", done: access.members.length + access.invitations.length > 1, href: "/app/settings/access" },
    works && { label: "Add or import your works", done: works.works.length > 0, href: "/app/inventory/new" },
  ].filter((s) => s !== null);
  const settingUp = steps.some((s) => !s.done);
  const fresh = settingUp && Boolean(settings) && dash.figures.every((f) => !f.value);
  const setup = settingUp && (
    <section className="card" aria-labelledby="setup">
      <h2 id="setup">Set up your gallery</h2>
      <ol className="checklist">
        {steps.map((step) => (
          <li key={step.label} className={step.done ? "done" : undefined}>
            <span className="status">{step.done ? "Done" : "To do"}</span>
            {step.done ? <span>{step.label}</span> : <Link href={step.href}>{step.label}</Link>}
          </li>
        ))}
      </ol>
    </section>
  );

  return (
    <>
      <h1>Welcome, {user.display_name}</h1>
      <p className="hint">
        {gallery?.name} · {gallery?.roles.map((r) => r.name).join(", ")}
      </p>
      {limits && limits.length > 0 && (
        <section className="banner banner-warn" aria-labelledby="limits">
          <h2 id="limits">Limited by Gallery OS</h2>
          <ul>
            {limits.map((l) => (
              <li key={l.case_id}>
                {l.title}: {l.effect === "removed" ? "taken down" : l.effect === "restricted" ? "left out of lists" : `labelled "${LABELS[l.label!]}"`}. <Link href={`/appeal/${l.case_id}`}>See why, or appeal</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      {fresh && setup}
      {!fresh && dash.figures.length > 0 && (
        <>
          <nav className="filters" aria-label="Periods">
            {spans.map((p) => (
              <Link key={p.slug} href={p === spans[0] ? "/app" : `/app?period=${p.slug}`} aria-current={p === span ? "page" : undefined}>
                {p.label}
              </Link>
            ))}
          </nav>
          <dl className="figures">
            {dash.figures.map((f) => (
              <div key={f.key} className="card">
                <dt>{f.label}</dt>
                <dd>
                  <Link href={f.href}>{show(f.value, f.kind)}</Link>
                </dd>
                <dd className="hint">{f.now ? "Now" : span.label}</dd>
              </div>
            ))}
          </dl>
          {dash.choices.length > dash.figures.length && (
            <details className="choose">
              <summary>Choose the figures</summary>
              <form action={chooseFigures}>
                <fieldset>
                  <legend>Up to four</legend>
                  <ul className="plain-list">
                    {dash.choices.map((c) => (
                      <li key={c.key}>
                        <label className="pick">
                          <input type="checkbox" name="figure" value={c.key} defaultChecked={dash.figures.some((f) => f.key === c.key)} /> {c.label}
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>
                <button type="submit" className="button-quiet">
                  Show these
                </button>
                <p className="hint">With none ticked, you see those of your role.</p>
              </form>
            </details>
          )}
        </>
      )}
      <div className="dash">
        <section className="card" aria-labelledby="waiting">
          <h2 id="waiting">Needs action</h2>
          {waiting.length === 0 && <p>Nothing is waiting for you.</p>}
          {waiting.map((w) => (
            <section key={w.id} aria-labelledby={w.id}>
              <h3 id={w.id} className={w.late ? "error" : undefined}>
                {w.title}
              </h3>
              <ul className="plain-list">
                {w.rows.slice(0, SHOWN).map((r) => (
                  <li key={r.key}>{r.content}</li>
                ))}
              </ul>
              <p>
                <Link href={w.href}>{w.all}</Link>
              </p>
            </section>
          ))}
        </section>
        <section className="card" aria-labelledby="today">
          <h2 id="today">Today, {day(dash.today)}</h2>
          {dash.calendar.length === 0 ? (
            <p>No openings, last days or returns today.</p>
          ) : (
            <ul className="plain-list">
              {dash.calendar.map((c) => (
                <li key={c.href}>
                  <Link href={c.href}>{c.title}</Link> <span className="hint">{c.what}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {!fresh && (dash.sales || dash.viewed) && (
        <div className="dash">
          {dash.sales &&
            (dash.sales.trend ? (
              <Columns trend={dash.sales.trend} />
            ) : (
              <section className="card" aria-labelledby="trend">
                <h2 id="trend">Sales before GST by month</h2>
                <p>
                  Shown once there are sales in three months. <Link href={`/app/reports/sales?${new URLSearchParams({ from: dash.sales.from, to: dash.sales.to })}`}>See the last twelve months</Link>
                </p>
              </section>
            ))}
          {dash.viewed && (
            <section className="card" aria-labelledby="viewed">
              <h2 id="viewed">Works viewed most</h2>
              {dash.viewed.length === 0 ? (
                <p>Nobody has opened the page of a work in this period.</p>
              ) : (
                <>
                  <ol className="plain-list">
                    {dash.viewed.map((w) => (
                      <li key={w.href}>
                        <Link href={w.href}>{w.title}</Link> by {w.artist}{" "}
                        <span className="hint">
                          · {w.views.toLocaleString("en-IN")} {w.views === 1 ? "view" : "views"}
                        </span>
                      </li>
                    ))}
                  </ol>
                  <p>
                    <Link href={`/app/reports/views?${new URLSearchParams({ from: dash.from, to: dash.to })}`}>See all of them</Link>
                  </p>
                </>
              )}
            </section>
          )}
        </div>
      )}
      <section className="card" aria-labelledby="activity">
        <h2 id="activity">{dash.activity.all ? "Recent activity" : "What you did lately"}</h2>
        {dash.activity.entries.length === 0 ? (
          <p>Nothing yet.</p>
        ) : (
          <ul className="plain-list">
            {dash.activity.entries.map((e) => (
              <li key={e.id}>
                {dash.activity.all && <strong>{e.person ?? "Gallery OS"} </strong>}
                {words(e.action)} {e.about} <span className="hint">· {when(e.at)}</span>
              </li>
            ))}
          </ul>
        )}
        {dash.activity.all && (
          <p>
            <Link href="/app/settings/security">See the whole log</Link>
          </p>
        )}
      </section>
      {!fresh && setup}
    </>
  );
}
