import { expect, test } from "@playwright/test";

import { formAlert, horizontalOverflow } from "./support";

/**
 * The /demo prototype: landing, dashboard, evaluating an initiative, the scripted
 * review with a challenge, the founder's decision and its outcome. No API or model is
 * involved; state lives in the page only.
 */

test("prototype journey: evaluate, review, challenge, override, outcome", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/Decide\s+what\s+not\s+to\s+build\./);
  await expect(page.getByText("Prototype · scripted demo, no AI model called")).toBeVisible();

  // The centerpiece reacts, and says the same thing in words.
  await page.getByRole("button", { name: "Try adding a 10 h backend migration" }).click();
  await expect(page.getByText("Adding the 10-hour migration plans 22 hours against 15: 7 hours over.")).toBeVisible();

  await page.getByRole("link", { name: "Open the prototype" }).first().click();
  await expect(page).toHaveURL(/\/demo\/dashboard$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("3 hours left. Spend them well.");
  await expect(page.getByRole("img", { name: "12 of 15 hours committed, 3 free." })).toBeVisible();

  await page.getByRole("link", { name: "Evaluate an initiative" }).click();
  await expect(page).toHaveURL(/\/demo\/evaluate$/);

  // Validation: missing details are reported and focus goes to the first one.
  await page.getByRole("button", { name: "Get a recommendation" }).click();
  await expect(formAlert(page)).toContainText("Some details are missing");
  await expect(page.getByLabel("Initiative name")).toBeFocused();

  await page.getByRole("button", { name: "Use sample initiative" }).click();
  await page.getByRole("button", { name: "Get a recommendation" }).click();
  await expect(page).toHaveURL(/\/demo\/review$/);
  await expect(page.getByRole("heading", { name: "Sample recommendation: DEFER" })).toBeVisible();
  await expect(page.getByText("Demo · sample AI output · no model called")).toBeVisible();
  await expect(page.getByText("10 h on infrastructure would stop 7 h of beta-recruitment work.")).toBeVisible();

  // Counterevidence the script does not recognise leaves the call alone, and says so.
  await page.getByLabel("Your new information").fill("Investors asked about our infrastructure.");
  await page.getByRole("button", { name: "Re-evaluate" }).click();
  await expect(page.getByText(/doesn’t change the sample call/)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sample recommendation: DEFER" })).toBeVisible();

  // The scripted case revises it, and the revision is labelled.
  await page.getByRole("button", { name: /Use the example/ }).click();
  await page.getByRole("button", { name: "Re-evaluate" }).click();
  await expect(page.getByRole("heading", { name: "Sample recommendation: DO" })).toBeVisible();
  await expect(page.getByText("What changed · simulated re-evaluation")).toBeVisible();

  // Overriding needs a reason; the decision is the founder's.
  const defer = page.getByRole("radio", { name: /^DEFER/ });
  await page.locator("label").filter({ has: defer }).click();
  await expect(defer).toBeChecked();
  await page.getByRole("button", { name: "Record my decision" }).click();
  await expect(formAlert(page)).toContainText("Add a short reason");
  await page.getByLabel(/Why\?/).fill("Try a smaller registration fix first.");
  await page.getByRole("button", { name: "Record my decision" }).click();

  await expect(page).toHaveURL(/\/demo\/outcome$/);
  await expect(page.getByRole("heading", { name: "Your decision: DEFER" })).toBeVisible();
  await expect(page.getByText("You overrode the sample recommendation (DO).")).toBeVisible();
  await expect(page.getByText("12 h of 15 h planned, 3 h free", { exact: true })).toBeVisible();

  // The dashboard lists it, marked as living in this tab only.
  await page.getByRole("link", { name: "Back to dashboard" }).click();
  await expect(page.getByText("Just now · this tab only")).toBeVisible();
});

test("prototype screens have no horizontal overflow at 375 px", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  for (const path of ["/demo", "/demo/dashboard", "/demo/evaluate", "/demo/review", "/demo/outcome"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await horizontalOverflow(page), path).toBe(0);
  }
});
