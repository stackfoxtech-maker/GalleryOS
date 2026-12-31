import { ActionForm } from "../../../action-form";
import { imageAction, saveImage, type Pictured } from "../actions";
import { ImageUpload } from "./image-upload";

export interface Image {
  id: string;
  alt_text: string | null;
  credit: string | null;
  thumb: string | null;
}

/** The pictures of a work or a show, in order; the first is the main one (S-INV-04). */
export function Images({ kind, id, images, edit }: { kind: Pictured; id: string; images: Image[]; edit: boolean }) {
  return (
    <section className="stack" aria-labelledby="images">
      <h2 id="images">Images</h2>
      {images.length === 0 && <p className="hint">No images yet. The first one is the main image.</p>}
      <ul className="media-grid">
        {images.map((m, i) => (
          <li key={m.id} className="card">
            {m.thumb ? <img src={m.thumb} alt={m.alt_text ?? ""} className="media-thumb" /> : <p className="hint">Image service not set up</p>}
            <p className="hint">{i === 0 ? "Main image" : `Image ${i + 1}`}</p>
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
                  <button type="submit" className="button-quiet">
                    Save<span className="visually-hidden"> image {i + 1}</span>
                  </button>
                </ActionForm>
                <ActionForm action={imageAction.bind(null, kind, id, m.id)} className="row-actions">
                  {i > 0 && (
                    <button type="submit" name="do" value="primary" className="button-quiet">
                      Make main image<span className="visually-hidden"> (image {i + 1})</span>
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
