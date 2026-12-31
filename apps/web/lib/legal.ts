export interface LegalDocument {
  slug: string;
  title: string;
  /** Newest first. An older version stays readable: people agreed to it. */
  versions: { version: string; date: string; sections: [heading: string, text: string][] }[];
}

/** True once a lawyer has approved the texts below. Until then every page says that they are drafts (§34.3, launch checklist). */
export const APPROVED = false;

const v1 = (slug: string, title: string, sections: [string, string][]): LegalDocument => ({ slug, title, versions: [{ version: "0.1", date: "2026-12-31", sections }] });

/** §34.3 "documents to publish before launch". To change one, add a version at the top; never edit one that was in force. */
export const DOCUMENTS: LegalDocument[] = [
  v1("terms", "Terms of service", [
    ["Who we are", "Gallery OS is run by Artwall Labs in India. It gives galleries tools to run their work and a place where people find galleries, artists, works and shows."],
    ["Your account", "You sign in with a code sent to your email. Keep that email account safe: whoever can read it can sign in. You must be 18 or older to have an account."],
    ["What we do not do", "We are not a party to a sale. A gallery that lists a work sells it, sets its price, sends the invoice and answers for the work. We do not guarantee that a work is genuine."],
    ["What you publish", "You keep your rights to what you publish. You allow us to store it and show it on Gallery OS for as long as it is published. Publish only what you have the right to, and follow the content and community rules."],
    ["Ending", "You can stop using Gallery OS at any time. We can suspend an account or gallery that breaks these terms. We tell you why, and you can appeal, unless the law forbids it."],
    ["Law", "Indian law applies. Send complaints to the grievance officer first."],
  ]),
  v1("privacy", "Privacy notice", [
    ["What we keep about you", "Your email address, your name if you give it, and when and with which kind of device you signed in.\n\nWhen you ask a gallery about a work: your name, contact details and message. When you follow, like, hide or comment: what you followed, liked, hid or wrote."],
    ["Why", "To sign you in, to pass your enquiry to the gallery you chose, to order your feed by what you follow, and to keep the service safe. If you allow it, we also remember for 14 days which posts you have seen, so that new ones come first; you can switch that off at any time. We do not sell personal data and we show no advertising."],
    ["Who else sees it", "The gallery you write to. It keeps your details in its own records and answers for them. Our suppliers, who store and send data for us; they are in the sub-processor list. Authorities, when the law requires it."],
    ["Visits", "When a tag or short link is opened we count the time and whether it was a tap or a scan. We do not record who opened it."],
    ["How long", "Account data: until you delete the account; we wait seven days in case you change your mind. What a gallery holds about you: until you take it back. Complaints: 3 years after they are closed. Invoices and other records that the law tells a gallery to keep stay with the gallery for that time, up to 8 years."],
    ["Your rights", "On the page \"Privacy and emails\" of your account you can download your data, take your details back from a gallery, stop its news and delete your account. For anything else, such as a correction, send a complaint of the kind \"My personal data\", or write to the grievance officer. If you do not agree with our answer you can go to the Data Protection Board of India."],
    ["People under 18", "They cannot have an account. When you sign up we ask whether you are 18 or older. If you are not, we delete the account and its email address after one day."],
    ["Where", "The database is in Mumbai. Our server is in Singapore."],
  ]),
  v1("seller-terms", "Terms for galleries", [
    ["What you promise", "The facts about your gallery are true. You own the works you list or may sell them for their owner. You have the right to use the pictures. You mark works made with AI."],
    ["Your sales", "You sell in your own name. You are responsible for the description, price, tax, delivery, returns and invoice of every work, and for the rules on antiquities, export and resale."],
    ["Payments", "Payments go to your own bank or payment account. We do not hold your money."],
    ["Your records", "Your business records belong to you. You can export all of them at any time. Our staff cannot open them unless you allow it for a support case."],
    ["Your buyers' data", "You decide how you use the contact details people send you and you answer for that under data protection law. For this we work on your instructions, as the data processing agreement says."],
    ["Ranking", "Nobody can pay to appear higher in lists, search or the feed. We use how complete, fresh and well answered a gallery's page is."],
  ]),
  v1("buyer-terms", "Terms for buyers", [
    ["Who you buy from", "From the gallery named on the page and the invoice. Its name, address and contact details are on its page."],
    ["Before you pay", "Ask the gallery about the condition, the papers that come with the work, delivery cost and tax. The invoice shows the full price with tax."],
    ["Large payments", "The law limits cash payments and asks for your PAN above certain amounts. The gallery has to follow these rules."],
    ["If something is wrong", "Write to the gallery first. If that does not help, send us a complaint. We ask the gallery for an answer and tell you what we can do."],
  ]),
  v1("returns", "Returns and refunds", [
    ["Each gallery decides", "The gallery that sold the work decides about returns, within the law. Ask before you buy. A work that is not as described, or arrives damaged, has to be put right by the gallery."],
    ["How a refund is made", "The gallery makes a credit note and pays you back the way you paid. Gallery OS never holds the money, so we cannot pay a refund ourselves."],
    ["If the gallery does not answer", "Send us a complaint of the kind \"A gallery, a purchase or a payment\" with the invoice number."],
  ]),
  v1("rules", "Content and community rules", [
    ["Not allowed", "- Intimate pictures of someone who did not agree, and anything sexual that shows a child\n- Fake or stolen works, and works you may not sell\n- Someone else's work or pictures without permission\n- Hate, threats, bullying, and other people's private details\n- Scams, false prices and spam\n- Anything that is against Indian law"],
    ["Art is allowed to be difficult", "Nudity, politics and religion are subjects of art. We do not take a work down because it offends someone. We look at the rules above and the law."],
    ["AI", "Say so when a picture, text or work was made by AI or with its help. If you do not, we add the label."],
    ["What we do", "We can take content down, leave it out of lists, or put a label on it. We tell the owner the rule and the reason, unless the law forbids it. The owner can appeal once within 30 days and someone else decides."],
    ["How fast", "Intimate pictures: within 2 hours. Content against the law, and orders of courts or authorities: within 3 hours. Copyright notices: within 36 hours. Everything else: within 7 days."],
  ]),
  v1("copyright", "Copyright policy", [
    ["Buying a work does not buy its copyright", "The artist keeps the copyright unless a written agreement says otherwise. Ask before you print or publish a picture of a work."],
    ["Ask us to take something down", "Send a complaint of the kind \"Copyright\". We need the address of the page, what the original is, why the right is yours or whom you act for, and how to reach you. We answer within 36 hours."],
    ["Counter-notice", "The owner of the page can answer once within 30 days and say what right they have. Someone who did not make the first decision looks at both sides. We can pass the statement on to the person who complained."],
    ["Again and again", "We can suspend a gallery or an account that keeps using other people's work."],
  ]),
  v1("cookies", "Cookie notice", [
    ["Only what is needed", "We set cookies only when you sign in or ask a gallery a question. There are no advertising or tracking cookies, so there is no banner to accept."],
    ["The cookies", "- gos_at: keeps you signed in, for up to an hour at a time\n- gos_rt: signs you in again, for up to 30 days\n- gos_tenant: remembers which gallery you work in"],
    ["Other sites", "Maps, WhatsApp and payment pages open only when you choose them. Their own rules apply there."],
  ]),
  v1("data-processing", "Data processing agreement", [
    ["What it covers", "The personal data a gallery keeps on Gallery OS: its contacts, enquiries, buyers, artists, consignors and staff. The gallery decides why and how it is used. We store and process it for the gallery and on its instructions."],
    ["What we do", "- Keep each gallery's records apart from every other gallery's\n- Encrypt the PANs and bank account numbers of buyers, artists and owners\n- Let our staff in only with the gallery's permission, for a limited time, with a log\n- Tell the gallery without delay about a breach that touches its data\n- Help it answer people who ask about their data"],
    ["Suppliers", "We use the suppliers in the sub-processor list and tell galleries before we add one."],
    ["At the end", "The gallery can export its records. After it closes we delete them, except what the law tells us to keep."],
  ]),
  v1("sub-processors", "Sub-processor list", [
    ["Suppliers that handle personal data for us", "- Supabase: database and sign-in, Mumbai\n- Railway: application server, Singapore\n- Vercel: website\n- Cloudinary: pictures\n- Our map provider: the pictures of a map, when you open one\n- Amazon Web Services: sending email"],
    ["Chosen by the gallery", "- Razorpay: payment links, on the gallery's own account"],
  ]),
];

/** §34.3: who answers complaints. Named by the environment; a change shows after the next deployment. */
export function officer(): { name: string; email: string; address: string } | null {
  const [name, email, address] = (process.env.GRIEVANCE_OFFICER ?? "").split("|").map((s) => s.trim());
  return name && email && address ? { name, email, address } : null;
}
