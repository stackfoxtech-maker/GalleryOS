import { apiFile } from "../../../../../../lib/console";

/** A file from a conversation of the gallery. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return apiFile(`/v1/threads/files/${encodeURIComponent((await params).id)}`, "/app/inbox");
}
