/**
 * The setup questions and the four steps that group them. Display and navigation only:
 * the API still checks every answer when the draft is created. Type-only imports, so
 * `node --test` can run this file.
 *
 * Four week-first steps (ADR-032), each built on the one before: the company, the one
 * result it needs, the week it has to happen in, and what keeps getting put off. Every
 * answer feeds the Monday Sort's agents directly.
 */

import type { ReviewerRole } from "../review/present";
import type { FieldErrors, FieldName, FormValues } from "./types";

export type CardKind = "text" | "long" | "number" | "stage" | "date";

export type SetupCard = {
  name: FieldName;
  /** A two-word name for summaries. */
  short: string;
  /** The question; the same wording as the draft editor's label. */
  label: string;
  hint?: string;
  kind: CardKind;
  optional?: boolean;
  /** Tap-to-fill answers. */
  picks?: readonly string[];
  placeholder?: string;
  /** The AI agent that relies on this answer most. */
  agent?: ReviewerRole;
};

export const SETUP_CARDS: readonly SetupCard[] = [
  { name: "company_name", short: "Company", label: "What is your company called?", kind: "text", placeholder: "Your company" },
  {
    name: "product_description",
    short: "Building",
    label: "What do you make, and who is it for?",
    hint: "One sentence: who it helps and what it does for them.",
    kind: "long",
    placeholder: "An app that helps dog walkers find new clients.",
    agent: "strategist",
  },
  { name: "stage", short: "Stage", label: "How far along are you?", kind: "stage", agent: "strategist" },
  {
    name: "team_size",
    short: "Team",
    label: "How many people work on it, you included?",
    kind: "number",
    picks: ["1", "2", "3", "5", "10"],
    agent: "analyst",
  },
  {
    name: "primary_goal",
    short: "Goal",
    label: "What is the one result the company needs next?",
    hint: "A number you can check, like 20 paying walkers or €2k a month.",
    kind: "text",
    placeholder: "20 paying walkers",
    agent: "strategist",
  },
  {
    name: "goal_baseline",
    short: "Today",
    label: "Where are you today on that?",
    hint: "Same measure, honest number. 0 is fine.",
    kind: "text",
    placeholder: "6 paying walkers",
    agent: "analyst",
  },
  {
    name: "goal_deadline",
    short: "By",
    label: "By when do you need it?",
    hint: "A real date makes the trade-offs sharper.",
    kind: "date",
    optional: true,
    agent: "strategist",
  },
  {
    name: "weekly_capacity_hours",
    short: "Hours a week",
    label: "How many focused hours do you really have this week?",
    hint: "After meetings, your job, classes and life. Hours you can actually build, sell or ship.",
    kind: "number",
    picks: ["5", "10", "15", "20", "30", "40"],
    agent: "analyst",
  },
  {
    name: "booked",
    short: "Already booked",
    label: "What is already booked this week?",
    hint: "One per line: meetings, calls, your job, promises to people. Leave it empty if the week is clear.",
    kind: "long",
    optional: true,
    placeholder: "Investor call on Tuesday\nPart-time job Thursday and Friday",
    agent: "analyst",
  },
  {
    name: "week_deadlines",
    short: "Deadlines",
    label: "What has a hard deadline this week?",
    hint: "One per line, up to five. Only real dates: someone is waiting, or something stops.",
    kind: "long",
    optional: true,
    placeholder: "Demo for the pilot customer on Friday",
    agent: "analyst",
  },
  {
    name: "putting_off",
    short: "Putting off",
    label: "What do you keep putting off, and why?",
    hint: "Name the task, then the real reason. Awkward, boring, scary: they all count.",
    kind: "long",
    placeholder: "Calling walkers who signed up and left. It feels awkward.",
    agent: "skeptic",
  },
  {
    name: "constraints",
    short: "Not doing",
    label: "What have you decided not to do yet?",
    hint: "One per line, up to five. Like No paid ads, or No new features until 10 users. Your agents hold you to it.",
    kind: "long",
    optional: true,
    agent: "skeptic",
  },
  {
    name: "secondary_goals",
    short: "Other goals",
    label: "Anything else you want to get done?",
    hint: "One per line, up to three. Leave it empty if the one result is enough.",
    kind: "long",
    optional: true,
    agent: "skeptic",
  },
];

/** Each question's card, by field name, so the draft editor asks in the same words. */
export const CARD_BY_NAME = Object.fromEntries(SETUP_CARDS.map((card) => [card.name, card])) as Record<
  FieldName,
  SetupCard
>;

/** A line of copy with some words stressed: plain strings, and `{ em }` for the stressed parts. */
export type Lead = readonly (string | { em: string })[];

export type SetupStep = {
  title: string;
  /**
   * The question this step answers, built from the answers before it, so each step follows
   * from the last: the company sets up the goal, the goal sets up the week, the week sets
   * up what is being avoided.
   */
  lead: (values: FormValues) => Lead;
  /** How these answers change the sort, in one line. */
  why: string;
  /** What the step asks, in a few words, for the thread before it is answered. */
  ask: string;
  agent: ReviewerRole;
  cards: readonly SetupCard[];
  /** Asked only in the draft editor, beside this step's questions: optional detail. */
  later?: readonly SetupCard[];
};

const cards = (...names: FieldName[]) => names.map((name) => CARD_BY_NAME[name]);

const clean = (s: string) => s.trim().replace(/\s+/g, " ");
const lines = (s: string) => s.split(/\r?\n/).map(clean).filter(Boolean);
const clip = (s: string, n = 48) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const stage = (v: FormValues) => STAGE_PHRASES[v.stage as keyof typeof STAGE_PHRASES] ?? null;

/** How a stage reads mid-sentence: "Pawtrail is pre-seed". */
const STAGE_PHRASES = {
  idea: "at the idea stage",
  pre_seed: "pre-seed",
  seed: "at seed",
  series_a_plus: "past Series A",
} as const;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The four setup steps (ADR-032). The goal's deadline, other goals and what you have ruled out are optional, and asked in the draft editor. */
export const SETUP_STEPS: readonly SetupStep[] = [
  {
    title: "Your company",
    ask: "What you make, your stage, your team",
    lead: () => ["Start with the company. Advice for ", { em: "two founders before launch" }, " is not advice for a funded team of ten."],
    why: "Your stage and team set the bar every task is judged against.",
    agent: "strategist",
    cards: cards("company_name", "product_description", "stage", "team_size"),
  },
  {
    title: "Your goal",
    ask: "The one number, and where you are now",
    lead: (v) => {
      const name = clean(v.company_name);
      const where = stage(v);
      if (!name) return ["Now the one result the company needs next, and ", { em: "where it is today" }, "."];
      return [{ em: name }, where ? ` is ${where}. ` : ". ", "What is the one result it needs next, and where is it today?"];
    },
    why: "The gap between today and that number is the yardstick: each task is judged on whether it closes it.",
    agent: "strategist",
    cards: cards("primary_goal", "goal_baseline"),
    later: cards("goal_deadline", "secondary_goals"),
  },
  {
    title: "Your week",
    ask: "Your hours, bookings and deadlines",
    lead: (v) => {
      const from = clean(v.goal_baseline);
      const to = clean(v.primary_goal);
      if (!from || !to) return ["Closing that gap takes time. How much of ", { em: "this week" }, " can you really give it?"];
      return ["Getting from ", { em: clip(from, 32) }, " to ", { em: clip(to, 32) }, " takes time. How much of this week can you really give it, and what is already fixed?"];
    },
    why: "Your hours are the budget, and code does the sums. Hard deadlines go first; bookings break the week into pieces.",
    agent: "analyst",
    cards: cards("weekly_capacity_hours", "booked", "week_deadlines"),
  },
  {
    title: "Putting off",
    ask: "The work you keep avoiding",
    lead: (v) => {
      const hours = clean(v.weekly_capacity_hours);
      const to = clean(v.primary_goal);
      if (!hours || !to) return ["One question left, and it is ", { em: "the honest one" }, "."];
      return ["You have ", { em: `${hours} hours` }, " and ", { em: clip(to, 32) }, " to reach. One question left, and it is the honest one."];
    },
    why: "The task you avoid is often the bottleneck. RINZLER will ask you about it.",
    agent: "skeptic",
    cards: cards("putting_off"),
    later: cards("constraints"),
  },
];

/**
 * What a finished step adds to the picture, in a few words, or null while it is empty.
 * Shown as the thread of answers beside the form, so the founder sees each answer feed the next.
 */
export function stepRecap(index: number, v: FormValues): string | null {
  switch (index) {
    case 0: {
      const team = Number.parseInt(v.team_size, 10);
      const parts = [
        clean(v.company_name),
        STAGE_LABELS_SHORT[v.stage as keyof typeof STAGE_LABELS_SHORT] ?? "",
        Number.isFinite(team) && team > 0 ? plural(team, "person", "people") : "",
      ].filter(Boolean);
      return parts.length ? parts.join(" · ") : null;
    }
    case 1: {
      const from = clean(v.goal_baseline);
      const to = clean(v.primary_goal);
      if (!to) return null;
      return from ? `${clip(from, 24)} → ${clip(to, 24)}` : clip(to);
    }
    case 2: {
      const hours = clean(v.weekly_capacity_hours);
      if (!hours) return null;
      const fixed = [
        lines(v.booked).length ? plural(lines(v.booked).length, "booking") : "",
        lines(v.week_deadlines).length ? plural(lines(v.week_deadlines).length, "deadline") : "",
      ].filter(Boolean);
      return [`${hours} h`, ...fixed].join(" · ");
    }
    case 3: {
      const first = lines(v.putting_off)[0];
      return first ? clip(first) : null;
    }
    default:
      return null;
  }
}

const STAGE_LABELS_SHORT = { idea: "Idea", pre_seed: "Pre-seed", seed: "Seed", series_a_plus: "Series A+" } as const;

/** The index of the last screen: the summary, after every step. */
export const SUMMARY_STEP = SETUP_STEPS.length;

/** Required answers can't be blank; everything else is the API's to judge. */
export function cardProblem(card: SetupCard, value: string): string | null {
  if (card.optional || value.trim() !== "") return null;
  return card.kind === "stage" ? "Pick one to go on." : "Answer this to go on.";
}

/** The first blank required answer in a step, if any. */
export function stepProblem(step: SetupStep, values: FormValues): { name: FieldName; message: string } | null {
  for (const card of step.cards) {
    const message = cardProblem(card, values[card.name]);
    if (message) return { name: card.name, message };
  }
  return null;
}

/** The first step with an API error, and its first field with one. */
export function firstStepWithError(errors: FieldErrors): { step: number; name: FieldName } | null {
  for (const [step, s] of SETUP_STEPS.entries()) {
    const card = s.cards.find((c) => Boolean(errors[c.name]));
    if (card) return { step, name: card.name };
  }
  return null;
}
