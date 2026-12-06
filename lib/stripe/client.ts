import "server-only";
import Stripe from "stripe";
import { stripeKeyAllowed } from "@/lib/demo";

/**
 * Stripe lives entirely on the server: the secret key never reaches a browser,
 * and card details never reach this app at all — Checkout is hosted by Stripe.
 */

export const CURRENCY = "nzd";

/** How long a guest has to finish paying before their seats are released. */
export const HOLD_MINUTES = 30;

let stripe: Stripe | null = null;

// In demo mode a live key counts as not configured (lib/demo.ts).
export function stripeConfigured() {
  return stripeKeyAllowed(process.env.STRIPE_SECRET_KEY);
}

export function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  if (!stripeKeyAllowed(key)) throw new Error("Demo mode accepts only a Stripe test-mode key.");
  if (!stripe) stripe = new Stripe(key);
  return stripe;
}

/** Absolute origin for Stripe's return URLs — it will not accept a relative one. */
export function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3003").replace(/\/$/, "");
}
