/** The only facts an unclaimed listing holds (§9.3). */
export function ListingFields({ id = "" }: { id?: string }) {
  const fields: [string, string, number, boolean][] = [
    ["name", "Name", 100, true],
    ["city", "City", 80, true],
    ["address", "Address", 300, false],
    ["website", "Website", 200, false],
  ];
  return (
    <div className="grid-3">
      {fields.map(([name, label, max, required]) => (
        <div key={name} className="field">
          <label htmlFor={id + name}>{label}</label>
          <input id={id + name} name={name} maxLength={max} required={required} />
        </div>
      ))}
    </div>
  );
}
