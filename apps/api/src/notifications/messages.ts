/** Plain-text emails: names and messages come from strangers, and text needs no escaping. */
export interface Email {
  to: string[];
  subject: string;
  text: string;
  replyTo?: { name: string; address: string };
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
}

export function enquiryEmail(e: EnquiryDetails, to: string[], webUrl: string): Email {
  const name = line(e.name);
  const contact = [e.email && `Email: ${e.email}`, e.phone && `Phone: ${e.phone}`].filter(Boolean).join("\n");
  return {
    to,
    subject: `New enquiry from ${name}${e.artwork ? ` about ${line(e.artwork)}` : ""}`,
    text: `${name} asked${e.artwork ? ` about ${line(e.artwork)}` : ""}:

${e.message}

${contact}

${e.email ? "Reply to this email to answer them, then mark the enquiry" : "Mark the enquiry"} as replied:
${webUrl}/app/inbox/${e.id}
`,
    ...(e.email && { replyTo: { name, address: e.email } }),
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
