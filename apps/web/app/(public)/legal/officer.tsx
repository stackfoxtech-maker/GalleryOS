import { officer } from "../../../lib/legal";

/** §34.3 "grievance officer details". */
export function Officer() {
  const o = officer();
  return (
    <>
      <h3>Grievance officer</h3>
      {o ? (
        <p>
          {o.name}
          <br />
          <a href={`mailto:${o.email}`}>{o.email}</a>
          <br />
          {o.address}
        </p>
      ) : (
        <p>The officer is not named yet. Use the complaint form until then.</p>
      )}
    </>
  );
}
