// Import this first in a test whose code reads the config: CI has no .env, and tests connect to nothing.
for (const name of ["DATABASE_URL", "SUPABASE_URL", "PUBLIC_WEB_URL"]) process.env[name] ??= "http://unused.test";
for (const name of ["NFC_MASTER_KEY", "FIELD_ENCRYPTION_KEY"]) process.env[name] ??= "0".repeat(64);
