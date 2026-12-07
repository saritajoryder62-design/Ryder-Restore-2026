"use client";

import { createContext, useContext } from "react";
import {
  keepBookingPayment,
  listBookingChanges,
  refundBookingChange,
  signOut,
} from "@/app/actions";

// Where the admin panels send their requests //
// On /admin this is the real thing: fetch() to the /api/agent routes and the
// server actions. The /demo page swaps in an in-memory stand-in, so every
// button works there without reaching the database, Stripe, email or the AI.

export interface AdminApi {
  /** True on the /demo page. */
  demo: boolean;
  fetch: (url: string, init?: RequestInit) => Promise<Response>;
  listBookingChanges: typeof listBookingChanges;
  keepBookingPayment: typeof keepBookingPayment;
  refundBookingChange: typeof refundBookingChange;
  signOut: () => Promise<unknown>;
}

const LIVE: AdminApi = {
  demo: false,
  fetch: (url, init) => fetch(url, init),
  listBookingChanges,
  keepBookingPayment,
  refundBookingChange,
  signOut,
};

export const AdminApiContext = createContext<AdminApi>(LIVE);

export function useAdminApi() {
  return useContext(AdminApiContext);
}
