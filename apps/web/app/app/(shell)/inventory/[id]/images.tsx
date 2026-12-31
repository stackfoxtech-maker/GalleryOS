import { IMAGE_RIGHTS, IMAGE_ROLES, smallForPrint } from "../../../../../lib/images";
import { ActionForm } from "../../../action-form";
import { day } from "../../invoices/invoice";
import { imageAction, saveImage, type Pictured } from "../actions";
import { ImageUpload, ReplaceImage } from "./image-upload";

export interface Image {
  id: string;
  alt_text: string | null;
  credit: string | null;
  thumb: string | null;
}

/** What only pictures of works have. */
export interface WorkImage extends Image {
  width_px: number | null;
  height_px: number | null;
  role: string;
  visibility: "public" | "private";
  rights_status: string;
  rights_expires_on: string | null;
  open: boolean;
}

function Choice({ id, name, label, value, options }: { id: string; name: string; label: string; value: string; options: Record<string, string> }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} name={name} defaultValue={value}>
        {Object.entries(options).map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Who sees it, and what to look at before it is used. */
function About({ image: m, main }: { image: WorkImage; main: boolean }) {
  const small = smallForPrint(m.width_px, m.height_px);
  return (
    <>
      <p className="hint">
        {main ? "Main image" : IMAGE_ROLES[m.role]} · {m.visibility === "private" ? "Only your team sees it" : m.open ? "Everyone may see it" : "Hidden from visitors"}
      </p>
      {m.rights_expires_on && <p className={m.open || m.visibility === "private" ? "hint" : "error"}>{`The right to use it ${m.open || m.visibility === "private" ? "ends" : "ended"} on ${day(m.rights_expires_on)}.`}</p>}
      {small && <p className="hint">{small}</p>}
    </>
  );
}

/** The pictures of a work or a show, in order (S-INV-04). The first is the main one; of a work, the first that visitors may see. */
export function Images({ kind, id, images, edit }: { kind: Pictured; id: string; images: (Image | WorkImage)[]; edit: boolean }) {
  const main = images.findIndex((m) => !("role" in m) || m.open);
  return (
    <section className="stack" aria-labelledby="images">
      <h2 id="images">Images</h2>
      {images.length === 0 && <p className="hint">No images yet. The first one is the main image.</p>}
      <ul className="media-grid">
        {images.map((m, i) => (
          <li key={m.id} className="card">
            {m.thumb ? <img src={m.thumb} alt={m.alt_text ?? ""} className="media-thumb" /> : <p className="hint">Image service not set up</p>}
            {"role" in m ? <About image={m} main={i === main} /> : <p className="hint">{i === main ? "Main image" : `Image ${i + 1}`}</p>}
            {edit && (
              <>
                <ActionForm action={saveImage.bind(null, kind, id, m.id)}>
                  <div className="field">
                    <label htmlFor={`alt-${m.id}`}>Description for screen readers</label>
                    <input id={`alt-${m.id}`} name="alt_text" defaultValue={m.alt_text ?? ""} maxLength={500} />
                  </div>
                  <div className="field">
                    <label htmlFor={`credit-${m.id}`}>Photo credit</label>
                    <input id={`credit-${m.id}`} name="credit" defaultValue={m.credit ?? ""} maxLength={300} />
                  </div>
                  {"role" in m && (
                    <>
                      <Choice id={`role-${m.id}`} name="role" label="What it shows" value={m.role} options={IMAGE_ROLES} />
                      <Choice id={`visibility-${m.id}`} name="visibility" label="Who sees it" value={m.visibility} options={{ public: "Everyone", private: "Only your team" }} />
                      <Choice id={`rights-${m.id}`} name="rights_status" label="Right to use it" value={m.rights_status} options={IMAGE_RIGHTS} />
                      <div className="field">
                        <label htmlFor={`ends-${m.id}`}>That right ends on (optional)</label>
                        <input id={`ends-${m.id}`} name="rights_expires_on" type="date" defaultValue={m.rights_expires_on ?? ""} aria-describedby={`ends-hint-${m.id}`} />
                        <p id={`ends-hint-${m.id}`} className="hint">
                          Visitors stop seeing it after that day.
                        </p>
                      </div>
                    </>
                  )}
                  <button type="submit" className="button-quiet">
                    Save<span className="visually-hidden"> image {i + 1}</span>
                  </button>
                </ActionForm>
                <ReplaceImage kind={kind} id={id} mediaId={m.id} n={i + 1} />
                <ActionForm action={imageAction.bind(null, kind, id, m.id)} className="row-actions">
                  {i > 0 && (
                    <>
                      <button type="submit" name="do" value="first" className="button-quiet">
                        Put first<span className="visually-hidden"> (image {i + 1})</span>
                      </button>
                      <button type="submit" name="do" value="earlier" className="button-quiet">
                        Earlier<span className="visually-hidden"> (image {i + 1})</span>
                      </button>
                    </>
                  )}
                  {i < images.length - 1 && (
                    <button type="submit" name="do" value="later" className="button-quiet">
                      Later<span className="visually-hidden"> (image {i + 1})</span>
                    </button>
                  )}
                  <button type="submit" name="do" value="remove" className="button-quiet">
                    Remove<span className="visually-hidden"> image {i + 1}</span>
                  </button>
                </ActionForm>
              </>
            )}
          </li>
        ))}
      </ul>
      {edit && (
        <div className="card">
          <ImageUpload kind={kind} id={id} />
        </div>
      )}
    </section>
  );
}
