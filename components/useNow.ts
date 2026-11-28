"use client";

import { useEffect, useState } from "react";

/**
 * The current time, refreshed every `intervalMs`, so a page left open moves a
 * slot from "open" to "bookings closed" on its own. Null until the component
 * has mounted: the server and the first browser render then agree, and React
 * does not warn about a hydration mismatch.
 */
export function useNow(intervalMs = 15_000) {
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const id = window.setInterval(tick, intervalMs);
    return () => window.clearInterval(id);
  }, [intervalMs]);

  return now;
}
