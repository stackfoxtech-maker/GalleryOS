import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Place } from "../../../(public)/g/[slug]/gallery";
import { apiIfAllowed, getContext } from "../../../../lib/console";
import { ActionForm } from "../../action-form";
import { moveProfile, removePicture, saveProfile } from "./actions";
import { PictureUpload } from "./picture-upload";
import { PlaceFields } from "./place-fields";

export const metadata: Metadata = { title: "Public profile · Gallery OS" };

interface Profile {
  slug: string;
  name: string;
  city: string | null;
  state: "draft" | "pending_review" | "published" | "suspended";
  verification_level: number;
  about: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  whatsapp: string | null;
  instagram: string | null;
  also_known: string | null;
  specialisms: string[];
  by_appointment: boolean;
  places: (Place & { id: string })[];
  highlights: string[];
  cover: string | null;
  cover_alt: string | null;
  logo: string | null;
  pending: { name?: string; city?: string | null; places?: Record<string, unknown> } | null;
  review_note: string | null;
  version: number;
  works: { id: string; title: string }[];
  quality: { profile: number; works: number; freshness: number; responsiveness: number; trust: number; published_works: number; complete_works: number };
  missing: string[];
}

const STATE: Record<Profile["state"], string> = {
  draft: "Draft. Only your team can see it.",
  pending_review: "Waiting for review by Gallery OS. You can still edit it.",
  published: "Public.",
  suspended: "Suspended by Gallery OS. Visitors cannot see it.",
};

/** §11.3: the score as a list of what to do next. */
function checklist(p: Profile): [string, number, number, string][] {
  const q = p.quality;
  return [
    ["Complete profile", q.profile, 20, "Cover image, a text of at least 150 characters, opening hours, an address and a contact."],
    ["Complete works", q.works, 25, `${q.complete_works} of ${q.published_works} public works show a price, size, medium and at least two images.`],
    ["Something new", q.freshness, 20, "Publish a work every 30 days."],
    ["Quick replies", q.responsiveness, 20, "Answer enquiries within 4 hours and mark them as replied."],
    ["Trust", q.trust, 15, p.verification_level >= 2 ? "Verified gallery." : "Gallery OS checks your business documents to give the verified badge."],
  ];
}

/** S-MKT-04 public profile editor. */
export default async function ProfilePage() {
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("presence.profile.write")) redirect("/app");
  const p = await apiIfAllowed<Profile>("/v1/gallery-profile", { tenant: gallery.id });
  if (!p) {
    return (
      <>
        <h1>Public profile</h1>
        <p>This gallery has not started its public profile.</p>
      </>
    );
  }
  const checks = checklist(p);
  const waiting = p.pending && [(p.pending.name !== undefined || p.pending.city !== undefined) && "name or city", p.pending.places && "address"].filter(Boolean).join(" and ");

  return (
    <>
      <div className="page-head">
        <h1>Public profile</h1>
        <p className="row-actions">
          <Link href="/app/profile/preview">Preview</Link>
          {p.state === "published" && <Link href={`/g/${p.slug}`}>See the public page</Link>}
          <Link href="/app/share">Links and QR codes to share</Link>
        </p>
      </div>
      <section className="card stack" aria-labelledby="state">
        <h2 id="state">Status</h2>
        <p>{STATE[p.state]}</p>
        {waiting && <p className="banner banner-warn">Your new {waiting} is waiting for review. Visitors see the old one until then.</p>}
        {p.review_note && p.state !== "suspended" && <p className="banner banner-warn">Gallery OS asked for a change: {p.review_note}</p>}
        {p.state === "draft" && p.missing.length > 0 && <p>Before you can send it for review, add {p.missing.join(", ")}.</p>}
        {p.state === "draft" && p.missing.length === 0 && (
          <ActionForm action={moveProfile.bind(null, "submit")}>
            <button type="submit">Send for review</button>
          </ActionForm>
        )}
        {(p.state === "pending_review" || p.state === "published") && (
          <ActionForm action={moveProfile.bind(null, "withdraw")}>
            <button type="submit" className="button-quiet">
              {p.state === "published" ? "Take it off the public site" : "Take it back"}
            </button>
          </ActionForm>
        )}
      </section>

      <section className="card stack" aria-labelledby="quality">
        <h2 id="quality">Listing quality: {checks.reduce((sum, [, got]) => sum + got, 0)} of 100</h2>
        <ul className="checklist">
          {checks.map(([label, got, of, hint]) => (
            <li key={label} className={got === of ? "done" : undefined}>
              <span className="status">
                {got} of {of}
              </span>
              <span>
                <strong>{label}</strong>
                <br />
                <span className="hint">{hint}</span>
              </span>
            </li>
          ))}
        </ul>
        {gallery.permissions.includes("settings.org.write") && <Link href="/app/profile/verification">Get verified</Link>}
      </section>

      <section className="card stack" aria-labelledby="pictures">
        <h2 id="pictures">Pictures</h2>
        <div className="media-grid">
          {(["cover", "logo"] as const).map((kind) => (
            <div key={kind}>
              {p[kind] && <img src={p[kind]} alt={kind === "cover" ? "Current cover" : "Current logo"} className="media-thumb" />}
              <PictureUpload kind={kind} />
              {p[kind] && (
                <ActionForm action={removePicture.bind(null, kind)}>
                  <button type="submit" className="button-quiet">
                    Remove the {kind}
                  </button>
                </ActionForm>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="card stack" aria-labelledby="details">
        <h2 id="details">Details</h2>
        <ActionForm action={saveProfile}>
          <input type="hidden" name="version" value={p.version} />
          <input type="hidden" name="places" value={p.places.length + (p.places.length < 10 ? 1 : 0)} />
          {p.state === "published" && <p className="hint">A new name, city or address goes to Gallery OS for review first. Everything else is live when you save.</p>}
          <div className="grid-3">
            <div className="field">
              <label htmlFor="name">Gallery name</label>
              <input id="name" name="name" defaultValue={p.name} minLength={2} maxLength={100} required />
            </div>
            <div className="field">
              <label htmlFor="city">City</label>
              <input id="city" name="city" defaultValue={p.city ?? ""} maxLength={80} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="about">About the gallery</label>
            <textarea id="about" name="about" rows={6} maxLength={5000} defaultValue={p.about ?? ""} />
          </div>
          <div className="field">
            <label htmlFor="also_known">Other names and spellings</label>
            <input id="also_known" name="also_known" defaultValue={p.also_known ?? ""} maxLength={300} aria-describedby="also-hint" />
            <p id="also-hint" className="hint">
              An older or shorter name people search for. Separate with commas.
            </p>
          </div>
          <div className="field">
            <label htmlFor="specialisms">What you show</label>
            <input id="specialisms" name="specialisms" defaultValue={p.specialisms.join(", ")} aria-describedby="specialisms-hint" placeholder="contemporary, miniature, textile" />
            <p id="specialisms-hint" className="hint">
              Separate with commas.
            </p>
          </div>
          <div className="grid-3">
            <div className="field">
              <label htmlFor="phone">Phone</label>
              <input id="phone" name="phone" type="tel" defaultValue={p.phone ?? ""} maxLength={30} />
            </div>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input id="email" name="email" type="email" defaultValue={p.email ?? ""} maxLength={254} />
            </div>
            <div className="field">
              <label htmlFor="whatsapp">WhatsApp number</label>
              <input id="whatsapp" name="whatsapp" type="tel" defaultValue={p.whatsapp ?? ""} maxLength={30} placeholder="+91 98765 43210" />
            </div>
            <div className="field">
              <label htmlFor="website">Website</label>
              <input id="website" name="website" defaultValue={p.website ?? ""} maxLength={200} inputMode="url" />
            </div>
            <div className="field">
              <label htmlFor="instagram">Instagram</label>
              <input id="instagram" name="instagram" defaultValue={p.instagram ?? ""} maxLength={100} />
            </div>
            <div className="field">
              <label htmlFor="cover_alt">Cover image, described for screen readers</label>
              <input id="cover_alt" name="cover_alt" defaultValue={p.cover_alt ?? ""} maxLength={500} />
            </div>
          </div>
          <div className="choices field">
            <label>
              <input type="checkbox" name="by_appointment" value="yes" defaultChecked={p.by_appointment} /> Visits by appointment only
            </label>
          </div>
          {p.works.length > 0 && (
            <fieldset className="field">
              <legend>Highlights, up to 6</legend>
              <div className="choices">
                {p.works.map((w) => (
                  <label key={w.id}>
                    <input type="checkbox" name="highlights" value={w.id} defaultChecked={p.highlights.includes(w.id)} /> {w.title}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <h3>Places to visit</h3>
          {p.places.map((place, n) => (
            <details key={place.id} className="card" open={p.places.length === 1}>
              <summary>{place.name ?? place.address ?? "Place"}</summary>
              <PlaceFields n={n} place={place} />
            </details>
          ))}
          {p.places.length < 10 && (
            <details className="card">
              <summary>Add a place</summary>
              <PlaceFields n={p.places.length} />
            </details>
          )}
          <p>
            <button type="submit">Save</button>
          </p>
        </ActionForm>
      </section>
    </>
  );
}
