import { when } from "../lib/admin";
import type { Logged } from "../lib/support";

/** What an agent opened. shortcut: the newest 500 requests, as the addresses they asked for; name the pages when galleries ask. */
export function SupportLog({ log, total }: { log: Logged[]; total: number }) {
  if (!log.length) return <p className="hint">Nothing was opened.</p>;
  return (
    <>
      <p className="hint">{total > log.length ? `The newest ${log.length} of ${total} requests.` : `${total} ${total === 1 ? "request" : "requests"}, newest first.`}</p>
      <table>
        <thead>
          <tr>
            <th scope="col">When</th>
            <th scope="col">What was asked for</th>
          </tr>
        </thead>
        <tbody>
          {log.map((r, i) => (
            <tr key={i}>
              <td>{when(r.at)}</td>
              <td data-label="What: " style={{ overflowWrap: "anywhere" }}>
                {r.method} {r.path}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
