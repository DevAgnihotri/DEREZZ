import { expect, type APIRequestContext, type Page } from "@playwright/test";

import { API_URL } from "./env";

/**
 * Synthetic data and setup shared by the browser tests. Each test creates its own
 * strategic context through the API, so tests never share state. The API is called
 * directly only to arrange or inspect data; what is under test happens in the browser.
 */

export type StrategicContext = {
  id: string;
  status: "draft" | "confirmed";
  version: number;
  details: Record<string, unknown> & { weekly_capacity_hours: number; primary_goal: string; team_size: number };
};

/** The LaunchPad AI demo company (synthetic). */
export const LAUNCHPAD = {
  company_name: "LaunchPad AI",
  product_description: "An onboarding assistant for B2B SaaS trials.",
  stage: "pre_seed",
  team_size: 2,
  primary_goal: "20 beta users",
  goal_baseline: "6 beta users",
  putting_off: "Calling the trial users who dropped off; it feels awkward.",
  goal_deadline: null,
  secondary_goals: ["Publish a public changelog"],
  weekly_capacity_hours: 15,
  constraints: ["No paid acquisition before the beta"],
  booked: ["Investor call on Tuesday"],
  week_deadlines: ["Demo for the pilot team on Friday"],
} as const;

export async function createDraft(request: APIRequestContext): Promise<StrategicContext> {
  const response = await request.post(`${API_URL}/strategic-contexts`, { data: LAUNCHPAD });
  expect(response.status()).toBe(201);
  return (await response.json()) as StrategicContext;
}

export async function createConfirmedContext(request: APIRequestContext): Promise<StrategicContext> {
  const draft = await createDraft(request);
  const response = await request.post(`${API_URL}/strategic-contexts/${draft.id}/confirmation`, {
    data: { version: draft.version, confirmed: true },
  });
  expect(response.status()).toBe(200);
  return (await response.json()) as StrategicContext;
}

export async function getContext(request: APIRequestContext, id: string): Promise<StrategicContext> {
  const response = await request.get(`${API_URL}/strategic-contexts/${id}`);
  expect(response.status()).toBe(200);
  return (await response.json()) as StrategicContext;
}

/** Answer the four setup steps, ending on the summary. */
export async function fillIntake(page: Page, overrides: Partial<Record<string, string>> = {}) {
  const v = {
    company: "LaunchPad AI",
    building: "An onboarding assistant for B2B SaaS trials.",
    stage: "Pre-seed",
    team: "2",
    goal: "20 beta users",
    baseline: "6 beta users",
    capacity: "15",
    booked: "Investor call on Tuesday",
    deadlines: "Demo for the pilot team on Friday",
    puttingOff: "Calling the trial users who dropped off; it feels awkward.",
    ...overrides,
  };
  const label = (text: string) => page.getByLabel(text, { exact: true });
  const next = () => page.getByRole("button", { name: /^(Next|Review)$/ }).click();
  // 1. Your company
  await label("What is your company called?").fill(v.company);
  await label("What do you make, and who is it for?").fill(v.building);
  await page.getByRole("radio", { name: new RegExp(`^${v.stage}`) }).check();
  await label("How many people work on it, you included?").fill(v.team);
  await next();
  // 2. Your goal
  await label("What is the one result the company needs next?").fill(v.goal);
  await label("Where are you today on that?").fill(v.baseline);
  await next();
  // 3. Your week: hours, bookings and deadlines together
  await label("How many focused hours do you really have this week?").fill(v.capacity);
  await page.getByLabel(/^What is already booked this week\?/).fill(v.booked);
  await page.getByLabel(/^What has a hard deadline this week\?/).fill(v.deadlines);
  await next();
  // 4. Putting off
  await label("What do you keep putting off, and why?").fill(v.puttingOff);
  await next();
  await expect(page.getByRole("heading", { name: "Check your answers." })).toBeVisible();
}

/** The app's own alert. */
export function formAlert(page: Page) {
  return page.getByRole("alert");
}

/** The value shown next to a label in a <dl> of results. */
export function resultValue(page: Page, label: string) {
  return page.locator("dt", { hasText: new RegExp(`^${label}$`) }).locator("xpath=following-sibling::dd[1]");
}

/** Width of the page's content vs. the viewport: equal when nothing overflows sideways. */
export async function horizontalOverflow(page: Page): Promise<number> {
  return page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
}
