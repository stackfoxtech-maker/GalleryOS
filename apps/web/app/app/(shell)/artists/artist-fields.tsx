export function ArtistFields({ artist }: { artist?: { name: string; birth_year: number | null; bio: string | null } }) {
  return (
    <>
      <div className="field">
        <label htmlFor="name">Name</label>
        <input id="name" name="name" defaultValue={artist?.name} maxLength={200} required />
      </div>
      <div className="field">
        <label htmlFor="birth_year">Year of birth</label>
        <input id="birth_year" name="birth_year" inputMode="numeric" maxLength={4} defaultValue={artist?.birth_year ?? ""} />
      </div>
      <div className="field">
        <label htmlFor="bio">Biography</label>
        <textarea id="bio" name="bio" rows={5} maxLength={5000} defaultValue={artist?.bio ?? ""} />
      </div>
    </>
  );
}
