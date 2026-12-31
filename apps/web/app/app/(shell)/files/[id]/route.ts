import { apiFile } from "../../../../../lib/console";

/** A file kept with a work, an artist or a contact. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiFile(`/v1/files/${encodeURIComponent((await params).id)}`, "/app");
}
