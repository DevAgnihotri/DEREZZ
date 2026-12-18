/**
 * A well-formed live review response for tests: LaunchPad AI (synthetic demo data).
 * Type-only imports, so `node --test` can run this file directly.
 */

import type { Decision, InitiativeReview, Reconsideration, ReviewSession } from "./types";

export const SAMPLE_REVIEW_ID = "7d4f1c2e-9a1b-4c3d-8e5f-0a1b2c3d4e5f";

const exact = (hours: number) => ({ hours, bound: "exact" as const });

export function sampleReview(): InitiativeReview {
  return {
    review_id: SAMPLE_REVIEW_ID,
    kind: "ai_recommendation",
    status: "proposal",
    approval_required: true,
    disclaimer: "AI recommendation only. Nothing has been approved or changed.",
    model: "gpt-6-luna",
    context: { id: "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f", version: 2 },
    capacity: {
      context: { id: "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f", version: 2 },
      week: "2026-W49",
      existing: [
        { id: "onboarding-flow", description: "Onboarding flow", estimated_hours: 4, week: "2026-W49", status: "committed" },
        { id: "user-interviews", description: "User interviews", estimated_hours: 5, week: "2026-W49", status: "committed" },
      ],
      proposal: { id: "proposed-initiative", description: "Backend migration", estimated_hours: 10, week: "2026-W49", status: "proposed" },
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
      },
      unestimated: [],
      explanation: ["Shortfall of 7 h."],
      assumptions: [],
      not_assessed: [],
      recommendation: null,
    },
    recommendation: {
      verdict: "DEFER",
      executive_summary: "Defer the migration.",
      strategic_alignment: "Weak.",
      capacity_impact: "22 h against 15 h.",
      opportunity_cost: "User interviews.",
      evidence: [{ statement: "Capacity is 15 h.", source: "capacity_engine" }],
      assumptions: [],
      missing_evidence: ["Load data."],
      objections: [],
      uncertainty: { level: "medium", reasons: ["No load data."] },
      what_would_change: ["Evidence of a blocking bottleneck."],
      paused_commitment_ids: [],
    },
    agents: {
      analyst: {
        headline: "Does not fit.",
        leaning: "DEFER",
        capacity_reading: "7 h short.",
        evidence_assessment: [{ claim: "Needed to scale.", source: "initiative", strength: "unsupported" }],
        opportunity_cost: "Interviews.",
        at_risk_commitment_ids: ["user-interviews"],
        evidence_gaps: [],
      },
      strategist: {
        headline: "Infrastructure before users.",
        leaning: "DEFER",
        alignment: "weak",
        alignment_rationale: "Adds no beta users.",
        goal_impact: "None this month.",
        distraction_risk: "high",
        distraction_rationale: "Premature scaling.",
        dependencies: [],
        constraint_conflicts: [],
      },
      skeptic: {
        headline: "No load evidence.",
        leaning: "DEFER",
        strongest_case_for: "Harder later.",
        objections: [{ point: "No data.", severity: "major", target: "founder_claim" }],
        unsupported_assumptions: [],
        missing_evidence: [],
        alternatives: [],
      },
      verifier: { verdict_supported: true, summary: "Supported.", findings: [] },
    },
    validation: { checks: ["Every hour figure comes from the capacity engine."], revisions: 0 },
    trace: ["prepare_context", "analyst", "strategist", "skeptic", "synthesize", "verifier", "validate"],
  };
}

export function sampleReconsideration(): Reconsideration {
  const review = sampleReview();
  return {
    kind: "ai_reconsideration",
    status: "proposal",
    approval_required: true,
    disclaimer: "AI reconsideration only.",
    round: 1,
    model: "gpt-6-luna",
    counterevidence: "Three beta testers told me the backend times out.",
    previous_verdict: "DEFER",
    verdict_changed: false,
    recommendation: review.recommendation,
    challenge_assessment: {
      summary: "Reported timeouts; not confirmed by the data.",
      claims: [{ claim: "The backend times out.", status: "unverified_claim", basis: "Nothing covers this.", relevance: "material" }],
      addresses_what_would_change: true,
      instruction_attempt: false,
      leaning: "DEFER",
    },
    new_evidence: "Reported timeouts, unverified.",
    reasoning_changed: [],
    unchanged_constraints: ["Capacity is 15 h."],
    why: "The week is still full.",
    verifier: { verdict_supported: true, summary: "Supported.", findings: [] },
    validation: { checks: ["Hours still come only from the capacity engine."], revisions: 0 },
    trace: ["assess_challenge", "reconsider", "verifier", "validate"],
  };
}

export function sampleDecision(): Decision {
  return {
    kind: "founder_decision",
    status: "recorded",
    decided_by: "founder",
    verdict: "DO",
    follows_ai: false,
    ai_verdict: "DEFER",
    original_ai_verdict: "DEFER",
    reason: "Investors asked for it.",
    acknowledged_over_capacity: true,
    recorded_at: "2026-12-04T10:00:00Z",
    capacity: {
      state: "over",
      feasible: false,
      capacity: exact(15),
      planned: exact(22),
      free: exact(0),
      over: exact(7),
      paused: exact(0),
      paused_commitment_ids: [],
      unestimated: [],
      statement: "Over capacity: 22 h planned of 15 h, 7 h too much. This week is not feasible as decided.",
    },
    note: "Recorded as your decision for this review only. Nothing was changed.",
  };
}

export function sampleSession(): ReviewSession {
  return {
    review_id: SAMPLE_REVIEW_ID,
    storage: "server",
    storage_note: "Kept on this server under this page's private link, for this demo only. There are no accounts yet, so it is not saved to any account.",
    review: sampleReview(),
    reconsiderations: [],
    challenges_left: 2,
    challenge_running: false,
    decision: null,
  };
}
