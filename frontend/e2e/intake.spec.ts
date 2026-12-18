import { expect, test } from "@playwright/test";

import { API_URL } from "./env";
import { createDraft, fillIntake, formAlert, getContext, resultValue } from "./support";

const DRAFT_URL = /\/intake\/[0-9a-f-]{36}$/;

test("founder intake: create a draft, edit it, then confirm explicitly", async ({ page, request }) => {
  await page.goto("/intake");
  await fillIntake(page);
  await page.getByRole("button", { name: "Create draft" }).click();

  await expect(page).toHaveURL(DRAFT_URL);
  const id = page.url().split("/").pop() ?? "";
  await expect(page.getByText(/^Version 1 ·/)).toBeVisible();
  await expect(resultValue(page, "Hours a week")).toHaveText("15 h");

  // Unsaved edits block confirmation until they are saved.
  await page.getByLabel("How many focused hours do you really have this week?", { exact: true }).fill("12");
  await expect(page.getByRole("button", { name: "Confirm strategic context" })).toBeDisabled();
  await expect(page.getByText("You have unsaved edits.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(/^Version 2 ·/)).toBeVisible();
  await expect(resultValue(page, "Hours a week")).toHaveText("12 h");

  // Confirmation needs the explicit acknowledgement for the version on screen.
  await page.getByRole("checkbox", { name: /I have reviewed version 2/ }).check();
  await page.getByRole("button", { name: "Confirm strategic context" }).click();
  await expect(page.getByRole("heading", { name: "You're set up. What's competing for your time?" })).toBeVisible();

  const stored = await getContext(request, id);
  expect(stored.status).toBe("confirmed");
  expect(stored.version).toBe(3);
  expect(stored.details.weekly_capacity_hours).toBe(12);
});

test("invalid intake input: the first step with an error opens, focused, and every answer is kept", async ({ page }) => {
  await page.goto("/intake");
  // Values the browser accepts but the API rejects.
  await fillIntake(page, { team: "0", capacity: "0" });
  await page.getByRole("button", { name: "Create draft" }).click();

  await expect(formAlert(page)).toHaveText("Some fields need attention.");
  const team = page.getByLabel("How many people work on it, you included?", { exact: true });
  await expect(team).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator("#team_size-error")).toBeVisible();
  await expect(team).toBeFocused(); // the first invalid field

  await page.getByRole("button", { name: "Go to: Your week" }).click();
  await expect(page.locator("#weekly_capacity_hours-error")).toBeVisible();
  await page.getByRole("button", { name: "Go to: Your company" }).click();
  await expect(page.getByLabel("What is your company called?", { exact: true })).toHaveValue("LaunchPad AI");
  await expect(page.getByRole("radio", { name: /^Pre-seed/ })).toBeChecked();
  await page.getByRole("button", { name: "Go to: Putting off" }).click();
  await expect(page.getByLabel("What do you keep putting off, and why?", { exact: true })).toHaveValue(
    "Calling the trial users who dropped off; it feels awkward.",
  );
  await expect(page).toHaveURL(/\/intake$/);
});

test("a required answer can't be skipped", async ({ page }) => {
  await page.goto("/intake");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.locator("#company_name-error")).toHaveText("Answer this to go on.");
  await expect(page.getByLabel("What is your company called?", { exact: true })).toBeVisible();
});

test("stale version: a save based on an old version is refused and overwrites nothing", async ({ page, request }) => {
  const draft = await createDraft(request);
  await page.goto(`/intake/${draft.id}`);
  await expect(page.getByText(/^Version 1 ·/)).toBeVisible();

  // Someone else saves version 2 while this page still shows version 1.
  const other = await request.put(`${API_URL}/strategic-contexts/${draft.id}`, {
    data: { version: 1, details: { ...draft.details, team_size: 3 } },
  });
  expect(other.status()).toBe(200);

  await page.getByLabel("What is the one result the company needs next?", { exact: true }).fill("25 beta users");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(formAlert(page)).toContainText("This draft has changed since this page loaded");

  const stored = await getContext(request, draft.id);
  expect(stored.version).toBe(2);
  expect(stored.details.team_size).toBe(3);
  expect(stored.details.primary_goal).toBe("20 beta users");
  // What the founder typed is still in the form.
  await expect(page.getByLabel("What is the one result the company needs next?", { exact: true })).toHaveValue("25 beta users");
});
