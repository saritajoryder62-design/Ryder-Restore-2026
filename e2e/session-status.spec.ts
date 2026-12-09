import { test, expect, type Page } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { addDays, endTime, formatDate, formatTime, nzToday } from "../lib/utils";
import { ADMIN_STATE } from "./paths";

// Closing and reopening a session, end to end //
// 1. Admin adds a test session at 11:45 pm, three days out.
// 2. The booking page offers it.
// 3. Admin closes it: the booking page shows it as "Slot closed" and will not take it.
// 4. Admin reopens it: the booking page offers it again.
// The session is deleted afterwards with the service role key, because the
// admin panel has no delete button. It is on the live roster for about a
// minute, at an hour nobody books.
//
// This WRITES to the database the dev server uses. Off unless E2E_WRITE=1.

test.skip(
  !process.env.E2E_ADMIN_EMAIL || !process.env.E2E_ADMIN_PASSWORD,
  "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env to test the admin panel.",
);
test.skip(
  process.env.E2E_WRITE !== "1",
  "Adds and deletes a session in the database. Set E2E_WRITE=1 to run.",
);
test.use({ storageState: ADMIN_STATE, timezoneId: "Pacific/Auckland" });

const START = "23:45";
const DATE = addDays(nzToday(), 3);
const TIME_TEXT = formatTime(START); // "11:45 pm"
const DAY_LABEL = formatDate(DATE, { long: true }); // "Tuesday 1 December"

function adminDb() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

let sessionId: string | null = null;

// Removes the test session, but only if no guest has booked it.
async function removeTestSession(id: string) {
  const db = adminDb();
  if (!db) return;
  const { count } = await db
    .from("bookings")
    .select("id", { count: "exact", head: true })
    .eq("session_id", id);
  if (count) {
    console.warn(`[e2e] ${id} has ${count} booking(s), so it was left on the roster.`);
    return;
  }
  const { error } = await db.from("sessions").delete().eq("id", id);
  if (error) console.warn(`[e2e] could not delete ${id}: ${error.message}`);
}

test.afterAll(async () => {
  if (sessionId) await removeTestSession(sessionId);
});

// The admin's row for the test session, in the sheet for its day.
async function adminRow(page: Page) {
  await page.goto("/admin");
  await page.getByRole("button", { name: new RegExp(`^${DAY_LABEL}:`) }).click();
  return page
    .locator("li")
    .filter({ hasText: `${TIME_TEXT} – ${endTime(START)}` })
    .filter({ has: page.getByRole("button", { name: /^(Close|Reopen) bookings$/ }) });
}

// The test session's hour button on the public booking page.
async function bookingSlot(page: Page) {
  await page.goto("/book");
  const form = page.locator("form").filter({ has: page.getByLabel("Full name") });
  await form.getByRole("button", { name: new RegExp(`^${DAY_LABEL},`) }).click();
  return form.locator("button").filter({ hasText: TIME_TEXT }).filter({ hasText: "until" });
}

test("closing a session hides it from guests, reopening brings it back", async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(!adminDb(), "Needs SUPABASE_SERVICE_ROLE_KEY in .env to delete the test session.");

  // Step 1: add the test session from the admin panel //
  await page.goto("/admin");
  await page.getByRole("button", { name: "New session" }).click();
  const form = page.getByRole("form", { name: "Add a session to the roster" });
  const location = form.getByLabel("Location");
  const locationId = await location.locator("option").first().getAttribute("value");
  await location.selectOption(locationId!);
  sessionId = `${locationId}-${DATE}-${START.replace(":", "")}`;

  // Left over from a run that crashed before clean-up.
  await removeTestSession(sessionId);

  await form.getByLabel("Date").fill(DATE);
  await form.getByLabel("Start time").fill(START);
  await form.getByRole("button", { name: "Add to roster" }).click();
  await expect(form.getByRole("status")).toContainText("Added");

  // Step 2: guests can pick it //
  let slot = await bookingSlot(page);
  await expect(slot).toBeEnabled();
  await expect(slot).toContainText("seats left");

  // Step 3: close it, and guests cannot //
  let row = await adminRow(page);
  await row.getByRole("button", { name: "Close bookings" }).click();
  await expect(row.getByRole("button", { name: "Reopen bookings" })).toBeVisible();
  await expect(row.getByText("Slot closed")).toBeVisible();

  slot = await bookingSlot(page);
  await expect(slot).toBeDisabled();
  await expect(slot).toContainText("Slot closed");

  // Step 4: reopen it, and guests can again //
  row = await adminRow(page);
  await row.getByRole("button", { name: "Reopen bookings" }).click();
  await expect(row.getByRole("button", { name: "Close bookings" })).toBeVisible();

  slot = await bookingSlot(page);
  await expect(slot).toBeEnabled();
  await expect(slot).toContainText("seats left");
});
