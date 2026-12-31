import { cookies } from "next/headers";
import { ACCESS_COOKIE } from "../../../../../lib/auth";

/** Tells the API that a visitor opened the page, and who when they are signed in: the gallery's own people are not counted. */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const token = (await cookies()).get(ACCESS_COOKIE)?.value;
  await fetch(`${process.env.API_URL}/v1/public/artworks/${encodeURIComponent((await params).slug)}/viewed`, {
    method: "POST",
    headers: { "user-agent": req.headers.get("user-agent") ?? "", ...(token && { authorization: `Bearer ${token}` }) },
  }).catch(() => undefined); // counting never gets in the visitor's way
  return new Response(null, { status: 204 });
}
