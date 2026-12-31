export const OUTCOMES: Record<string, string> = {
  acted: "We acted on it",
  no_breach: "We found nothing against the rules",
  elsewhere: "Someone else has to deal with this",
  duplicate: "We already have this under another ticket",
  withdrawn: "Withdrawn",
};

/** S-ADM-05 "templates": a start for the answer, by outcome. */
export const TEMPLATES: Record<string, string> = {
  acted: "Thank you for writing to us. We looked at [the page] and [took it down] on [date], because [rule]. The owner of the page can appeal within 30 days. If that changes anything, we will tell you.",
  no_breach: "Thank you for writing to us. We looked at [the page] and found nothing that is against our rules or the law, because [reason]. It stays as it is.",
  elsewhere: "Thank you for writing to us. This is between you and [the gallery]. We sent your complaint to them on [date] and asked them to answer you by [date]. You can reach them at [contact].",
  duplicate: "Thank you for writing to us. We are already looking at this under ticket [number]. You will get our answer there.",
  withdrawn: "You told us on [date] that you no longer need an answer, so we closed this ticket.",
};
