import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { percent, STATE_LABELS, term } from "../../consignments/agreement";
import { addArtistEntry, joinArtist, removeArtistEntry, saveArtist } from "../../inventory/actions";
import { Images } from "../../inventory/[id]/images";
import { day, money } from "../../invoices/invoice";
import { STATUS } from "../../payouts/payout";
import { when } from "../../inbox/enquiry";
import { ENTRY_LABELS } from "../../../../../lib/artists";
import { life, REPRESENTATION, type Artist } from "../artist";
import { STATUS_LABELS } from "../../inventory/artwork-fields";
import { RecordFiles } from "../../files/record-files";
import { ArtistFields } from "../artist-fields";

export const metadata: Metadata = { title: "Artist · Gallery OS" };

/**
 * S-ART-02 artist record.
 * shortcut: sections on one page, not tabs; follow-ups are on the contact.
 */
export default async function ArtistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { gallery } = await getContext();
  if (!gallery?.permissions.includes("inventory.work.read")) redirect("/app");
  let artist: Artist;
  try {
    artist = await api(`/v1/artists/${encodeURIComponent(id)}`, { tenant: gallery.id });
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }

  const edit = gallery.permissions.includes("inventory.work.write");
  const { contact, agreements, money: owed } = artist;
  const facts = [REPRESENTATION[artist.representation], life(artist), artist.city, artist.artist_share_bps != null && `Usual share ${percent(artist.artist_share_bps)}`].filter(Boolean);

  return (
    <>
      <p className="hint">
        <Link href="/app/artists">Artists</Link>
      </p>
      <h1>{artist.name}</h1>
      <p className="hint">{facts.join(" · ")}</p>
      {(artist.website || artist.instagram) && (
        <p className="row-actions">
          {artist.website && (
            <a href={artist.website} rel="noreferrer">
              Website
            </a>
          )}
          {artist.instagram && (
            <a href={`https://www.instagram.com/${artist.instagram}/`} rel="noreferrer">
              Instagram
            </a>
          )}
        </p>
      )}
      {(artist.art_treasure || artist.listed_treasure) && (
        <p className="banner banner-warn">Art treasure: works by this artist cannot be sold for export.{artist.listed_treasure && " The artist is on the national list."}</p>
      )}
      {artist.notes && (
        <section className="stack" aria-labelledby="team-notes">
          <h2 id="team-notes">Notes for your team</h2>
          <p className="lines measure">{artist.notes}</p>
        </section>
      )}
      <section className="stack" aria-labelledby="works">
        <h2 id="works">Works</h2>
        {artist.works.length ? (
          <ul>
            {artist.works.map((w) => (
              <li key={w.id}>
                <Link href={`/app/inventory/${w.id}`}>{w.title}</Link>
                <span className="hint">
                  {w.year_made && `, ${w.year_made}`} · {w.inventory_no} · {STATUS_LABELS[w.status]}
                  {w.published_at && " · Public"}
                </span>
                {w.no_agreement && <span className="error"> Consigned without a signed agreement</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p className="hint">No works yet.</p>
        )}
        <p className="row-actions">
          {edit && <Link href="/app/inventory/new">Add a work</Link>}
        </p>
      </section>
      {agreements && (
        <section className="stack" aria-labelledby="agreements">
          <h2 id="agreements">Agreements</h2>
          {agreements.length ? (
            <ul>
              {agreements.map((c) => (
                <li key={c.id}>
                  <Link href={`/app/consignments/${c.id}`}>{c.reference}</Link>
                  <span className="hint">
                    {" "}
                    · {STATE_LABELS[c.state]}
                    {c.starts_on && ` · ${term({ starts_on: c.starts_on, ends_on: c.ends_on })}`} · Artist gets {percent(c.artist_share_bps)}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">No agreements yet.</p>
          )}
          {gallery.permissions.includes("consignment.agreement.write") && (
            <p>
              <Link href={`/app/consignments/new?artist=${artist.id}`}>New consignment agreement</Link>
            </p>
          )}
        </section>
      )}
      {owed && (
        <section className="stack" aria-labelledby="statements">
          <h2 id="statements">Statements and payments</h2>
          <dl className="figures">
            {[
              [owed.due_minor < 0 ? "The artist owes" : "To pay now", Math.abs(owed.due_minor)],
              ["Not yet due", owed.later_minor],
              ["Held", owed.held_minor],
            ].map(([label, value]) => (
              <div key={label} className="card">
                <dt>{label}</dt>
                <dd>{money(Number(value))}</dd>
              </div>
            ))}
          </dl>
          {owed.statements.length > 0 && (
            <ul>
              {owed.statements.map((p) => (
                <li key={p.id}>
                  <Link href={`/app/payouts/${p.id}`}>{p.number}</Link>
                  <span className="hint">
                    {" "}
                    · {money(p.net_minor)} · {STATUS[p.status]}
                    {p.paid_on && ` ${day(p.paid_on)}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p>
            <Link href={`/app/payouts/to/${artist.id}`}>Sales, bank details and new statement</Link>
          </p>
        </section>
      )}
      {artist.shows.length > 0 && (
        <section className="stack" aria-labelledby="shows">
          <h2 id="shows">Shows here</h2>
          <ul>
            {artist.shows.map((s) => (
              <li key={s.id}>
                <Link href={`/app/shows/${s.id}`}>{s.title}</Link>
                <span className="hint">
                  {" "}
                  · {day(s.starts_on)} to {day(s.ends_on)}
                  {s.cancelled && " · Cancelled"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {gallery.permissions.includes("crm.contact.read") && (
        <section className="stack" aria-labelledby="contact">
          <h2 id="contact">{artist.estate ? "Contact: the estate" : "Contact"}</h2>
          {contact ? (
            <>
              <p>
                <Link href={`/app/contacts/${contact.id}`}>{contact.full_name}</Link>
                <span className="hint">{[contact.email, contact.phone].filter(Boolean).map((v) => ` · ${v}`)}</span>
              </p>
              <p className="hint">{contact.last_visit ? `Last studio visit written down ${when(contact.last_visit)}.` : "No studio visits yet."} Write visits, calls and notes on the contact.</p>
            </>
          ) : (
            <p className="hint">{artist.estate ? "The estate’s contact is not open to you." : "Nobody chosen yet."}</p>
          )}
          {edit && (
            <p>
              <Link href={`/app/artists/${artist.id}/contact`}>{contact ? "Change the contact" : "Choose a contact"}</Link>
            </p>
          )}
        </section>
      )}
      <section className="stack" aria-labelledby="cv">
        <h2 id="cv">CV and press</h2>
        <p className="hint">Shown on the artist’s public page.</p>
        <p>
          <Link href={`/app/artists/${artist.id}/links`}>Videos and links</Link>: films, interviews, posts and articles, for the same page
        </p>
        {Object.entries(ENTRY_LABELS).map(([kind, label]) => {
          const entries = artist.entries.filter((e) => e.kind === kind);
          return (
            entries.length > 0 && (
              <div key={kind}>
                <h3>{label}</h3>
                <ul className="plain-list">
                  {entries.map((e) => (
                    <li key={e.id}>
                      {e.year && `${e.year} · `}
                      {e.url ? (
                        <a href={e.url} rel="noreferrer">
                          {e.title}
                        </a>
                      ) : (
                        e.title
                      )}
                      {e.place && `, ${e.place}`}
                      {edit && (
                        <ActionForm action={removeArtistEntry.bind(null, artist.id, e.id)}>
                          <button type="submit" className="button-quiet" aria-label={`Remove ${e.title}`}>
                            Remove
                          </button>
                        </ActionForm>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )
          );
        })}
        {edit && (
          <div className="card">
            <h3>Add to the CV</h3>
            <ActionForm action={addArtistEntry.bind(null, artist.id)}>
              <div className="field">
                <label htmlFor="entry-kind">Part</label>
                <select id="entry-kind" name="kind">
                  {Object.entries(ENTRY_LABELS).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="entry-title">Title</label>
                <input id="entry-title" name="title" maxLength={300} required />
              </div>
              <div className="field">
                <label htmlFor="entry-place">Where, or which paper (optional)</label>
                <input id="entry-place" name="place" maxLength={200} />
              </div>
              <div className="field">
                <label htmlFor="entry-year">Year (optional)</label>
                <input id="entry-year" name="year" inputMode="numeric" maxLength={4} />
              </div>
              <div className="field">
                <label htmlFor="entry-url">Web address (optional)</label>
                <input id="entry-url" name="url" maxLength={500} />
              </div>
              <button type="submit">Add</button>
            </ActionForm>
          </div>
        )}
      </section>
      <Images kind="artists" id={artist.id} images={artist.images} edit={edit} />
      <section className="stack" aria-labelledby="public">
        <h2 id="public">Public page</h2>
        {artist.page.slug ? (
          <p>
            <Link href={`/artist/${artist.page.slug}`}>See the page</Link> · <Link href={`/app/share?type=artist&id=${artist.id}`}>Links to share</Link>
            {artist.page.others.length > 0 && <span className="hint"> · Also shown by {artist.page.others.join(", ")}</span>}
          </p>
        ) : (
          <p className="hint">Appears once your gallery profile and a work by this artist are public.</p>
        )}
        {edit && (
          <>
            {artist.page.others.length > 0 && (
              <ActionForm action={joinArtist.bind(null, artist.id)}>
                <button type="submit" className="button-quiet">
                  Not the same person: give them a page of their own
                </button>
              </ActionForm>
            )}
            {artist.matches.length > 0 && (
              <>
                <p>Other galleries list an artist with a similar name. Join only if you are sure it is the same person. Your works and prices stay yours.</p>
                <ul className="plain-list">
                  {artist.matches.map((m) => (
                    <li key={m.identity_id}>
                      <Link href={`/artist/${m.slug}`}>{m.name}</Link>
                      <span className="hint">
                        {m.birth_year && ` (b. ${m.birth_year})`} · {m.galleries}
                      </span>
                      <ActionForm action={joinArtist.bind(null, artist.id)}>
                        <input type="hidden" name="identity_id" value={m.identity_id} />
                        <button type="submit" className="button-quiet" aria-label={`Same person as ${m.name} at ${m.galleries}`}>
                          Same person
                        </button>
                      </ActionForm>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>
      {edit && (
        <section className="card stack" aria-labelledby="profile">
          <h2 id="profile">Profile</h2>
          <ActionForm action={saveArtist.bind(null, artist.id)}>
            <ArtistFields artist={artist} share={gallery.permissions.includes("consignment.agreement.write") && artist.artist_share_bps !== undefined} />
            <button type="submit">Save</button>
          </ActionForm>
        </section>
      )}
      {edit && (
        <p>
          In the list twice? <Link href={`/app/artists/${artist.id}/merge`}>Merge with another entry</Link>
        </p>
      )}
      {edit && <RecordFiles tenant={gallery.id} record="artist" id={artist.id} edit={true} />}
    </>
  );
}
