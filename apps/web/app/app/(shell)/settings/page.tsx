import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { addLocation, saveLocation, saveSettings } from "./actions";

export const metadata: Metadata = { title: "Settings · Gallery OS" };

interface Location {
  id: string;
  name: string;
  kind: "gallery" | "storage";
  address: string | null;
  gstin: string | null;
  hours: string | null;
}

interface Settings {
  gallery: { name: string; legal_name: string | null; pan: string | null; currency: string; languages: string[] };
  locations: Location[];
  missing: string[];
}

const LANGUAGES: [string, string][] = [
  ["en", "English"],
  ["hi", "Hindi"],
  ["bn", "Bengali"],
  ["mr", "Marathi"],
  ["ta", "Tamil"],
  ["te", "Telugu"],
  ["kn", "Kannada"],
  ["ml", "Malayalam"],
  ["gu", "Gujarati"],
  ["pa", "Punjabi"],
  ["ur", "Urdu"],
  ["or", "Odia"],
];
const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "SGD"];

/** Name, address, GSTIN and hours of one location. `id` keeps labels unique when several forms share the page. */
function LocationFields({ id, location }: { id: string; location?: Location }) {
  return (
    <>
      <div className="field">
        <label htmlFor={`${id}-name`}>Name</label>
        <input id={`${id}-name`} name="name" defaultValue={location?.name} minLength={2} maxLength={100} required />
      </div>
      <div className="field">
        <label htmlFor={`${id}-address`}>Address</label>
        <textarea id={`${id}-address`} name="address" defaultValue={location?.address ?? ""} maxLength={500} rows={3} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-gstin`}>GSTIN</label>
        <input
          id={`${id}-gstin`}
          name="gstin"
          defaultValue={location?.gstin ?? ""}
          maxLength={15}
          autoCapitalize="characters"
          spellCheck={false}
          aria-describedby={`${id}-gstin-hint`}
        />
        <p id={`${id}-gstin-hint`} className="hint">
          15 characters. Each location can have its own GST registration.
        </p>
      </div>
      <div className="field">
        <label htmlFor={`${id}-hours`}>Opening hours</label>
        <input id={`${id}-hours`} name="hours" defaultValue={location?.hours ?? ""} maxLength={200} placeholder="Tue to Sun, 11:00 to 19:00" />
      </div>
    </>
  );
}

/** S-SET-01 gallery settings: identity, locations and defaults. */
export default async function SettingsPage() {
  const { gallery: current } = await getContext();
  if (!current?.permissions.includes("settings.org.write")) redirect("/app");
  const { gallery, locations, missing } = await api<Settings>("/v1/settings", { tenant: current.id });

  return (
    <>
      <h1>Settings</h1>
      {missing.length > 0 && (
        <section className="banner banner-warn" aria-labelledby="missing">
          <h2 id="missing">Still to add</h2>
          <ul>
            {missing.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      )}

      <section className="card stack" aria-labelledby="details">
        <h2 id="details">Gallery details</h2>
        <ActionForm action={saveSettings}>
          <div className="field">
            <label htmlFor="name">Gallery name</label>
            <input id="name" name="name" defaultValue={gallery.name} minLength={2} maxLength={100} required />
          </div>
          <div className="field">
            <label htmlFor="legal_name">Legal name</label>
            <input id="legal_name" name="legal_name" defaultValue={gallery.legal_name ?? ""} maxLength={200} aria-describedby="legal-hint" />
            <p id="legal-hint" className="hint">
              As on your PAN and GST registration. Invoices use it.
            </p>
          </div>
          <div className="field">
            <label htmlFor="pan">PAN</label>
            <input id="pan" name="pan" defaultValue={gallery.pan ?? ""} maxLength={10} autoCapitalize="characters" spellCheck={false} />
          </div>
          <div className="field">
            <label htmlFor="currency">Currency</label>
            <select id="currency" name="currency" defaultValue={gallery.currency}>
              {[...new Set([gallery.currency, ...CURRENCIES])].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <fieldset className="field">
            <legend>Languages your gallery works in</legend>
            <div className="choices">
              {LANGUAGES.map(([code, label]) => (
                <label key={code}>
                  <input type="checkbox" name="languages" value={code} defaultChecked={gallery.languages.includes(code)} /> {label}
                </label>
              ))}
            </div>
          </fieldset>
          <button type="submit">Save details</button>
        </ActionForm>
      </section>

      <section className="stack" aria-labelledby="locations">
        <h2 id="locations">Locations</h2>
        {locations.map((l) => (
          <details key={l.id} className="card">
            <summary>
              <strong>{l.name}</strong> <span className="hint">{l.kind === "gallery" ? "Gallery" : "Storage"}</span>
              {l.gstin && <span className="hint"> · GSTIN {l.gstin}</span>}
            </summary>
            <ActionForm action={saveLocation.bind(null, l.id)}>
              <LocationFields id={l.id} location={l} />
              <button type="submit">Save location</button>
            </ActionForm>
          </details>
        ))}
        <details className="card">
          <summary>
            <strong>Add a location</strong>
          </summary>
          <ActionForm action={addLocation}>
            <div className="field">
              <label htmlFor="new-kind">Kind</label>
              <select id="new-kind" name="kind" defaultValue="gallery">
                <option value="gallery">Gallery space</option>
                <option value="storage">Storage</option>
              </select>
            </div>
            <LocationFields id="new" />
            <button type="submit">Add location</button>
          </ActionForm>
        </details>
      </section>
    </>
  );
}
