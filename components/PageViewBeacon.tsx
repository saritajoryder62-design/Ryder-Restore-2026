"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Tells the server a public page was looked at. Path only, no cookie, no id //

export function PageViewBeacon() {
  const pathname = usePathname();

  useEffect(() => {
    // The dashboard is not a customer page, and local testing is not traffic.
    if (!pathname || pathname.startsWith("/admin")) return;
    if (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1") return;

    const body = new Blob([JSON.stringify({ path: pathname })], { type: "application/json" });
    // sendBeacon does not hold the page up and still goes if the tab is closing.
    navigator.sendBeacon("/api/page-view", body);
  }, [pathname]);

  return null;
}
