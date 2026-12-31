/** PLT-013: what the tables of a full export hold, for whoever loads them into another system. e2e-security checks that none is missing. */
export const TABLES: Record<string, string> = {
  activities: "Notes, calls and visits written down about a contact",
  approvals: "What somebody asked to be approved, and the answer",
  artist_entries: "An artist's exhibitions, awards, education and press",
  artists: "The artists the gallery works with",
  artwork_views: "How often a work's public page was opened, by day",
  artworks: "Works of art. Each has one or more copies in editions",
  audit_log: "Who changed what, and when",
  challan_items: "The works on a challan",
  challans: "Delivery challans, out and in",
  compliance_flags: "Checks an invoice did not pass or that somebody accepted",
  consents: "What a contact agreed to or took back, and the wording they saw. Nothing here is ever changed",
  consignment_items: "The works under a consignment agreement",
  consignments: "Consignment agreements, with the text that was signed",
  contacts: "Collectors, advisors, institutions and other people",
  content_limits: "Content that Gallery OS took down or labelled",
  data_rules: "When copies of everything are made, after how long quiet contacts are deleted, and what owners hear about by email",
  editions: "Copies of a work. A unique work has one",
  enquiries: "Questions about a work or to the gallery",
  exhibition_works: "The works in a show",
  exhibitions: "Shows",
  exports: "Exports like this one",
  gallery_profiles: "The gallery's public page",
  holds: "Works held for somebody, and for how long",
  integration_log: "What connected services reported",
  integrations: "Connected services. Their secret keys are never exported",
  invitations: "Invitations to work at the gallery",
  invoice_lines: "The lines of an invoice, quote or credit note",
  invoice_notices: "Invoices and reminders sent by email",
  invoice_quiet: "Invoices that get no reminders",
  invoice_series: "The next number for each kind of document, GSTIN and financial year",
  invoices: "Quotes, proforma invoices, tax invoices and credit notes",
  ledger_entries: "The accounts, double entry. The entries of one journal_id add up to zero",
  link_events: "Scans, taps and clicks on short links",
  listing_claims: "The gallery's request to take over its listing",
  locations: "Galleries, stores and offices",
  media: "Images of works, artists, shows and posts. images.csv has links to the works' files",
  media_links: "Videos, voice notes and links",
  member_roles: "Which roles each member has",
  memberships: "Who works at the gallery. people.csv has their names",
  message_files: "Files sent in conversations. The file column says where in this export they are",
  messages: "Messages in conversations, and the team's own notes",
  movements: "Where copies went, from and to which location",
  nfc_tags: "NFC tags on works",
  offer_moves: "Offers and counter-offers",
  offers: "Negotiations about a work",
  payment_links: "Links for paying an invoice online",
  payments: "Money received",
  payout_accounts: "Bank accounts of artists and consignors",
  payout_items: "The sales and deductions in a payout",
  payout_lines: "Sold lines that wait for a payout or are held back",
  payouts: "Money paid to artists and consignors",
  post_works: "The works tagged in a post",
  posts: "Posts in the feed",
  provider_items: "The payment provider's own list, compared with payments",
  publications: "Price lists, tear sheets, certificates and other documents that were made",
  record_files: "Files kept with a work, an artist or a contact. The file column says where in this export they are",
  refunds: "Money given back",
  reply_templates: "Saved replies",
  roles: "Roles the gallery made itself",
  saved_views: "Filters that members saved",
  short_links: "Short links and QR codes, and what they open",
  support_grants: "Times Gallery OS support was let in",
  support_requests: "What support opened during that time",
  tax_periods: "Months that were filed and locked",
  tax_rates: "GST rates by HSN code, and from when they apply",
  tax_settings: "Tax, discount and payment settings",
  tenants: "The gallery itself",
  threads: "Conversations with collectors",
  verification_requests: "Requests to have the business verified",
  waitlist: "People who want to hear when a work is free",
};

/** Never leaves, not even to the owner (S-SET-04). */
export const SECRETS = ["secret_enc", "webhook_secret_enc"];

export interface Column {
  table: string;
  name: string;
  /** As Postgres calls it. */
  type: string;
  links_to: string | null;
  /** The rule on this one column, as Postgres writes it. */
  rule: string | null;
}

const TYPES: Record<string, string> = {
  uuid: "id", text: "text", character: "text", inet: "text", integer: "whole number", smallint: "whole number", bigint: "whole number", numeric: "number", boolean: "true or false",
  date: "date, YYYY-MM-DD", "timestamp with time zone": "date and time, UTC", "time without time zone": "time", jsonb: "JSON", ARRAY: "list", tstzrange: "from and until, UTC", USER_DEFINED: "text", bytea: "text",
};

/** The values a rule such as CHECK ((kind = ANY (ARRAY['a'::text, 'b'::text]))) allows; null for every other rule. */
export function choices(rule: string | null): string | null {
  const list = /^CHECK \(\((\w+) = ANY \(ARRAY\[((?:'[^']*'::\w+(?:, )?)+)\]\)\)\)$/.exec(rule ?? "")?.[2];
  return list ? [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]).join(", ") : null;
}

/** One line for each column of data/<table>.csv. */
export function describe(c: Column): (string | null)[] {
  const money = c.name.endsWith("_minor");
  const name = c.name === "data_enc" ? "file" : c.name.replace(/_enc$/, "");
  const note = money ? `Named ${name} in data.json, there in paise` : c.name === "data_enc" ? "Path in this export" : c.name.endsWith("_bps") ? "Hundredths of a percent: 1800 is 18%" : c.name.endsWith("_mm") ? "Millimetres" : null;
  return [c.table, money ? name.replace(/_minor$/, "") : name, c.name === "data_enc" ? "text" : money ? "amount, in rupees or the currency beside it" : (TYPES[c.type] ?? c.type), c.links_to, choices(c.rule), note];
}

/** A file's place in the export. The name was typed by somebody, so nothing in it may lead out of the folder or upset Windows. */
export const pathOf = (table: string, id: string, name: string) => `files/${table}/${id}-${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").replace(/[. ]+$/, "_")}`;
