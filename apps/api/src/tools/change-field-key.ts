/**
 * Encrypts everything sealed with FIELD_ENCRYPTION_KEY again under a new key, all or nothing (docs/runbooks/incidents.md).
 * Stop the API first: it would go on writing with the old key. SKIP_DAMAGED=1 leaves entries that do not open as they are.
 *   OLD_KEY=… NEW_KEY=… ADMIN_DATABASE_URL=… node dist/tools/change-field-key.js
 */
import pg from "pg";
import { openBytes, seal } from "../common/secret-box.js";

function key(name: string): Buffer {
  const value = process.env[name] ?? "";
  if (!/^[0-9a-fA-F]{64}$/.test(value)) throw new Error(`${name} must be 64 hex characters`);
  return Buffer.from(value, "hex");
}

async function main() {
  const [from, to] = [key("OLD_KEY"), key("NEW_KEY")];
  if (from.equals(to)) throw new Error("NEW_KEY is the old key");
  if (!process.env.ADMIN_DATABASE_URL) throw new Error("ADMIN_DATABASE_URL is not set");
  const db = new pg.Client({ connectionString: process.env.ADMIN_DATABASE_URL });
  await db.connect();
  try {
    await db.query("BEGIN");
    await db.query("SET LOCAL session_replication_role = replica"); // issued invoices and paid accounts are locked by triggers
    // Sealed columns end in _enc, and every one is bound to its row's tenant_id.
    const { rows: columns } = await db.query<{ t: string; c: string }>(
      `SELECT format('%I', c.table_name) AS t, format('%I', c.column_name) AS c FROM information_schema.columns c JOIN information_schema.tables b USING (table_schema, table_name)
        WHERE c.table_schema = 'public' AND c.column_name LIKE '%\\_enc' AND b.table_type = 'BASE TABLE' ORDER BY 1, 2`,
    );
    let [changed, damaged] = [0, 0];
    for (const { t, c } of columns) {
      await db.query(`LOCK TABLE ${t} IN SHARE ROW EXCLUSIVE MODE`);
      const { rows } = await db.query<{ id: string }>(`SELECT id FROM ${t} WHERE ${c} IS NOT NULL ORDER BY id`);
      for (const { id } of rows) {
        const row = (await db.query<{ tenant_id: string; sealed: Buffer }>(`SELECT tenant_id, ${c} AS sealed FROM ${t} WHERE id = $1`, [id])).rows[0]!;
        let plain: Buffer;
        try {
          plain = openBytes(from, row.tenant_id, row.sealed);
        } catch {
          if (++damaged <= 20) console.error(`Does not open with OLD_KEY: ${t}.${c} of ${id}`);
          continue;
        }
        changed++;
        await db.query(`UPDATE ${t} SET ${c} = $2 WHERE id = $1`, [id, seal(to, row.tenant_id, plain)]);
      }
    }
    if (damaged && !(process.env.SKIP_DAMAGED && changed)) throw new Error(`${damaged} of ${changed + damaged} entries do not open. Nothing was changed`);
    await db.query("COMMIT");
    console.log(`${changed} entries changed, ${damaged} left. Set FIELD_ENCRYPTION_KEY to the new key, then start the API`);
  } finally {
    await db.end(); // without COMMIT, everything is undone
  }
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
