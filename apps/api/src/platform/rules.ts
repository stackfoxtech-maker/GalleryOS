/**
 * What a reviewer must be able to say yes to before approving (§11.2; S-ADM-02 "level checklists"). Every decision
 * stores the version, so change it with any change to the lists.
 */
export const RULE_VERSION = "ver-1.0";

export const CHECKS = {
  listing: {
    real_name: "The name is the one the gallery trades under",
    real_place: "The address exists and a gallery is there",
    contact_works: "The phone or email answers",
    own_content: "The text and pictures are the gallery's own",
    not_duplicate: "No other listing is the same gallery",
  },
  level_2: {
    genuine: "The business document is genuine and current",
    registered: "The registration number is active on the government site",
    same_name: "The legal name matches the document",
    address_proof: "The address proof matches a location",
  },
  level_3: {
    bank_owner: "The bank account is in the legal name",
    terms_signed: "The seller terms are signed by someone who may sign",
    three_sales: "At least 3 completed sales",
    low_disputes: "Few or no disputes",
  },
  claim: {
    controls: "They showed control of the gallery's email domain or sent proof",
    same_gallery: "The proof names this gallery at this address",
    called: "The gallery was contacted through details found elsewhere, not only those in the claim",
  },
} as const;
export type Subject = keyof typeof CHECKS;

export const DOCUMENTS = {
  gstin: "GST registration certificate",
  udyam: "Udyam registration",
  incorporation: "Certificate of incorporation",
  address: "Proof of address",
  bank: "Cancelled cheque or bank letter",
  terms: "Signed seller terms",
} as const;
export type DocumentKind = keyof typeof DOCUMENTS;

/** The documents still needed before a request can be sent. */
export function missingDocuments(level: number, kinds: string[]): string[] {
  const has = (k: DocumentKind) => kinds.includes(k);
  if (level === 2) return [!(has("gstin") || has("udyam") || has("incorporation")) && "a business registration", !has("address") && "a proof of address"].filter((m): m is string => Boolean(m));
  return [!has("bank") && "a bank document", !has("terms") && "the signed seller terms"].filter((m): m is string => Boolean(m));
}

/** S-PUB-20 "domain email": the address someone signed in with is on the website the listing shows. */
export function onDomain(email: string | null, website: string | null): boolean {
  const domain = email?.split("@")[1]?.toLowerCase();
  if (!domain || !website || !URL.canParse(website)) return false;
  const host = new URL(website).hostname.replace(/^www\./, "");
  return host === domain;
}

/** What the file really is, by its first bytes; null when it is none of the types a reviewer can open safely. */
export function fileType(data: Buffer): "application/pdf" | "image/jpeg" | "image/png" | null {
  if (data.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (data.subarray(0, 3).equals(Buffer.of(0xff, 0xd8, 0xff))) return "image/jpeg";
  if (data.subarray(0, 8).equals(Buffer.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))) return "image/png";
  return null;
}
