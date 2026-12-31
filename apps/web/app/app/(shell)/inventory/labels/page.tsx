import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiError, api, getContext } from "../../../../../lib/console";
import { priceText } from "../../catalogue/quick/document";
import { PrintButton } from "../../invoices/[id]/print-button";
import { Fit } from "./fit";
import { KINDS, SIZES, USUAL, WORDS, type Label, type Lang, type Size } from "./labels";

export const metadata: Metadata = { title: "Labels · Gallery OS" };

type Query = { id?: string | string[]; show?: string; kind?: string; size?: string; language?: string; price?: string; about?: string };
interface Gallery {
  name: string;
  phone: string | null;
}

function Words({ l, kind, gallery, lang, about }: { l: Label; kind: string; gallery: Gallery; lang: Lang; about: boolean }) {
  const t = WORDS[lang];
  const copy = l.copy ? `${t.copy} ${l.copy}` : l.edition_size > 1 && `${t.edition} ${l.edition_size}`;
  const title = (
    <>
      <em>{l.title}</em>
      {l.year_made && `, ${l.year_made}`}
    </>
  );
  if (kind === "wall") {
    return (
      <>
        <p>
          <strong className="label-big">{l.artist}</strong>
          {l.birth_year && ` (${t.born} ${l.birth_year})`}
        </p>
        <p>{title}</p>
        {[l.medium, l.size, copy].filter(Boolean).map((line) => (
          <p key={String(line)}>{line}</p>
        ))}
        {l.price && <p>{priceText("label" in l.price ? { label: t.states[l.price.label] ?? l.price.label } : { ...l.price, note: l.price.note && (t.states[l.price.note] ?? l.price.note) })}</p>}
        {about && l.about && <p className="label-about">{l.about}</p>}
      </>
    );
  }
  return (
    <>
      <p>
        <strong className="label-big">{l.inventory_no}</strong>
      </p>
      <p>{l.artist}</p>
      <p>{title}</p>
      {[l.size, copy].filter(Boolean).map((line) => (
        <p key={String(line)}>{line}</p>
      ))}
      {kind === "crate" && (
        <>
          <p className="label-fragile">{t.fragile}</p>
          <p>
            <strong>{gallery.name}</strong>
            {gallery.phone && (
              <>
                <br />
                {t.returnTo} {gallery.phone}
              </>
            )}
          </p>
        </>
      )}
    </>
  );
}

/** Words and code grow with the label. */
const look = ({ h }: Size) => {
  const [text, code] = h < 45 ? [9, 22] : h < 100 ? [11, 28] : [16, 45];
  return { height: `${h}mm`, fontSize: `${text}pt`, "--code": `${code}mm` } as React.CSSProperties;
};

function Sheets({ labels, size, children }: { labels: Label[]; size: Size; children: (l: Label) => React.ReactNode }) {
  const each = size.cols * size.rows;
  const gap = 2.5;
  const page = size.roll ? { w: size.w, h: size.h } : { w: 210, h: 297 };
  const style = {
    width: `${page.w}mm`,
    height: `${page.h - 0.3}mm`, // a hair less, or rounding adds an empty page
    gridTemplateColumns: `repeat(${size.cols}, ${size.w}mm)`,
    gridAutoRows: `${size.h}mm`,
    columnGap: `${gap}mm`,
    padding: `${(page.h - size.rows * size.h) / 2}mm ${(page.w - size.cols * size.w - (size.cols - 1) * gap) / 2}mm`,
  };
  return (
    <>
      <style>{`@page { size: ${page.w}mm ${page.h}mm; margin: 0 }`}</style>
      {Array.from({ length: Math.ceil(labels.length / each) }, (_, p) => (
        <div key={p} className="label-sheet" style={style}>
          {labels.slice(p * each, (p + 1) * each).map(children)}
        </div>
      ))}
    </>
  );
}

/**
 * S-INV-08: labels for the ticked works, or for a show, with a code that always leads to the work.
 * shortcut: printing starts at the first label of a sheet; add a starting position when people reuse half-used sheets.
 */
export default async function LabelsPage({ searchParams }: { searchParams: Promise<Query> }) {
  const { gallery } = await getContext();
  const can = (key: string) => gallery?.permissions.includes(key) ?? false;
  if (!gallery || !(can("inventory.link.write") || can("inventory.location.write"))) redirect("/app");
  const query = await searchParams;
  const ids = [query.id ?? []].flat();
  const kind = query.kind && query.kind in KINDS ? query.kind : "wall";
  const sizeKey = query.size && query.size in SIZES ? query.size : USUAL[kind]!;
  const lang: Lang = query.language === "hi" ? "hi" : "en";
  let made: { gallery: Gallery; labels: Label[] } | null = null;
  let refused: string | undefined;
  if (ids.length || query.show) {
    try {
      made = await api("/v1/labels", { tenant: gallery.id, method: "POST", body: { works: ids, show_id: query.show || null, kind, price: query.price === "yes" && can("inventory.price.read"), language: lang } });
    } catch (e) {
      if (!(e instanceof ApiError) || e.status >= 500) throw e;
      refused = e.message;
    }
  }
  const hidden = made?.labels.filter((l) => !l.public) ?? [];

  return (
    <>
      <div className="no-print">
        <p className="hint">{query.show ? <Link href={`/app/shows/${query.show}`}>The show</Link> : <Link href="/app/inventory">Inventory</Link>}</p>
        <h1>Labels</h1>
        {!ids.length && !query.show && (
          <p>
            Tick works in the <Link href="/app/inventory">inventory</Link>, or open a <Link href="/app/shows">show</Link>, to print its labels.
          </p>
        )}
        {(ids.length > 0 || query.show) && (
          <section className="card" aria-label="Options">
            <form>
              {ids.map((id) => (
                <input key={id} type="hidden" name="id" value={id} />
              ))}
              {query.show && <input type="hidden" name="show" value={query.show} />}
              <div className="grid-3">
                <div className="field">
                  <label htmlFor="kind">Kind</label>
                  <select id="kind" name="kind" defaultValue={kind}>
                    {Object.entries(KINDS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="size">Size</label>
                  <select id="size" name="size" defaultValue={query.size && query.size in SIZES ? query.size : ""}>
                    <option value="">Usual for the kind</option>
                    {Object.entries(SIZES).map(([k, s]) => (
                      <option key={k} value={k}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="language">Language of the label</label>
                  <select id="language" name="language" defaultValue={lang}>
                    <option value="en">English</option>
                    <option value="hi" lang="hi">
                      हिन्दी
                    </option>
                  </select>
                </div>
              </div>
              <div className="field choices">
                {can("inventory.price.read") && (
                  <label>
                    <input type="checkbox" name="price" value="yes" defaultChecked={query.price === "yes"} /> Price, on wall labels
                  </label>
                )}
                <label>
                  <input type="checkbox" name="about" value="yes" defaultChecked={query.about === "yes"} /> The story of the work, on wall labels
                </label>
              </div>
              <button type="submit" className="button-quiet">
                Update the preview
              </button>
            </form>
          </section>
        )}
        {refused && (
          <p className="banner banner-warn" role="alert">
            {refused}
          </p>
        )}
        {hidden.length > 0 && (
          <p className="banner banner-warn">
            Not public yet, so scanning shows only how to reach the gallery: {[...new Set(hidden.map((l) => l.title))].join(", ")}. Once a work is published, the same label shows its story.
          </p>
        )}
        {made && (
          <>
            <PrintButton />
            <p className="hint">
              {SIZES[sizeKey]!.name}. Print at 100 percent, without &quot;fit to page&quot;. Titles and materials are printed as the record has them.
            </p>
          </>
        )}
      </div>
      {made && (
        <Fit>
          <Sheets labels={made.labels} size={SIZES[sizeKey]!}>
            {(l) => (
              <article key={`${l.id} ${l.copy}`} className={`label label-${kind}`} lang={lang} style={look(SIZES[sizeKey]!)}>
                <div className="label-text">
                  <div data-fit={l.title}>
                    <Words l={l} kind={kind} gallery={made.gallery} lang={lang} about={query.about === "yes"} />
                  </div>
                </div>
                <div className="label-code">
                  <div className="label-qr" role="img" aria-label={`Code for ${l.title}: ${l.url}`} dangerouslySetInnerHTML={{ __html: l.qr }} />
                  <p>{kind === "wall" ? WORDS[lang].scan : l.url.replace(/^https?:\/\//, "")}</p>
                </div>
              </article>
            )}
          </Sheets>
        </Fit>
      )}
    </>
  );
}
