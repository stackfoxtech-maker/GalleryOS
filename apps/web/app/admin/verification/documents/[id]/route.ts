import { apiFile } from "../../../../../lib/console";

/** Shows one document in the browser. The API took only files that are a PDF, JPEG or PNG by their bytes, and nosniff keeps it so. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await apiFile(`/v1/admin/documents/${encodeURIComponent(id)}`, new URL(request.url).pathname);
  if (res.ok) {
    res.headers.set("content-disposition", "inline");
    res.headers.set("x-content-type-options", "nosniff");
  }
  return res;
}
