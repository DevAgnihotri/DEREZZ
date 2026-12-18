import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { sampleDecision, sampleReconsideration, sampleReview, sampleSession, SAMPLE_REVIEW_ID } from "./fixture.ts";
import { reviewFailureMessage } from "./form.ts";
import {
  challengeProblem,
  currentRecommendation,
  decisionRequest,
  followsAi,
  planBar,
  reviewIdFrom,
  valuesFromReview,
} from "./session.ts";
import { isReviewSession } from "./types.ts";

describe("isReviewSession", () => {
  test("accepts a session with a reconsideration and a decision", () => {
    const session = { ...sampleSession(), reconsiderations: [sampleReconsideration()], decision: sampleDecision() };
    assert.equal(isReviewSession(sampleSession()), true);
    assert.equal(isReviewSession(session), true);
  });

  test("rejects a decision shown as feasible when the engine says it is over", () => {
    const decision = sampleDecision();
    const lying = { ...decision, capacity: { ...decision.capacity, feasible: true } };
    assert.equal(isReviewSession({ ...sampleSession(), decision: lying }), false);
  });

  test("rejects a reconsideration that is not a labelled proposal, or an unknown claim status", () => {
    const round = sampleReconsideration();
    const approved = { ...round, status: "approved" };
    const badClaim = {
      ...round,
      challenge_assessment: { ...round.challenge_assessment, claims: [{ ...round.challenge_assessment.claims[0], status: "verified" }] },
    };
    assert.equal(isReviewSession({ ...sampleSession(), reconsiderations: [approved] }), false);
    assert.equal(isReviewSession({ ...sampleSession(), reconsiderations: [badClaim] }), false);
  });

  test("rejects a session whose review belongs to another id", () => {
    const other = { ...sampleSession(), review: { ...sampleReview(), review_id: "00000000-0000-4000-8000-000000000000" } };
    assert.equal(isReviewSession(other), false);
  });
});

describe("decisions", () => {
  const ai = sampleReview().recommendation; // DEFER, nothing paused

  test("taking the AI's verdict follows it; anything else is an override", () => {
    assert.equal(followsAi("DEFER", [], ai), true);
    assert.equal(followsAi("DROP", [], ai), false);
    assert.equal(followsAi("DO", ["onboarding"], { ...ai, verdict: "DO", paused_commitment_ids: ["onboarding"] }), true);
    assert.equal(followsAi("DO", [], { ...ai, verdict: "DO", paused_commitment_ids: ["onboarding"] }), false);
  });

  test("the request only pauses work and acknowledges capacity for DO", () => {
    const defer = decisionRequest(2, { verdict: "DEFER", reason: "  ", paused: ["onboarding"], acknowledge: true });
    assert.deepEqual(defer, { context_version: 2, verdict: "DEFER", reason: null, paused_commitment_ids: [], acknowledge_over_capacity: false });
    const doIt = decisionRequest(2, { verdict: "DO", reason: " Pilot needs it. ", paused: ["onboarding"], acknowledge: true });
    assert.equal(doIt.reason, "Pilot needs it.");
    assert.deepEqual(doIt.paused_commitment_ids, ["onboarding"]);
    assert.equal(doIt.acknowledge_over_capacity, true);
  });

  test("the decided week's bar uses only the engine's figures", () => {
    const over = planBar(sampleDecision().capacity);
    assert.deepEqual(
      over.segments.map((s) => [s.id, s.hours]),
      [
        ["within", 15],
        ["over", 7],
      ],
    );
    assert.equal(over.scale, 22);
  });

  test("the latest AI proposal is the last reconsideration", () => {
    const changed = sampleReconsideration();
    changed.recommendation = { ...changed.recommendation, verdict: "DROP" };
    assert.equal(currentRecommendation(sampleSession()).verdict, "DEFER");
    assert.equal(currentRecommendation({ ...sampleSession(), reconsiderations: [changed] }).verdict, "DROP");
  });
});

describe("challenge and restore", () => {
  test("a challenge needs a few words and has a limit", () => {
    assert.match(challengeProblem("no") ?? "", /at least 10/);
    assert.equal(challengeProblem("Three testers saw timeouts."), null);
    assert.match(challengeProblem("x".repeat(1501)) ?? "", /under 1500/);
  });

  test("only a well-formed review id is restored", () => {
    assert.equal(reviewIdFrom({ review: SAMPLE_REVIEW_ID }), SAMPLE_REVIEW_ID);
    assert.equal(reviewIdFrom({ review: "../../etc" }), null);
    assert.equal(reviewIdFrom({ review: [SAMPLE_REVIEW_ID] }), null);
    assert.equal(reviewIdFrom({}), null);
  });

  test("a restored review refills the tasks and the idea's title and hours", () => {
    const values = valuesFromReview(sampleReview());
    assert.equal(values.existing.length, sampleReview().capacity.existing.length);
    assert.equal(values.idea.title, sampleReview().capacity.proposal.description);
  });

  test("a lost review is explained, not mistaken for a lost context", () => {
    assert.match(reviewFailureMessage("not_found", "review_not_found", "x"), /server was reset/);
    assert.match(reviewFailureMessage("not_found", "not_found", "x"), /setup can.t be found/);
  });
});
