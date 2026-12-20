import type { NextConfig } from "next";

/**
 * Sent with every response. Stripe Checkout is a full-page redirect,
 * not a frame or pop-up, so none of these get in its way.
 */
const securityHeaders = [
  // No other site may show ours in a frame (clickjacking).
  { key: "X-Frame-Options", value: "DENY" },
  // Browsers must trust the declared file type, not guess one.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Other sites see only our domain, never a /manage link's reference and email.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Browser features the site does not use.
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    // Guest sign-in is gone; old links and bookmarks go to the reference lookup.
    return [{ source: "/account", destination: "/manage", permanent: false }];
  },
};

export default nextConfig;
