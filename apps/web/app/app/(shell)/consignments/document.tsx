import { day, money } from "../invoices/invoice";
import { percent, type AgreementText } from "./agreement";

/** The agreement as it was sent, with its signature once there is one; for the gallery, the signer and the printer. */
export function AgreementDocument({ text: a, signature }: { text: AgreementText; signature: { signed_name: string | null; signed_at: string | null; signed_method: string | null; sha256: string | null } }) {
  return (
    <article className="document" aria-label={`${a.title} ${a.reference}`}>
      <header>
        <h2>{a.title}</h2>
        <dl className="facts">
          <dt>Number</dt>
          <dd>{a.reference}</dd>
        </dl>
      </header>
      <div className="parties">
        <section aria-label="Gallery">
          <h3>Gallery</h3>
          <p className="lines">
            <strong>{a.gallery.name}</strong>
            {"\n"}
            {a.gallery.address}
          </p>
          {a.gallery.gstin && <p>GSTIN {a.gallery.gstin}</p>}
        </section>
        <section aria-label="Owner of the works">
          <h3>Owner of the works</h3>
          <p className="lines">
            <strong>{a.party.name}</strong>
            {"\n"}
            {a.party.address}
          </p>
        </section>
      </div>
      <table>
        <caption className="visually-hidden">Works on this agreement</caption>
        <thead>
          <tr>
            <th scope="col">Number</th>
            <th scope="col">Work</th>
            <th scope="col">Agreed price</th>
            <th scope="col">Owner’s share</th>
          </tr>
        </thead>
        <tbody>
          {a.works.map((w) => (
            <tr key={w.inventory_no}>
              <td>{w.inventory_no}</td>
              <td>{w.description}</td>
              <td data-label="Agreed price: ">{w.agreed_price_minor === null ? "To be agreed" : money(w.agreed_price_minor)}</td>
              <td data-label="Owner’s share: ">{percent(w.share_bps)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ol>
        {a.clauses.map((c, i) => (
          <li key={i}>
            <h3>{c.title}</h3>
            <p className="lines">{c.text}</p>
          </li>
        ))}
      </ol>
      <div className="parties">
        <p>
          For {a.gallery.name}
          <br />
          <br />
          {a.gallery.signatory}
        </p>
        <p>
          {signature.signed_at ? (
            <>
              Signed {signature.signed_method === "paper" ? "on paper" : "online"} by
              <br />
              <br />
              <strong>{signature.signed_name}</strong>, {day(signature.signed_at)}
            </>
          ) : (
            <>
              Signature of {a.party.name}
              <br />
              <br />
              Date
            </>
          )}
        </p>
      </div>
      {signature.sha256 && <p className="hint wrap">Fingerprint of this wording (SHA-256): {signature.sha256}</p>}
    </article>
  );
}
