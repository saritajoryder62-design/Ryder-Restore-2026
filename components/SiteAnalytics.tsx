"use client";

import { Analytics } from "@vercel/analytics/next";

// Vercel's visit counter, without the part of the address after "?" //
// A /manage link carries the guest's booking reference and email there.

export function SiteAnalytics() {
  return <Analytics beforeSend={(event) => ({ ...event, url: event.url.split(/[?#]/)[0] })} />;
}
