import type { Metadata } from "next";
import Link from "next/link";
import { adminApi, when } from "../../../lib/admin";
import { ActionForm } from "../../app/action-form";
import { change, startDraft } from "./actions";

export const metadata: Metadata = { title: "Home page · Admin" };

export type State = "draft" | "scheduled" | "live" | "past" | "cancelled";
interface Version {
  id: string;
  note: string | null;
  goes_live_at: string | null;
  state: State;
}
const STATES: Record<State, string> = { draft: "Draft", scheduled: "Scheduled", live: "Live now", past: "Earlier", cancelled: "Called off" };

/** S-ADM-06: what is live, what comes next, and what was. */
export default async function CurationPage() {
  const { versions } = await adminApi<{ versions: Version[] }>("/home");
  const draft = versions.find((v) => v.state === "draft");
  return (
    <>
      <h1>Home page</h1>
      {!versions.some((v) => v.state === "live") && <p>Visitors see the standard home page. Start a draft to change it.</p>}
      {draft ? (
        <p>
          <Link href={`/admin/curation/${draft.id}`} className="button">
            Go on with the draft
          </Link>
        </p>
      ) : (
        <ActionForm action={startDraft.bind(null, null)}>
          <button type="submit">Start a draft from what is live</button>
        </ActionForm>
      )}
      {versions.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Version</th>
              <th scope="col">Live from</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.id}>
                <td>
                  <strong>{STATES[v.state]}</strong> · <Link href={`/admin/curation/${v.id}/preview`}>Preview</Link>
                  {v.note && (
                    <>
                      <br />
                      <span className="hint">{v.note}</span>
                    </>
                  )}
                </td>
                <td data-label="Live from: ">{v.goes_live_at ? when(v.goes_live_at) : "Not yet"}</td>
                <td>
                  {v.state === "past" && (
                    <ActionForm action={change.bind(null, v.id, "again")}>
                      <button type="submit" className="button-quiet">
                        Make it live again
                      </button>
                    </ActionForm>
                  )}
                  {v.state === "scheduled" && (
                    <ActionForm action={change.bind(null, v.id, "cancel")}>
                      <button type="submit" className="button-quiet">
                        Call it off
                      </button>
                    </ActionForm>
                  )}
                  {v.state !== "draft" && !draft && (
                    <ActionForm action={startDraft.bind(null, v.id)}>
                      <button type="submit" className="button-quiet">
                        Start a draft from it
                      </button>
                    </ActionForm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
