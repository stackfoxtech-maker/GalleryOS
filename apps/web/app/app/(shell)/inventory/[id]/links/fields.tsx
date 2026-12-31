import { RIGHTS, ROLES, seenBy, type About } from "../../../../../../lib/links";

export interface Saved {
  role: string;
  title: string;
  caption: string | null;
  language: string | null;
  transcript: string | null;
  captions: string | null;
  cover_media_id: string | null;
  visibility: string;
  rights_basis: string;
}
export interface Cover {
  id: string;
  name: string;
}

function Select({ id, name, label, value, options, empty }: { id: string; name: string; label: string; value?: string | null; options: [string, string][]; empty?: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} name={name} defaultValue={value ?? ""} required={!empty}>
        <option value="">{empty ?? "Choose"}</option>
        {options.map(([v, text]) => (
          <option key={v} value={v}>
            {text}
          </option>
        ))}
      </select>
    </div>
  );
}

/** What is asked about every link; `at` keeps the ids on a page apart. `file`: the gallery's own video or voice note. */
export function LinkFields({ kind, at, link, covers, file = false }: { kind: About; at: string; link?: Saved; covers: Cover[]; file?: boolean }) {
  return (
    <>
      <div className="field">
        <label htmlFor={`${at}-title`}>Title, in your words</label>
        <input id={`${at}-title`} name="title" defaultValue={link?.title} maxLength={200} required />
      </div>
      <div className="grid-3 grid-wide">
        <Select id={`${at}-role`} name="role" label="What it is" value={link?.role} options={Object.entries(ROLES).map(([v, r]) => [v, r.label])} />
        <Select id={`${at}-visibility`} name="visibility" label="Who sees it" value={link?.visibility} options={Object.entries(seenBy(kind))} empty="As usual for this kind" />
        <Select id={`${at}-rights`} name="rights_basis" label="Whose it is" value={link?.rights_basis} options={Object.entries(RIGHTS).filter(([v]) => !file || v !== "third_party_link")} />
        <Select id={`${at}-language`} name="language" label="Language" value={link?.language} options={[["en", "English"], ["hi", "Hindi"]]} empty="None or both" />
        <Select id={`${at}-cover`} name="cover_media_id" label="Cover" value={link?.cover_media_id} options={covers.map((c) => [c.id, c.name])} empty="The main image" />
      </div>
      <div className="field">
        <label htmlFor={`${at}-caption`}>A line below it</label>
        <input id={`${at}-caption`} name="caption" defaultValue={link?.caption ?? ""} maxLength={1000} />
      </div>
      <details>
        <summary>Transcript{file && " and captions"}</summary>
        <div className="field">
          <label htmlFor={`${at}-transcript`}>What is said, for people who cannot hear it</label>
          <textarea id={`${at}-transcript`} name="transcript" rows={5} defaultValue={link?.transcript ?? ""} maxLength={20000} />
        </div>
        {file && (
          <div className="field">
            <label htmlFor={`${at}-captions`}>Captions for a video (.vtt){link?.captions && ": there are some; a new file replaces them"}</label>
            <input id={`${at}-captions`} name="captions_file" type="file" accept=".vtt,text/vtt" />
          </div>
        )}
        {link?.captions && (
          <label className="check">
            <input type="checkbox" name="no_captions" value="yes" /> Remove the captions
          </label>
        )}
      </details>
    </>
  );
}
