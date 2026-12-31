import type { Metadata } from "next";
import { adminApi, when } from "../../../../lib/admin";
import { ActionForm } from "../../../app/action-form";
import { addStaff, endStaff, resetSecondFactor } from "../actions";
import { Tabs } from "../tabs";

export const metadata: Metadata = { title: "Staff · Admin" };

const ROLES: Record<string, string> = { PSA: "Platform admin", VER: "Verification", TNS: "Trust and safety", SUP: "Support", PCUR: "Curator", PFIN: "Finance" };
interface Person {
  user_id: string;
  name: string;
  email: string | null;
  role: string;
  granted_by: string | null;
  created_at: string;
  revoked_at: string | null;
  me: boolean;
}

/** Who works for the platform (§6.3), one line for each role. */
export default async function StaffPage() {
  const { people } = await adminApi<{ people: Person[] }>("/system/staff");
  const now = people.filter((p) => !p.revoked_at);
  const before = people.filter((p) => p.revoked_at);
  return (
    <>
      <h1>System</h1>
      <Tabs at="/admin/system/staff" />
      <h2>Who has a role</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Who</th>
            <th scope="col">Role</th>
            <th scope="col">Since</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {now.map((p) => (
            <tr key={p.user_id + p.role}>
              <td>
                {p.name}
                {p.me && " (you)"}
                <br />
                <span className="hint">{p.email}</span>
              </td>
              <td data-label="Role: ">{ROLES[p.role]}</td>
              <td data-label="Since: ">
                {when(p.created_at)}
                {p.granted_by && <span className="hint">, by {p.granted_by}</span>}
              </td>
              <td>
                {!p.me && (
                  <ActionForm action={endStaff.bind(null, p.user_id, p.role)}>
                    <button type="submit" className="button-quiet">
                      End<span className="visually-hidden"> the role {ROLES[p.role]} of {p.name}</span>
                    </button>
                  </ActionForm>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <section className="card stack" aria-labelledby="add">
        <h2 id="add">Add a role</h2>
        <p className="hint">They need an account first: ask them to sign in once. It works from their next request on.</p>
        <ActionForm action={addStaff}>
          <div className="field">
            <label htmlFor="email">Email address</label>
            <input id="email" name="email" type="email" required />
          </div>
          <div className="field">
            <label htmlFor="role">Role</label>
            <select id="role" name="role" defaultValue="SUP">
              {Object.entries(ROLES).map(([code, label]) => (
                <option key={code} value={code}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <button type="submit">Add</button>
        </ActionForm>
      </section>
      <section className="card stack" aria-labelledby="reset">
        <h2 id="reset">Someone lost their authenticator</h2>
        <p className="hint">
          This works for anyone&apos;s account, also in a gallery. Make sure it is them first: call a number you already had, never one from their message. Afterwards an emailed code is enough to sign in, until they set up a new one.
        </p>
        <ActionForm action={resetSecondFactor}>
          <div className="field">
            <label htmlFor="reset-email">Their email address</label>
            <input id="reset-email" name="email" type="email" required />
          </div>
          <div className="field">
            <label htmlFor="reason">How you made sure</label>
            <input id="reason" name="reason" maxLength={500} required />
          </div>
          <button type="submit">Reset</button>
        </ActionForm>
      </section>
      {before.length > 0 && (
        <details>
          <summary>Before ({before.length})</summary>
          <ul>
            {before.map((p) => (
              <li key={p.user_id + p.role}>
                {p.name}, {ROLES[p.role]}, until {when(p.revoked_at!)}
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}
