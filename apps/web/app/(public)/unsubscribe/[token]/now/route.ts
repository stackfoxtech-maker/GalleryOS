/** The button on the page, and the unsubscribe button that mail programs show (RFC 8058), which sends no cookies. */
export async function POST(_: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params;
  const res = await fetch(`${process.env.API_URL}/v1/public/unsubscribe/${encodeURIComponent(token)}`, { method: "POST", cache: "no-store" });
  if (!res.ok) return new Response("Not found", { status: res.status === 404 ? 404 : 502 });
  return new Response(null, { status: 303, headers: { location: `/unsubscribe/${encodeURIComponent(token)}?done=1` } });
}
