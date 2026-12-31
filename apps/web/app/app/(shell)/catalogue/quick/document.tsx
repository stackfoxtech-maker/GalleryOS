import { day } from "../../invoices/invoice";
import type { Price, QuickDocument } from "./quick";

const amount = (minor: number, currency: string) => new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, maximumFractionDigits: minor % 100 ? 2 : 0 }).format(minor / 100);
export const priceText = (p: Price) => ("label" in p ? p.label : [amount(p.minor, p.currency), p.note].filter(Boolean).join(", "));

/** The name of the reader across the whole document. A background repeats over every printed page by itself. */
function Mark({ name }: { name: string }) {
  const text = `For ${name}`.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const width = Math.max(260, name.length * 11 + 90);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="190"><text x="10" y="150" transform="rotate(-22 10 150)" font-family="sans-serif" font-size="17" fill="#000" fill-opacity="0.16">${text}</text></svg>`;
  return <div aria-hidden="true" className="page-mark" style={{ backgroundImage: `url("data:image/svg+xml,${encodeURIComponent(svg)}")` }} />;
}

function Facts({ w }: { w: QuickDocument["works"][number] }) {
  return (
    <>
      <em>{w.title}</em>
      {w.year_made && `, ${w.year_made}`}
      {[w.medium, w.size, w.copy ? `Copy ${w.copy}` : w.edition_size > 1 && `Edition of ${w.edition_size}`].filter(Boolean).map((t) => (
        <span key={String(t)}>
          <br />
          {t}
        </span>
      ))}
    </>
  );
}

function Contact({ d }: { d: QuickDocument }) {
  return <p className="lines hint">{[d.gallery.name, d.gallery.address, [d.gallery.phone, d.gallery.email].filter(Boolean).join(" · ")].filter(Boolean).join("\n")}</p>;
}

/** A quick document as the gallery made it; for the gallery, the person with the link, and the printer (S-CAT-04). */
export function QuickDocumentView({ document: d }: { document: QuickDocument }) {
  const priced = d.prices !== "none";
  const priceName = d.prices === "trade" ? "Trade price" : d.kind === "checklist" ? "Value" : "Price";
  const notes = [
    priced && (d.kind === "checklist" ? `Values as of ${day(d.as_of)}.` : `Prices and availability as of ${day(d.as_of)}. GST is added where it applies.`),
    d.rate && `Converted at ${amount(Math.round(d.rate.rate * 100), d.rate.from)} for 1 ${d.rate.currency}, in whole ${d.rate.currency}.`,
  ].filter(Boolean);
  const single = d.kind === "tear_sheet" || d.kind === "certificate";
  return (
    <article className={`document quick ${single ? "one-each" : ""}`} aria-label={d.title}>
      {d.mark && d.recipient && <Mark name={d.recipient} />}
      {single ? (
        d.works.map((w) => (
          <section key={w.inventory_no} className="sheet" aria-label={`${w.artist}, ${w.title}`}>
            {d.kind === "certificate" && <h2>Certificate of authenticity</h2>}
            {w.large && <img src={w.large} alt={`${w.title} by ${w.artist}`} className="plate" />}
            {w.credit && w.large && <p className="hint">Photo: {w.credit}</p>}
            <h3>{w.artist}</h3>
            <p>
              <Facts w={w} />
            </p>
            {d.kind === "tear_sheet" ? (
              <>
                {w.price && (
                  <p>
                    {priceName}: <strong>{priceText(w.price)}</strong>
                  </p>
                )}
                {w.about && <p className="lines">{w.about}</p>}
                {w.artist_bio && (
                  <>
                    <h4>About {w.artist}</h4>
                    <p className="lines">
                      {w.birth_year && `Born ${w.birth_year}. `}
                      {w.artist_bio}
                    </p>
                  </>
                )}
                <p className="hint">
                  Number {w.inventory_no}. {notes.join(" ")}
                </p>
              </>
            ) : (
              <>
                <p>
                  {d.gallery.name} certifies that the work described here, number {w.inventory_no} in its records, is an authentic work by {w.artist}.
                </p>
                <p>Keep this certificate with the work, and pass it on with it.</p>
                <div className="parties signatures">
                  <p>
                    For {d.gallery.name}
                    <br />
                    {day(d.as_of)}
                  </p>
                  <p>The artist, or their estate</p>
                </div>
              </>
            )}
            <Contact d={d} />
          </section>
        ))
      ) : (
        <>
          <header>
            <div>
              <h2>{d.title}</h2>
              {d.show && (
                <p className="lines">
                  {[`${d.show.title}, ${day(d.show.starts_on)} to ${day(d.show.ends_on)}`, d.show.venue, d.show.curator && `Curated by ${d.show.curator}`].filter(Boolean).join("\n")}
                </p>
              )}
              {d.recipient && <p>For {d.recipient}</p>}
            </div>
            <Contact d={d} />
          </header>
          <table>
            <caption className="visually-hidden">{d.title}</caption>
            <thead>
              <tr>
                {d.kind === "checklist" && <th scope="col">No.</th>}
                <th scope="col">
                  <span className="visually-hidden">Picture</span>
                </th>
                <th scope="col">Work</th>
                <th scope="col">Inventory no.</th>
                {priced && (
                  <th scope="col" className="num">
                    {priceName}
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {d.works.map((w, i) => (
                <tr key={`${w.inventory_no} ${w.copy}`}>
                  {d.kind === "checklist" && <td data-label="No. ">{i + 1}</td>}
                  <td className="picture-cell">{w.thumb && <img src={w.thumb} alt="" />}</td>
                  <td>
                    <strong>{w.artist}</strong>
                    <br />
                    <Facts w={w} />
                    {w.about && <p className="lines">{w.about}</p>}
                  </td>
                  <td data-label="Inventory no. ">{w.inventory_no}</td>
                  {w.price && (
                    <td data-label={`${priceName}: `} className="num">
                      {priceText(w.price)}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {notes.length > 0 && <p className="hint">{notes.join(" ")}</p>}
        </>
      )}
    </article>
  );
}
