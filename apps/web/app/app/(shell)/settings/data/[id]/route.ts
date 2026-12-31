import { apiFile } from "../../../../../../lib/console";

/** One export, made as it downloads. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiFile(`/v1/exports/${encodeURIComponent((await params).id)}/file`, "/app/settings/data");
}
