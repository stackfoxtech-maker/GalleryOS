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
