"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { SEATS_PER_SESSION, type Booking, type LocationId, type Session } from "@/lib/data";
import type { BookingRow } from "@/lib/supabase/types";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: string };

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function refreshRoster() {
  revalidatePath("/");
  revalidatePath("/book");
  revalidatePath("/admin");
}

/** Turn the exceptions raised by book_seats() into something a guest can read. */
function bookingError(message: string) {
  if (message.includes("NOT_ENOUGH_SEATS")) {
    return "Those seats went while you were filling in the form. Pick another slot.";
  }
  if (message.includes("SESSION_CLOSED")) return "That session has been closed.";
  if (message.includes("SESSION_PAST")) return "That session has already run.";
  if (message.includes("SESSION_NOT_FOUND")) return "That session is no longer on the roster.";
  return "We could not save that booking. Try again in a moment.";
}

export async function bookSeats(input: {
  sessionId: string;
  name: string;
  email: string;
  phone: string;
  seats: number;
}): Promise<ActionResult<Booking>> {
  const name = input.name?.trim() ?? "";
  const email = input.email?.trim().toLowerCase() ?? "";
  const phone = input.phone?.trim() ?? "";
  const seats = Number(input.seats);

  if (name.length < 2) return { ok: false, error: "Tell us who the booking is for." };
  if (!EMAIL_RE.test(email)) return { ok: false, error: "We need a valid email for your receipt." };
  if (phone.replace(/\D/g, "").length < 8) return { ok: false, error: "Add a contact number." };
  if (!Number.isInteger(seats) || seats < 1 || seats > SEATS_PER_SESSION) {
    return { ok: false, error: "Choose between 1 and 8 seats." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("book_seats", {
    p_session_id: input.sessionId,
    p_name: name,
    p_email: email,
    p_phone: phone,
    p_seats: seats,
  });

  if (error) return { ok: false, error: bookingError(error.message) };

  const row = (Array.isArray(data) ? data[0] : data) as BookingRow | null;
  if (!row) return { ok: false, error: "We could not save that booking. Try again in a moment." };

  refreshRoster();

  return {
    ok: true,
    data: {
      id: row.id,
      sessionId: row.session_id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      seats: row.seats,
      status: row.status,
      reference: row.reference,
    },
  };
}

/** Admin-only below. RLS is the real gate; these checks just fail politely. */
async function requireAdmin() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;
  return supabase;
}

export async function refundBooking(bookingId: string): Promise<ActionResult<null>> {
  const supabase = await requireAdmin();
  if (!supabase) return { ok: false, error: "Sign in to change bookings." };

  const { error } = await supabase
    .from("bookings")
    .update({ status: "refunded" })
    .eq("id", bookingId);

  if (error) return { ok: false, error: error.message };
  refreshRoster();
  return { ok: true, data: null };
}

export async function setSessionStatus(
  sessionId: string,
  status: Session["status"],
): Promise<ActionResult<null>> {
  if (status !== "open" && status !== "closed") {
    return { ok: false, error: "Unknown session status." };
  }

  const supabase = await requireAdmin();
  if (!supabase) return { ok: false, error: "Sign in to change the roster." };

  const { error } = await supabase.from("sessions").update({ status }).eq("id", sessionId);
  if (error) return { ok: false, error: error.message };
  refreshRoster();
  return { ok: true, data: null };
}

export async function createSession(input: {
  locationId: LocationId;
  date: string;
  start: string;
}): Promise<ActionResult<Session>> {
  if (!DATE_RE.test(input.date)) return { ok: false, error: "Use a YYYY-MM-DD date." };
  if (!TIME_RE.test(input.start)) return { ok: false, error: "Use a 24-hour HH:MM start time." };

  const supabase = await requireAdmin();
  if (!supabase) return { ok: false, error: "Sign in to add sessions." };

  const id = `${input.locationId}-${input.date}-${input.start.replace(":", "")}`;
  const { data, error } = await supabase
    .from("sessions")
    .insert({
      id,
      location_id: input.locationId,
      date: input.date,
      start_time: input.start,
      capacity: SEATS_PER_SESSION,
      status: "open",
    })
    .select()
    .single();

  if (error) {
    // 23505 is the unique violation on (location_id, date, start_time).
    if (error.code === "23505") return { ok: false, error: "That slot is already on the roster." };
    return { ok: false, error: error.message };
  }

  refreshRoster();
  return {
    ok: true,
    data: {
      id: data.id,
      locationId: data.location_id,
      date: data.date,
      start: String(data.start_time).slice(0, 5),
      capacity: data.capacity,
      status: data.status,
    },
  };
}

export async function signIn(email: string, password: string): Promise<ActionResult<null>> {
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });
  // Deliberately vague: never confirm which half of the pair was wrong.
  if (error) return { ok: false, error: "Those details did not match an admin account." };
  revalidatePath("/admin");
  return { ok: true, data: null };
}

export async function signOut(): Promise<ActionResult<null>> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/admin");
  return { ok: true, data: null };
}
