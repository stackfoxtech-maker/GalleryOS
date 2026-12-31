import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { api, getContext } from "../../../../../lib/console";
import { ActionForm } from "../../../action-form";
import { invite, resendInvitation, revokeInvitation, updateMember } from "../actions";

export const metadata: Metadata = { title: "Users and access · Gallery OS" };

interface Member {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  location: string | null;
  expires_at: string | null;
  status: "active" | "suspended" | "expired";
  roles: string[];
  second_factor: boolean;
  second_factor_required: boolean;
}

interface Invitation {
  id: string;
  email: string;
  role: string;
  location: string | null;
  access_until: string | null;
  expires_at: string;
  status: "invited" | "expired";
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });

/** S-SET-02 users, roles and access: invite people and decide what each can see and do. */
export default async function AccessPage() {
  const { user, gallery } = await getContext();
  if (!gallery?.permissions.includes("settings.access.manage")) redirect("/app");
  const [{ members, invitations }, roles] = await Promise.all([
    api<{ members: Member[]; invitations: Invitation[] }>("/v1/members", { tenant: gallery.id }),
    api<{ code: string; name: string }[]>("/v1/roles", { tenant: gallery.id }),
  ]);
  const roleName = (code: string) => roles.find((r) => r.code === code)?.name ?? code;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

  return (
    <>
      <h1>Users and access</h1>

      <section className="card stack" aria-labelledby="invite">
        <h2 id="invite">Invite someone</h2>
        <ActionForm action={invite}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" autoComplete="off" maxLength={254} required />
          </div>
          <div className="field">
            <label htmlFor="role">Role</label>
            <select id="role" name="role" defaultValue="SAL">
              {roles.map((r) => (
                <option key={r.code} value={r.code}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="location_id">Location</label>
            <select id="location_id" name="location_id" defaultValue="">
              <option value="">All locations</option>
              {gallery.locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="access_until">Access ends</label>
            <input id="access_until" name="access_until" type="date" min={today} aria-describedby="until-hint" />
            <p id="until-hint" className="hint">
              Optional. For fair staff, interns or an outside accountant. Access stops at the end of this day.
            </p>
          </div>
          <button type="submit">Send invitation</button>
        </ActionForm>
        <p className="hint">We email them a link to sign in and accept. Invitations stay open for 7 days.</p>
      </section>

      {invitations.length > 0 && (
        <section aria-labelledby="pending" className="stack">
          <h2 id="pending">Invitations</h2>
          <table>
            <thead>
              <tr>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {invitations.map((i) => (
                <tr key={i.id}>
                  <td>{i.email}</td>
                  <td>
                    {roleName(i.role)}
                    {i.location && <span className="hint"> · {i.location}</span>}
                    {i.access_until && <span className="hint"> · until {day(i.access_until)}</span>}
                  </td>
                  <td>{i.status === "expired" ? "Expired" : `Invited, open until ${day(i.expires_at)}`}</td>
                  <td className="row-actions">
                    <ActionForm action={resendInvitation.bind(null, i.id)}>
                      <button type="submit" className="button-quiet">
                        Resend<span className="visually-hidden"> to {i.email}</span>
                      </button>
                    </ActionForm>
                    <ActionForm action={revokeInvitation.bind(null, i.id)}>
                      <button type="submit" className="button-quiet">
                        Cancel<span className="visually-hidden"> invitation to {i.email}</span>
                      </button>
                    </ActionForm>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section aria-labelledby="members" className="stack">
        <h2 id="members">Members</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Role</th>
              <th scope="col">Status</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {members.map((m) => {
              const who = m.display_name;
              return (
                <tr key={m.id}>
                  <td>
                    {m.display_name}
                    {user.email && m.email === user.email && " (you)"}
                    <br />
                    <span className="hint">{m.email ?? m.phone}</span>
                  </td>
                  <td>
                    <ActionForm action={updateMember.bind(null, m.id)} className="inline">
                      <label htmlFor={`role-${m.id}`} className="visually-hidden">
                        Role of {who}
                      </label>
                      <select id={`role-${m.id}`} name="role" defaultValue={m.roles[0]}>
                        {roles.map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                      <button type="submit" className="button-quiet">
                        Change<span className="visually-hidden"> role of {who}</span>
                      </button>
                    </ActionForm>
                    {m.location && <span className="hint">{m.location}</span>}
                  </td>
                  <td>
                    {m.status === "active" ? "Active" : m.status === "suspended" ? "Suspended" : "Access ended"}
                    {m.expires_at && m.status !== "expired" && <span className="hint"> · until {day(m.expires_at)}</span>}
                    <br />
                    <span className="hint">{m.second_factor ? "Signs in with two steps" : m.second_factor_required ? "Has to add a second step before they can work" : "No second step at sign-in"}</span>
                  </td>
                  <td className="row-actions">
                    <ActionForm action={updateMember.bind(null, m.id)}>
                      {m.status === "suspended" ? (
                        <button type="submit" name="status" value="active" className="button-quiet">
                          Reactivate<span className="visually-hidden"> {who}</span>
                        </button>
                      ) : (
                        m.status === "active" && (
                          <button type="submit" name="status" value="suspended" className="button-quiet">
                            Suspend<span className="visually-hidden"> {who}</span>
                          </button>
                        )
                      )}
                      <button type="submit" name="status" value="ended" className="button-quiet">
                        Remove<span className="visually-hidden"> {who}</span>
                      </button>
                    </ActionForm>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>
    </>
  );
}
