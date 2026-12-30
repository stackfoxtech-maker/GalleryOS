// Local runs read apps/api/.env; Railway sets real variables, which win.
try {
  process.loadEnvFile();
} catch (e) {
  if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value.replace(/\/$/, "");
}

// Secure NFC tag keys derive from this, so losing it means re-registering every tag (ADR 0003).
function masterKey(name: string): Buffer {
  const value = required(name);
  if (!/^[0-9a-fA-F]{64}$/.test(value)) throw new Error(`${name} must be 32 bytes as 64 hex characters`);
  return Buffer.from(value, "hex");
}

/** cloudinary://KEY:SECRET@CLOUD_NAME. Optional: without it the API runs, and image uploads answer 503. */
function cloudinary(name: string) {
  const value = process.env[name];
  if (!value) return null;
  const url = new URL(value);
  if (url.protocol !== "cloudinary:" || !url.username || !url.password) throw new Error(`${name} must be cloudinary://KEY:SECRET@CLOUD_NAME`);
  return { cloudName: url.hostname, apiKey: decodeURIComponent(url.username), apiSecret: decodeURIComponent(url.password) };
}

/** Outgoing email. Optional: without SMTP_URL the API runs and emails wait in the outbox. */
function email() {
  return process.env.SMTP_URL ? { smtpUrl: process.env.SMTP_URL, from: required("EMAIL_FROM") } : null;
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: required("DATABASE_URL"),
  supabaseUrl: required("SUPABASE_URL"),
  publicWebUrl: required("PUBLIC_WEB_URL"),
  nfcMasterKey: masterKey("NFC_MASTER_KEY"),
  cloudinary: cloudinary("CLOUDINARY_URL"),
  email: email(),
};
