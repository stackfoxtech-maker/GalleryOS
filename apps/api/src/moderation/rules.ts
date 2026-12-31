/**
 * What people can report, and how long the platform has to act (§34: 2 hours for intimate content, 3 hours for unlawful
 * content, 7 days for everything else). Severity 1 is a legal clock.
 */
export const REASONS = {
  intimate: { severity: 1, minutes: 120, label: "Intimate pictures shared without consent, or a child in a sexual way" },
  illegal: { severity: 1, minutes: 180, label: "Against the law, or covered by a court or government order" },
  copyright: { severity: 2, minutes: 10_080, label: "Uses someone's work or pictures without permission" },
  fake: { severity: 2, minutes: 10_080, label: "Fake or stolen artwork" },
  scam: { severity: 2, minutes: 10_080, label: "Scam or misleading" },
  abuse: { severity: 2, minutes: 10_080, label: "Hate, threats or bullying" },
  ai: { severity: 3, minutes: 10_080, label: "Made with AI but does not say so" },
  spam: { severity: 3, minutes: 10_080, label: "Spam" },
  other: { severity: 3, minutes: 10_080, label: "Something else" },
} as const;
export type Reason = keyof typeof REASONS;
export const REASON_CODES = Object.keys(REASONS) as Reason[];
export const reasonLabel = (code: string): string => (code in REASONS ? REASONS[code as Reason].label : "Held by our automatic check");

/** Held comments wait a day at most, so an honest one is not lost. */
export const HELD = { severity: 2, minutes: 1440 };

export const TARGETS = ["post", "comment", "artwork", "show", "gallery"] as const;
export type Target = (typeof TARGETS)[number];

export const OUTCOMES = ["remove", "restrict", "label", "dismiss"] as const;
export type Outcome = (typeof OUTCOMES)[number];
export const LABELS = ["ai", "sensitive"] as const;

/** Only posts and works have lists they can be left out of, and a place for a label. */
export const allowed = (type: Target): readonly Outcome[] => (type === "post" || type === "artwork" ? OUTCOMES : ["remove", "dismiss"]);

const LINK = /https?:\/\/|\bwww\.|\b[a-z0-9-]+\.(com|in|net|org|io|co|shop|store|xyz|info|biz|ru|top|link|me)\b/gi;

/**
 * The automatic check of a comment before anyone sees it: links from new accounts, or many links from anyone.
 * shortcut: links only; add picture and text classifiers (§12.10) when there is a provider for them. Art nudes go to a person, never to a robot.
 */
export function suspicious(body: string, accountAgeDays: number): boolean {
  const links = body.match(LINK)?.length ?? 0;
  return links >= 3 || (links > 0 && accountAgeDays < 7);
}

/** The gallery addresses a comment mentions as @address, each once. */
export const mentions = (body: string): string[] => [...new Set([...body.matchAll(/(?:^|[\s(])@([a-z0-9][a-z0-9-]{1,78}[a-z0-9])/g)].map((m) => m[1]!))].slice(0, 10);
