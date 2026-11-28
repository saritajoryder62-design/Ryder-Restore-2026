import { test, expect } from "@playwright/test";
import { ADMIN_STATE } from "./paths";

// Admin panel, signed in. Uses the cookies admin.setup.ts saved.
// Only reads and toggles the UI; nothing is saved, except the optional
// triage run below, which is off unless E2E_RUN_TRIAGE=1.

// Same condition as admin.setup.ts. Checked on the env vars, not the saved
// file, because this runs when the tests are collected, before setup signs in.
test.skip(
  !process.env.E2E_ADMIN_EMAIL || !process.env.E2E_ADMIN_PASSWORD,
  "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env to test the admin panel.",
);
test.use({ storageState: ADMIN_STATE });

test.beforeEach(async ({ page }) => {
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin$/);
});

test("dashboard loads with the 30-day stats", async ({ page }) => {
  await expect(page.getByRole("heading", { name: "The roster" })).toBeVisible();
  const stats = page.getByRole("region", { name: "Next 30 days at a glance" });
  await expect(stats).toBeVisible();
  for (const label of ["Sessions, next 30 days", "Seats booked", "Revenue booked", "Seats filled"]) {
    await expect(stats.getByText(label)).toBeVisible();
  }
  // Seed-roster banner means Supabase keys are missing on the server.
  await expect(page.getByText("Supabase is not configured")).toHaveCount(0);
});

test("navbar shows the Admin link", async ({ page }) => {
  await expect(
    page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Admin" }),
  ).toBeVisible();
});

test("daily check and triage panel is ready", async ({ page }) => {
  const panel = page.getByRole("region", { name: "Daily check and triage" });
  await expect(panel).toBeVisible();
  // Shown instead of the queue when the agent tables are missing.
  await expect(panel.getByText("agent tables are not in the database")).toHaveCount(0);
  await expect(panel.getByRole("heading", { name: /Today.s queue/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Run Daily Check & Triage" })).toBeEnabled();
});

test("Next 30 days and Past tabs switch", async ({ page }) => {
  const upcoming = page.getByRole("tab", { name: "Next 30 days" });
  const past = page.getByRole("tab", { name: "Past" });
  await expect(upcoming).toHaveAttribute("aria-selected", "true");
  await past.click();
  await expect(past).toHaveAttribute("aria-selected", "true");
  await expect(upcoming).toHaveAttribute("aria-selected", "false");
  await upcoming.click();
  await expect(upcoming).toHaveAttribute("aria-selected", "true");
});

test("location filter lists every location", async ({ page }) => {
  const filter = page.getByLabel("Location");
  await expect(filter.locator("option")).not.toHaveCount(1);
  const second = await filter.locator("option").nth(1).getAttribute("value");
  await filter.selectOption(second!);
  await expect(filter).toHaveValue(second!);
  await filter.selectOption("all");
});

test("New session opens and closes the form without saving", async ({ page }) => {
  const toggle = page.getByRole("button", { name: "New session" });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("form", { name: "Add a session to the roster" })).toBeVisible();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("form", { name: "Add a session to the roster" })).toHaveCount(0);
});

test("run daily check and triage from the button", async ({ page }) => {
  test.skip(process.env.E2E_RUN_TRIAGE !== "1", "Writes to the database and calls the AI. Set E2E_RUN_TRIAGE=1 to run.");
  test.setTimeout(120_000);

  const panel = page.getByRole("region", { name: "Daily check and triage" });
  const run = panel.getByRole("button", { name: "Run Daily Check & Triage" });
  const response = page.waitForResponse("**/api/agent/daily-triage", { timeout: 90_000 });
  await run.click();
  expect((await response).status()).toBe(200);
  await expect(run).toBeEnabled({ timeout: 90_000 });
  await expect(panel.getByText("No check run yet")).toHaveCount(0);
});
