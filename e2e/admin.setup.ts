import { test as setup, expect } from "@playwright/test";

// Signs in once as the admin and saves the cookies, so admin.spec.ts starts
// already signed in. Skipped when the credentials are not in .env.

import { ADMIN_STATE } from "./paths";

setup("sign in as admin", async ({ page }) => {
  const email = process.env.E2E_ADMIN_EMAIL;
  const password = process.env.E2E_ADMIN_PASSWORD;
  setup.skip(!email || !password, "Set E2E_ADMIN_EMAIL and E2E_ADMIN_PASSWORD in .env to test the admin panel.");

  await page.goto("/admin/login");
  await page.getByLabel("Email").fill(email!);
  await page.getByRole("textbox", { name: "Password" }).fill(password!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole("heading", { name: "The roster" })).toBeVisible();

  await page.context().storageState({ path: ADMIN_STATE });
});
