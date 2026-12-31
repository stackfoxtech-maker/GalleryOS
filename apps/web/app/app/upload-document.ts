import { field } from "./send";

/** A chosen document as the API takes it, or what is wrong with it. */
export async function documentOf(form: FormData): Promise<{ kind: string; file_name: string; content: string } | string> {
  const file = form.get("file");
  if (!(file instanceof File) || !file.size) return "Choose a file.";
  if (file.size > 3 * 1024 * 1024) return "The file is larger than 3 MB.";
  return { kind: field(form, "kind"), file_name: file.name, content: Buffer.from(await file.arrayBuffer()).toString("base64") };
}
