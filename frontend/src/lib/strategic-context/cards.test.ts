import assert from "node:assert/strict";
import { test } from "node:test";

import {
  CARD_BY_NAME,
  cardProblem,
  firstStepWithError,
  SETUP_CARDS,
  SETUP_STEPS,
  stepProblem,
  stepRecap,
  SUMMARY_STEP,
  type Lead,
} from "./cards.ts";
import { EMPTY_FORM_VALUES, FIELD_NAMES } from "./types.ts";

test("every field has exactly one card", () => {
  assert.deepEqual([...SETUP_CARDS.map((c) => c.name)].sort(), [...FIELD_NAMES].sort());
});

test("four steps ask the core fields once; the optional extras wait for the draft editor", () => {
  const asked = SETUP_STEPS.flatMap((s) => s.cards.map((c) => c.name));
  const later = SETUP_STEPS.flatMap((s) => (s.later ?? []).map((c) => c.name));
  assert.equal(SETUP_STEPS.length, 4);
  assert.equal(SUMMARY_STEP, 4);
  assert.equal(new Set([...asked, ...later]).size, asked.length + later.length);
  assert.deepEqual([...asked, ...later].sort(), [...FIELD_NAMES].sort());
  assert.deepEqual([...later].sort(), ["constraints", "goal_deadline", "secondary_goals"]);
  for (const name of later) assert.equal(CARD_BY_NAME[name].optional, true, name);
});

test("a required card needs an answer; an optional one can be skipped", () => {
  assert.match(cardProblem(CARD_BY_NAME.company_name, "  ") ?? "", /Answer this/);
  assert.equal(cardProblem(CARD_BY_NAME.company_name, "Acme"), null);
  assert.equal(cardProblem(CARD_BY_NAME.goal_deadline, ""), null);
  assert.match(cardProblem(CARD_BY_NAME.stage, "") ?? "", /Pick one/);
});

test("a step names its first blank required answer", () => {
  const number = SETUP_STEPS[1];
  assert.equal(stepProblem(number, EMPTY_FORM_VALUES)?.name, "primary_goal");
  assert.equal(stepProblem(number, { ...EMPTY_FORM_VALUES, primary_goal: "20 users" })?.name, "goal_baseline");
  assert.equal(stepProblem(number, { ...EMPTY_FORM_VALUES, primary_goal: "20 users", goal_baseline: "6" }), null);
});

test("a failed submission opens the first step with an API error, at that field", () => {
  assert.equal(firstStepWithError({}), null);
  assert.deepEqual(firstStepWithError({ weekly_capacity_hours: "x", team_size: "y" }), { step: 0, name: "team_size" });
  assert.deepEqual(firstStepWithError({ week_deadlines: "x" }), { step: 2, name: "week_deadlines" });
  assert.deepEqual(firstStepWithError({ putting_off: "x" }), { step: 3, name: "putting_off" });
});

test("booked time and deadlines may be left empty; what is put off may not", () => {
  assert.equal(cardProblem(CARD_BY_NAME.booked, ""), null);
  assert.equal(cardProblem(CARD_BY_NAME.week_deadlines, ""), null);
  assert.match(cardProblem(CARD_BY_NAME.putting_off, "") ?? "", /Answer this/);
});

const text = (lead: Lead) => lead.map((p) => (typeof p === "string" ? p : p.em)).join("");

const pawtrail = {
  ...EMPTY_FORM_VALUES,
  company_name: "Pawtrail",
  stage: "pre_seed",
  team_size: "2",
  primary_goal: "20 paying walkers",
  goal_baseline: "6 paying walkers",
  weekly_capacity_hours: "15",
  booked: "Investor call\nPart-time job",
  week_deadlines: "Pilot demo",
  putting_off: "Calling walkers who left.",
};

test("each step's question is built from the answers before it", () => {
  const [, goal, week, hard] = SETUP_STEPS;
  assert.equal(text(goal.lead(pawtrail)), "Pawtrail is pre-seed. What is the one result it needs next, and where is it today?");
  assert.match(text(week.lead(pawtrail)), /^Getting from 6 paying walkers to 20 paying walkers takes time/);
  assert.match(text(hard.lead(pawtrail)), /^You have 15 hours and 20 paying walkers to reach/);
});

test("a step with nothing before it still reads as a sentence", () => {
  for (const step of SETUP_STEPS) {
    const line = text(step.lead(EMPTY_FORM_VALUES));
    assert.ok(line.length > 20 && !line.includes("undefined") && !/\s{2}/.test(line), line);
  }
});

test("the thread recaps each finished step in a few words", () => {
  assert.deepEqual(
    SETUP_STEPS.map((_, i) => stepRecap(i, pawtrail)),
    ["Pawtrail · Pre-seed · 2 people", "6 paying walkers → 20 paying walkers", "15 h · 2 bookings · 1 deadline", "Calling walkers who left."],
  );
  assert.deepEqual(
    SETUP_STEPS.map((_, i) => stepRecap(i, EMPTY_FORM_VALUES)),
    [null, null, null, null],
  );
});
