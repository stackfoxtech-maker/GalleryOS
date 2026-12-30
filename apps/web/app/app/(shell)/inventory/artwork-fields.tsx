/** The fields of S-INV-03, shared by add and edit. Sizes are typed in cm and prices in the gallery's currency. */

export interface Artwork {
  id: string;
  artist_id: string;
  artist: string;
  inventory_no: string;
  slug: string;
  title: string;
  year_made: number | null;
  medium: string | null;
  about: string | null;
  category: string;
  height_mm: number | null;
  width_mm: number | null;
  depth_mm: number | null;
  edition_size: number;
  status: string;
  ownership: string;
  retail_price_minor?: number | null;
  cost_price_minor?: number | null;
  currency: string;
  price_visibility: string;
  ai_declaration: string;
  is_resale: boolean;
  export_restriction: string;
  published_at: string | null;
  version: number;
}

export const STATUS_LABELS: Record<string, string> = {
  draft: "Draft, availability not set",
  available: "Available",
  on_hold: "On hold",
  reserved: "Reserved",
  sold: "Sold",
  not_for_sale: "Not for sale",
  on_loan: "On loan",
  returned: "Returned",
  archived: "Archived",
};
const CATEGORIES = ["painting", "drawing", "sculpture", "print", "photograph", "textile", "ceramic", "digital", "other"];
const EDITABLE_STATUSES = ["draft", "available", "reserved", "sold", "not_for_sale", "on_loan"];
const cm = (mm: number | null | undefined) => (mm == null ? "" : String(mm / 10));
const major = (minor: number | null | undefined) => (minor == null ? "" : String(minor / 100));
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1).replace(/_/g, " ");

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && (
        <p id={`${id}-hint`} className="hint">
          {hint}
        </p>
      )}
    </div>
  );
}

export function ArtworkFields({
  work,
  artists,
  currency,
  canPrice,
  canCost,
}: {
  work?: Artwork;
  artists: { id: string; name: string }[];
  currency: string;
  canPrice: boolean;
  canCost: boolean;
}) {
  return (
    <>
      <fieldset className="field">
        <legend>Identity</legend>
        <Field id="artist_id" label="Artist">
          <select id="artist_id" name="artist_id" defaultValue={work?.artist_id ?? ""} required>
            <option value="" disabled>
              Choose an artist
            </option>
            {artists.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="title" label="Title">
          <input id="title" name="title" defaultValue={work?.title} maxLength={300} required />
        </Field>
        <div className="grid-3">
          <Field id="year_made" label="Year">
            <input id="year_made" name="year_made" inputMode="numeric" defaultValue={work?.year_made ?? ""} maxLength={4} />
          </Field>
          <Field id="inventory_no" label="Inventory number" hint={work ? undefined : "Leave empty for the next number."}>
            <input id="inventory_no" name="inventory_no" defaultValue={work?.inventory_no} maxLength={40} aria-describedby={work ? undefined : "inventory_no-hint"} />
          </Field>
          <Field id="category" label="Category">
            <select id="category" name="category" defaultValue={work?.category ?? "painting"}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {cap(c)}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>Physical</legend>
        <Field id="medium" label="Medium">
          <input id="medium" name="medium" defaultValue={work?.medium ?? ""} maxLength={300} placeholder="Oil on canvas" />
        </Field>
        <div className="grid-3">
          <Field id="height_cm" label="Height (cm)">
            <input id="height_cm" name="height_cm" inputMode="decimal" defaultValue={cm(work?.height_mm)} />
          </Field>
          <Field id="width_cm" label="Width (cm)">
            <input id="width_cm" name="width_cm" inputMode="decimal" defaultValue={cm(work?.width_mm)} />
          </Field>
          <Field id="depth_cm" label="Depth (cm)">
            <input id="depth_cm" name="depth_cm" inputMode="decimal" defaultValue={cm(work?.depth_mm)} />
          </Field>
        </div>
        <Field id="edition_size" label="Edition size" hint="1 for a unique work.">
          <input id="edition_size" name="edition_size" inputMode="numeric" defaultValue={work?.edition_size ?? 1} aria-describedby="edition_size-hint" />
        </Field>
      </fieldset>

      <fieldset className="field">
        <legend>Availability and price</legend>
        <div className="grid-3">
          <Field id="status" label="Availability">
            <select id="status" name="status" defaultValue={work?.status ?? "available"}>
              {[...new Set([...(work ? [work.status] : []), ...EDITABLE_STATUSES])].map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field id="ownership" label="Ownership">
            <select id="ownership" name="ownership" defaultValue={work?.ownership ?? "owned"}>
              <option value="owned">Owned by the gallery</option>
              <option value="consigned">Consigned</option>
              <option value="loan_in">On loan to the gallery</option>
            </select>
          </Field>
          <Field id="price_visibility" label="Price on the public page">
            <select id="price_visibility" name="price_visibility" defaultValue={work?.price_visibility ?? "on_request"}>
              <option value="public">Show the price</option>
              <option value="on_request">Price on request</option>
              <option value="hidden">Hidden</option>
            </select>
          </Field>
        </div>
        {canPrice && (
          <div className="grid-3">
            <Field id="price" label={`Price (${currency})`}>
              <input id="price" name="price" inputMode="decimal" defaultValue={major(work?.retail_price_minor)} />
            </Field>
            {canCost && (
              <Field id="cost" label={`Cost (${currency})`} hint="Never shown outside the gallery.">
                <input id="cost" name="cost" inputMode="decimal" defaultValue={major(work?.cost_price_minor)} aria-describedby="cost-hint" />
              </Field>
            )}
          </div>
        )}
      </fieldset>

      <fieldset className="field">
        <legend>For invoices</legend>
        <div className="grid-3">
          <Field id="is_resale" label="Is this a resale?" hint="Sold before by someone other than the artist.">
            <select id="is_resale" name="is_resale" defaultValue={String(work?.is_resale ?? false)} aria-describedby="is_resale-hint">
              <option value="false">No, a first sale</option>
              <option value="true">Yes, a resale</option>
            </select>
          </Field>
          <Field id="export_restriction" label="Export" hint="Antiquities and art treasures cannot be invoiced as exports.">
            <select id="export_restriction" name="export_restriction" defaultValue={work?.export_restriction ?? "none"} aria-describedby="export_restriction-hint">
              <option value="none">May be exported</option>
              <option value="antiquity">Antiquity</option>
              <option value="art_treasure">Notified art treasure</option>
            </select>
          </Field>
        </div>
      </fieldset>

      <Field id="about" label="About the work" hint="Shown on the public page.">
        <textarea id="about" name="about" rows={5} maxLength={10000} defaultValue={work?.about ?? ""} aria-describedby="about-hint" />
      </Field>
      <Field id="ai_declaration" label="Use of AI in making the work">
        <select id="ai_declaration" name="ai_declaration" defaultValue={work?.ai_declaration ?? "none"}>
          <option value="none">None</option>
          <option value="assisted">AI assisted</option>
          <option value="generated">AI generated</option>
        </select>
      </Field>
    </>
  );
}
