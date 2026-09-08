import { NextResponse, type NextRequest } from "next/server";
import type Stripe from "stripe";
import { getStripe, stripeConfigured } from "@/lib/stripe/client";
import { confirmAndNotify } from "@/lib/stripe/payments";

/**
 * Stripe webhook. The signature is the only thing that authenticates this
 * route, so the raw body must be verified before a single field is trusted.
 *
 * Anything other than a 2xx makes Stripe retry, so genuine failures return 500
 * on purpose — a payment that did not get recorded should be tried again.
 */

export async function POST(request: NextRequest) {
  if (!stripeConfigured() || !process.env.STRIPE_WEBHOOK_SECRET) {
    return NextResponse.json({ error: "Stripe is not configured" }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return NextResponse.json({ error: "No signature" }, { status: 400 });

  const payload = await request.text();

  let event: Stripe.Event;
  try {
    event = getStripe().webhooks.constructEvent(
      payload,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET,
    );
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error("[stripe] signature verification failed:", message);
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const checkout = event.data.object as Stripe.Checkout.Session;
        const booking = await confirmAndNotify(checkout.id, checkout);
        console.log("[stripe] confirmed", booking?.reference ?? "(not paid yet)");
        break;
      }

      // The hold expires by itself, so nothing to undo — just leave a trail.
      case "checkout.session.expired":
      case "checkout.session.async_payment_failed": {
        const checkout = event.data.object as Stripe.Checkout.Session;
        console.log("[stripe]", event.type, checkout.client_reference_id ?? checkout.id);
        break;
      }

      default:
        break;
    }
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    console.error("[stripe] handling", event.type, "failed:", message);
    return NextResponse.json({ error: "Handler failed" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
