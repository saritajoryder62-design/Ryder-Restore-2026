import { test, expect, type Page } from "@playwright/test";

// Public site, signed out. Nothing here writes to the database, sends an
// email or opens a Stripe payment page.

function collectPageErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  return errors;
}

test.describe("home page", () => {
  test("loads without script errors", async ({ page }) => {
    const errors = collectPageErrors(page);
    const response = await page.goto("/");
    expect(response?.status()).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("every nav section exists on the page", async ({ page }) => {
    await page.goto("/");
    for (const id of ["locations", "about", "themes", "expect", "gallery", "faq"]) {
      await expect(page.locator(`section#${id}`)).toBeAttached();
    }
  });

  test("nav link scrolls to its section", async ({ page }) => {
    await page.goto("/");
    const nav = page.getByRole("navigation", { name: "Primary" });
    // A click that lands before React hydrates can be undone by the router, so retry.
    await expect(async () => {
      await nav.getByRole("link", { name: "Gallery" }).click();
      await expect(page).toHaveURL(/#gallery$/, { timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.locator("section#gallery")).toBeInViewport();
  });

  test("FAQ answers open and close", async ({ page }) => {
    await page.goto("/");
    // The first answer starts open, so test the second one.
    const question = page.locator("section#faq").getByRole("button").nth(1);
    await question.scrollIntoViewIfNeeded();
    await expect(question).toHaveAttribute("aria-expanded", "false");
    await question.click();
    await expect(question).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator(`#${await question.getAttribute("aria-controls")}`)).toBeVisible();
    await question.click();
    await expect(question).toHaveAttribute("aria-expanded", "false");
  });

  // Past sessions stay in the roster for the admin, so this guards the public
  // side. Run once without JavaScript, because the bug this catches showed up
  // in the server-rendered HTML before the browser clock took over.
  for (const javaScriptEnabled of [false, true]) {
    test(`every date shown is today or later (JavaScript ${javaScriptEnabled ? "on" : "off"})`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ javaScriptEnabled });
      const page = await context.newPage();
      await page.goto("/");

      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Pacific/Auckland",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());

      const dates = await page.locator("time[datetime]").evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute("datetime") ?? ""),
      );
      for (const date of dates) expect(date >= today, `${date} is before ${today}`).toBe(true);

      await context.close();
    });
  }

  test("Book Session button opens the booking page", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Book Session" }).click();
    await expect(page).toHaveURL(/\/book/);
    await expect(page.getByRole("heading", { name: /Choose your hour/ }).first()).toBeVisible();
  });
});

test.describe("booking page", () => {
  test("pick a day and hour, then the form checks the details", async ({ page }) => {
    await page.goto("/book");

    const form = page.locator("form").filter({ has: page.getByLabel("Full name") });
    const emptyRoster = page
      .getByRole("status")
      .filter({ hasText: /Nothing on the roster for the coming week|No locations on the roster/ });
    await expect(form.or(emptyRoster).first()).toBeVisible();
    test.skip(await emptyRoster.isVisible(), "No sessions on the roster this week.");

    const pay = form.getByRole("button", { name: /^Pay |Choose a session first/ });

    // Step 01: first day that has a session.
    const day = form.locator("button[aria-pressed]:not([disabled])").first();
    await day.click();
    await expect(day).toHaveAttribute("aria-pressed", "true");

    // Step 02: first hour with seats left.
    const hour = form.locator("button:has-text('until'):not([disabled])").first();
    test.skip((await hour.count()) === 0, "Every session that day is full or closed.");
    await hour.click();
    await expect(hour).toHaveAttribute("aria-pressed", "true");
    await expect(pay).toHaveText(/^Pay /);

    // Step 04: empty details are refused before anything is sent to the server.
    await pay.click();
    await expect(form.getByText("Tell us who the booking is for.")).toBeVisible();
    await expect(form.getByText("We need a valid email for your receipt.")).toBeVisible();
    await expect(form.getByText("A contact number, in case the weather turns.")).toBeVisible();
    await expect(page).toHaveURL(/\/book/);
  });

  test("terms and privacy links work", async ({ page }) => {
    for (const path of ["/terms", "/privacy"]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
    }
  });
});

test.describe("guest pages", () => {
  test("manage booking says when a booking is not found", async ({ page }) => {
    await page.goto("/manage");
    await page.getByLabel("Reference").fill("RR-00000");
    await page.getByLabel("Email").fill("e2e-nobody@example.com");
    await page.getByRole("button", { name: "Find booking" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
  });

  test("guests cannot sign in, and the old My bookings page goes to manage booking", async ({ page }) => {
    await page.goto("/account");
    await expect(page).toHaveURL(/\/manage$/);
    await expect(page.getByLabel("Reference")).toBeVisible();
    await expect(page.getByText(/google|my bookings/i)).toHaveCount(0);
  });
});

test.describe("admin is locked when signed out", () => {
  test("/admin redirects to the sign-in page", async ({ page }) => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/login\?next=%2Fadmin/);
    await expect(page.getByRole("form", { name: "Admin sign in" })).toBeVisible();
  });

  test("a wrong password is refused", async ({ page }) => {
    await page.goto("/admin/login");
    await page.getByLabel("Email").fill("e2e-nobody@example.com");
    await page.getByRole("textbox", { name: "Password" }).fill("not-the-password");
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page).toHaveURL(/\/admin\/login/);
  });

  test("agent API routes refuse anonymous calls", async ({ request }) => {
    expect((await request.get("/api/agent/daily-triage")).status()).toBe(401);
    expect((await request.post("/api/agent/daily-triage", { data: {} })).status()).toBe(401);
    expect((await request.post("/api/agent/synthetic-check")).status()).toBe(401);
  });
});

test.describe("admin demo", () => {
  test("opens without signing in, and triage runs on sample data with no network calls", async ({ page }) => {
    const errors = collectPageErrors(page);
    const response = await page.goto("/demo");
    expect(response?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Today’s queue" })).toBeVisible();

    // The demo answers every action in the browser: nothing may reach an API
    // route, except the site-wide page-view counter (production only).
    const apiCalls: string[] = [];
    page.on("request", (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith("/api/") && pathname !== "/api/page-view") apiCalls.push(pathname);
    });

    await page.getByRole("button", { name: "Run Daily Check & Triage" }).click();
    await expect(page.getByRole("status")).toContainText("No AI was called");
    expect(apiCalls).toEqual([]);
    expect(errors).toEqual([]);
  });
});
