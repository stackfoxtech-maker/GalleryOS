import { apiFile } from "../../../../../lib/console";

/** GSTR-1, Tally or Zoho files of a month, as a zip. */
export async function GET(req: Request, { params }: { params: Promise<{ kind: string }> }) {
  const query = new URL(req.url).searchParams;
  const gstin = query.get("gstin");
  return apiFile(`/v1/reports/tax/${encodeURIComponent(query.get("month") ?? "")}/${encodeURIComponent((await params).kind)}${gstin ? `?gstin=${encodeURIComponent(gstin)}` : ""}`, "/app/tax");
}
