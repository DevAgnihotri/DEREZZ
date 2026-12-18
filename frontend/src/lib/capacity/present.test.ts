import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  STALE_ANNOUNCEMENT,
  commitmentLabels,
  figureText,
  resultAnnouncement,
  resultRows,
} from "./present.ts";
import { isCapacityAssessment, type CapacityAssessment, type CapacityFigures, type Figure } from "./types.ts";

const exact = (hours: number): Figure => ({ hours, bound: "exact" });

// Figures as the API returns them; the web app never computes any of these.
function assessment(figures: Partial<CapacityFigures>): CapacityAssessment {
  return {
    context: { id: "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f", version: 2 },
    week: "2026-W49",
    existing: [],
    proposal: { id: "proposal", description: "Rewrite", estimated_hours: 20, week: "2026-W49", status: "proposed" },
    figures: {
      unit: "hours_per_week",
      completeness: "complete",
      capacity: exact(15),
      existing_allocated: exact(12),
      remaining: exact(3),
      existing_overage: exact(0),
      proposal: exact(10),
      proposed_total: exact(22),
      balance: "shortfall",
      balance_amount: exact(7),
      added_shortfall: exact(7),
      minimum_displacement: exact(7),
      unavoidable_shortfall: exact(0),
      proposal_exceeds_capacity: false,
      ...figures,
    },
    unestimated: [],
    explanation: [],
    assumptions: [],
    not_assessed: [],
    recommendation: null,
  };
}

const rowsOf = (a: CapacityAssessment) => Object.fromEntries(resultRows(a).map((r) => [r.label, r.value]));

describe("figureText", () => {
  test("never says 'at least 0 h' or 'at most 0 h'", () => {
    assert.equal(figureText({ hours: 0, bound: "at_least" }), "Unknown (0 h estimated)");
    assert.equal(figureText({ hours: 4, bound: "at_least" }), "at least 4 h");
    assert.equal(figureText({ hours: 11, bound: "at_most" }), "at most 11 h");
    assert.equal(figureText(exact(0)), "0 h");
    assert.equal(figureText(null), "Cannot be calculated");
  });
});

describe("resultRows", () => {
  test("LaunchPad AI: shortfall added by the proposal and the displacement that fits it", () => {
    const rows = rowsOf(assessment({}));
    assert.equal(rows["Total over capacity"], "7 h");
    assert.equal(rows["Over capacity added by the proposal"], "7 h");
    assert.equal(rows["Existing work to displace for it to fit"], "7 h");
    assert.equal(rows["Already over capacity before the proposal"], undefined);
  });

  test("a proposal bigger than the week never suggests displacement can make it fit", () => {
    const rows = rowsOf(
      assessment({
        proposal: exact(20),
        proposed_total: exact(32),
        balance_amount: exact(17),
        added_shortfall: exact(17),
        minimum_displacement: null,
        unavoidable_shortfall: exact(5),
        proposal_exceeds_capacity: true,
      }),
    );
    assert.equal(rows["Proposal alone exceeds the whole week by"], "5 h");
    assert.equal(rows["Existing work to displace for it to fit"], "None would be enough");
    assert.doesNotMatch(rows["Existing work to displace for it to fit"], /\d/);
  });

  test("existing overload is shown apart from what the proposal adds", () => {
    const rows = rowsOf(
      assessment({
        existing_allocated: exact(18),
        remaining: exact(0),
        existing_overage: exact(3),
        proposal: exact(1),
        proposed_total: exact(19),
        balance_amount: exact(4),
        added_shortfall: exact(1),
        minimum_displacement: exact(4),
      }),
    );
    assert.equal(rows["Already over capacity before the proposal"], "3 h");
    assert.equal(rows["Over capacity added by the proposal"], "1 h");
    assert.equal(rows["Total over capacity"], "4 h");
  });

  test("an exact fit shows no added shortfall row", () => {
    const rows = rowsOf(
      assessment({
        proposal: exact(3),
        proposed_total: exact(15),
        balance: "exact_fit",
        balance_amount: exact(0),
        added_shortfall: exact(0),
        minimum_displacement: exact(0),
      }),
    );
    assert.equal(rows["Exact fit"], "0 h");
    assert.equal(rows["Over capacity added by the proposal"], undefined);
    assert.equal(rows["Existing work to displace for it to fit"], "0 h");
  });

  test("with unknown existing work, 'at least 0 h' is shown as unknown", () => {
    const rows = rowsOf(
      assessment({
        completeness: "partial",
        existing_allocated: { hours: 0, bound: "at_least" },
        remaining: { hours: 15, bound: "at_most" },
        existing_overage: { hours: 0, bound: "at_least" },
        proposal: exact(2),
        proposed_total: { hours: 2, bound: "at_least" },
        balance: "undetermined",
        balance_amount: { hours: 13, bound: "at_most" },
        added_shortfall: { hours: 0, bound: "at_least" },
        minimum_displacement: { hours: 0, bound: "at_least" },
      }),
    );
    for (const value of Object.values(rows)) {
      assert.doesNotMatch(value, /at (least|most) 0 h/);
    }
    assert.equal(rows["Existing commitments"], "Unknown (0 h estimated)");
    assert.equal(rows["Fit cannot be determined yet"], "Needs the missing estimates");
  });
});

describe("announcements", () => {
  test("a result is summarised for the live region", () => {
    assert.equal(
      resultAnnouncement(assessment({})),
      "Capacity facts updated for week 2026-W49. Total over capacity: 7 h.",
    );
    assert.match(STALE_ANNOUNCEMENT, /previous inputs/);
  });
});

describe("commitmentLabels", () => {
  test("every field has a unique, meaningful name", () => {
    const names = [0, 1, 2, 3, 4, 5, "proposal" as const].flatMap((row) => {
      const l = commitmentLabels(row);
      return [l.description, l.hours];
    });
    assert.equal(new Set(names).size, names.length);
    assert.equal(commitmentLabels(0).description, "Existing commitment 1: What is the work?");
    assert.equal(commitmentLabels("proposal").hours, "Proposed commitment: Hours this week");
  });
});

describe("isCapacityAssessment", () => {
  test("accepts the API's shape and requires the new shortfall fields", () => {
    const valid = assessment({});
    assert.equal(isCapacityAssessment(valid), true);
    const withoutAdded: Record<string, unknown> = { ...valid.figures };
    delete withoutAdded.added_shortfall;
    assert.equal(isCapacityAssessment({ ...valid, figures: withoutAdded }), false);
    assert.equal(isCapacityAssessment({ ...valid, recommendation: "DO" }), false);
  });
});
