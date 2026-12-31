import { REPRESENTATION, type Profile } from "./artist";

interface TextProps {
  name: keyof Profile;
  label: string;
  value: string | number | null | undefined;
  max: number;
  hint?: string;
  year?: boolean;
}

function Text({ name, label, value, max, hint, year }: TextProps) {
  return (
    <div className="field">
      <label htmlFor={name}>{label}</label>
      <input id={name} name={name} defaultValue={value ?? ""} maxLength={max} required={name === "name"} inputMode={year ? "numeric" : undefined} aria-describedby={hint && `${name}-hint`} />
      {hint && (
        <p id={`${name}-hint`} className="hint">
          {hint}
        </p>
      )}
    </div>
  );
}

/** `share`: this person may set the usual share. */
export function ArtistFields({ artist, share }: { artist?: Profile & { listed_treasure?: boolean }; share: boolean }) {
  return (
    <>
      <Text name="name" label="Name" value={artist?.name} max={200} />
      <Text name="also_known" label="Other names and spellings" value={artist?.also_known} max={300} hint="Helps people find the artist: आशा राव, A. Rao. Separate with commas. Usual ways to write a name in English and Hindi are found anyway." />
      <Text name="birth_year" label="Year of birth" value={artist?.birth_year} max={4} year />
      <Text name="death_year" label="Year of death (if they have died)" value={artist?.death_year} max={4} year />
      <Text name="city" label="City they live and work in" value={artist?.city} max={100} />
      <div className="field">
        <label htmlFor="representation">Your gallery and the artist</label>
        <select id="representation" name="representation" defaultValue={artist?.representation ?? "shown"} aria-describedby="representation-hint">
          {Object.entries(REPRESENTATION).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        <p id="representation-hint" className="hint">
          The public page says which galleries represent the artist.
        </p>
      </div>
      <div className="field">
        <label htmlFor="bio">Biography</label>
        <textarea id="bio" name="bio" rows={5} maxLength={5000} defaultValue={artist?.bio ?? ""} />
      </div>
      <Text name="website" label="Website" value={artist?.website} max={500} />
      <Text name="instagram" label="Instagram name" value={artist?.instagram} max={200} />
      {share && (
        <div className="field">
          <label htmlFor="share">The artist’s usual share of a sale, in %</label>
          <input id="share" name="share" inputMode="decimal" defaultValue={artist?.artist_share_bps == null ? "" : artist.artist_share_bps / 100} aria-describedby="share-hint" />
          <p id="share-hint" className="hint">
            New agreements start with it. Signed agreements keep their own.
          </p>
        </div>
      )}
      <div className="choices field">
        <label>
          <input type="checkbox" name="art_treasure" value="yes" defaultChecked={artist?.art_treasure} aria-describedby="treasure-hint" /> Works by this artist are art treasures and must not leave India
        </label>
        <p id="treasure-hint" className="hint">
          Blocks export sales of all their works.{artist?.listed_treasure && " This artist is already on the national list, so export is blocked either way."}
        </p>
      </div>
      <div className="field">
        <label htmlFor="notes">Notes, only for your team</label>
        <textarea id="notes" name="notes" rows={4} maxLength={5000} defaultValue={artist?.notes ?? ""} />
      </div>
    </>
  );
}
