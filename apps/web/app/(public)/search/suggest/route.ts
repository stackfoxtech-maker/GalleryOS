import type { NextRequest } from "next/server";
import { publicApi } from "../../../../lib/public";

/** The search box's suggestions, from this site's own address so the browser never needs the API's. */
export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams.get("q") ?? "";
  return Response.json((await publicApi(`/search/suggest?q=${encodeURIComponent(q)}`)) ?? [], { headers: { "Cache-Control": "public, max-age=60" } });
}
