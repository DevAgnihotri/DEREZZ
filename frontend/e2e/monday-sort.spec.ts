import { expect, test, type Page } from "@playwright/test";

import { createConfirmedContext, createDraft, horizontalOverflow } from "./support";

/**
 * The Monday Sort. The suite's API has no model key (playwright.config.ts), so no model
 * is ever called: these tests cover the live totals (the capacity engine, no AI), the
 * "AI off" state, sorting by hand, the over-capacity guard, approval and the hand-off to
 * the initiative review (through sessionStorage, never the URL). The AI guess and sort answers are covered by API tests with a
 * fake model (backend/tests/test_week_plan.py) and by unit tests of their shapes.
 */

async function addTask(page: Page, n: number, title: string, hours: string) {
  if (n > 1) await page.getByRole("button", { name: "Add a task" }).click();
  await page.getByLabel(`Task ${n}`, { exact: true }).fill(title);
  await page.getByLabel(`Hours for task ${n}`, { exact: true }).fill(hours);
}

const totals = (page: Page) => page.locator("aside [aria-live=polite]");

test("a confirmed setup opens the Monday Sort, and AI-off still lets the founder sort", async ({ page, request }) => {
  const context = await createConfirmedContext(request);
  await page.goto(`/intake/${context.id}`);
  await page.getByRole("link", { name: "Plan my week (Monday Sort)" }).click();

  await expect(page).toHaveURL(`/week/${context.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Too much to do? Let's find a week that fits." })).toBeVisible();
  await expect(page.getByText("20 beta users")).toBeVisible();
  await expect(page.getByText("The AI is switched off on this server, so it can't sort for you.")).toBeVisible();

  // An unknown estimate: the total is a minimum and the sort waits for hours.
  await addTask(page, 1, "Talk to 5 customers", "4");
  await page.getByRole("button", { name: "Add a task" }).click();
  await page.getByLabel("Task 2", { exact: true }).fill("Redesign the logo");
  await expect(totals(page)).toHaveText(/Everything together: at least 4 h of work for your 15 h week\. It fits\. 1 task\(s\) have no hours yet/i);
  await expect(page.getByText("1 task has no hours yet.")).toBeVisible();
  await expect(page.getByRole("button", { name: /Guess the missing hours/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Sort my week with/ })).toBeDisabled();

  // The founder fills in the hours; the engine's totals follow.
  await page.getByLabel("Hours for task 2", { exact: true }).fill("4");
  await addTask(page, 3, "Rebuild the backend", "8");
  await expect(totals(page)).toHaveText("Everything together: 16 h of work for your 15 h week, 1 h too much.");
  await expect(page.getByRole("button", { name: /Sort my week with/ })).toBeDisabled();

  await page.getByRole("button", { name: "I'll sort it myself" }).click();
  await expect(page.getByRole("heading", { name: "Sort your week." })).toBeFocused();

  // Everything starts in This week: over capacity, so the founder can't accept yet.
  await expect(totals(page)).toHaveText("This week: 16 h of 15 h, 1 h over. Move something to Later or Drop.");
  await expect(page.getByRole("button", { name: "This is my week" })).toBeDisabled();

  // Moving and re-estimating: totals are recalculated by the API each time.
  const logo = page.getByRole("group", { name: "Where Redesign the logo goes" });
  await logo.getByRole("button", { name: "Drop", exact: true }).click();
  // The card animates across piles; briefly both copies exist, so look for the pressed one.
  await expect(logo.getByRole("button", { name: "Drop", exact: true, pressed: true })).toBeVisible();
  await expect(logo).toHaveCount(1);
  await expect(totals(page)).toHaveText("This week: 12 h of 15 h, 3 h free. Later: 0 h. Drop: 4 h.");
  await page.getByRole("group", { name: "Where Rebuild the backend goes" }).getByRole("button", { name: "Later", exact: true }).click();
  await expect(totals(page)).toHaveText("This week: 4 h of 15 h, 11 h free. Later: 8 h. Drop: 4 h.");
  await page.getByRole("button", { name: "More hours for Talk to 5 customers" }).click();
  await expect(totals(page)).toHaveText("This week: 5 h of 15 h, 10 h free. Later: 8 h. Drop: 4 h.");

  // Explicit approval. Focus follows every step change, after the exit animation.
  await page.getByRole("button", { name: "This is my week" }).click();
  await expect(page.getByRole("heading", { name: "Your week is set. Protect it." })).toBeFocused();
  await expect(page.getByText("Not saved yet")).toBeVisible();
  await page.getByRole("button", { name: "Change my week" }).click();
  await expect(page.getByRole("heading", { name: "Sort your week." })).toBeFocused();
  await page.getByRole("button", { name: "Back to my list" }).click();
  await expect(page.getByRole("heading", { name: "What's on your plate?" })).toBeFocused();
  await page.getByRole("button", { name: "I'll sort it myself" }).click();
  await expect(page.getByRole("heading", { name: "Sort your week." })).toBeFocused();
  await page.getByRole("button", { name: "This is my week" }).click();
  await expect(page.getByRole("heading", { name: "Your week is set. Protect it." })).toBeFocused();

  // The hand-off to an initiative review: no task data in the URL.
  await page.getByRole("link", { name: "Check a new idea against this week" }).click();
  await expect(page).toHaveURL(`/review/${context.id}?from=monday`);
  await expect(page.getByText(/From your Monday Sort/)).toBeVisible();
  await expect(page.getByLabel("Task 1", { exact: true })).toHaveValue("Talk to 5 customers");
  await expect(page.getByLabel("Hours", { exact: true }).first()).toHaveValue("5");
  await expect(page.getByText("5 h planned of 15 h, so 10 h free.")).toBeVisible();

  // One visit only: a reload says so rather than refilling the form.
  await page.reload();
  await expect(page.getByText(/could not be carried over/)).toBeVisible();
  await expect(page.getByLabel("Task 1", { exact: true })).toHaveValue("");
});

test("a task in Later can be sent for a full second opinion", async ({ page, request }) => {
  const context = await createConfirmedContext(request);
  await page.goto(`/week/${context.id}`);
  await addTask(page, 1, "Talk to 5 customers", "4");
  await addTask(page, 2, "Rebuild the backend", "8");
  await page.getByRole("button", { name: "I'll sort it myself" }).click();
  await page.getByRole("group", { name: "Where Rebuild the backend goes" }).getByRole("button", { name: "Later", exact: true }).click();
  await page.getByRole("link", { name: "Not sure? Get a full second opinion" }).click();

  await expect(page).toHaveURL(`/review/${context.id}?from=monday`);
  await expect(page.getByText(/Rebuild the backend is the idea to check/)).toBeVisible();
  await expect(page.getByLabel("Task 1", { exact: true })).toHaveValue("Talk to 5 customers");
  await page.getByRole("button", { name: /Next: your idea/ }).click();
  await expect(page.getByLabel("What is the idea, in a few words?")).toHaveValue("Rebuild the backend");
});

test("invalid hours are refused by the API and shown on the task", async ({ page, request }) => {
  const context = await createConfirmedContext(request);
  await page.goto(`/week/${context.id}`);
  await addTask(page, 1, "Talk to 5 customers", "4");
  await addTask(page, 2, "Fix the signup bug", "1.3");
  await expect(page.getByLabel("Hours for task 2", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(totals(page)).toHaveText("Fix the marked task to see your totals.");

  // The founder corrects it; the mark clears and the engine's totals return.
  await page.getByLabel("Hours for task 2", { exact: true }).fill("1.25");
  await expect(page.getByLabel("Hours for task 2", { exact: true })).not.toHaveAttribute("aria-invalid", "true");
  await expect(totals(page)).toHaveText("Everything together: 5.25 h of work for your 15 h week. It fits.");
});

test("a draft setup must be confirmed before planning a week", async ({ page, request }) => {
  const draft = await createDraft(request);
  await page.goto(`/week/${draft.id}`);
  await expect(page.getByRole("heading", { level: 1, name: "Confirm your setup first." })).toBeVisible();
  await page.getByRole("link", { name: "Check and confirm my setup" }).click();
  await expect(page).toHaveURL(`/intake/${draft.id}`);
});

for (const width of [375, 1440]) {
  test(`the Monday Sort has no horizontal overflow at ${width}px`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const context = await createConfirmedContext(request);
    await page.goto(`/week/${context.id}`);
    await addTask(page, 1, "Talk to 5 customers", "4");
    await addTask(page, 2, "A task with a rather long name that has to wrap on a small phone", "8");
    expect(await horizontalOverflow(page), "list").toBeLessThanOrEqual(0);
    await page.getByRole("button", { name: "I'll sort it myself" }).click();
    await expect(page.getByRole("heading", { name: "Sort your week." })).toBeVisible();
    expect(await horizontalOverflow(page), "sorted").toBeLessThanOrEqual(0);
  });
}

test("a task carries the founder's own words and a must-do pin into the sort", async ({ page, request }) => {
  const context = await createConfirmedContext(request);
  await page.goto(`/week/${context.id}`);

  await addTask(page, 1, "Julie's task", "3");
  await page.getByLabel("Your note on task 1", { exact: true }).fill("Her launch is Friday and I promised to help");
  const pin = page.getByRole("button", { name: "Must do task 1 this week" });
  await expect(pin).toHaveAttribute("aria-pressed", "false");
  await pin.click();
  await expect(pin).toHaveAttribute("aria-pressed", "true");
  // Typed in lowercase; every answer starts with a capital letter.
  await addTask(page, 2, "gym", "2");
  await expect(page.getByLabel("Task 2", { exact: true })).toHaveValue("Gym");
  await page.getByLabel("Your note on task 2", { exact: true }).fill("twice, with Sam");
  await expect(page.getByLabel("Your note on task 2", { exact: true })).toHaveValue("Twice, with Sam");
  await page.getByLabel("Your note on task 2", { exact: true }).fill("");

  await page.getByRole("button", { name: "I'll sort it myself" }).click();
  const julie = page.getByRole("listitem").filter({ hasText: "Julie's task" });
  await expect(julie.getByText("Must do", { exact: true })).toBeVisible();
  await expect(julie.getByText("Her launch is Friday and I promised to help")).toBeVisible();
  // Gym has no note and no pin: nothing is shown for it.
  await expect(page.getByRole("listitem").filter({ hasText: "Gym" }).getByText("Your note:")).toHaveCount(0);
});
