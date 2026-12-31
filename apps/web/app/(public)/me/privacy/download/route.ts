import { redirect } from "next/navigation";
import { visitorToken } from "../../../../../lib/visitor";

/** Everything about the signed-in person, as a file. Needs a sign-in of the last few minutes. */
export async function GET(): Promise<Response> {
  const token = await visitorToken();
  if (!token) redirect("/auth?next=/me/privacy");
  const res = await fetch(`${process.env.API_URL}/v1/me/export`, { cache: "no-store", headers: { authorization: `Bearer ${token}` } });
  if (res.status === 401) redirect("/auth?next=/me/privacy");
  if (res.status === 403) redirect("/auth?confirm=1&next=/me/privacy");
  if (!res.ok) throw new Error(`export: API returned ${res.status}`);
  return new Response(res.body, { headers: { "content-type": "application/zip", "content-disposition": 'attachment; filename="gallery-os-my-data.zip"', "cache-control": "no-store" } });
}
