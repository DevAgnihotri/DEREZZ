import { expect, test, type Page } from "@playwright/test";

import { createConfirmedContext, formAlert, resultValue } from "./support";

const WEEK = "2026-W49";
const LAUNCHPAD_EXISTING: [string, string][] = [
  ["Onboarding flow", "4"],
  ["User interviews", "5"],
  ["Beta signup page", "3"],
];

async function fillScenario(page: Page, existing: [string, string][], proposal: [string, string]) {
  await page.getByLabel("Week to check", { exact: true }).fill(WEEK);
  for (const [i, [description, hours]] of existing.entries()) {
    await page.getByLabel(`Existing commitment ${i + 1}: What is the work?`, { exact: true }).fill(description);
    await page.getByLabel(`Existing commitment ${i + 1}: Hours this week`, { exact: true }).fill(hours);
  }
  await page.getByLabel("Proposed commitment: What is the work?", { exact: true }).fill(proposal[0]);
  await page.getByLabel("Proposed commitment: Hours this week", { exact: true }).fill(proposal[1]);
}

test("LaunchPad AI capacity: 15 h available, 12 h existing, 10 h proposed, 7 h short", async ({ page, request }) => {
  const context = await createConfirmedContext(request);
  await page.goto(`/intake/${context.id}/capacity`);
  await fillScenario(page, LAUNCHPAD_EXISTING, ["Backend migration", "10"]);
  await page.getByRole("button", { name: "Check capacity" }).click();

  await expect(page.getByRole("heading", { name: "Capacity facts" })).toBeVisible();
  await expect(resultValue(page, "Weekly capacity")).toHaveText("15 h");
  await expect(resultValue(page, "Existing commitments")).toHaveText("12 h");
  await expect(resultValue(page, "Proposed commitment")).toHaveText("10 h");
  await expect(resultValue(page, "Total with the proposal")).toHaveText("22 h");
  await expect(resultValue(page, "Total over capacity")).toHaveText("7 h");
  await expect(resultValue(page, "Over capacity added by the proposal")).toHaveText("7 h");
  await expect(resultValue(page, "Existing work to displace for it to fit")).toHaveText("7 h");
  await expect(page.getByRole("status")).toHaveText(
    /^Capacity facts updated for week 2026-W49\. Total over capacity: 7 h\./,
  );
  // Facts only: no verdict is made and the inputs stay in the form.
  await expect(page.getByText("These are facts from your own numbers, not a recommendation.")).toBeVisible();
  await expect(page.getByLabel("Existing commitment 2: Hours this week", { exact: true })).toHaveValue("5");

  // Changing an input marks the figures as out of date until the next check.
  await page.getByLabel("Proposed commitment: Hours this week", { exact: true }).fill("2");
  await expect(page.getByRole("heading", { name: "Capacity facts (out of date)" })).toBeVisible();
  await expect(page.getByRole("status")).toHaveText(/^Inputs changed\./);
});

test("invalid capacity input: error on the field, focus moved, values kept", async ({ page, request }) => {
  const context = await createConfirmedContext(request);
  await page.goto(`/intake/${context.id}/capacity`);
  await fillScenario(page, LAUNCHPAD_EXISTING, ["Backend migration", "1.3"]);
  await page.getByRole("button", { name: "Check capacity" }).click();

  await expect(formAlert(page)).toHaveText("Some fields need attention.");
  const hours = page.getByLabel("Proposed commitment: Hours this week", { exact: true });
  await expect(hours).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#proposal_hours-error")).toHaveText("Use quarter hours, for example 1.5 or 2.25.");
  await expect(hours).toBeFocused();
  await expect(hours).toHaveValue("1.3");
  await expect(page.getByLabel("Existing commitment 3: What is the work?", { exact: true })).toHaveValue(
    "Beta signup page",
  );
  await expect(page.getByRole("heading", { name: /Capacity facts/ })).toHaveCount(0);
});
