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
  status: "confirmed" | "refunded" | "cancelled";
  reference: string;
  created_at: string;
}
