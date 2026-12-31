export interface Contact {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  types: string[];
  tags: string[];
  interests: string[];
  budget_band: string | null;
  advisor_id: string | null;
  /** A calendar day. */
  follow_up_on: string | null;
  follow_up_note: string | null;
}

/** As the list shows them. */
export interface Listed extends Contact {
  advisor: string | null;
  last_touch: string;
  /** What they last said yes to. */
  news: ("email_marketing" | "whatsapp_marketing")[];
}

export interface Advisor {
  id: string;
  name: string;
}

export const TYPES: Record<string, string> = {
  collector: "Collector",
  designer: "Designer",
  institution: "Institution",
  press: "Press",
  vendor: "Vendor",
};
const CHANNELS = { email_marketing: "Email", whatsapp_marketing: "WhatsApp" };
/** "Email, WhatsApp", or null for someone who may not get news. */
export const newsOf = (c: Pick<Listed, "news">) => c.news.map((n) => CHANNELS[n]).join(", ") || null;
export const BUDGETS = ["Under ₹1 lakh", "₹1 to 5 lakh", "₹5 to 25 lakh", "₹25 lakh to 1 crore", "Over ₹1 crore"];

/** The fields of S-CRM-01, shared by add and edit. `advisorId` preselects the advisor of a new contact. */
export function ContactFields({ contact, advisors, advisorId }: { contact?: Contact & { advisor?: string }; advisors: Advisor[]; advisorId?: string }) {
  const advisor = contact ? contact.advisor_id : advisorId;
  const budgets = contact?.budget_band && !BUDGETS.includes(contact.budget_band) ? [contact.budget_band, ...BUDGETS] : BUDGETS;
  return (
    <>
      <div className="grid-3">
        <div className="field">
          <label htmlFor="full_name">Name</label>
          <input id="full_name" name="full_name" defaultValue={contact?.full_name} maxLength={200} required />
        </div>
        <div className="field">
          <label htmlFor="email">Email</label>
          <input id="email" name="email" type="email" defaultValue={contact?.email ?? ""} maxLength={254} />
        </div>
        <div className="field">
          <label htmlFor="phone">Phone</label>
          <input id="phone" name="phone" type="tel" defaultValue={contact?.phone ?? ""} maxLength={30} />
        </div>
      </div>
      <fieldset className="field">
        <legend>Type</legend>
        <div className="choices">
          {Object.entries(TYPES).map(([value, label]) => (
            <label key={value}>
              <input type="checkbox" name="types" value={value} defaultChecked={(contact?.types ?? ["collector"]).includes(value)} /> {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid-3">
        <div className="field">
          <label htmlFor="tags">Tags</label>
          <input id="tags" name="tags" defaultValue={contact?.tags.join(", ")} placeholder="vip, pune" aria-describedby="commas" />
        </div>
        <div className="field">
          <label htmlFor="interests">Interests</label>
          <input id="interests" name="interests" defaultValue={contact?.interests.join(", ")} placeholder="abstract, prints" aria-describedby="commas" />
        </div>
      </div>
      <p id="commas" className="hint">
        Separate tags and interests with commas.
      </p>
      <div className="grid-3">
        <div className="field">
          <label htmlFor="budget_band">Budget</label>
          <select id="budget_band" name="budget_band" defaultValue={contact?.budget_band ?? ""}>
            <option value="">Not known</option>
            {budgets.map((b) => (
              <option key={b}>{b}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="advisor_id">Advisor</label>
          <select id="advisor_id" name="advisor_id" defaultValue={advisor ?? ""}>
            <option value="">Nobody, shared by everyone</option>
            {advisor && !advisors.some((a) => a.id === advisor) && <option value={advisor}>Someone who has left</option>}
            {advisors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>
    </>
  );
}
