/**
 * The Monday Sort's page state ↔ API requests, and the words for each failure.
 * Input mapping only: no hours are added up or compared here; every total comes from the
 * API. Type-only imports plus pure helpers, so `node --test` can run this file directly.
 */

import { FROM_MONDAY } from "../review/prefill.ts";
import { hoursValue } from "../capacity/form.ts";
import type { EstimateGuess, Pile, PlanItemIn, WeekPlanRequest, WeekSort } from "./types";

export const MAX_TASKS = 20;
/** Matches the API's limit: a note is a line, not an essay. */
export const MAX_NOTE = 200;

/** One task on the page. `hours` is the founder's own text; a guess is kept apart. */
export type TaskRow = {
  /** Stable for the session; also the id the API and the AI refer to. */
  id: string;
  title: string;
  hours: string;
  pile: Pile | null;
  guess: EstimateGuess | null;
  /** Where the AI suggested it, and why, if the week has been sorted. */
  suggested: Pile | null;
  reason: string | null;
  /** The founder's own words on why it matters or what it is ("her launch is Friday"). */
  note: string;
  /** Pinned: the founder must do this this week, whatever the AI thinks. */
  must: boolean;
  /** The question this row was started from, shown as its placeholder. */
  prompt?: string;
};

export const PILE_LABEL: Record<Pile, string> = { this_week: "This week", later: "Later", drop: "Drop" };

export const PILE_HELP: Record<Pile, string> = {
  this_week: "What you will do this week.",
  later: "Worth doing, just not now. No guilt.",
  drop: "Let it go. That's the point.",
};

export type ListPrompt = { key: string; label: string; placeholder: string };

const clip = (text: string, max = 70) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

/**
 * Questions that help the founder empty their head, built from their own setup answers.
 * They suggest no tasks: each one opens a blank row with the question as its placeholder.
 */
export function listPrompts(goal: string, puttingOff: string): ListPrompt[] {
  return [
    { key: "goal", label: "Moves the goal", placeholder: `Something that gets you to ${clip(goal, 50)}` },
    { key: "put-off", label: "Faces what you avoid", placeholder: `A step on: ${clip(puttingOff)}` },
    { key: "deadline", label: "A deadline", placeholder: "What has to be done by a date this week?" },
    { key: "promise", label: "A promise", placeholder: "Who is waiting on you, and for what?" },
    { key: "should", label: "A should-do", placeholder: "Something you feel you should do" },
  ];
}

export function newTask(n: number, title = ""): TaskRow {
  return { id: `task-${n}`, title, hours: "", pile: null, guess: null, suggested: null, reason: null, note: "", must: false };
}

/** Rows the API should see: a title is required; a blank row is still being typed. */
export const filled = (rows: readonly TaskRow[]) => rows.filter((r) => r.title.trim() !== "");

export function planRequest(rows: readonly TaskRow[], contextVersion: number, withPiles: boolean): WeekPlanRequest {
  return {
    context_version: contextVersion,
    items: filled(rows).map(
      (r): PlanItemIn => ({
        id: r.id,
        title: r.title.trim(),
        estimated_hours: hoursValue(r.hours),
        pile: withPiles ? r.pile : null,
        note: r.note.trim().slice(0, MAX_NOTE),
        must: r.must,
      }),
    ),
  };
}

/** The founder's answer to TRON's question, kept with the task's note for the next sort. */
export function withAnswer(note: string, answer: string): string {
  const a = answer.trim();
  const n = note.trim();
  if (!a) return n;
  const joined = n ? `${n.replace(/[.\s]+$/, "")}. ${a}` : a;
  return joined.slice(0, MAX_NOTE);
}

/** True when every task has hours the founder typed or confirmed (the sort needs them). */
export const allEstimated = (rows: readonly TaskRow[]) => filled(rows).every((r) => r.hours.trim() !== "");

/** Hours text for a confirmed guess: the founder's click is what makes it count. */
export const confirmGuess = (row: TaskRow, hours: number): TaskRow => ({ ...row, hours: String(hours), guess: null });

export function attachGuesses(rows: readonly TaskRow[], guesses: readonly EstimateGuess[]): TaskRow[] {
  const byId = new Map(guesses.map((g) => [g.id, g]));
  // A guess never overwrites hours: only rows still without hours take one.
  return rows.map((r) => (r.hours.trim() === "" && byId.has(r.id) ? { ...r, guess: byId.get(r.id) ?? null } : r));
}

/** Apply an AI sort as suggestions. Every row gets the proposed pile; the founder then moves them. */
export function applySort(rows: readonly TaskRow[], sort: WeekSort): TaskRow[] {
  const byId = new Map(sort.placements.map((p) => [p.id, p]));
  return rows.map((r) => {
    const p = byId.get(r.id);
    return p ? { ...r, pile: p.pile, suggested: p.pile, reason: p.reason } : r;
  });
}

const FIELD_ON_PAGE: Record<string, string> = { estimated_hours: "hours", note: "note", must: "must" };

/** API field paths (items.N.field) → the row id and field on the page. */
export function placeErrors(
  fields: readonly { field: string; message: string }[],
  rows: readonly TaskRow[],
): { byRow: Record<string, string>; unplaced: string[] } {
  const sent = filled(rows);
  const byRow: Record<string, string> = {};
  const unplaced: string[] = [];
  for (const f of fields) {
    const m = /^items\.(\d+)\.(\w+)$/.exec(f.field);
    const row = m ? sent[Number(m[1])] : undefined;
    if (row && m) byRow[`${row.id}.${FIELD_ON_PAGE[m[2]] ?? "title"}`] = f.message;
    else unplaced.push(f.message);
  }
  return { byRow, unplaced };
}

/** What a failed AI step means. Nothing is ever stored by the Monday Sort. */
export function planFailureMessage(kind: string, code: string | null, apiMessage: string): string {
  if (kind === "not_found") {
    return "This setup can't be found. The link may be wrong, or the server was reset. Set up again to continue.";
  }
  switch (code) {
    case "context_not_confirmed":
      return "Confirm your setup before planning a week against it.";
    case "version_conflict":
      return "Your setup changed since this page loaded. Reload the page and try again.";
    case "ai_not_configured":
      return "The AI is not set up on this server yet, so it can't guess or sort. You can still type hours and sort the tasks yourself.";
    case "ai_timeout":
      return "The AI took too long and was stopped. Nothing was changed. Try again, or sort the week yourself.";
    case "ai_unavailable":
      return `${apiMessage} Nothing was changed. You can still sort the week yourself.`;
    case "ai_output_invalid":
      return "The AI's answer failed our checks (for example, a week that did not fit, or figures that did not match), so it is not shown. Nothing was changed. Try again, or sort the week yourself.";
    default:
      return apiMessage;
  }
}

/**
 * The link into the initiative review. It carries no task data: the tasks travel in a
 * one-time sessionStorage hand-off (`saveHandoff` in lib/review/prefill.ts).
 */
export function reviewLink(contextId: string): string {
  return `/review/${encodeURIComponent(contextId)}?${new URLSearchParams(FROM_MONDAY).toString()}`;
}

/** A failed AI step as the page shows it; matches PlanFailure in the week's actions. */
type LostAnswer = { ok: false; message: string; code: null; byRow: Record<string, string> };

export const LOST_ANSWER: LostAnswer = {
  ok: false,
  message: "The answer didn't arrive: the connection to the server dropped. Nothing was changed. Try again.",
  code: null,
  byRow: {},
};

/**
 * A Server Action rejects (rather than answering) when the request itself fails: the
 * connection dropped, the page's server restarted. Turn that into a message, so the
 * button leaves its loading state instead of the page crashing.
 */
export async function orLost<T>(call: Promise<T>): Promise<T | LostAnswer> {
  try {
    return await call;
  } catch {
    return LOST_ANSWER;
  }
}

/**
 * Why the AI sort can't run yet, and which input to fix, or null when it can. Shown when
 * the founder presses the sort button too early, instead of a silent disabled button.
 */
export function sortBlocker(
  rows: readonly TaskRow[],
  refused: boolean,
): { message: string; focus: { id: string; field: "title" | "hours" } | null } | null {
  const tasks = filled(rows);
  if (refused) return { message: "Fix the task marked in red first.", focus: null };
  if (tasks.length < 2) {
    const blank = rows.find((r) => r.title.trim() === "");
    return {
      message: "Add at least two tasks, each with its hours, so there is something to sort.",
      focus: blank ? { id: blank.id, field: "title" } : null,
    };
  }
  const noHours = tasks.find((r) => r.hours.trim() === "");
  if (noHours) {
    return {
      message: "Every task needs hours before sorting, so the totals are real. Type them, or use the guess button.",
      focus: { id: noHours.id, field: "hours" },
    };
  }
  return null;
}
