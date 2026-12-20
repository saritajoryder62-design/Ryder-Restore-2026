import { expect, it } from "vitest";
import nextConfig from "./next.config";

it("sends the security headers on every path", async () => {
  const [rule, ...rest] = await nextConfig.headers!();
  expect(rest).toEqual([]);
  expect(rule.source).toBe("/:path*");
  const sent = Object.fromEntries(rule.headers.map(({ key, value }) => [key, value]));
  expect(sent).toMatchObject({
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  });
  expect(sent["Permissions-Policy"]).toContain("camera=()");
});

it("sends the old guest account page to manage booking", async () => {
  expect(await nextConfig.redirects!()).toEqual([{ source: "/account", destination: "/manage", permanent: false }]);
});
