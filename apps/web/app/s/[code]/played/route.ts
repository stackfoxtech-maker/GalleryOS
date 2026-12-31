/** The browser tells us that a video or voice note on a story page was started (event media_played). */
export async function POST(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const link = new URL(req.url).searchParams.get("link") ?? "";
  await fetch(`${process.env.API_URL}/v1/story/${encodeURIComponent((await params).code)}/played`, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": req.headers.get("user-agent") ?? "" },
    body: JSON.stringify({ link }),
  }).catch(() => undefined); // counting never gets in the visitor's way
  return new Response(null, { status: 204 });
}
