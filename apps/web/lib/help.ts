export interface Topic {
  slug: string;
  title: string;
  /** Who it is for, as a heading in the list. */
  group: "Visitors and collectors" | "Galleries";
  text: string;
}

/** S-PUB-23 help topics. Paragraphs are apart by a blank line. shortcut: in code; move to the editorial tool of R2 (ADM-007) when others write them. */
export const TOPICS: Topic[] = [
  {
    slug: "ask-about-a-work",
    group: "Visitors and collectors",
    title: "Ask a gallery about a work",
    text: `Open the page of the work and use "Ask about this work". We send a code to your email first, so the gallery knows the address is yours.

The gallery gets your message with your name and how to reach you, and answers you directly. Galleries see only what you send them.`,
  },
  {
    slug: "prices",
    group: "Visitors and collectors",
    title: "Why some works have no price",
    text: `Each gallery decides whether a price shows. "Price on request" means you have to ask. Prices are set by the gallery, not by Gallery OS.

You buy from the gallery, and the gallery sends you the invoice. Gallery OS does not take payments for works.`,
  },
  {
    slug: "verified",
    group: "Visitors and collectors",
    title: 'What "Verified gallery" means',
    text: `We checked the gallery's registration documents and address. It does not mean that we checked every work it lists.

"Not yet claimed by the gallery" means that we listed the gallery from public facts and nobody from the gallery has taken over the page.`,
  },
  {
    slug: "feed",
    group: "Visitors and collectors",
    title: "How the feed is ordered",
    text: `"For you" puts galleries, artists and shows you follow first, then newer posts, posts many people like, and posts from your city. Open "Why am I seeing this?" under a post to see the reason. Nobody can pay for a place in it.

"Following" shows only what you follow, newest first. "Nearby" shows one city. You can hide a post, mute a gallery you follow, or choose never to see a gallery.`,
  },
  {
    slug: "tags",
    group: "Visitors and collectors",
    title: "Tap or scan the tag next to a work",
    text: `Hold your phone near the tag, or scan its code with the camera. The page of the work opens in your browser. You need no app and no account.

We count that a tag was opened, when, and whether by tap or scan. We do not record who opened it.`,
  },
  {
    slug: "report",
    group: "Visitors and collectors",
    title: "Report something",
    text: `Use "Report" under a post, comment, work, show or gallery. The owner does not learn who reported it. We write to you when we have looked at it.

Without an account, or if it is about your personal data, a purchase or a court order, send a complaint instead. You get a ticket number and a date by which we answer.`,
  },
  {
    slug: "decisions",
    group: "Visitors and collectors",
    title: "We took down something of yours",
    text: `The email tells you the rule and the reason, and has a link to appeal. You can appeal once within 30 days. Someone who did not make the first decision looks at it.

If the reason is copyright, the appeal is your counter-notice: say what right you have to use the work or picture.`,
  },
  {
    slug: "list-your-gallery",
    group: "Galleries",
    title: "Put your gallery on Gallery OS",
    text: `Sign in with your email and create your gallery. Fill in the public profile, then send it for review. A person checks the name, address and contact details before it goes public.

If your gallery is already listed, open its page and choose "Claim this gallery". Sign in with an address on the gallery's own website, or send us a document.`,
  },
  {
    slug: "remove-a-listing",
    group: "Galleries",
    title: "Remove a listing you did not make",
    text: `Open the page of the gallery, choose "Claim this gallery or ask to remove it", and send the request. You do not need an account and you do not have to give a reason.`,
  },
  {
    slug: "publish-works",
    group: "Galleries",
    title: "Publish works and shows",
    text: `Add works one at a time, or import a spreadsheet from Inventory. A work shows to visitors after you publish it. It needs a picture, its height and width, and the other facts the page lists as missing.

Publishing a work or a show also makes a post. You can remove the post without unpublishing the work.`,
  },
  {
    slug: "invoices",
    group: "Galleries",
    title: "Invoices, tax and payments",
    text: `Set your legal name, address and GSTIN under Settings, and your rates under Tax and invoicing, before the first invoice. The draft lists whatever is still missing.

An issued invoice cannot be changed. To correct it, make a credit note. Connect your own Razorpay account to send payment links: the money goes to you, not through us.`,
  },
  {
    slug: "staff",
    group: "Galleries",
    title: "Give your staff access",
    text: `Invite people under Users and access, and choose a role. The role decides what they see and what needs your approval, such as a large discount.

When someone leaves, end their access there. It stops at once.`,
  },
  {
    slug: "second-step",
    group: "Galleries",
    title: "Sign in with two steps",
    text: `Owners, directors, accountants and HR managers type two codes to sign in: one we email, and one from an authenticator app on their phone. Everyone else can switch it on too, under Security.

Add a second device on the same page, such as a tablet or a password manager. Then a lost phone does not keep you out.

If you lost every device, write to us from the address you sign in with, with the form on the Help page. We call you on a number we already have to make sure it is you, then reset it. You get an email when that happens.`,
  },
  {
    slug: "your-data",
    group: "Galleries",
    title: "Take your data with you",
    text: `Owners can export every record under Import and export. You get spreadsheets and a file for other software.`,
  },
];
