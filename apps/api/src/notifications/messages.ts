import { hours, SCOPES, type SupportScope } from "../support/scopes.js";

/** Plain-text emails: names and messages come from strangers, and text needs no escaping. */
export interface Email {
  to: string[];
  subject: string;
  text: string;
  replyTo?: { name: string; address: string };
  headers?: Record<string, string>;
}

/** Names go into subjects and sentences, so keep them on one line and short. */
const line = (value: string, max = 100) => {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export function invitationEmail(i: { email: string; gallery: string; role: string; expires_at: Date }, webUrl: string): Email {
  const gallery = line(i.gallery);
  const until = i.expires_at.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" });
  return {
    to: [i.email],
    subject: `${gallery} invited you to Gallery OS`,
    text: `${gallery} invited you to join its team on Gallery OS as ${line(i.role)}.

To accept, sign in with this email address (${i.email}):
${webUrl}/app/new

The invitation is open until ${until}. If you were not expecting it, you can ignore this email.
`,
  };
}

export interface EnquiryDetails {
  id: string;
  message: string;
  name: string;
  email: string | null;
  phone: string | null;
  artwork: string | null;
  /** How many other works the same message is about. */
  more?: number;
}

export function enquiryEmail(e: EnquiryDetails, to: string[], webUrl: string): Email {
  const name = line(e.name);
  const about = e.artwork ? ` about ${line(e.artwork)}${e.more ? ` and ${e.more} more` : ""}` : "";
  const contact = [e.email && `Email: ${e.email}`, e.phone && `Phone: ${e.phone}`].filter(Boolean).join("\n");
  return {
    to,
    subject: `New enquiry from ${name}${about}`,
    text: `${name} asked${about}:

${e.message}

${contact}

Answer in your inbox:
${webUrl}/app/inbox/${e.id}
${e.email ? "\nOr reply to this email, and then mark the enquiry as replied in the inbox.\n" : ""}`,
    ...(e.email && { replyTo: { name, address: e.email } }),
  };
}

/** One message of a conversation, either way. Answers go through the page, so the conversation stays whole and no address is given away. */
export function messageEmail(m: { from: string; from_gallery: boolean; body: string; files: number }, to: string[], url: string): Email {
  const from = line(m.from);
  return {
    to,
    subject: `New message from ${from}`,
    text: `${from} wrote:

${m.body}
${m.files ? "\nThere is a file with this message.\n" : ""}
Read and answer it here:
${url}
${m.from_gallery ? "\nPay only for an invoice from the gallery, and check the bank details with them by phone. Gallery OS never asks for your code or password.\n" : ""}`,
  };
}

export function waitingEmail(w: { person: string; advisor: string | null; since: Date }, to: string[], url: string): Email {
  const person = line(w.person);
  return {
    to,
    subject: `${person} has waited a day for an answer`,
    text: `${person} wrote on ${w.since.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" })} and has no answer yet.${w.advisor ? ` ${line(w.advisor)} looks after them.` : " Nobody looks after them yet."}

${url}
`,
  };
}

const PURPOSES: Record<string, string> = { email_marketing: "news by email", whatsapp_marketing: "news by WhatsApp" };

/** To the gallery: someone withdrew a consent, for its news or for keeping their details at all. */
export function consentWithdrawn(w: { purpose: string; name: string; email: string | null; phone: string | null; kept: string[] | null }, to: string[], url: string): Email {
  const name = line(w.name);
  const who = [name, w.email, w.phone].filter(Boolean).join(", ");
  const news = PURPOSES[w.purpose];
  return news
    ? { to, subject: `${name} no longer wants ${news}`, text: `${who}\n\nThis person no longer agrees to ${news} from you. Take them off your lists before you send anything else.\n\n${url}\n` }
    : {
        to,
        subject: `${name} took their contact details back`,
        text: `${who}

This person no longer agrees that you keep their details. Do not write to or call them any more.

Tomorrow we delete the contact, your notes about them and your conversation from Gallery OS.${w.kept ? ` The law makes you keep some records, so their name and contact details stay with: ${w.kept.join(", ")}.` : ""}

Please also delete what you keep elsewhere, such as in spreadsheets, your mailbox or your phone.

${url}
`,
      };
}

export function secondFactorChanged(email: string, added: boolean, webUrl: string): Email {
  return {
    to: [email],
    subject: added ? "An authenticator was added to your account" : "An authenticator was removed from your account",
    text: `${added ? "Signing in to Gallery OS with this address now also asks for a code from the authenticator app that was just added." : "An authenticator app that was used to sign in to Gallery OS with this address no longer works for it."}

If this was you, there is nothing to do. If not, someone may be able to open your account. Look at your devices and authenticators here, and write to us:
${webUrl}/app/second-factor
`,
  };
}

export function deletionAsked(email: string, due: Date, webUrl: string): Email {
  const on = due.toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" });
  return {
    to: [email],
    subject: "Your Gallery OS account will be deleted",
    text: `You asked us to delete your account. We do that on ${on} (Indian time). After that nobody can bring it back, and we cannot write to you any more.

You changed your mind, or this was not you? Sign in before then and choose "Keep my account":
${webUrl}/me/privacy
`,
  };
}

export interface HoldDetails {
  artwork_id: string;
  artwork: string;
  contact: string;
  until: Date;
  available: boolean;
  /** First on the waitlist, if anyone waits. */
  next: string | null;
}

/** To the hold's owner: a day before it ends, and when it has ended (S-SAL-01). Collectors are not emailed. */
export function holdEmail(h: HoldDetails, ended: boolean, to: string[], webUrl: string): Email {
  const [work, contact] = [line(h.artwork), line(h.contact)];
  const until = h.until.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
  const next = h.next ? `\nNext on the waitlist: ${line(h.next)}.\n` : "";
  return {
    to,
    subject: ended ? `Hold ended: ${work} for ${contact}` : `Hold ends soon: ${work} for ${contact}`,
    text: ended
      ? `The hold on ${work} for ${contact} ended on ${until}.${h.available ? " The work is available again." : ""}
${next}
${webUrl}/app/inventory/${h.artwork_id}
`
      : `The hold on ${work} for ${contact} ends on ${until}.
${next}
Extend or release it here, or it ends by itself:
${webUrl}/app/inventory/${h.artwork_id}
`,
  };
}

/** To the first person on a waitlist, when a hold ran out. */
export function workFree(w: { slug: string; artwork: string; artist: string; gallery: string; email: string }, webUrl: string): Email {
  return {
    to: [w.email],
    subject: `Available again: ${line(w.artwork)}`,
    text: `${line(w.artwork)} by ${line(w.artist)} at ${line(w.gallery)} is available again, and you are first on its waitlist. It is not held for you: tell the gallery if you still want it.

${webUrl}/artwork/${w.slug}
`,
  };
}

export interface OfferDetails {
  id: string;
  artwork: string;
  contact: string;
  amount_minor: number;
  currency: string;
  from_gallery: boolean;
  until: Date;
}

/** To the offer's owner: a day before it runs out, and when it has. Collectors are not emailed. */
export function offerEmail(o: OfferDetails, ended: boolean, to: string[], webUrl: string): Email {
  const [work, contact] = [line(o.artwork), line(o.contact)];
  const amount = new Intl.NumberFormat("en-IN", { style: "currency", currency: o.currency }).format(o.amount_minor / 100);
  const until = o.until.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
  const what = o.from_gallery ? `Your offer of ${amount} to ${contact} for ${work}` : `The offer of ${amount} from ${contact} for ${work}`;
  return {
    to,
    subject: ended ? `Offer ran out: ${work}, ${contact}` : `Offer runs out soon: ${work}, ${contact}`,
    text: `${what} ${ended ? "ran" : "runs"} out on ${until}.${ended ? "" : o.from_gallery ? " They have not answered yet." : " It is waiting for your answer."}

${webUrl}/app/offers/${o.id}
`,
  };
}

export function approvalRequest(a: { summary: string; reason: string; by: string }, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `${line(a.by)} asks: ${line(a.summary, 120)}`,
    text: `${line(a.by)} asks for your approval:

${line(a.summary, 300)}

Reason: ${a.reason}

Approve or reject it:
${webUrl}/app/approvals
`,
  };
}

export function approvalAnswer(a: { summary: string; status: string; note: string | null; by: string }, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `${a.status === "approved" ? "Approved" : "Not approved"}: ${line(a.summary, 120)}`,
    text: `${line(a.by)} ${a.status === "approved" ? "approved your request, and it is done" : "rejected your request"}:

${line(a.summary, 300)}
${a.note ? `\n${a.note}\n` : ""}
${webUrl}/app/approvals
`,
  };
}

export function newDeviceEmail(s: { person: string; device: string; gallery: string; at: Date }, to: string[], webUrl: string): Email {
  const at = s.at.toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" });
  return {
    to,
    subject: `New device signed in to ${line(s.gallery)}`,
    text: `${line(s.person)} signed in on a device we have not seen them use before: ${s.device}, ${at}.

If this was expected, there is nothing to do. If not, end the session here:
${webUrl}/app/settings/security
`,
  };
}

const ALERTS = {
  bank: ["Bank or payment details changed", "payouts"],
  access: ["Changes to who has access", "access"],
  exports: ["Data was downloaded", "exports"],
  prices: ["Prices were changed", "prices"],
  alerts: ["The security alerts were changed", "settings"],
} as const;
/** No names of works or buyers and no amounts: those are behind the link. */
export function securityAlert(a: { gallery: string; kind: keyof typeof ALERTS; at: Date }, by: { person: string; n: number }[], to: string[], webUrl: string): Email {
  const [what, topic] = ALERTS[a.kind];
  const at = a.at.toLocaleString("en-IN", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Kolkata" });
  return {
    to,
    subject: `${what}: ${line(a.gallery)}`,
    text: `${what} at ${line(a.gallery)}, from ${at}:

${by.map((p) => `- ${line(p.person)}${p.n > 1 ? `, ${p.n} times` : ""}`).join("\n")}

See exactly what was done:
${webUrl}/app/settings/security?topic=${topic}

If you did not expect this, sign out that person's devices on the same page. You can also choose there what we email you about.
`,
  };
}

export function agreementToSign(a: { reference: string; party_name: string; party_email: string; gallery: string }, link: string): Email {
  return {
    to: [a.party_email],
    subject: `${line(a.gallery)} sent you a consignment agreement`,
    text: `Dear ${line(a.party_name)},

${line(a.gallery)} asks you to read and sign consignment agreement ${a.reference}:
${link}

You can sign it there, or decline and say why. The link is only for you and works for 30 days.
`,
  };
}

export function agreementCopy(a: { reference: string; party_name: string; party_email: string }, link: string): Email {
  return {
    to: [a.party_email],
    subject: `Your copy: consignment agreement ${a.reference}`,
    text: `Dear ${line(a.party_name)},

Consignment agreement ${a.reference} is signed. Read or print your copy here:
${link}
`,
  };
}

export function agreementAnswered(
  a: { reference: string; status: string; party_name: string; signed_name: string | null; decline_reason: string | null },
  to: string[],
  link: string,
): Email {
  const signed = a.status === "signed";
  return {
    to,
    subject: `${signed ? "Signed" : "Declined"}: consignment agreement ${a.reference}`,
    text: signed
      ? `${line(a.signed_name ?? a.party_name)} signed consignment agreement ${a.reference}. Read or print it here:
${link}
`
      : `${line(a.party_name)} declined consignment agreement ${a.reference}:

${a.decline_reason ?? ""}

Change it and send it again:
${link}
`,
  };
}

export function agreementExpiring(a: { id: string; reference: string; party_name: string; ends_on: string }, to: string[], webUrl: string): Email {
  const until = new Date(`${a.ends_on}T00:00:00Z`).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "UTC" });
  return {
    to,
    subject: `Ends on ${until}: agreement ${a.reference} with ${line(a.party_name, 60)}`,
    text: `Consignment agreement ${a.reference} with ${line(a.party_name)} ends on ${until}. After that its works cannot be sold.

Renew it or return the works:
${webUrl}/app/consignments/${a.id}
`,
  };
}

export function exportReady(e: { gallery: string; expires_at: Date }, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `Your copy of everything at ${line(e.gallery, 60)} is ready`,
    text: `The scheduled copy of all records of ${line(e.gallery)} is ready. Download it by ${e.expires_at.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })} and keep it somewhere safe, because it holds your clients' details:
${webUrl}/app/settings/data

We ask for a new sign-in code first. On the same page you can change how often it comes, or stop it.
`,
  };
}

const rupees = (minor: number) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(minor / 100);
const longDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "UTC" });

export function payoutDue(p: { payee_id: string; name: string; due_minor: number; pay_by: string }, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `${rupees(p.due_minor)} is due to ${line(p.name, 60)}`,
    text: `The buyer has paid and the time for a return has passed, so ${line(p.name)} is owed ${rupees(p.due_minor)}. The agreement says to pay by ${longDay(p.pay_by)}.

Check the sales and prepare the statement:
${webUrl}/app/payouts/to/${p.payee_id}
`,
  };
}

/** The payee's own copy: they have no account, so the figures are in the email itself. */
export function payoutPaid(
  p: { number: string; payee_name: string; payee_email: string; gallery_name: string; net_minor: number; tds_minor: number; tds_section: string | null; paid_on: string; reference: string },
  items: { description: string; invoice: string | null; amount_minor: number }[],
  replyTo: Email["replyTo"],
): Email {
  const rows = items.map((i) => `${line(i.description, 160)}${i.invoice ? `, ${i.invoice}` : ""}: ${rupees(i.amount_minor)}`);
  if (p.tds_minor) rows.push(`Tax deducted at source, ${line(p.tds_section ?? "")}: ${rupees(-p.tds_minor)}`);
  return {
    to: [p.payee_email],
    replyTo,
    subject: `${line(p.gallery_name)} paid you ${rupees(p.net_minor)}`,
    text: `Dear ${line(p.payee_name)},

${line(p.gallery_name)} paid you ${rupees(p.net_minor)} on ${longDay(p.paid_on)}, reference ${line(p.reference)}. Statement ${p.number}:

${rows.join("\n")}

Total paid: ${rupees(p.net_minor)}

If something looks wrong, reply to this email.
`,
  };
}

/** To the buyer. The gallery's name is in the subject, and an answer goes to the person who made the link. */
export function paymentLink(l: { url: string; amount_minor: number; expires_at: Date; number: string; gallery: string; buyer_name: string; email: string }, replyTo: Email["replyTo"]): Email {
  const until = l.expires_at.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" });
  return {
    to: [l.email],
    replyTo,
    subject: `Pay ${rupees(l.amount_minor)} to ${line(l.gallery, 80)}, invoice ${l.number}`,
    text: `Dear ${line(l.buyer_name)},

Please pay ${rupees(l.amount_minor)} to ${line(l.gallery)} for invoice ${l.number}. You can pay by UPI, card or net banking until ${until}:
${l.url}

The page is Razorpay's, and the money goes to the gallery's own account. Questions? Reply to this email.
`,
  };
}

const DOCUMENTS = { quote: "quote", proforma: "proforma invoice", tax_invoice: "invoice", credit_note: "credit note" };
export interface BuyerMail {
  notice: "copy" | "reminder";
  kind: keyof typeof DOCUMENTS;
  number: string;
  gallery: string;
  buyer_name: string;
  email: string;
  total_minor: number;
  /** Of an invoice that is not paid yet: the next payment's day, what is to pay by now (or by that day), and all that is owed. */
  due_on: string | null;
  late: boolean | null;
  now_minor: number | null;
  owed_minor: number | null;
  payment_details: string | null;
  pay_url: string | null;
}
export function invoiceToBuyer(m: BuyerMail, link: string, replyTo: Email["replyTo"]): Email {
  const what = `${DOCUMENTS[m.kind]} ${m.number}`;
  const gallery = line(m.gallery, 80);
  const due = m.due_on && m.now_minor ? `${rupees(m.now_minor)} ${m.late ? "was" : "is"} due on ${longDay(m.due_on)}.${m.owed_minor! > m.now_minor ? ` In all, ${rupees(m.owed_minor!)} is still to pay.` : ""}\n\n` : "";
  const pay = due && (m.pay_url ? `Pay by UPI, card or net banking:\n${m.pay_url}\n\n` : m.payment_details ? `How to pay:\n${m.payment_details.trim()}\n\n` : "");
  const reminder = m.notice === "reminder";
  return {
    to: [m.email],
    replyTo,
    subject: reminder ? `Reminder: ${what} from ${gallery}` : `${what[0]!.toUpperCase()}${what.slice(1)} from ${gallery}`,
    text: `Dear ${line(m.buyer_name)},

${reminder ? `This is a reminder about ${what} from ${gallery}.` : `${gallery} sent you ${what}, for ${rupees(m.total_minor)}.`}

${due}${pay}See and print it here:
${link}

${reminder ? "If you have paid already, thank you, and please ignore this. " : ""}Questions? Reply to this email.
`,
  };
}

export function invoiceOverdue(i: { id: string; number: string; buyer_name: string; due_on: string; owed_minor: number; reminding: boolean }, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `Overdue: ${rupees(i.owed_minor)} from ${line(i.buyer_name, 60)} for ${i.number}`,
    text: `${line(i.buyer_name)} still owes ${rupees(i.owed_minor)} for invoice ${i.number}. It was due on ${longDay(i.due_on)}.

${i.reminding ? "We remind the buyer by email." : "The buyer gets no automatic reminder. You can send one from the invoice."}
${webUrl}/app/invoices/${i.id}
`,
  };
}

export function documentSent(d: { kind: string; title: string; sent_to: string; link_until: Date; name: string; gallery: string; by: string }, link: string, replyTo: Email["replyTo"]): Email {
  return {
    to: [d.sent_to],
    replyTo,
    subject: `${line(d.gallery, 80)} sent you a ${d.kind}: ${line(d.title, 100)}`,
    text: `Dear ${line(d.name)},

${line(d.by)} at ${line(d.gallery)} sent you "${line(d.title)}". Read it or save it as a PDF here, until ${d.link_until.toLocaleDateString("en-IN", { dateStyle: "long", timeZone: "Asia/Kolkata" })}:
${link}

The link is for you. Questions? Reply to this email.
`,
  };
}

export function paymentReceived(p: { id: string; amount_minor: number; buyer_name: string; number: string; owed_minor: number; cancelled: boolean }, to: string[], webUrl: string): Email {
  const after = p.cancelled ? "This invoice was cancelled before the money came in, so it has to go back to the buyer." : p.owed_minor > 0 ? `${rupees(p.owed_minor)} is still owed.` : p.owed_minor < 0 ? `That is ${rupees(-p.owed_minor)} too much. It has to go back to the buyer.` : "The invoice is paid in full.";
  return {
    to,
    subject: `${line(p.buyer_name, 60)} paid ${rupees(p.amount_minor)} online for ${p.number}`,
    text: `${line(p.buyer_name)} paid ${rupees(p.amount_minor)} for invoice ${p.number}. ${after}

See the receipt:
${webUrl}/app/payments/${p.id}
`,
  };
}

export function listingDecided(p: { name: string; slug: string; state: string; note: string | null }, to: string[], webUrl: string): Email {
  if (!p.note) return { to, subject: `${line(p.name)} is on Gallery OS`, text: `Your public profile was approved:\n${webUrl}/g/${p.slug}\n` };
  return {
    to,
    subject: `Your public profile needs a change`,
    text: `We could not approve ${p.state === "published" ? "the change to your public profile, so the page stays as it was" : "your public profile yet"}.

${p.note}

Change it and send it again:
${webUrl}/app/profile
`,
  };
}

export function verificationDecided(v: { level: number; status: string; note: string | null }, to: string[], webUrl: string): Email {
  const what = v.level === 2 ? "verified gallery" : "trusted seller";
  const [subject, text] =
    v.status === "approved"
      ? [`You are now a ${what}`, `We checked your documents. Your public page now shows it.`]
      : v.status === "more_info"
        ? [`We need more to check your gallery`, `To make you a ${what} we need something more. Please answer within 30 days.`]
        : [`We could not verify your gallery`, `We could not make you a ${what} with these documents. You can send new ones.`];
  return { to, subject, text: `${text}\n${v.note ? `\n${v.note}\n` : ""}\n${webUrl}/app/profile/verification\n` };
}

export function claimDecided(c: { status: string; note: string | null; name: string; slug: string }, to: string[], webUrl: string): Email {
  const name = line(c.name);
  const [subject, text, path] = {
    approved: [`${name} is now yours`, "We approved your claim. Complete the page and send it for review, and it goes live again under your name.", "/app/profile"],
    more_info: [`We need more proof for ${name}`, "Please add what is missing and send your claim again.", `/app/claim/${c.slug}`],
    rejected: [`Your claim to ${name} was not approved`, "We could not give you this listing.", `/app/claim/${c.slug}`],
    reversed: [`${name} was taken back`, "We reversed the transfer of this listing after an appeal. Your earlier draft is back.", "/app/profile"],
  }[c.status] ?? [`Your claim to ${name}`, "Its state has changed.", `/app/claim/${c.slug}`];
  return { to, subject: subject!, text: `${text}\n${c.note ? `\n${c.note}\n` : ""}\n${webUrl}${path}\n` };
}

export function galleryStatus(g: { name: string; suspended: boolean; reason: string | null }, to: string[], webUrl: string): Email {
  return {
    to,
    subject: g.suspended ? `${line(g.name)} is suspended on Gallery OS` : `${line(g.name)} is active again on Gallery OS`,
    text: `${g.suspended ? "Your public pages are offline and records cannot be changed. You can still sign in and look at everything." : "Your public pages are back and you can work as before."}

${g.suspended ? "Reason" : "Note"}: ${g.reason ?? "none given"}

${webUrl}/app
`,
  };
}

const moment = (at: Date) => at.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export function caseUrgent(c: { case_id: string; title: string; severity: number; status: string; due_at: Date }, to: string[], webUrl: string): Email {
  const due = moment(c.due_at);
  return {
    to,
    subject: `${c.severity === 1 ? "Legal deadline" : "Deadline"} ${due}: ${line(c.title, 60)}`,
    text: `${c.status === "appealed" ? "An appeal" : "A report"} must be decided by ${due} (India time).

${line(c.title)}

${webUrl}/admin/moderation/${c.case_id}
`,
  };
}

const OUTCOME = { remove: "was taken down", restrict: "no longer shows in lists, search and feeds. Its own page still works", label: "now carries a label" } as Record<string, string>;

export function caseDecided(
  c: { case_id: string; title: string; outcome: string; label: string | null; reason: string; note: string | null; review: string | null; review_note: string | null },
  to: string[],
  webUrl: string,
): Email {
  const title = line(c.title);
  if (c.review)
    return {
      to,
      subject: c.review === "restored" ? `${title}: we changed our decision` : `${title}: our decision stays`,
      text: `${c.review === "restored" ? `We looked again at "${title}" and put it back as it was.` : `Someone who did not make the first decision looked at your appeal about "${title}". The decision stays.`}

${c.review_note}
`,
    };
  return {
    to,
    subject: `${title}: a decision by Gallery OS`,
    text: `"${title}" ${OUTCOME[c.outcome]}${c.outcome === "label" ? ` (${c.label === "ai" ? "Made with AI" : "Sensitive"})` : ""}.

Rule: ${c.reason}
Reason: ${c.note}

If you think this is wrong, you can appeal within 30 days. Someone else will look at it:
${webUrl}/appeal/${c.case_id}
`,
  };
}

export function reportAnswered(r: { title: string; outcome: string }, to: string[]): Email {
  return {
    to,
    subject: "Your report to Gallery OS",
    text: `Thank you for your report about "${line(r.title)}".

${r.outcome === "dismiss" ? "We looked at it and found nothing against our rules, so it stays as it is." : "We looked at it and acted on it."}
`,
  };
}

interface Ticket {
  id: string;
  number: string;
  kind: string;
  due_at: Date;
  status: string;
  answer: string | null;
  review: string | null;
  review_note: string | null;
}

export function grievanceReceived(g: Ticket, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `We have your message: ${g.number}`,
    text: `We have your message about: ${g.kind}

Your ticket number is ${g.number}. Anyone who has it can read our answer, so keep it to yourself.
We will answer by ${moment(g.due_at)} (India time). To see where it is:
${webUrl}/help/ticket?number=${g.number}
`,
  };
}

export function grievanceAnswered(g: Ticket, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `Our answer to ${g.number}`,
    text: `${g.review ? g.review_note : g.answer}

${g.review ? "This is our answer to your appeal, by someone who did not give the first answer." : "If you do not agree, you can appeal within 30 days. Someone else will look at it:"}
${webUrl}/help/ticket?number=${g.number}
`,
  };
}

export function grievanceUrgent(g: Ticket, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `Deadline ${moment(g.due_at)}: ${g.number}`,
    text: `${g.status === "appealed" ? "An appeal" : "A complaint"} must be answered by ${moment(g.due_at)} (India time).

${g.kind}

${webUrl}/admin/grievances/${g.id}
`,
  };
}

interface SupportGrant {
  id: string;
  agent: string;
  gallery: string;
  scopes: SupportScope[];
  minutes: number;
  ticket: string;
  reason: string;
  starts_at: Date | null;
  ends_at: Date | null;
}
const about = (g: SupportGrant) => `What: ${g.scopes.map((s) => SCOPES[s]).join("; ")}
How long: ${hours(g.minutes)}
Ticket: ${line(g.ticket)}
Reason: ${g.reason}`;

export function supportAsked(g: SupportGrant, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `Gallery OS support asks to look at ${line(g.gallery)}`,
    text: `${line(g.agent)} from Gallery OS support asks to look at your gallery's records to help you.

${about(g)}

They can look but not change anything, and you can end it at any moment. Nothing opens unless you allow it here:
${webUrl}/app/settings/security/support

If you did not ask for help, do not allow it.
`,
  };
}

export function supportEmergency(g: SupportGrant, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `Gallery OS opened ${line(g.gallery)} for a security incident`,
    text: `Because of a security incident, two members of Gallery OS staff opened your gallery's records without asking you first. ${line(g.agent)} can look, but not change anything, until ${moment(g.ends_at!)}.

${about(g)}

See every page they open, or end it now:
${webUrl}/app/settings/security/support
`,
  };
}

export function supportDecided(g: SupportGrant, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `${line(g.gallery)} ${g.starts_at ? "let you in" : "did not let you in"} (${line(g.ticket)})`,
    text: `${g.starts_at ? `You can look at the gallery's records until ${moment(g.ends_at!)}.` : "The gallery declined your request for access."}

${webUrl}/admin/support/${g.id}
`,
  };
}

export function linkBroken(l: { title: string; url: string; health: string; about: string; page: string }, to: string[], webUrl: string): Email {
  return {
    to,
    subject: `A link on ${line(l.about)} stopped working`,
    text: `"${line(l.title)}" ${l.health === "removed" ? "is no longer there" : "did not open"} on three days in a row, so visitors do not see it any more:
${l.url}

It shows again by itself if it comes back. To remove it or add another one:
${webUrl}/app/${l.page}/links
`,
  };
}
