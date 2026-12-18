import { expect, test } from "@playwright/test";

import { createConfirmedContext, horizontalOverflow } from "./support";

for (const width of [375, 1440]) {
  test(`no horizontal overflow at ${width}px on the intake, review and capacity pages`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const context = await createConfirmedContext(request);

    for (const path of ["/", "/how-it-works", "/intake", `/intake/${context.id}`, `/review/${context.id}`, `/intake/${context.id}/capacity`]) {
      await page.goto(path);
      await expect(page.locator("main")).toBeVisible();
      expect(await horizontalOverflow(page), `overflow on ${path}`).toBeLessThanOrEqual(0);
    }

    // With a result on screen, the widest state of the capacity page.
    await page.getByLabel("Week to check", { exact: true }).fill("2026-W49");
    await page.getByLabel("Existing commitment 1: What is the work?", { exact: true }).fill("Onboarding flow");
    await page.getByLabel("Existing commitment 1: Hours this week", { exact: true }).fill("4");
    await page.getByLabel("Proposed commitment: What is the work?", { exact: true }).fill("Backend migration");
    await page.getByLabel("Proposed commitment: Hours this week", { exact: true }).fill("20");
    await page.getByRole("button", { name: "Check capacity" }).click();
    await expect(page.getByRole("heading", { name: "Capacity facts" })).toBeVisible();
    expect(await horizontalOverflow(page), "overflow with a capacity result").toBeLessThanOrEqual(0);
  });
}
