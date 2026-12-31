import { visitorToken } from "../../../../../../lib/visitor";

/** A file from one of the person's conversations. Always a download, never shown inside the site. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const token = await visitorToken();
  if (!token) return new Response("Sign in first", { status: 401 });
  const res = await fetch(`${process.env.API_URL}/v1/me/threads/files/${encodeURIComponent((await params).id)}`, { cache: "no-store", headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) return new Response("Not found", { status: res.status === 401 ? 401 : 404 });
  return new Response(res.body, {
    headers: { "content-type": res.headers.get("content-type")!, "content-disposition": res.headers.get("content-disposition")!, "cache-control": "no-store", "x-content-type-options": "nosniff" },
  });
}
