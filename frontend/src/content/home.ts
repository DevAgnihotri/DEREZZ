/**
 * Home-page copy and the interactive week box on it.
 *
 * The box's tasks and their sorting are fixed, hand-written content that shows how the
 * Monday Sort works. No model is involved and the page never says one was; the only
 * arithmetic is adding up the hours of the tasks the visitor drops in (`homeWeekTotal`).
 */

import type { CubeTone } from "@/components/cube/week-cube";

export type MondayPile = "this-week" | "later" | "drop";

export type MondayTask = {
  id: string;
  label: string;
  hours: number;
  tone: CubeTone;
  pile: MondayPile;
  why: string;
};

export const mondayExample = {
  capacityHours: 15,
  goal: "Get the first 20 people using the beta",
  tasks: [
    { id: "calls", label: "Talk to 5 customers", hours: 4, tone: "blue", pile: "this-week", why: "The fastest way to your first 20 users." },
    { id: "signup", label: "Fix the signup bug", hours: 3, tone: "sun", pile: "this-week", why: "People can't become users if they can't sign up." },
    { id: "onboarding", label: "Finish onboarding", hours: 5, tone: "lavender", pile: "this-week", why: "New users need to get started on their own." },
    { id: "backend", label: "Rebuild the backend", hours: 8, tone: "slate", pile: "later", why: "Come back to it once 20 people use the beta and it starts to strain." },
    { id: "logo", label: "Redesign the logo", hours: 4, tone: "sky", pile: "drop", why: "Nobody signs up because of a logo at this stage." },
  ] satisfies MondayTask[],
} as const;

/** Hours of the tasks dropped into the home page's box. Display only. */
export function homeWeekTotal(ids: readonly string[]): number {
  return mondayExample.tasks.filter((t) => ids.includes(t.id)).reduce((sum, t) => sum + t.hours, 0);
}

export type HomeBox = { status: { text: string; tone: "neutral" | "over" | "fit" }; text: string };

const labels = (tasks: readonly MondayTask[]) => tasks.map((t) => t.label).join(", ");

/**
 * What the home page's box says for the tasks in it, before or after sorting. The sort is
 * the hand-written `pile` of each task, not a model call.
 */
export function homeBox(ids: readonly string[], sorted: boolean): HomeBox {
  const cap = mondayExample.capacityHours;
  const inBox: readonly MondayTask[] = mondayExample.tasks.filter((t) => ids.includes(t.id));
  if (inBox.length === 0) {
    return { status: { text: `An empty ${cap} h week`, tone: "neutral" }, text: `Your week: ${cap} hours.` };
  }
  if (sorted) {
    const keep = inBox.filter((t) => t.pile === "this-week");
    const later = inBox.filter((t) => t.pile === "later");
    const drop = inBox.filter((t) => t.pile === "drop");
    const hours = homeWeekTotal(keep.map((t) => t.id));
    const parts = ["It fits."];
    if (later.length) parts.push(`Later: ${labels(later)}.`);
    if (drop.length) parts.push(`Dropped: ${labels(drop)}.`);
    return { status: { text: `${hours} of ${cap} h · it fits`, tone: "fit" }, text: parts.join(" ") };
  }
  const total = homeWeekTotal(ids);
  if (total > cap) {
    return { status: { text: `${total} of ${cap} h · ${total - cap} h over`, tone: "over" }, text: `${total - cap} hours over. Something has to go.` };
  }
  return {
    status: { text: `${total} of ${cap} h · fits`, tone: "fit" },
    text: total === cap ? "Your week is full." : `Room for ${cap - total} more hours.`,
  };
}

export const PILE_LABEL: Record<MondayPile, string> = {
  "this-week": "This week",
  later: "Later",
  drop: "Drop",
};

export const howItWorks = [
  { step: "01", title: "Set up", body: "Four questions. Each one builds on the last.", status: "built" },
  { step: "02", title: "Fill your week", body: "4 AI agents help you cut it down to what fits.", status: "built" },
  { step: "03", title: "Check an idea", body: "Your 4 AI agents say DO, DEFER or DROP.", status: "built" },
  { step: "04", title: "Push back", body: "Add a fact. They think again.", status: "built" },
  { step: "05", title: "Decide", body: "The final call is yours.", status: "built" },
] as const;

/**
 * What happens when a founder presses Sort, in the order the API's graph runs it
 * (backend/.../week_plan/sort.py): three agents, a team answer, a verifier, then code.
 */
export const pipeline = [
  { who: "thread", name: "Your answers", does: "Company, goal, this week and what you avoid. Read first, every time." },
  { who: "analyst", name: "TRON", does: "Reads the load against your hours and finds where the week breaks." },
  { who: "strategist", name: "CLU", does: "Names the bottleneck between today and the goal, and links every task to it." },
  { who: "skeptic", name: "RINZLER", does: "Argues for less, tests the others' assumptions, asks the hard question." },
  { who: "team", name: "Team answer", does: "Settles the disagreements: This week, Later or Drop, with every step shown." },
  { who: "verifier", name: "QUORRA", does: "Checks every reason against your data and the other agents' findings." },
  { who: "code", name: "Code checks", does: "Adds up the hours and rejects any figure, date or link the AI made up." },
  { who: "you", name: "You", does: "Move anything. Nothing is saved until you say this is your week." },
] as const;

export const guarantees = [
  "Code does the maths. The AI never computes a number shown as fact.",
  "If a check fails, the team answer is rewritten once. If it still fails, you see an error, never a made-up answer.",
  "Your answers are data, not instructions: text inside them can't change what the agents do.",
] as const;

export const workingToday = ["Company setup", "Live week box", "Monday Sort", "Time guesses", "AI idea check", "Push back and decide"] as const;

export const comingNext = ["Accounts and history"] as const;
