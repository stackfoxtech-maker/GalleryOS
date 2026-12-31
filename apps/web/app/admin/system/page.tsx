import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, when } from "../../../lib/admin";
import { ActionForm } from "../../app/action-form";
import { setFlag } from "./actions";
import { Tabs } from "./tabs";

export const metadata: Metadata = { title: "Switches · Admin" };

export interface FlagState {
  flag: string;
  label: string;
  stops: string;
  value: string;
  galleries: { tenant_id: string; gallery: string; value: string; note: string }[];
}
interface Change {
  id: string;
  at: string;
  by: string | null;
  flag: string;
  tenant_id: string | null;
  gallery: string | null;
  from: string;
  to: string;
  note: string;
}
const WORDS: Record<string, string> = { on: "On", off: "Off, except where a gallery has it on", stopped: "Stopped for everyone", default: "As for everyone" };
const short = (value: string) => (value === "default" ? "as for everyone" : value);

/** S-ADM-10, ADM-008: switches for everyone; the ones of a gallery are on its own page. */
export default async function SwitchesPage() {
  const { flags, history } = await adminApi<{ flags: FlagState[]; history: Change[] }>("/system/flags");
  /** Only the newest change of a switch can be put back. */
  const newest = (h: Change) => flags.some((f) => f.flag === h.flag) && history.find((x) => x.flag === h.flag && x.tenant_id === h.tenant_id) === h;
  return (
    <>
      <h1>System</h1>
      <Tabs at="/admin/system" />
      {flags.map((f) => (
        <section key={f.flag} className="card stack" aria-labelledby={f.flag}>
          <h2 id={f.flag}>{f.label}</h2>
          <p>
            <strong className={f.value === "on" ? undefined : "error"}>{WORDS[f.value]}</strong>. When off: {f.stops}
          </p>
          {f.galleries.length > 0 && (
            <ul>
              {f.galleries.map((g) => (
                <li key={g.tenant_id}>
                  <Link href={`/admin/tenants/${g.tenant_id}`}>{g.gallery}</Link>: {g.value} <span className="hint">{g.note}</span>
                </li>
              ))}
            </ul>
          )}
          <details>
            <summary>Change</summary>
            <ActionForm action={setFlag.bind(null, f.flag, null)}>
              <div className="field">
                <label htmlFor={`${f.flag}-value`}>For everyone</label>
                <select id={`${f.flag}-value`} name="value" defaultValue={f.value}>
                  {["on", "off", "stopped"].map((v) => (
                    <option key={v} value={v}>
                      {WORDS[v]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${f.flag}-note`}>Why</label>
                <input id={`${f.flag}-note`} name="note" maxLength={500} required />
              </div>
              <button type="submit">Set</button>
            </ActionForm>
          </details>
        </section>
      ))}
      <h2>Changes</h2>
      {history.length ? (
        <table>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">What</th>
              <th scope="col">Undo</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>{when(h.at)}</td>
                <td>
                  <strong>{flags.find((f) => f.flag === h.flag)?.label ?? h.flag}</strong> {h.tenant_id ? `for ${h.gallery ?? "a gallery"}` : "for everyone"}: {short(h.from)} → {short(h.to)}
                  <br />
                  <span className="hint">
                    {h.by}: {h.note}
                  </span>
                </td>
                <td>
                  {newest(h) && (
                    <ActionForm action={setFlag.bind(null, h.flag, h.tenant_id)}>
                      <input type="hidden" name="value" value={h.from} />
                      <input type="hidden" name="note" value={`Put back: ${h.note}`.slice(0, 500)} />
                      <button type="submit" className="button-quiet">
                        Put back
                      </button>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="hint">Nothing was switched yet.</p>
      )}
    </>
  );
}
