/**
 * Wire format of the AI review (3.1), its challenges (3.2) and the founder's decision (3.3).
 *
 * AI answers are proposals: the API fixes `status` to "proposal" and `approval_required`
 * to true. Only the founder's decision is "recorded", in its own object. Capacity figures
 * come from the deterministic engine; every other text is model output (or the
 * founder's own words) and is rendered as plain text, never as HTML.
 */

import { isCapacityAssessment, type CapacityAssessment, type CommitmentIn } from "../capacity/types.ts";

export type Verdict = "DO" | "DEFER" | "DROP";
export type Source =
  | "initiative"
  | "founder_evidence"
  | "strategic_context"
  | "capacity_engine"
  | "commitments"
  | "founder_challenge";
export type Level = "low" | "medium" | "high";

export type InitiativeIn = {
  title: string;
  description: string;
  why_now: string;
  expected_benefit: string;
  /** null when the founder has no estimate. Text is forwarded so the API can reject it. */
  estimated_hours: number | string | null;
  evidence: string | null;
};

export type ReviewRequest = {
  context_version: number;
  week: string;
  existing: CommitmentIn[];
  initiative: InitiativeIn;
};

export type AnalystFindings = {
  headline: string;
  leaning: Verdict;
  capacity_reading: string;
  evidence_assessment: { claim: string; source: Source; strength: "strong" | "moderate" | "weak" | "unsupported" }[];
  opportunity_cost: string;
  at_risk_commitment_ids: string[];
  evidence_gaps: string[];
};

export type StrategistFindings = {
  headline: string;
  leaning: Verdict;
  alignment: "direct" | "indirect" | "weak" | "none" | "conflicts";
  alignment_rationale: string;
  goal_impact: string;
  distraction_risk: Level;
  distraction_rationale: string;
  dependencies: string[];
  constraint_conflicts: string[];
};

export type Objection = {
  point: string;
  severity: "minor" | "major" | "critical";
  target: "initiative" | "founder_claim" | "strategist" | "analyst";
};

export type SkepticFindings = {
  headline: string;
  leaning: Verdict;
  strongest_case_for: string;
  objections: Objection[];
  unsupported_assumptions: string[];
  missing_evidence: string[];
  alternatives: string[];
};

export type VerifierFinding = {
  concern: "capacity" | "evidence" | "alignment" | "consistency" | "overconfidence" | "fabrication" | "other";
  severity: "info" | "warning" | "blocking";
  detail: string;
};

export type VerifierFindings = { verdict_supported: boolean; summary: string; findings: VerifierFinding[] };

export type Recommendation = {
  verdict: Verdict;
  executive_summary: string;
  strategic_alignment: string;
  capacity_impact: string;
  opportunity_cost: string;
  evidence: { statement: string; source: Source }[];
  assumptions: string[];
  missing_evidence: string[];
  objections: string[];
  uncertainty: { level: Level; reasons: string[] };
  what_would_change: string[];
  paused_commitment_ids: string[];
};

export type InitiativeReview = {
  /** Where the API keeps this review: on the server, under the page's private link. */
  review_id: string;
  kind: "ai_recommendation";
  status: "proposal";
  approval_required: true;
  disclaimer: string;
  model: string;
  context: { id: string; version: number };
  capacity: CapacityAssessment;
  recommendation: Recommendation;
  agents: {
    analyst: AnalystFindings;
    strategist: StrategistFindings;
    skeptic: SkepticFindings;
    verifier: VerifierFindings;
  };
  validation: { checks: string[]; revisions: number };
  trace: string[];
};

// --- Shape checks: the API is ours, but its answer crosses a process boundary ---------

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every(isString);
const oneOf =
  <T extends string>(values: readonly T[]) =>
  (v: unknown): v is T =>
    (values as readonly unknown[]).includes(v);
const listOf =
  <T>(check: (v: unknown) => v is T) =>
  (v: unknown): v is T[] =>
    Array.isArray(v) && v.every(check);

const isVerdict = oneOf<Verdict>(["DO", "DEFER", "DROP"]);
const isLevel = oneOf<Level>(["low", "medium", "high"]);
const isSource = oneOf<Source>([
  "initiative",
  "founder_evidence",
  "strategic_context",
  "capacity_engine",
  "commitments",
  "founder_challenge",
]);

const isGrade = (v: unknown): v is AnalystFindings["evidence_assessment"][number] =>
  isRecord(v) && isString(v.claim) && isSource(v.source) && oneOf(["strong", "moderate", "weak", "unsupported"])(v.strength);

const isObjection = (v: unknown): v is Objection =>
  isRecord(v) &&
  isString(v.point) &&
  oneOf(["minor", "major", "critical"])(v.severity) &&
  oneOf(["initiative", "founder_claim", "strategist", "analyst"])(v.target);

const isFinding = (v: unknown): v is VerifierFinding =>
  isRecord(v) &&
  isString(v.detail) &&
  oneOf(["info", "warning", "blocking"])(v.severity) &&
  oneOf(["capacity", "evidence", "alignment", "consistency", "overconfidence", "fabrication", "other"])(v.concern);

const isEvidence = (v: unknown): v is Recommendation["evidence"][number] =>
  isRecord(v) && isString(v.statement) && isSource(v.source);

function isAnalyst(v: unknown): v is AnalystFindings {
  return (
    isRecord(v) &&
    isString(v.headline) &&
    isVerdict(v.leaning) &&
    isString(v.capacity_reading) &&
    listOf(isGrade)(v.evidence_assessment) &&
    isString(v.opportunity_cost) &&
    isStrings(v.at_risk_commitment_ids) &&
    isStrings(v.evidence_gaps)
  );
}

function isStrategist(v: unknown): v is StrategistFindings {
  return (
    isRecord(v) &&
    isString(v.headline) &&
    isVerdict(v.leaning) &&
    oneOf(["direct", "indirect", "weak", "none", "conflicts"])(v.alignment) &&
    isString(v.alignment_rationale) &&
    isString(v.goal_impact) &&
    isLevel(v.distraction_risk) &&
    isString(v.distraction_rationale) &&
    isStrings(v.dependencies) &&
    isStrings(v.constraint_conflicts)
  );
}

function isSkeptic(v: unknown): v is SkepticFindings {
  return (
    isRecord(v) &&
    isString(v.headline) &&
    isVerdict(v.leaning) &&
    isString(v.strongest_case_for) &&
    listOf(isObjection)(v.objections) &&
    isStrings(v.unsupported_assumptions) &&
    isStrings(v.missing_evidence) &&
    isStrings(v.alternatives)
  );
}

function isVerifier(v: unknown): v is VerifierFindings {
  return isRecord(v) && typeof v.verdict_supported === "boolean" && isString(v.summary) && listOf(isFinding)(v.findings);
}

function isRecommendation(v: unknown): v is Recommendation {
  return (
    isRecord(v) &&
    isVerdict(v.verdict) &&
    isString(v.executive_summary) &&
    isString(v.strategic_alignment) &&
    isString(v.capacity_impact) &&
    isString(v.opportunity_cost) &&
    listOf(isEvidence)(v.evidence) &&
    isStrings(v.assumptions) &&
    isStrings(v.missing_evidence) &&
    isStrings(v.objections) &&
    isRecord(v.uncertainty) &&
    isLevel(v.uncertainty.level) &&
    isStrings(v.uncertainty.reasons) &&
    isStrings(v.what_would_change) &&
    isStrings(v.paused_commitment_ids)
  );
}

export function isInitiativeReview(v: unknown): v is InitiativeReview {
  return (
    isRecord(v) &&
    isString(v.review_id) &&
    v.kind === "ai_recommendation" &&
    v.status === "proposal" &&
    v.approval_required === true &&
    isString(v.disclaimer) &&
    isString(v.model) &&
    isRecord(v.context) &&
    isString(v.context.id) &&
    typeof v.context.version === "number" &&
    isCapacityAssessment(v.capacity) &&
    isRecommendation(v.recommendation) &&
    isRecord(v.agents) &&
    isAnalyst(v.agents.analyst) &&
    isStrategist(v.agents.strategist) &&
    isSkeptic(v.agents.skeptic) &&
    isVerifier(v.agents.verifier) &&
    isRecord(v.validation) &&
    isStrings(v.validation.checks) &&
    typeof v.validation.revisions === "number" &&
    isStrings(v.trace)
  );
}

// --- Challenge and reconsideration (3.2) ----------------------------------------------

export type ClaimStatus = "consistent_with_data" | "contradicted_by_data" | "unverified_claim";
export type ClaimRelevance = "material" | "minor" | "irrelevant";

export type ChallengeClaim = { claim: string; status: ClaimStatus; basis: string; relevance: ClaimRelevance };

export type Reconsideration = {
  kind: "ai_reconsideration";
  status: "proposal";
  approval_required: true;
  disclaimer: string;
  round: number;
  model: string;
  /** The founder's own challenge text. */
  counterevidence: string;
  previous_verdict: Verdict;
  verdict_changed: boolean;
  recommendation: Recommendation;
  challenge_assessment: {
    summary: string;
    claims: ChallengeClaim[];
    addresses_what_would_change: boolean;
    instruction_attempt: boolean;
    leaning: Verdict;
  };
  new_evidence: string;
  reasoning_changed: string[];
  unchanged_constraints: string[];
  why: string;
  verifier: VerifierFindings;
  validation: { checks: string[]; revisions: number };
  trace: string[];
};

// --- The founder's decision (3.3) ------------------------------------------------------

export type Figure = { hours: number; bound: "exact" | "at_least" | "at_most" };
export type PlanState = "fits" | "over" | "unknown";

export type DecisionCapacity = {
  state: PlanState;
  feasible: boolean;
  capacity: Figure;
  planned: Figure;
  free: Figure;
  over: Figure;
  paused: Figure;
  paused_commitment_ids: string[];
  unestimated: string[];
  /** Worded by code, not the model. */
  statement: string;
};

export type Decision = {
  kind: "founder_decision";
  status: "recorded";
  decided_by: "founder";
  verdict: Verdict;
  follows_ai: boolean;
  ai_verdict: Verdict;
  original_ai_verdict: Verdict;
  reason: string | null;
  acknowledged_over_capacity: boolean;
  recorded_at: string;
  capacity: DecisionCapacity;
  note: string;
};

export type DecisionRequest = {
  context_version: number;
  verdict: Verdict;
  reason: string | null;
  paused_commitment_ids: string[];
  acknowledge_over_capacity: boolean;
};

export type ReviewSession = {
  review_id: string;
  storage: "server";
  storage_note: string;
  review: InitiativeReview;
  reconsiderations: Reconsideration[];
  challenges_left: number;
  challenge_running: boolean;
  decision: Decision | null;
};

const isClaim = (v: unknown): v is ChallengeClaim =>
  isRecord(v) &&
  isString(v.claim) &&
  isString(v.basis) &&
  oneOf<ClaimStatus>(["consistent_with_data", "contradicted_by_data", "unverified_claim"])(v.status) &&
  oneOf<ClaimRelevance>(["material", "minor", "irrelevant"])(v.relevance);

function isReconsideration(v: unknown): v is Reconsideration {
  const a = isRecord(v) ? v.challenge_assessment : null;
  return (
    isRecord(v) &&
    v.kind === "ai_reconsideration" &&
    v.status === "proposal" &&
    v.approval_required === true &&
    isString(v.disclaimer) &&
    typeof v.round === "number" &&
    isString(v.model) &&
    isString(v.counterevidence) &&
    isVerdict(v.previous_verdict) &&
    typeof v.verdict_changed === "boolean" &&
    isRecommendation(v.recommendation) &&
    isRecord(a) &&
    isString(a.summary) &&
    listOf(isClaim)(a.claims) &&
    typeof a.addresses_what_would_change === "boolean" &&
    typeof a.instruction_attempt === "boolean" &&
    isVerdict(a.leaning) &&
    isString(v.new_evidence) &&
    isStrings(v.reasoning_changed) &&
    isStrings(v.unchanged_constraints) &&
    isString(v.why) &&
    isVerifier(v.verifier) &&
    isRecord(v.validation) &&
    isStrings(v.validation.checks) &&
    typeof v.validation.revisions === "number" &&
    isStrings(v.trace)
  );
}

const isFigure = (v: unknown): v is Figure =>
  isRecord(v) && typeof v.hours === "number" && oneOf(["exact", "at_least", "at_most"])(v.bound);

function isDecisionCapacity(v: unknown): v is DecisionCapacity {
  return (
    isRecord(v) &&
    oneOf<PlanState>(["fits", "over", "unknown"])(v.state) &&
    typeof v.feasible === "boolean" &&
    // Never shown as feasible unless the engine says it fits.
    v.feasible === (v.state === "fits") &&
    [v.capacity, v.planned, v.free, v.over, v.paused].every(isFigure) &&
    isStrings(v.paused_commitment_ids) &&
    isStrings(v.unestimated) &&
    isString(v.statement)
  );
}

function isDecision(v: unknown): v is Decision {
  return (
    isRecord(v) &&
    v.kind === "founder_decision" &&
    v.status === "recorded" &&
    v.decided_by === "founder" &&
    isVerdict(v.verdict) &&
    typeof v.follows_ai === "boolean" &&
    isVerdict(v.ai_verdict) &&
    isVerdict(v.original_ai_verdict) &&
    (v.reason === null || isString(v.reason)) &&
    typeof v.acknowledged_over_capacity === "boolean" &&
    isString(v.recorded_at) &&
    isDecisionCapacity(v.capacity) &&
    isString(v.note)
  );
}

export function isReviewSession(v: unknown): v is ReviewSession {
  return (
    isRecord(v) &&
    isString(v.review_id) &&
    v.storage === "server" &&
    isString(v.storage_note) &&
    isInitiativeReview(v.review) &&
    v.review.review_id === v.review_id &&
    listOf(isReconsideration)(v.reconsiderations) &&
    typeof v.challenges_left === "number" &&
    typeof v.challenge_running === "boolean" &&
    (v.decision === null || isDecision(v.decision))
  );
}

/** GET /ai/status: whether reviews can run, and with which model. */
export type AiProvider = "OpenAI" | "Groq" | "Gemini";
export type AiStatus = { configured: boolean; model: string | null; provider: AiProvider | null };

export function isAiStatus(v: unknown): v is AiStatus {
  return (
    isRecord(v) &&
    typeof v.configured === "boolean" &&
    (v.model === null || isString(v.model)) &&
    (v.provider === null || v.provider === "OpenAI" || v.provider === "Groq" || v.provider === "Gemini")
  );
}

export type AiProviderId = "groq" | "gemini";
export type AiProviderOption = { id: AiProviderId; provider: AiProvider; model: string };
export type AiProviders = { default_provider: AiProviderId | null; providers: AiProviderOption[] };

export function isAiProviders(v: unknown): v is AiProviders {
  if (!isRecord(v) || !Array.isArray(v.providers)) return false;
  if (v.default_provider !== null && v.default_provider !== "groq" && v.default_provider !== "gemini") return false;
  const ids = new Set<string>();
  for (const option of v.providers) {
    if (!isRecord(option) || (option.id !== "groq" && option.id !== "gemini")) return false;
    if (option.provider !== "Groq" && option.provider !== "Gemini") return false;
    if (!isString(option.model) || ids.has(option.id)) return false;
    ids.add(option.id);
  }
  return v.default_provider === null || ids.has(v.default_provider);
}
