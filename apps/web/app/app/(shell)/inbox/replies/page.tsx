import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { deleteTemplate, saveTemplate } from "../actions";
import type { Template } from "../enquiry";

export const metadata: Metadata = { title: "Saved replies · Gallery OS" };

/** MSG-004 quick replies. */
export default async function RepliesPage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  const templates = await api<Template[]>("/v1/reply-templates", { tenant: gallery.id });
  const canWrite = gallery.permissions.includes("crm.contact.write");
  return (
    <>
      <p className="hint">
        <Link href="/app/inbox">Inbox</Link>
      </p>
      <h1>Saved replies</h1>
      <p>Choose one next to a conversation and change it before you send it.</p>
      {templates.length === 0 && <p className="hint">None yet.</p>}
      {templates.map((t) => (
        <section key={t.id} className="card stack" aria-label={t.name}>
          <h2>{t.name}</h2>
          <p className="lines">{t.body}</p>
          {canWrite && (
            <ActionForm action={deleteTemplate.bind(null, t.id)}>
              <button className="button-quiet">
                Delete<span className="visually-hidden"> {t.name}</span>
              </button>
            </ActionForm>
          )}
        </section>
      ))}
      {canWrite && (
        <section className="card" aria-labelledby="new">
          <h2 id="new">New or changed reply</h2>
          <ActionForm action={saveTemplate}>
            <div className="field">
              <label htmlFor="name">Name</label>
              <input id="name" name="name" maxLength={80} placeholder="Framing" aria-describedby="name-hint" required />
              <span id="name-hint" className="hint">
                The name of a saved reply replaces its text.
              </span>
            </div>
            <div className="field">
              <label htmlFor="body">Text</label>
              <textarea id="body" name="body" rows={6} maxLength={5000} aria-describedby="body-hint" required />
              <span id="body-hint" className="hint">
                {"{name}, {work} and {gallery} are filled in for you."}
              </span>
            </div>
            <button type="submit">Save</button>
          </ActionForm>
        </section>
      )}
    </>
  );
}
