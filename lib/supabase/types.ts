/** Row shapes as they come back from Postgres — snake_case, unlike the UI types. */

export interface LocationRow {
  id: string;
  name: string;
  region: string;
  meet_point: string;
  blurb: string;
  image: string;
  sort_order: number;
}

export interface SessionRow {
  id: string;
  location_id: string;
  date: string;
  start_time: string;
  capacity: number;
  status: "open" | "closed";
}

export interface AvailabilityRow {
  session_id: string;
  location_id: string;
  date: string;
  start_time: string;
  capacity: number;
  status: "open" | "closed";
  seats_taken: number;
  seats_left: number;
}

export interface BookingRow {
  id: string;
  session_id: string;
  name: string;
  email: string;
  phone: string;
  seats: number;
  status: "pending" | "confirmed" | "refunded" | "cancelled";
  reference: string;
  created_at: string;
  /** Payment columns — null on bookings made before Stripe was switched on. */
  stripe_session_id?: string | null;
  stripe_payment_intent?: string | null;
  amount_cents?: number | null;
  paid_at?: string | null;
  refunded_at?: string | null;
  /** Only set while a booking is 'pending': when the seat hold lapses. */
  expires_at?: string | null;
  /** True on the daily health check's test bookings. Absent before agent_pipeline.sql. */
  is_synthetic?: boolean;
}
