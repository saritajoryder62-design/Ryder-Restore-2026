import { test, expect } from "@playwright/test";

// Phone-sized screen: the nav links live in a drawer.

test("menu drawer opens, links work, Escape closes it", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open menu" }).click();

  const drawer = page.getByRole("dialog", { name: "Site menu" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("link", { name: "Manage booking" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();

  await page.getByRole("button", { name: "Open menu" }).click();
  await page.getByRole("dialog", { name: "Site menu" }).getByRole("link", { name: "Manage booking" }).click();
  await expect(page).toHaveURL(/\/manage/);
});

test("booking page fits the screen", async ({ page }) => {
  await page.goto("/book");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
});
