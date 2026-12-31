import type { Metadata } from "next";
import Link from "next/link";
import { api, getContext } from "../../../lib/console";
import { LABELS, type Label } from "../../../lib/moderation";
import { day, money } from "./invoices/invoice";
import type { Due } from "./payments/payment";
import type { PayeeRow } from "./payouts/page";
import type { Approval } from "./approvals/page";
import type { Hold } from "./holds/hold-table";
import type { Offer } from "./offers/offer";
import type { Contact } from "./contacts/contact-fields";
import { when, type Enquiry } from "./inbox/enquiry";

export const metadata: Metadata = { title: "Dashboard · Gallery OS" };

interface Limit {
  title: string;
  effect: "removed" | "restricted" | null;
  label: Label | null;
  case_id: string;
}

/**
 * S-DSH-02 dashboard. A new gallery sees the setup checklist in place of KPIs.
 * shortcut: the checklist, new enquiries, ending holds and offers so far; each module links and checks its step, and the role
 * presets and KPIs (GET /v1/dashboard) come once there are sales and payouts.
 */
export default async function DashboardPage() {
  const { user, gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  const [settings, access, works, enquiries, held, offers, tax, due, asked, payouts, limits, back] = await Promise.all([
    can("settings.org.write") ? api<{ missing: string[] }>("/v1/settings", { tenant: gallery!.id }) : null,
    can("settings.access.manage")
      ? api<{ members: unknown[]; invitations: unknown[] }>("/v1/members", { tenant: gallery!.id })
      : null,
    can("inventory.work.read") ? api<{ works: unknown[] }>("/v1/artworks", { tenant: gallery!.id }) : null,
    can("crm.contact.read")
      ? api<{ enquiries: Enquiry[]; next: string | null }>("/v1/enquiries?stage=new", { tenant: gallery!.id })
      : null,
    can("sales.hold.write") ? api<{ holds: Hold[] }>("/v1/holds", { tenant: gallery!.id }) : null,
    can("sales.offer.write") ? api<{ offers: Offer[] }>("/v1/offers", { tenant: gallery!.id }) : null,
    can("finance.tax.configure")
      ? api<{ rates: unknown[]; settings: { gst_unregistered: boolean } | null }>("/v1/settings/tax", { tenant: gallery!.id })
      : null,
    can("finance.payment.record") || can("finance.report.read") ? api<{ invoices: Due[] }>("/v1/payments/due", { tenant: gallery!.id }) : null,
    can("approvals.decide") ? api<{ approvals: Approval[] }>("/v1/approvals", { tenant: gallery!.id }) : null,
    can("finance.payout.prepare") || can("finance.payout.release") ? api<{ payees: PayeeRow[] }>("/v1/payouts", { tenant: gallery!.id }) : null,
    can("marketing.post.publish") ? api<Limit[]>("/v1/decisions", { tenant: gallery!.id }) : null,
    can("crm.contact.read") ? api<{ contacts: Contact[]; more: boolean }>("/v1/contacts?due=1", { tenant: gallery!.id }) : null,
  ]);
  const ending = held?.holds.filter((h) => Date.parse(h.until) - Date.now() < 86_400_000) ?? [];
  const toAnswer = offers?.offers.filter((o) => !o.from_gallery) ?? [];
  const owed = due?.invoices.filter((i) => i.status !== "cancelled") ?? [];
  const overdue = owed.reduce((n, i) => n + i.overdue_minor, 0);
  const sum = (rows: Due[]) => money(rows.reduce((n, i) => n + i.total_minor - i.paid_minor, 0));
  const toPay = payouts?.payees.filter((p) => p.due_minor > 0) ?? [];
  const toDecide = asked?.approvals.filter((a) => a.can_decide) ?? [];
  const steps = [
    { label: "Create your gallery", done: true },
    { label: "Add your gallery's details and locations", done: settings?.missing.length === 0, href: settings && "/app/settings" },
    { label: "Set up tax and invoicing", done: Boolean(tax && (tax.rates.length || tax.settings?.gst_unregistered)), href: tax && "/app/settings/finance" },
    {
      label: "Invite your staff",
      done: Boolean(access && access.members.length + access.invitations.length > 1),
      href: access && "/app/settings/access",
    },
    {
      label: "Add or import your works",
      done: Boolean(works?.works.length),
      href: can("inventory.work.write") ? "/app/inventory/new" : null,
    },
  ];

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
      {enquiries && (
        <section className="card" aria-labelledby="new-enquiries">
          <h2 id="new-enquiries">
            New enquiries: {enquiries.enquiries.length}
            {enquiries.next && "+"}
          </h2>
          {enquiries.enquiries.length === 0 ? (
            <p className="hint">None waiting. Enquiries from your public artwork pages arrive in the inbox.</p>
          ) : (
            <ul>
              {enquiries.enquiries.slice(0, 5).map((e) => (
                <li key={e.id}>
                  <Link href={`/app/inbox/${e.id}`}>{e.contact.name}</Link>
                  {e.artwork && ` about ${e.artwork.title}`} <span className="hint">· {when(e.created_at)}</span>
                </li>
              ))}
            </ul>
          )}
          <p>
            <Link href="/app/inbox">Open the inbox</Link>
          </p>
        </section>
      )}
      {back && back.contacts.length > 0 && (
        <section className="card" aria-labelledby="get-back">
          <h2 id="get-back">
            People to get back to: {back.contacts.length}
            {back.more && "+"}
          </h2>
          <ul>
            {back.contacts.slice(0, 5).map((c) => (
              <li key={c.id}>
                <Link href={`/app/contacts/${c.id}`}>{c.full_name}</Link> {c.follow_up_note} <span className="hint">· {day(c.follow_up_on!)}</span>
              </li>
            ))}
          </ul>
          <p>
            <Link href="/app/contacts?due=1">See everyone to get back to</Link>
          </p>
        </section>
      )}
      {ending.length > 0 && (
        <section className="card" aria-labelledby="ending-holds">
          <h2 id="ending-holds">Holds ending within a day: {ending.length}</h2>
          <ul>
            {ending.slice(0, 5).map((h) => (
              <li key={h.id}>
                <Link href={`/app/inventory/${h.artwork.id}`}>{h.artwork.title}</Link> for {h.contact?.name ?? "another advisor's collector"}{" "}
                <span className="hint">· until {when(h.until)}</span>
              </li>
            ))}
          </ul>
          <p>
            <Link href="/app/holds">See all holds</Link>
          </p>
        </section>
      )}
      {toAnswer.length > 0 && (
        <section className="card" aria-labelledby="to-answer">
          <h2 id="to-answer">Offers waiting for your answer: {toAnswer.length}</h2>
          <ul>
            {toAnswer.slice(0, 5).map((o) => (
              <li key={o.id}>
                <Link href={`/app/offers/${o.id}`}>{o.contact.name}</Link> for {o.artwork.title} <span className="hint">· until {when(o.until)}</span>
              </li>
            ))}
          </ul>
          <p>
            <Link href="/app/offers">See all offers</Link>
          </p>
        </section>
      )}
      {toDecide.length > 0 && (
        <section className="card" aria-labelledby="to-approve">
          <h2 id="to-approve">Waiting for your approval: {toDecide.length}</h2>
          <ul>
            {toDecide.slice(0, 5).map((a) => (
              <li key={a.id}>{a.summary}</li>
            ))}
          </ul>
          <p>
            <Link href="/app/approvals">Decide</Link>
          </p>
        </section>
      )}
      {owed.length > 0 && (
        <section className="card" aria-labelledby="money-owed">
          <h2 id="money-owed">Owed to the gallery: {sum(owed)}</h2>
          {overdue > 0 && <p className="error">{money(overdue)} of it is overdue.</p>}
          <p>
            <Link href="/app/payments">See payments</Link>
          </p>
        </section>
      )}
      {toPay.length > 0 && (
        <section className="card" aria-labelledby="to-pay">
          <h2 id="to-pay">Due to artists and owners: {money(toPay.reduce((n, p) => n + p.due_minor, 0))}</h2>
          {toPay.some((p) => p.late) && <p className="error">Late: {toPay.filter((p) => p.late).map((p) => p.name).join(", ")}</p>}
          <p>
            <Link href="/app/payouts">See payouts</Link>
          </p>
        </section>
      )}
      <section className="card" aria-labelledby="setup">
        <h2 id="setup">Set up your gallery</h2>
        <ol className="checklist">
          {steps.map((step) => (
            <li key={step.label} className={step.done ? "done" : undefined}>
              <span className="status">{step.done ? "Done" : "To do"}</span>
              {step.href && !step.done ? <Link href={step.href}>{step.label}</Link> : <span>{step.label}</span>}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
