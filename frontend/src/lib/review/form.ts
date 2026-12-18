/**
 * The live review form: values ↔ API request, API field errors ↔ inputs, and the words
 * for each failure. Input mapping only: no hours are added up or compared here.
 * Type-only imports plus one pure helper, so `node --test` can run this file directly.
 */

import { hoursValue } from "../capacity/form.ts";
import type { AssessmentRequest, CommitmentIn } from "../capacity/types";
import type { ReviewRequest } from "./types";

export const MAX_EXISTING = 8;

export type CommitmentRow = { description: string; hours: string };
export type InitiativeValues = {
  title: string;
  description: string;
  whyNow: string;
  benefit: string;
  hours: string;
  evidence: string;
};
export type ReviewFormValues = { week: string; existing: CommitmentRow[]; initiative: InitiativeValues };
export type ReviewFieldErrors = Record<string, string>;

export const EMPTY_INITIATIVE: InitiativeValues = {
  title: "",
  description: "",
  whyNow: "",
  benefit: "",
  hours: "",
  evidence: "",
};

/** Synthetic demo data (LaunchPad AI): a 10 h migration on top of 12 h of commitments. */
export const LAUNCHPAD_EXAMPLE: Omit<ReviewFormValues, "week"> = {
  existing: [
    { description: "Onboarding flow", hours: "4" },
    { description: "User interviews", hours: "5" },
    { description: "Beta signup page", hours: "3" },
  ],
  initiative: {
    title: "Backend migration",
    description: "Move the backend to a new framework before the beta.",
    whyNow: "It will be harder to migrate once beta users depend on the current backend.",
    benefit: "A backend that is ready to scale.",
    hours: "10",
    evidence: "",
  },
};

/** One tap adds a task with this name; the founder adds the hours. */
export const TASK_SUGGESTIONS = [
  "Talking to customers",
  "Building the product",
  "Fixing bugs",
  "Marketing and content",
  "Fundraising",
  "Hiring",
  "Admin and email",
] as const;

/**
 * Starter ideas for founders who are not sure what to write. Synthetic; tapping one only
 * fills the form, which the founder can then change.
 */
export const IDEA_STARTERS: { label: string; values: InitiativeValues }[] = [
  { label: "Rebuild the backend", values: LAUNCHPAD_EXAMPLE.initiative },
  {
    label: "Add a pricing page",
    values: {
      title: "Add a pricing page",
      description: "Design and publish a page that shows our plans and prices.",
      whyNow: "Visitors keep asking what it costs before they sign up.",
      benefit: "More visitors turning into sign-ups.",
      hours: "4",
      evidence: "Two people asked about price in last week's calls.",
    },
  },
  {
    label: "Go to an industry event",
    values: {
      title: "Go to a two-day industry event",
      description: "Two days at a regional business event in our field, including travel.",
      whyNow: "Tickets are discounted until Friday.",
      benefit: "Meet possible customers and investors.",
      hours: "16",
      evidence: "",
    },
  },
  {
    label: "Build a feature a customer asked for",
    values: {
      title: "Build a custom export feature",
      description: "Let one customer export their data to a spreadsheet.",
      whyNow: "The customer says they need it before renewing.",
      benefit: "Keep a paying customer.",
      hours: "6",
      evidence: "The request came by email from one customer.",
    },
  },
];

/**
 * The free capacity check behind the live week bar (no AI). Before the idea is written,
 * the proposal is a 0 h placeholder, so only the existing tasks count. Blank task names
 * get a stand-in, so a half-filled row still shows up in the bar.
 */
export function liveCheckRequest(values: ReviewFormValues, contextVersion: number, withIdea: boolean): AssessmentRequest {
  const named: ReviewFormValues = {
    ...values,
    existing: values.existing.map((row, i) =>
      row.description.trim() === "" && row.hours.trim() !== "" ? { ...row, description: `Task ${i + 1}` } : row,
    ),
  };
  const { body } = requestFromValues(named, contextVersion);
  const title = values.initiative.title.trim();
  return {
    context_version: contextVersion,
    week: body.week,
    existing: body.existing,
    proposal: {
      id: "new-idea-under-review",
      description: (withIdea && title) || "Your new idea",
      estimated_hours: withIdea ? body.initiative.estimated_hours : 0,
      week: body.week,
    },
  };
}

/** ISO 8601 week ("2026-W49") of a calendar date, for the default planning week. */
export function isoWeek(date: Date): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day); // the Thursday of this week decides the year
  const year = d.getUTCFullYear();
  const week = Math.ceil(((d.getTime() - Date.UTC(year, 0, 1)) / 86_400_000 + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;

export type WeekChoice = { value: string; label: string };

/** "This week (30 Nov – 6 Dec)" and "Next week (…)": the API still gets ISO weeks. */
export function weekChoices(today: Date): WeekChoice[] {
  const monday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  return ["This week", "Next week"].map((name, i) => {
    const start = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 7 * i);
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
    return { value: isoWeek(start), label: `${name} (${short(start)} – ${short(end)})` };
  });
}

/**
 * Readable, unique ids ("user-interviews") so the reviewers can refer to work by name.
 * The API accepts letters, digits, "-" and "_", starting with a letter or digit, ≤ 40.
 */
export function commitmentIds(descriptions: readonly string[]): string[] {
  const used = new Set<string>();
  return descriptions.map((description, index) => {
    const base =
      description
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32)
        .replace(/-+$/, "") || `item-${index + 1}`;
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  });
}

const isBlank = (row: CommitmentRow) => row.description.trim() === "" && row.hours.trim() === "";
const orNull = (text: string) => (text.trim() === "" ? null : text);

export type MappedReview = {
  body: ReviewRequest;
  /** existing[i] in the request came from form row rowOfExisting[i]. */
  rowOfExisting: number[];
};

export function requestFromValues(values: ReviewFormValues, contextVersion: number): MappedReview {
  const week = values.week.trim();
  const rowOfExisting: number[] = [];
  const rows: CommitmentRow[] = [];
  values.existing.forEach((row, index) => {
    if (isBlank(row)) return;
    rowOfExisting.push(index);
    rows.push(row);
  });
  const ids = commitmentIds(rows.map((r) => r.description));
  const existing: CommitmentIn[] = rows.map((row, i) => ({
    id: ids[i],
    description: row.description,
    estimated_hours: hoursValue(row.hours),
    week,
  }));
  const i = values.initiative;
  return {
    body: {
      context_version: contextVersion,
      week,
      existing,
      initiative: {
        title: i.title,
        description: i.description,
        why_now: i.whyNow,
        expected_benefit: i.benefit,
        estimated_hours: hoursValue(i.hours),
        evidence: orNull(i.evidence),
      },
    },
    rowOfExisting,
  };
}

const INITIATIVE_INPUT: Record<string, keyof InitiativeValues> = {
  title: "title",
  description: "description",
  why_now: "whyNow",
  expected_benefit: "benefit",
  estimated_hours: "hours",
  evidence: "evidence",
};

export const existingInput = (kind: "description" | "hours", row: number) => `existing.${row}.${kind}`;
export const initiativeInput = (name: keyof InitiativeValues) => `initiative.${name}`;

/** The form input an API field path belongs to, or null if it has none. */
export function inputFor(apiField: string, rowOfExisting: readonly number[]): string | null {
  const parts = apiField.split(".");
  if (parts[0] === "week") return "week";
  if (parts[0] === "initiative" && parts.length === 2 && parts[1] in INITIATIVE_INPUT) {
    return initiativeInput(INITIATIVE_INPUT[parts[1]]);
  }
  if (parts[0] === "existing" && parts.length === 3) {
    const row = rowOfExisting[Number(parts[1])];
    if (row === undefined) return null;
    if (parts[2] === "week") return "week";
    if (parts[2] === "estimated_hours") return existingInput("hours", row);
    if (parts[2] === "description" || parts[2] === "id") return existingInput("description", row);
  }
  return null;
}

export function placeFieldErrors(
  fields: readonly { field: string; message: string }[],
  rowOfExisting: readonly number[],
): { fieldErrors: ReviewFieldErrors; unplaced: string[] } {
  const fieldErrors: ReviewFieldErrors = {};
  const unplaced: string[] = [];
  for (const { field, message } of fields) {
    const input = inputFor(field, rowOfExisting);
    if (input === null) unplaced.push(message);
    else fieldErrors[input] ??= message;
  }
  return { fieldErrors, unplaced };
}

/** What a failed review, challenge or decision means, by API error code. */
export function reviewFailureMessage(kind: string, code: string | null, apiMessage: string): string {
  if (kind === "not_found" && code !== "review_not_found") {
    return "This setup can't be found. The link may be wrong, or the server was reset.";
  }
  switch (code) {
    case "context_not_confirmed":
      return "Confirm this strategic context before asking for a review against it.";
    case "version_conflict":
      return "The strategic context changed since this page loaded. Reload the page and try again.";
    case "ai_not_configured":
      return "AI review is not set up on this server yet: the API has no AI key (GROQ_API_KEY or OPENAI_API_KEY). Nothing was sent to a model and nothing was changed.";
    case "ai_timeout":
      return "The AI review took too long and was stopped. Nothing was saved or changed. Try again.";
    case "ai_unavailable":
      return `${apiMessage} Nothing was saved or changed.`;
    case "ai_output_invalid":
      return "The AI's answer failed our checks (for example, hour figures that did not match the capacity check), so it is not shown. Nothing was saved. Try again.";
    case "review_not_found":
      return "This review can't be found. The link may be wrong, or the server was reset. Run the review again.";
    default:
      return apiMessage;
  }
}

/** Failures worth retrying unchanged; the others need the founder to change something. */
export function isRetryable(kind: string, code: string | null): boolean {
  if (code === "ai_not_configured" || code === "context_not_confirmed" || code === "version_conflict") return false;
  return kind === "unavailable" || kind === "unexpected" || code?.startsWith("ai_") === true;
}
