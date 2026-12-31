import { apiFile } from "../../../../../../lib/console";

/** The audit log, with the filters of the page. */
export async function GET(req: Request) {
  return apiFile(`/v1/audit.csv${new URL(req.url).search}`, "/app/settings/security", "audit-log.csv");
}
