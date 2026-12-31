import { apiFile } from "../../../../../../lib/console";

/** One table of a report, all rows, for a spreadsheet. */
export async function GET(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const { searchParams } = new URL(req.url);
  const key = encodeURIComponent((await params).key);
  const day = (name: string) => (searchParams.get(name) ?? "").replace(/[^0-9-]/g, "");
  return apiFile(`/v1/reports/${key}/csv?${searchParams}`, `/app/reports/${key}`, [key.replace(/[^a-z]/g, ""), day("from"), day("to")].filter(Boolean).join("-") + ".csv");
}
