// Demo mode: the recruiter-facing copy of the site //
// DEMO_MODE=1 is set only on the demo deployment, which has its own Supabase
// project with sample data. It changes three things, all on the server:
//   - every outgoing email goes to OWNER_EMAIL, whoever it was addressed to
//   - only Stripe test-mode keys are accepted
//   - a "Demo — sample data" banner shows on every page
// With DEMO_MODE unset, as on the live site, nothing here changes behaviour.
//
// No "server-only" import: these are pure functions of the environment, so the
// unit tests can call them directly. Nothing here reads a secret's value.

type Env = Record<string, string | undefined>;

export function demoMode(env: Env = process.env) {
  const value = env.DEMO_MODE?.trim().toLowerCase();
  return value === "1" || value === "true";
}

interface Addressed {
  to: string;
  subject: string;
}

/**
 * In demo mode, readdress a mail to the owner's inbox and say in the subject who
 * it was meant for. Returns null when demo mode is on but OWNER_EMAIL is not set:
 * the caller must then not send at all, rather than fall back to the real address.
 */
export function demoRecipient<T extends Addressed>(mail: T, env: Env = process.env): T | null {
  if (!demoMode(env)) return mail;

  const owner = env.OWNER_EMAIL?.trim();
  if (!owner) return null;

  return { ...mail, to: owner, subject: `[Demo, to ${mail.to}] ${mail.subject}` };
}

/**
 * In demo mode only test-mode Stripe keys count as configured, so a live key
 * pasted into the demo project by mistake can never take a real payment.
 * Secret keys start sk_test_ / sk_live_, restricted keys rk_test_ / rk_live_.
 */
export function stripeKeyAllowed(key: string | undefined, env: Env = process.env) {
  if (!key) return false;
  if (!demoMode(env)) return true;
  return key.startsWith("sk_test_") || key.startsWith("rk_test_");
}
