import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { words } from "../../../../../../lib/audit";
import { ApiError, api, getContext } from "../../../../../../lib/console";
import { when } from "../../../inbox/enquiry";
import { day, KIND_LABELS } from "../../../invoices/invoice";
import { cap, STATUS_LABELS } from "../../artwork-fields";
import { money } from "../../columns";

export const metadata: Metadata = { title: "History · Gallery OS" };

interface History {
  shows: { id: string; title: string; starts_on: string; ends_on: string }[];
  entries: { id: string; at: string; action: string; by: string | null; changes: { field: string; from: unknown; to: unknown }[] }[];
}
interface Invoice {
  id: string;
  kind: keyof typeof KIND_LABELS;
  number: string | null;
  status: string;
  created_at: string;
}

const NAMES: Record<string, string> = {
  inventory_no: "Inventory number", year_made: "Year", about: "Story", height_mm: "Height", width_mm: "Width", depth_mm: "Depth", status: "Availability", cost_price_minor: "Cost", price_visibility: "Price on the public page",
  ai_declaration: "Use of AI", is_resale: "Resale", export_restriction: "Export", framed_height_mm: "Framed height", framed_width_mm: "Framed width", framed_depth_mm: "Framed depth", history_public: "Its past is public",
};

/** Said shorter than in the gallery-wide log, where every line has to name the work. */
const HERE: Record<string, string> = { "artwork.create": "added the work", "artwork.update": "changed the record", "artwork.publish": "published it", "artwork.unpublish": "took it off the public site", "artwork.archive": "archived it", "artwork.restore": "restored it", "file.add": "added a file", "file.remove": "removed a file", "exhibition.work_added": "added it to a show", "exhibition.work_removed": "took it out of a show" };

function said(field: string, value: unknown, currency: string): string {
  if (value === null || value === undefined || value === "") return "empty";
  if (typeof value === "boolean") return value ? "yes" : "no";
  if (typeof value === "number") return field === "price" || field === "cost_price_minor" ? money(value, currency) : field.endsWith("_mm") ? `${value / 10} cm` : String(value);
  const text = field === "status" ? (STATUS_LABELS[String(value)] ?? String(value)) : ["ownership", "category", "style", "subject", "price_visibility", "ai_declaration", "export_restriction"].includes(field) ? cap(String(value)) : String(value);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

/** S-INV-02: the shows and papers a work was in, and everything that changed, by whom and when (INV-021). */
export default async function HistoryPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  const tenant = { tenant: gallery.id };
  const papers = ["sales.invoice.draft", "finance.report.read"].some((key) => gallery.permissions.includes(key));
  let work: { title: string; currency: string };
  let history: History;
  let invoices: Invoice[] = [];
  try {
    [work, history, invoices] = await Promise.all([
      api<{ title: string; currency: string }>(`/v1/artworks/${encodeURIComponent(id)}`, tenant),
      api<History>(`/v1/artworks/${encodeURIComponent(id)}/history`, tenant),
      papers ? api<{ invoices: Invoice[] }>(`/v1/invoices?artwork_id=${encodeURIComponent(id)}`, tenant).then((r) => r.invoices) : [],
    ]);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  return (
    <>
      <p className="hint">
        <Link href={`/app/inventory/${id}`}>{work.title}</Link>
      </p>
      <h1>History</h1>
      {history.shows.length > 0 && (
        <section className="stack" aria-labelledby="shows">
          <h2 id="shows">Shows</h2>
          <ul className="plain-list">
            {history.shows.map((s) => (
              <li key={s.id}>
                <Link href={`/app/shows/${s.id}`}>{s.title}</Link>{" "}
                <span className="hint">
                  {day(s.starts_on)} to {day(s.ends_on)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {invoices.length > 0 && (
        <section className="stack" aria-labelledby="papers">
          <h2 id="papers">Quotes and invoices</h2>
          <ul className="plain-list">
            {invoices.map((i) => (
              <li key={i.id}>
                <Link href={`/app/invoices/${i.id}`}>
                  {KIND_LABELS[i.kind]} {i.number}
                </Link>{" "}
                <span className="hint">
                  {i.status.replaceAll("_", " ")}, {day(i.created_at)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="stack" aria-labelledby="changes">
        <h2 id="changes">Changes</h2>
        {history.entries.length === 0 && <p className="hint">Nothing recorded yet.</p>}
        <ol className="plain-list">
          {history.entries.map((e) => (
            <li key={e.id}>
              <strong>{e.by ?? "Gallery OS"}</strong> {HERE[e.action] ?? words(e.action).replace(/ of$/, "")} <span className="hint">{when(e.at)}</span>
              {e.changes.length > 0 && (
                <ul>
                  {e.changes.map((c) => (
                    <li key={c.field} className="wrap">
                      {NAMES[c.field] ?? cap(c.field)}: {said(c.field, c.from, work.currency)} → {said(c.field, c.to, work.currency)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
