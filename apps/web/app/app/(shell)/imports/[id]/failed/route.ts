import { apiFile } from "../../../../../../lib/console";

/** The rows an import left out, to fix and upload again. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = encodeURIComponent((await params).id);
  return apiFile(`/v1/imports/${id}/failed.csv`, `/app/imports/${id}`, "rows-to-fix.csv");
}
