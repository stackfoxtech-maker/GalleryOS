/** Words people type for a category, in English and Hindi (S-PUB-13). Lower case; matched as whole words. */
const CATEGORY: Record<string, string[]> = {
  painting: ["painting", "paintings", "oil", "acrylic", "watercolour", "watercolor", "चित्र", "पेंटिंग"],
  photograph: ["photograph", "photographs", "photography", "photo", "photos", "फोटो", "फ़ोटो", "तस्वीर"],
  sculpture: ["sculpture", "sculptures", "statue", "bronze", "मूर्ति", "मूर्तिकला", "शिल्प"],
  print: ["print", "prints", "etching", "lithograph", "छापा"],
  drawing: ["drawing", "drawings", "sketch", "रेखाचित्र"],
  textile: ["textile", "textiles", "weaving", "tapestry", "वस्त्र", "कपड़ा"],
  ceramic: ["ceramic", "ceramics", "pottery", "मिट्टी"],
  digital: ["digital", "डिजिटल"],
};

/** Old, short and Hindi names of cities. */
const CITY: Record<string, string> = {
  bombay: "mumbai", मुंबई: "mumbai", calcutta: "kolkata", कोलकाता: "kolkata", madras: "chennai", चेन्नई: "chennai", bangalore: "bengaluru", बेंगलुरु: "bengaluru",
  "new delhi": "delhi", दिल्ली: "delhi", जयपुर: "jaipur", पुणे: "pune", poona: "pune", baroda: "vadodara", cochin: "kochi", हैदराबाद: "hyderabad",
};

/** The category a search names, if it is only that word: "मूर्ति" is sculpture. */
export function categoryOf(q: string): string | null {
  const word = q.trim().toLowerCase();
  return Object.keys(CATEGORY).find((c) => CATEGORY[c]!.includes(word)) ?? null;
}

export const cityOf = (q: string): string => CITY[q.trim().toLowerCase()] ?? q.trim();

/** S-PUB-13: nothing is suggested for these. shortcut: a few words here; an editable list when an editor needs more. "Nude" is a subject of art. */
const BLOCKED = ["porn", "porno", "pornography", "xxx", "sex", "escort", "rape", "पोर्न", "सेक्स"];
export const blocked = (q: string): boolean => q.toLowerCase().split(/\s+/).some((w) => BLOCKED.includes(w));
