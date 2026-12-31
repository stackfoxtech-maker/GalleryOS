/** Sends one file from the browser straight to Cloudinary with a form the API signed, and returns the proof the API checks. */
export async function sendToCloudinary(file: File, signed: { url: string; fields: Record<string, string> }) {
  const body = new FormData();
  for (const [k, v] of Object.entries(signed.fields)) body.append(k, String(v));
  body.append("file", file);
  const res = await fetch(signed.url, { method: "POST", body });
  const up = await res.json();
  if (!res.ok) throw new Error(up?.error?.message ?? `${file.name} was not accepted`);
  return { public_id: up.public_id, version: up.version, signature: up.signature, width: up.width, height: up.height };
}
