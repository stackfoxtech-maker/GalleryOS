import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { adminApi } from "../../../../lib/admin";
import { CATEGORIES } from "../../../(public)/browse";
import { ActionForm } from "../../../app/action-form";
import { change, saveDraft } from "../actions";
import type { State } from "../page";

export const metadata: Metadata = { title: "Home page draft · Admin" };

interface Ref {
  link: string;
  name: string;
  gone: boolean;
}
interface Slide extends Ref {
  headline: string | null;
  city: string | null;
  from: string | null;
  until: string | null;
}
interface Version {
  id: string;
  state: State;
  note: string | null;
  revision: number;
  layout: { modules: { id: string; hidden: boolean }[]; categories: string[]; hero: Slide[]; pins: Ref[]; excluded: Ref[] };
  module_names: Record<string, string>;
  cities: string[];
}

const EMPTY = 3; // empty slides to fill in; saving gives more
/** An instant as the India clock of a datetime-local field. */
const local = (iso: string | null) => (iso ? new Date(Date.parse(iso) + 5.5 * 3_600_000).toISOString().slice(0, 16) : "");

/** S-ADM-06 the module editor. shortcut: things are named by pasted links and ordered by numbers; add search and dragging when editors ask. */
export default async function DraftPage({ params }: { params: Promise<{ id: string }> }) {
  const v = await adminApi<Version>(`/home/${encodeURIComponent((await params).id)}`);
  if (v.state !== "draft") redirect("/admin/curation");
  const { layout } = v;
  const modules = [...layout.modules, ...Object.keys(v.module_names).filter((id) => !layout.modules.some((m) => m.id === id)).map((id) => ({ id, hidden: false }))].filter((m) => m.id in v.module_names);
  const slides: (Slide | null)[] = [...layout.hero, ...Array<null>(EMPTY).fill(null)];
  const gone = [...layout.hero, ...layout.pins, ...layout.excluded].filter((r) => r.gone);
  const names = (refs: Ref[]) => refs.length > 0 && <p className="hint">{refs.map((r) => r.name).join(" · ")}</p>;
  const links = (refs: Ref[]) => refs.map((r) => r.link).join("\n");

  return (
    <>
      <p className="hint">
        <Link href="/admin/curation">Home page</Link>
      </p>
      <h1>Draft of the home page</h1>
      {gone.length > 0 && (
        <p className="banner banner-warn" role="status">
          Not public now, so visitors will not see it: {[...new Set(gone.map((r) => r.name))].join(", ")}
        </p>
      )}
      {/* A new key after each save, so the fields show what was stored. */}
      <ActionForm key={v.revision} action={saveDraft.bind(null, v.id, modules.map((m) => m.id), slides.length)}>
        <input type="hidden" name="revision" value={v.revision} />
        <section className="card" aria-labelledby="modules">
          <h2 id="modules">Modules</h2>
          <p className="hint">The smallest number comes first. A module with too little to show is left out by itself.</p>
          <ul className="plain-list">
            {modules.map((m, i) => (
              <li key={m.id} className="row-actions">
                <input name={`${m.id}_place`} type="number" min={1} max={99} defaultValue={i + 1} aria-label={`Place of ${v.module_names[m.id]}`} className="short" />
                <label className="check">
                  <input type="checkbox" name={`${m.id}_shown`} value="yes" defaultChecked={!m.hidden} /> {v.module_names[m.id]}
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section className="card" aria-labelledby="hero">
          <h2 id="hero">Hero</h2>
          <p className="hint">Shows and galleries. Visitors see the first five that are due. Times are India time; without them a slide stays until its show ends or you take it out.</p>
          {slides.map((s, i) => (
            <fieldset key={i} className="plain invoice-line">
              <legend>{s ? s.name : "New slide"}</legend>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor={`s${i}_link`}>Link to the show or gallery</label>
                  <input id={`s${i}_link`} name={`s${i}_link`} defaultValue={s?.link} maxLength={500} placeholder="/show/…" />
                </div>
                <div className="field">
                  <label htmlFor={`s${i}_headline`}>Line above the title (optional)</label>
                  <input id={`s${i}_headline`} name={`s${i}_headline`} defaultValue={s?.headline ?? ""} maxLength={120} />
                </div>
                <div className="field">
                  <label htmlFor={`s${i}_place`}>Place</label>
                  <input id={`s${i}_place`} name={`s${i}_place`} type="number" min={1} max={99} defaultValue={i + 1} />
                </div>
              </div>
              <div className="grid-3">
                <div className="field">
                  <label htmlFor={`s${i}_from`}>From (optional)</label>
                  <input id={`s${i}_from`} name={`s${i}_from`} type="datetime-local" defaultValue={local(s?.from ?? null)} />
                </div>
                <div className="field">
                  <label htmlFor={`s${i}_until`}>Until (optional)</label>
                  <input id={`s${i}_until`} name={`s${i}_until`} type="datetime-local" defaultValue={local(s?.until ?? null)} />
                </div>
                <div className="field">
                  <label htmlFor={`s${i}_city`}>Only for visitors in</label>
                  <select id={`s${i}_city`} name={`s${i}_city`} defaultValue={s?.city ?? ""}>
                    <option value="">All of India</option>
                    {[...new Set([...v.cities, ...(s?.city ? [s.city] : [])])].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
            </fieldset>
          ))}
          <p className="hint">Empty the link to take a slide out.</p>
        </section>

        <section className="card" aria-labelledby="lists">
          <h2 id="lists">Pins and exclusions</h2>
          <div className="field">
            <label htmlFor="pins">First in their rail: links to shows and verified galleries, one on each line</label>
            <textarea id="pins" name="pins" rows={4} defaultValue={links(layout.pins)} />
            {names(layout.pins)}
          </div>
          <div className="field">
            <label htmlFor="excluded">Never in a rail: links to works, shows and galleries, one on each line</label>
            <textarea id="excluded" name="excluded" rows={4} defaultValue={links(layout.excluded)} />
            {names(layout.excluded)}
            <p className="hint">A gallery is left out with all its works and shows. Search and its own page still show them.</p>
          </div>
        </section>

        <section className="card" aria-labelledby="categories">
          <h2 id="categories">Order of the categories</h2>
          <p className="hint">Number the ones that come first. The others follow, those with the most works first.</p>
          <div className="grid-3">
            {Object.entries(CATEGORIES)
              .filter(([c]) => c !== "other")
              .map(([c, label]) => (
                <div key={c} className="field">
                  <label htmlFor={`category_${c}`}>{label}</label>
                  <input id={`category_${c}`} name={`category_${c}`} type="number" min={1} max={99} defaultValue={layout.categories.includes(c) ? layout.categories.indexOf(c) + 1 : ""} />
                </div>
              ))}
          </div>
        </section>

        <section className="card" aria-labelledby="publish">
          <h2 id="publish">Save and publish</h2>
          <div className="field">
            <label htmlFor="note">Note for your colleagues (optional)</label>
            <input id="note" name="note" defaultValue={v.note ?? ""} maxLength={500} />
          </div>
          <div className="field">
            <label htmlFor="at">To schedule it: goes live at, India time</label>
            <input id="at" name="at" type="datetime-local" />
          </div>
          <p className="row-actions">
            <button type="submit" name="do" value="save">
              Save
            </button>
            <button type="submit" name="do" value="preview" className="button-quiet">
              Save and preview
            </button>
            <button type="submit" name="do" value="schedule" className="button-quiet">
              Save and schedule
            </button>
            <button type="submit" name="do" value="publish" className="button-quiet">
              Save and publish now
            </button>
          </p>
        </section>
      </ActionForm>
      <ActionForm action={change.bind(null, v.id, "discard")}>
        <button type="submit" className="button-quiet">
          Discard the draft
        </button>
      </ActionForm>
    </>
  );
}
