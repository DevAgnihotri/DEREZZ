import { expect, test } from "@playwright/test";

import { WEB_NO_API_URL } from "./env";
import { fillIntake, formAlert } from "./support";

// This web server's public API address is a closed port. A browser reports this as a
// generic network interruption, so a write's outcome is unknown even though the test
// fixture knows the port is closed.
test.use({ baseURL: WEB_NO_API_URL });

test("API unavailable: the intake reports uncertainty and keeps the answers", async ({ page }) => {
  await page.goto("/intake");
  await fillIntake(page);
  await page.getByRole("button", { name: "Create draft" }).click();

  const alert = formAlert(page);
  await expect(alert).toContainText("We can't tell whether your draft was created");
  await expect(alert).toContainText("Your answers are still in the form");
  await expect(page).toHaveURL(/\/intake$/);
  await expect(page.getByRole("definition").getByText("LaunchPad AI", { exact: true })).toBeVisible();
});

test("API unavailable: context pages show a load error, never a draft or a result", async ({ page }) => {
  const id = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";

  await page.goto(`/intake/${id}`);
  await expect(page.getByRole("heading", { name: "We couldn't load this strategic context." })).toBeVisible();
  await expect(page.getByText(/^Version \d/)).toHaveCount(0);

  await page.goto(`/intake/${id}/capacity`);
  await expect(page.getByRole("heading", { name: "We couldn't load this context." })).toBeVisible();
  await expect(page.getByRole("button", { name: "Check capacity" })).toHaveCount(0);
});
