/**
 * Supabase publishable credentials.
 *
 * Newer Supabase projects issue a "publishable" key (sb_publishable_...) where
 * older ones issued the anon JWT. Either is safe in the browser and either is
 * accepted here, so a project set up under the new naming works unchanged.
 */

function readKey() {
  return (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/** True when both halves are present. Callers fall back to seed data when not. */
export function supabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && readKey());
}

/** Fail loudly at boot rather than with a confusing 401 at the first query. */
export function supabaseEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = readKey();

  if (!url || !key) {
    throw new Error(
      "Supabase is not configured. Copy .env.example to .env.local and fill in " +
        "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.",
    );
  }

  return { url, key };
}
