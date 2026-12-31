import { config } from "../config.js";
import { fileType } from "../platform/rules.js";
import { text } from "./input.js";
import { threatIn } from "./malware.js";
import { invalid, Problem } from "./problem.js";

export interface NewFile {
  name: string;
  data: Buffer;
}

/** {file_name, content}, the content as base64, up to 3 MB. */
export function parseFile(value: unknown): NewFile {
  const file = value as Record<string, unknown> | null | undefined;
  if (typeof file?.content !== "string") invalid("file.content is required");
  const data = Buffer.from(file.content, "base64");
  if (!data.length || data.length > 3 * 1024 * 1024) invalid("the file must be up to 3 MB");
  return { name: text("file.file_name", file.file_name, 200, true)!, data };
}

/** Whether files can be taken at all: without a scanner none may (S-ACC-04 "attachments are scanned before delivery"). */
export const filesOn = () => config.clamav !== null;

/** The file as it may be stored. Its type is what its bytes say, whatever its name does. */
export async function checked(file: NewFile) {
  if (!config.clamav) throw new Problem(409, "files_off", "Files cannot be added yet");
  const mime = fileType(file.data);
  if (!mime) throw new Problem(400, "invalid_file", "The file must be a PDF, JPEG or PNG");
  const threat = await threatIn(file.data, config.clamav).catch(() => {
    throw new Problem(409, "scanner_down", "We could not check the file", "Go on without it, or try again later");
  });
  if (threat) throw new Problem(422, "file_refused", "This file is not safe", "Our malware check found something in it, so we did not keep it");
  return { ...file, mime };
}
