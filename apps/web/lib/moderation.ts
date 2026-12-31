/** The API's reasons (moderation/rules.ts), as people choose them. */
export const REASONS: Record<string, string> = {
  fake: "Fake or stolen artwork",
  copyright: "Uses someone's work or pictures without permission",
  scam: "Scam or misleading",
  abuse: "Hate, threats or bullying",
  ai: "Made with AI but does not say so",
  spam: "Spam",
  intimate: "Intimate pictures shared without consent, or a child in a sexual way",
  illegal: "Against the law, or covered by a court or government order",
  other: "Something else",
};

export const LABELS = { ai: "Made with AI", sensitive: "Sensitive content" } as const;
export type Label = keyof typeof LABELS;

export const TARGETS = { post: "post", comment: "comment", artwork: "artwork", show: "show", gallery: "gallery" } as const;
export type Target = keyof typeof TARGETS;

export const OUTCOMES: Record<string, string> = { remove: "Taken down", restrict: "Left out of lists, search and feeds", label: "Labelled", dismiss: "Nothing wrong" };
