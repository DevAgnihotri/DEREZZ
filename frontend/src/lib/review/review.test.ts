import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { sampleReview } from "./fixture.ts";
import {
  commitmentIds,
  inputFor,
  isoWeek,
  isRetryable,
  liveCheckRequest,
  weekChoices,
  LAUNCHPAD_EXAMPLE,
  placeFieldErrors,
  requestFromValues,
  reviewFailureMessage,
} from "./form.ts";
import { commitmentName, modelDisplayName, modelWithProvider, reviewAnnouncement, traceLabel } from "./present.ts";
import { isAiStatus, isInitiativeReview } from "./types.ts";

describe("isInitiativeReview", () => {
  test("accepts a well-formed review", () => {
    assert.equal(isInitiativeReview(sampleReview()), true);
  });

  test("rejects anything that is not a labelled proposal", () => {
    const approved = { ...sampleReview(), status: "approved" };
    const noApproval = { ...sampleReview(), approval_required: false };
    assert.equal(isInitiativeReview(approved), false);
    assert.equal(isInitiativeReview(noApproval), false);
  });

  test("rejects an unknown verdict or a malformed agent", () => {
    const review = sampleReview();
    const badVerdict = { ...review, recommendation: { ...review.recommendation, verdict: "MAYBE" } };
    const badAgent = { ...review, agents: { ...review.agents, skeptic: { headline: "x" } } };
    assert.equal(isInitiativeReview(badVerdict), false);
    assert.equal(isInitiativeReview(badAgent), false);
    assert.equal(isInitiativeReview(null), false);
  });
});

describe("requestFromValues", () => {
  test("maps the LaunchPad example and skips blank rows", () => {
    const values = {
      week: " 2026-W49 ",
      existing: [...LAUNCHPAD_EXAMPLE.existing, { description: " ", hours: "" }],
      initiative: LAUNCHPAD_EXAMPLE.initiative,
    };

    const { body, rowOfExisting } = requestFromValues(values, 2);

    assert.equal(body.context_version, 2);
    assert.equal(body.week, "2026-W49");
    assert.deepEqual(
      body.existing.map((c) => [c.id, c.estimated_hours, c.week]),
      [
        ["onboarding-flow", 4, "2026-W49"],
        ["user-interviews", 5, "2026-W49"],
        ["beta-signup-page", 3, "2026-W49"],
      ],
    );
    assert.deepEqual(rowOfExisting, [0, 1, 2]);
    assert.equal(body.initiative.estimated_hours, 10);
    assert.equal(body.initiative.evidence, null);
    assert.equal(body.initiative.why_now, LAUNCHPAD_EXAMPLE.initiative.whyNow);
  });

  test("a blank estimate means unknown; text is forwarded for the API to reject", () => {
    const base = { week: "2026-W49", existing: [], initiative: { ...LAUNCHPAD_EXAMPLE.initiative, hours: "" } };
    assert.equal(requestFromValues(base, 1).body.initiative.estimated_hours, null);
    const text = { ...base, initiative: { ...base.initiative, hours: "ten" } };
    assert.equal(requestFromValues(text, 1).body.initiative.estimated_hours, "ten");
  });
});

describe("commitmentIds", () => {
  test("readable, unique and within the API's pattern", () => {
    const ids = commitmentIds(["User interviews", "User interviews", "!!!", "Café ☕ launch — v2"]);
    assert.deepEqual(ids, ["user-interviews", "user-interviews-2", "item-3", "cafe-launch-v2"]);
    for (const id of ids) assert.match(id, /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/);
  });
});

describe("field errors", () => {
  test("API paths map back to the right input", () => {
    assert.equal(inputFor("initiative.why_now", []), "initiative.whyNow");
    assert.equal(inputFor("existing.1.estimated_hours", [0, 3]), "existing.3.hours");
    assert.equal(inputFor("existing.0.week", [2]), "week");
    assert.equal(inputFor("context_version", []), null);
  });

  test("unplaced messages are kept", () => {
    const placed = placeFieldErrors(
      [
        { field: "initiative.title", message: "Required." },
        { field: "existing", message: "Too many." },
      ],
      [],
    );
    assert.deepEqual(placed.fieldErrors, { "initiative.title": "Required." });
    assert.deepEqual(placed.unplaced, ["Too many."]);
  });
});

describe("failure messages", () => {
  test("not configured is explained and not retryable", () => {
    const message = reviewFailureMessage("unavailable", "ai_not_configured", "x");
    assert.match(message, /GROQ_API_KEY or OPENAI_API_KEY/);
    assert.match(message, /Nothing was sent to a model/);
    assert.equal(isRetryable("unavailable", "ai_not_configured"), false);
  });

  test("timeouts and invalid output can be retried", () => {
    assert.match(reviewFailureMessage("unavailable", "ai_timeout", "x"), /took too long/);
    assert.match(reviewFailureMessage("unavailable", "ai_output_invalid", "x"), /not shown/);
    assert.equal(isRetryable("unavailable", "ai_timeout"), true);
    assert.equal(isRetryable("unavailable", "ai_output_invalid"), true);
    assert.equal(isRetryable("conflict", "version_conflict"), false);
  });
});

describe("presentation", () => {
  test("names commitments by description and labels steps", () => {
    const review = sampleReview();
    assert.equal(commitmentName(review, "user-interviews"), "User interviews");
    assert.equal(commitmentName(review, "unknown"), "unknown");
    assert.equal(traceLabel("validate"), "Code validation");
    assert.match(reviewAnnouncement(review), /DEFER.*nothing has been approved/);
  });

  test("week choices are this week and next, as ISO weeks with readable dates", () => {
    assert.deepEqual(weekChoices(new Date(2026, 11, 3)), [
      { value: "2026-W49", label: "This week (30 Nov – 6 Dec)" },
      { value: "2026-W50", label: "Next week (7 Dec – 13 Dec)" },
    ]);
    assert.equal(weekChoices(new Date(2026, 11, 27))[1].value, "2026-W53");
  });

  test("isoWeek follows ISO 8601", () => {
    assert.equal(isoWeek(new Date(2026, 11, 3)), "2026-W49");
    assert.equal(isoWeek(new Date(2027, 0, 1)), "2026-W53");
    assert.equal(isoWeek(new Date(2025, 11, 29)), "2026-W01");
  });
});

describe("model name", () => {
  test("model ids read as product names", () => {
    assert.equal(modelDisplayName("gpt-6-luna"), "GPT-6 Luna");
    assert.equal(modelDisplayName("gpt-5.4-mini"), "GPT-5.4 Mini");
    assert.equal(modelDisplayName("fake-model"), "Fake Model");
    assert.equal(modelDisplayName("openai/gpt-oss-120b"), "GPT-OSS 120B");
    assert.equal(modelDisplayName("openai/gpt-oss-20b"), "GPT-OSS 20B");
  });

  test("a run a backup model helped with names both models", () => {
    assert.equal(modelDisplayName("gemini-3.6-flash"), "Gemini 3.6 Flash");
    assert.equal(
      modelDisplayName("gemini-3.5-flash-lite, gemini-3.6-flash"),
      "Gemini 3.5 Flash Lite + Gemini 3.6 Flash",
    );
  });

  test("the provider is named once", () => {
    assert.equal(modelWithProvider("openai/gpt-oss-120b", "Groq"), "GPT-OSS 120B · Groq");
    assert.equal(modelWithProvider("gemini-3.8-flash", "Gemini"), "Gemini 3.8 Flash");
    assert.equal(modelWithProvider("gemini/gemini-3.8-flash", "Gemini"), "Gemini 3.8 Flash");
    assert.equal(modelWithProvider("gpt-6-luna", null), "GPT-6 Luna");
  });

  test("AI status shape", () => {
    assert.equal(isAiStatus({ configured: true, model: "gpt-6-luna", provider: "OpenAI" }), true);
    assert.equal(isAiStatus({ configured: true, model: "openai/gpt-oss-120b", provider: "Groq" }), true);
    assert.equal(isAiStatus({ configured: true, model: "m", provider: "Other" }), false);
    assert.equal(isAiStatus({ configured: false, model: null, provider: null }), true);
    assert.equal(isAiStatus({ configured: "yes", model: null, provider: null }), false);
  });
});

describe("liveCheckRequest", () => {
  const values = {
    week: "2026-W49",
    existing: [
      { description: "Customer calls", hours: "5" },
      { description: "", hours: "3" },
      { description: "", hours: "" },
    ],
    initiative: { ...LAUNCHPAD_EXAMPLE.initiative },
  };

  test("before the idea, the proposal counts 0 h and half-filled rows still count", () => {
    const body = liveCheckRequest(values, 2, false);
    assert.deepEqual(
      body.existing.map((c) => [c.description, c.estimated_hours]),
      [
        ["Customer calls", 5],
        ["Task 2", 3],
      ],
    );
    assert.equal(body.proposal.estimated_hours, 0);
    assert.equal(body.context_version, 2);
  });

  test("with the idea, its title and hours are checked", () => {
    const body = liveCheckRequest(values, 2, true);
    assert.equal(body.proposal.description, "Backend migration");
    assert.equal(body.proposal.estimated_hours, 10);
    assert.notEqual(body.proposal.id, body.existing[0].id);
  });
});
