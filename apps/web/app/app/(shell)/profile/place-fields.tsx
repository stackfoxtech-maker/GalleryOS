import { ACCESS, DAYS, type Place } from "../../../(public)/g/[slug]/gallery";
import { PinField } from "./pin-field";

const ZONES: [string, string][] = [
  ["Asia/Kolkata", "India"],
  ["Asia/Dubai", "Dubai"],
  ["Asia/Singapore", "Singapore"],
  ["Asia/Hong_Kong", "Hong Kong"],
  ["Europe/London", "London"],
  ["Europe/Paris", "Paris"],
  ["America/New_York", "New York"],
];

/** One place the public can visit; `n` keeps the names of several apart in one form. */
export function PlaceFields({ n, place }: { n: number; place?: Place & { id: string } }) {
  const id = (name: string) => `place${n}_${name}`;
  const closures = [...(place?.closed ?? []), null, null];
  return (
    <>
      <input type="hidden" name={id("id")} value={place?.id ?? ""} />
      <input type="hidden" name={id("closures")} value={closures.length} />
      <div className="grid-3">
        <div className="field">
          <label htmlFor={id("name")}>Name of the place</label>
          <input id={id("name")} name={id("name")} defaultValue={place?.name ?? ""} maxLength={100} />
        </div>
        <div className="field">
          <label htmlFor={id("city")}>City</label>
          <input id={id("city")} name={id("city")} defaultValue={place?.city ?? ""} maxLength={80} />
        </div>
        <div className="field">
          <label htmlFor={id("timezone")}>Local time</label>
          <select id={id("timezone")} name={id("timezone")} defaultValue={place?.timezone ?? "Asia/Kolkata"}>
            {place && !ZONES.some(([z]) => z === place.timezone) && <option>{place.timezone}</option>}
            {ZONES.map(([zone, label]) => (
              <option key={zone} value={zone}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="field">
        <label htmlFor={id("address")}>Address</label>
        <textarea id={id("address")} name={id("address")} defaultValue={place?.address ?? ""} maxLength={500} rows={3} />
      </div>
      <PinField name={id("pin")} pin={place?.pin} />
      <fieldset className="field">
        <legend>Opening hours</legend>
        <p className="hint">Leave a day empty when you are closed.</p>
        <ul className="hours">
          {DAYS.map(([day, label]) => (
            <li key={day}>
              <span>{label}</span>
              <input type="time" name={id(`${day}_open`)} defaultValue={place?.hours[day]?.[0] ?? ""} aria-label={`${label}, opens`} />
              <span>to</span>
              <input type="time" name={id(`${day}_close`)} defaultValue={place?.hours[day]?.[1] ?? ""} aria-label={`${label}, closes`} />
            </li>
          ))}
        </ul>
      </fieldset>
      <fieldset className="field">
        <legend>Holidays and closures</legend>
        <ul className="hours">
          {closures.map((c, i) => (
            <li key={i}>
              <input type="date" name={id(`from${i}`)} defaultValue={c?.from ?? ""} aria-label={`Closure ${i + 1}, first day`} />
              <span>to</span>
              <input type="date" name={id(`to${i}`)} defaultValue={c?.to ?? ""} aria-label={`Closure ${i + 1}, last day`} />
              <input name={id(`reason${i}`)} defaultValue={c?.reason ?? ""} maxLength={100} placeholder="Diwali" aria-label={`Closure ${i + 1}, reason`} />
            </li>
          ))}
        </ul>
        <p className="hint">For one day, the first date is enough. Save to get more rows.</p>
      </fieldset>
      <fieldset className="field">
        <legend>Access</legend>
        <div className="choices">
          {Object.entries(ACCESS).map(([key, label]) => (
            <label key={key}>
              <input type="checkbox" name={id("access")} value={key} defaultChecked={place?.access.includes(key)} /> {label}
            </label>
          ))}
        </div>
      </fieldset>
      {place && (
        <div className="choices field">
          <label>
            <input type="checkbox" name={id("remove")} value="yes" /> Remove this place
          </label>
        </div>
      )}
    </>
  );
}
