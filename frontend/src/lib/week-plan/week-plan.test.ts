import assert from "node:assert/strict";
import { test } from "node:test";

import { HANDOFF_TTL_MS, isFromMonday, saveHandoff, takeHandoff, type HandoffStore } from "../review/prefill.ts";
import {
  allEstimated,
  sortBlocker,
  applySort,
  attachGuesses,
  confirmGuess,
  LOST_ANSWER,
  newTask,
  orLost,
  placeErrors,
  planFailureMessage,
  planRequest,
  withAnswer,
  MAX_NOTE,
  reviewLink,
  type TaskRow,
} from "./form.ts";
import { isEstimateGuesses, isWeekPlanAssessment, isWeekSort, type WeekSort } from "./types.ts";

const row = (n: number, title: string, hours = "", pile: TaskRow["pile"] = null): TaskRow => ({ ...newTask(n, title), hours, pile });

const figure = (hours: number) => ({ hours, bound: "exact" });
const assessment = {
  context: { id: "c", version: 2 },
  items: [{ id: "task-1", title: "Calls", estimated_hours: 4, pile: "this_week", note: "", must: false }],
  figures: {
    unit: "hours_per_week",
    capacity: figure(15),
    all_work: figure(4),
    all_over: figure(0),
    this_week: figure(4),
    this_week_free: figure(11),
    this_week_over: figure(0),
    later: figure(0),
    drop: figure(0),
    unsorted: figure(0),
    fits: true,
  },
  unestimated: [],
  unsorted: [],
};
const sort: WeekSort = {
  kind: "ai_week_sort",
  status: "proposal",
  approval_required: true,
  model: "gpt-6-luna",
  placements: [
    { id: "task-1", pile: "this_week", reason: "Closest to the goal." },
    { id: "task-2", pile: "drop", reason: "Not now." },
  ],
  summary: "A week that fits.",
  reasoning: ["The bottleneck is signups.", "Task 1 attacks it."],
  letting_go: "Letting task 2 go keeps the week on the goal.",
  watch_for: ["If the calls go badly, rethink task 1."],
  team: {
    analyst: {
      headline: "Heavy week.",
      load_reading: "More work than hours.",
      pressure_points: ["Task 1 fills most of the week."],
      tasks: [{ id: "task-1", note: "The big one." }],
      readings: [
        { id: "task-1", meaning: "Calls to walkers who left.", kind: "company", question: "" },
        { id: "task-2", meaning: "Unclear.", kind: "unclear", question: "Go where?" },
      ],
    },
    strategist: {
      headline: "Users first.",
      bottleneck: "Users drop off at signup.",
      focus: "Get users in.",
      reasoning: "Fix signup, then everything else.",
      links: [
        { id: "task-1", impact: "direct", why: "Moves the goal." },
        { id: "task-2", impact: "none", why: "Not now." },
      ],
    },
    skeptic: {
      headline: "Do less.",
      hard_question: "Would you still do it?",
      challenge: "Signup may not be the real problem.",
      cuts: [{ id: "task-2", case: "Nothing breaks.", risk_if_wrong: "A short delay." }],
    },
    verifier: { verdict_supported: true, summary: "Matches the findings.", findings: [] },
  },
  trace: ["prepare", "analyst", "strategist", "skeptic", "sorter", "verifier", "validate"],
  revisions: 0,
  assessment: assessment as WeekSort["assessment"],
  checks: ["Every task is placed exactly once."],
  retried: false,
  disclaimer: "AI proposal only.",
};

test("requests skip blank rows, keep the founder's text and send piles only when asked", () => {
  const rows = [row(1, "Calls", "4", "this_week"), row(2, "  "), row(3, "Logo", "", "drop"), row(4, "Odd", "1.3")];
  assert.deepEqual(planRequest(rows, 2, true), {
    context_version: 2,
    items: [
      { id: "task-1", title: "Calls", estimated_hours: 4, pile: "this_week", note: "", must: false },
      { id: "task-3", title: "Logo", estimated_hours: null, pile: "drop", note: "", must: false },
      { id: "task-4", title: "Odd", estimated_hours: 1.3, pile: null, note: "", must: false },
    ],
  });
  assert.equal(planRequest(rows, 2, false).items[0].pile, null);
});

test("the founder's note and must-do pin travel with each task", () => {
  const julie = { ...row(1, "Julie's task", "3"), note: "  Her launch is Friday  ", must: true };
  const [item] = planRequest([julie], 2, false).items;
  assert.equal(item.note, "Her launch is Friday");
  assert.equal(item.must, true);
  assert.equal(planRequest([{ ...julie, note: "x".repeat(300) }], 2, false).items[0].note.length, MAX_NOTE);
});

test("an answer to TRON's question becomes part of the task's note", () => {
  assert.equal(withAnswer("", "  The gym, 2 sessions "), "The gym, 2 sessions");
  assert.equal(withAnswer("For my health", "Twice"), "For my health. Twice");
  assert.equal(withAnswer("For my health", "  "), "For my health");
  assert.equal(withAnswer("x".repeat(190), "y".repeat(40)).length, MAX_NOTE);
});

test("unknown hours block the sort until the founder fills them", () => {
  assert.equal(allEstimated([row(1, "Calls", "4"), row(2, "Logo")]), false);
  assert.equal(allEstimated([row(1, "Calls", "4"), row(2, "")]), true);
});

test("a guess never overwrites hours, and only a confirmation turns it into hours", () => {
  const guess = { id: "task-2", low_hours: 2, likely_hours: 3, high_hours: 5, basis: "A small fix." };
  const rows = attachGuesses([row(1, "Calls", "4"), row(2, "Logo")], [guess, { ...guess, id: "task-1" }]);
  assert.equal(rows[0].guess, null);
  assert.equal(rows[0].hours, "4");
  assert.deepEqual(rows[1].guess, guess);
  assert.equal(rows[1].hours, "");
  const confirmed = confirmGuess(rows[1], 3);
  assert.equal(confirmed.hours, "3");
  assert.equal(confirmed.guess, null);
});

test("a sort becomes suggestions the founder can move", () => {
  const rows = applySort([row(1, "Calls", "4"), row(2, "Logo", "4")], sort);
  assert.deepEqual(
    rows.map((r) => [r.pile, r.suggested, r.reason]),
    [
      ["this_week", "this_week", "Closest to the goal."],
      ["drop", "drop", "Not now."],
    ],
  );
});

test("API field errors land on the right row, counting only rows that were sent", () => {
  const rows = [row(1, ""), row(2, "Calls", "1.3"), row(3, "Logo")];
  const { byRow, unplaced } = placeErrors(
    [
      { field: "items.0.estimated_hours", message: "Use quarter hours." },
      { field: "items.1.title", message: "Too long." },
      { field: "context_version", message: "Reload." },
    ],
    rows,
  );
  assert.deepEqual(byRow, { "task-2.hours": "Use quarter hours.", "task-3.title": "Too long." });
  assert.deepEqual(unplaced, ["Reload."]);
});

test("failures say nothing was changed, and AI-off still offers sorting by hand", () => {
  assert.match(planFailureMessage("unavailable", "ai_not_configured", ""), /sort the tasks yourself/);
  assert.match(planFailureMessage("unavailable", "ai_output_invalid", ""), /Nothing was changed/);
  assert.match(
    planFailureMessage("unavailable", "ai_unavailable", "Rate limited."),
    /^Rate limited\. Nothing was changed\. You can still sort the week yourself\.$/,
  );
  for (const code of ["ai_timeout", "ai_unavailable", "ai_output_invalid"]) {
    assert.match(planFailureMessage("unavailable", code, "Down."), /sort the week yourself/, code);
  }
});

test("answers are accepted only when labelled as suggestions or proposals", () => {
  assert.equal(isWeekPlanAssessment(assessment), true);
  assert.equal(isWeekPlanAssessment({ ...assessment, figures: { ...assessment.figures, fits: "yes" } }), false);
  assert.equal(isWeekSort(sort), true);
  assert.equal(isWeekSort({ ...sort, status: "approved" }), false);
  assert.equal(isWeekSort({ ...sort, placements: [{ id: "x", pile: "someday", reason: "" }] }), false);
  assert.equal(isWeekSort({ ...sort, team: undefined }), false);
  const oddReading = { id: "task-1", meaning: "?", kind: "hobby", question: "" };
  assert.equal(isWeekSort({ ...sort, team: { ...sort.team, analyst: { ...sort.team.analyst, readings: [oddReading] } } }), false);
  assert.equal(isWeekPlanAssessment({ ...assessment, items: [{ ...assessment.items[0], must: "yes" }] }), false);
  assert.equal(
    isWeekSort({ ...sort, team: { ...sort.team, strategist: { ...sort.team.strategist, links: [{ id: "x", impact: "huge", why: "" }] } } }),
    false,
  );
  const guesses = { kind: "ai_estimate_guess", status: "suggestion", confirmation_required: true, model: "m", guesses: [], disclaimer: "d" };
  assert.equal(isEstimateGuesses(guesses), true);
  assert.equal(isEstimateGuesses({ ...guesses, confirmation_required: false }), false);
  assert.equal(
    isEstimateGuesses({ ...guesses, guesses: [{ id: "a", low_hours: 5, likely_hours: 3, high_hours: 4, basis: "" }] }),
    false,
  );
});

function memoryStore(): HandoffStore & { size: () => number } {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    size: () => m.size,
  };
}

test("the review link carries no task data, only where it came from", () => {
  const link = reviewLink("ctx");
  assert.equal(link, "/review/ctx?from=monday");
  assert.equal(isFromMonday(Object.fromEntries(new URL(link, "http://x").searchParams)), true);
  assert.equal(isFromMonday({}), false);
});

test("the hand-off round-trips once, for the same context only", () => {
  const store = memoryStore();
  saveHandoff(store, "ctx", [{ title: "Calls", hours: "4" }], { title: "Rebuild the backend", hours: "8" }, 1_000);
  assert.equal(takeHandoff(store, "other", 2_000), null);
  assert.deepEqual(takeHandoff(store, "ctx", 2_000), {
    existing: [{ description: "Calls", hours: "4" }],
    idea: { title: "Rebuild the backend", hours: "8" },
  });
  // Taken once: a reload or a second tab visit finds nothing.
  assert.equal(takeHandoff(store, "ctx", 2_000), null);
  assert.equal(store.size(), 0);
});

test("an expired, future-dated or malformed hand-off is dropped, not trusted", () => {
  const store = memoryStore();
  saveHandoff(store, "ctx", [{ title: "Calls", hours: "4" }], null, 0);
  assert.equal(takeHandoff(store, "ctx", HANDOFF_TTL_MS + 1), null);
  saveHandoff(store, "ctx", [{ title: "Calls", hours: "4" }], null, 5_000);
  assert.equal(takeHandoff(store, "ctx", 1_000), null);
  for (const raw of ["{not json", "null", JSON.stringify({ v: 2, at: 0, tasks: [["A", "1"]] })]) {
    store.setItem("DEREZZ.monday-handoff.ctx", raw);
    assert.equal(takeHandoff(store, "ctx", 0), null);
    assert.equal(store.size(), 0);
  }
  const many = Array.from({ length: 12 }, (_, i) => [`T${i}`, "abc"]);
  store.setItem("DEREZZ.monday-handoff.ctx", JSON.stringify({ v: 1, at: 0, tasks: [...many, [1, 2], ["  ", "3"]], idea: ["x", 4] }));
  const p = takeHandoff(store, "ctx", 0);
  assert.equal(p?.existing.length, 8);
  assert.equal(p?.existing[0].hours, "");
  assert.equal(p?.idea, null);
});

test("an AI step that fails in transit becomes a message, so loading always ends", async () => {
  assert.equal(await orLost(Promise.resolve(sort)), sort);
  const failed = { ok: false, message: "Rate limited.", code: "ai_unavailable", byRow: {} };
  assert.equal(await orLost(Promise.resolve(failed)), failed);
  assert.deepEqual(await orLost(Promise.reject(new TypeError("Failed to fetch"))), LOST_ANSWER);
  assert.match(LOST_ANSWER.message, /Nothing was changed/);
});

test("an early sort click says what is missing and where", () => {
  const row = (n: number, title: string, hours = "") => ({ ...newTask(n, title), hours });
  assert.deepEqual(sortBlocker([newTask(1)], false)?.focus, { id: "task-1", field: "title" });
  assert.match(sortBlocker([row(1, "Calls", "4")], false)?.message ?? "", /at least two tasks/);
  assert.deepEqual(sortBlocker([row(1, "Calls", "4"), row(2, "Logo")], false)?.focus, { id: "task-2", field: "hours" });
  assert.match(sortBlocker([row(1, "Calls", "4"), row(2, "Logo", "2")], true)?.message ?? "", /marked in red/);
  assert.equal(sortBlocker([row(1, "Calls", "4"), row(2, "Logo", "2")], false), null);
});
