import { expect, test } from "@playwright/test";

/**
 * The home page. The suite's API has no model key (playwright.config.ts), so the hero
 * says the AI review is off rather than naming a model. The box's tasks and their sorting
 * are fixed copy; only the hours of the tasks dropped in are added up.
 */

test("tasks drop into the week box, sort, and the main button starts setup", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Every great company said no to almost everything." })).toBeVisible();
  await expect(page.getByText("The AI review is switched off on this server right now.")).toBeVisible();
  await expect(page.getByText(/example|sample/i)).toHaveCount(0);

  await page.getByRole("button", { name: /Talk to 5 customers/ }).click();
  await expect(page.getByText("Room for 11 more hours.")).toBeVisible();
  await page.getByRole("button", { name: "Pour in everything" }).click();
  await expect(page.getByText("9 hours over. Something has to go.")).toBeVisible();
  await page.getByRole("button", { name: "Sort my week" }).click();
  await expect(page.getByText(/^It fits\. Later: Rebuild the backend/)).toBeVisible();
  await page.getByRole("button", { name: "Empty" }).click();
  await expect(page.getByText("Your week: 15 hours.")).toBeVisible();

  await expect(page.getByRole("heading", { name: "Your 4 AI agents." })).toBeVisible();
  await expect(page.getByRole("heading", { name: "RINZLER" })).toBeVisible();
  await page.getByRole("link", { name: "Get started" }).first().click();
  await expect(page).toHaveURL("/intake");
});

test("how it works has its own page", async ({ page }) => {
  await page.goto("/how-it-works");
  await expect(page.getByRole("heading", { level: 1, name: /Five steps/ })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Push back", exact: true })).toBeVisible();
});
