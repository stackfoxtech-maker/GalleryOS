import { ApiError, api, getContext } from "../../../../../../lib/console";

/** The rows an import left out, to fix and upload again. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { gallery } = await getContext();
  let csv: string;
  try {
    csv = await api<string>(`/v1/imports/${encodeURIComponent((await params).id)}/failed.csv`, { tenant: gallery?.id });
  } catch (e) {
    if (e instanceof ApiError && e.status < 500) return new Response(e.message, { status: e.status });
    throw e;
  }
  return new Response(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="rows-to-fix.csv"', "cache-control": "no-store" } });
}
