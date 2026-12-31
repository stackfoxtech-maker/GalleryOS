import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getContext } from "../../../../../lib/console";
import { siteUrl, whatsapp } from "../../../../../lib/public";
import { count } from "../../../../(public)/browse";
import { chosen, NoneChosen, type ChosenQuery } from "../chosen";
import type { Listed } from "../contact-fields";

export const metadata: Metadata = { title: "Send news · Gallery OS" };

function Left({ people, missing }: { people: Listed[]; missing: (c: Listed) => string }) {
  if (!people.length) return null;
  return (
    <details>
      <summary>Left out: {people.length}</summary>
      <ul>
        {people.map((c) => (
          <li key={c.id}>
            <Link href={`/app/contacts/${c.id}`}>{c.full_name}</Link> <span className="hint">{missing(c)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/**
 * S-CRM-01 "no consent: marketing actions disabled with reason": news goes out from the person's own mail and
 * WhatsApp, and only to the ticked contacts who last said yes. shortcut: no campaigns (release 2), one page of the list at a time.
 */
export default async function NewsPage({ searchParams }: { searchParams: Promise<ChosenQuery> }) {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("crm.contact.read")) redirect("/app");
  const contacts = await chosen(await searchParams, gallery.id);
  const split = (purpose: Listed["news"][number], by: "email" | "phone") => {
    const may = (c: Listed) => c.news.includes(purpose) && Boolean(c[by]);
    return [contacts.filter(may), contacts.filter((c) => !may(c)), (c: Listed) => (c.news.includes(purpose) ? `Agreed, but there is no ${by === "email" ? "email address" : "phone number"}` : "Has not agreed")] as const;
  };
  const [mail, noMail, whyNoMail] = split("email_marketing", "email");
  const [chat, noChat, whyNoChat] = split("whatsapp_marketing", "phone");
  const stop = `You get this because you agreed to news from ${gallery.name}. To stop it, reply and say so. With an account you can also stop it at ${siteUrl()}/me/privacy`;
  // Everyone in bcc: people on the list must not see each other.
  const mailto = `mailto:?bcc=${mail.map((c) => encodeURIComponent(c.email!)).join(",")}&subject=${encodeURIComponent(`News from ${gallery.name}`)}&body=${encodeURIComponent(`\r\n\r\n${stop}`)}`;

  return (
    <>
      <p className="hint">
        <Link href="/app/contacts">Contacts</Link>
      </p>
      <h1>Send news to {count(contacts.length, "contact", "contacts")}</h1>
      {contacts.length === 0 ? (
        <NoneChosen />
      ) : (
        <>
          <p className="measure">Only people who agreed to news can get it. When someone tells you yes or no, note it on their contact under Consent.</p>
          <section className="card stack" aria-labelledby="by-email">
            <h2 id="by-email">By email: {mail.length}</h2>
            {mail.length > 0 ? (
              <>
                <p>
                  <a href={mailto} className="button">
                    Write the email
                  </a>
                </p>
                <p className="hint">Opens your own mail program. Everyone is in Bcc, so nobody sees the others, and the last line says how to stop.</p>
              </>
            ) : (
              <>
                <button type="button" disabled aria-describedby="no-email">
                  Write the email
                </button>
                <p id="no-email" className="hint">
                  Nobody here agreed to news by email and has an address.
                </p>
              </>
            )}
            <Left people={noMail} missing={whyNoMail} />
          </section>
          <section className="card stack" aria-labelledby="by-whatsapp">
            <h2 id="by-whatsapp">By WhatsApp: {chat.length}</h2>
            {chat.length > 0 ? (
              <ul className="plain-list">
                {chat.map((c) => (
                  <li key={c.id}>
                    <a href={whatsapp(c.phone!, `\n\n${stop}`)} target="_blank" rel="noreferrer">
                      Write to {c.full_name}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <button type="button" disabled aria-describedby="no-whatsapp">
                  Write on WhatsApp
                </button>
                <p id="no-whatsapp" className="hint">
                  Nobody here agreed to news by WhatsApp and has a phone number.
                </p>
              </>
            )}
            <Left people={noChat} missing={whyNoChat} />
          </section>
        </>
      )}
    </>
  );
}
