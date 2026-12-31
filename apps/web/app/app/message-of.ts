import { field } from "./send";

/** What a message form holds, as the API takes it, or what is wrong with it. */
export async function messageOf(form: FormData): Promise<{ body: string; file?: { file_name: string; content: string } } | string> {
  const file = form.get("file");
  const body = field(form, "body");
  if (!(file instanceof File) || !file.size) return { body };
  if (file.size > 3 * 1024 * 1024) return "The file is larger than 3 MB.";
  return { body, file: { file_name: file.name, content: Buffer.from(await file.arrayBuffer()).toString("base64") } };
}
