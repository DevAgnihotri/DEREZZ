/**
 * Wire format of POST /strategic-contexts/{id}/capacity-assessments. The API computes
 * every number; the web app only displays them (ADR-003, ADR-020).
 */

export type Bound = "exact" | "at_least" | "at_most";
export type Figure = { hours: number; bound: Bound };
export type Balance = "surplus" | "exact_fit" | "shortfall" | "undetermined";
export type Completeness = "complete" | "partial" | "insufficient";

export type CommitmentIn = {
  id: string;
  description: string;
  /** null when the founder has no estimate. Text is forwarded so the API can reject it. */
  estimated_hours: number | string | null;
  week: string;
};

export type AssessmentRequest = {
  context_version: number;
  week: string;
  existing: CommitmentIn[];
  proposal: CommitmentIn;
};

export type CommitmentOut = {
  id: string;
  description: string;
  estimated_hours: number | null;
  week: string;
  status: "committed" | "proposed";
};

export type CapacityFigures = {
  unit: "hours_per_week";
  completeness: Completeness;
  capacity: Figure;
  existing_allocated: Figure;
  remaining: Figure;
  existing_overage: Figure;
  proposal: Figure | null;
  proposed_total: Figure | null;
  balance: Balance | null;
  /** For a shortfall: existing_overage + added_shortfall. */
  balance_amount: Figure | null;
  /** Hours over capacity the proposal itself adds; existing overload is not included. */
  added_shortfall: Figure | null;
  /** Existing work to displace for the total to fit; null when no displacement suffices. */
  minimum_displacement: Figure | null;
  /** Hours by which the proposal alone exceeds the whole week. */
  unavoidable_shortfall: Figure | null;
  proposal_exceeds_capacity: boolean | null;
};

export type CapacityAssessment = {
  context: { id: string; version: number };
  week: string;
  existing: CommitmentOut[];
  proposal: CommitmentOut;
  figures: CapacityFigures;
  unestimated: string[];
  explanation: string[];
  assumptions: string[];
  not_assessed: string[];
  recommendation: null;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every(isString);
const BOUNDS: readonly unknown[] = ["exact", "at_least", "at_most"];
const BALANCES: readonly unknown[] = ["surplus", "exact_fit", "shortfall", "undetermined"];
const COMPLETENESS: readonly unknown[] = ["complete", "partial", "insufficient"];

export function isFigure(v: unknown): v is Figure {
  return isRecord(v) && typeof v.hours === "number" && Number.isFinite(v.hours) && v.hours >= 0 && BOUNDS.includes(v.bound);
}
const isFigureOrNull = (v: unknown) => v === null || isFigure(v);

function isCommitment(v: unknown): v is CommitmentOut {
  return (
    isRecord(v) &&
    isString(v.id) &&
    isString(v.description) &&
    (v.estimated_hours === null || typeof v.estimated_hours === "number") &&
    isString(v.week) &&
    (v.status === "committed" || v.status === "proposed")
  );
}

/** The API is ours, but its answer crosses a process boundary: check the shape. */
export function isCapacityAssessment(v: unknown): v is CapacityAssessment {
  if (!isRecord(v) || !isRecord(v.figures) || !isRecord(v.context)) return false;
  const f = v.figures;
  return (
    isString(v.context.id) &&
    typeof v.context.version === "number" &&
    isString(v.week) &&
    Array.isArray(v.existing) &&
    v.existing.every(isCommitment) &&
    isCommitment(v.proposal) &&
    f.unit === "hours_per_week" &&
    COMPLETENESS.includes(f.completeness) &&
    isFigure(f.capacity) &&
    isFigure(f.existing_allocated) &&
    isFigure(f.remaining) &&
    isFigure(f.existing_overage) &&
    isFigureOrNull(f.proposal) &&
    isFigureOrNull(f.proposed_total) &&
    (f.balance === null || BALANCES.includes(f.balance)) &&
    isFigureOrNull(f.balance_amount) &&
    isFigureOrNull(f.added_shortfall) &&
    isFigureOrNull(f.minimum_displacement) &&
    isFigureOrNull(f.unavoidable_shortfall) &&
    (f.proposal_exceeds_capacity === null || typeof f.proposal_exceeds_capacity === "boolean") &&
    isStringList(v.unestimated) &&
    isStringList(v.explanation) &&
    isStringList(v.assumptions) &&
    isStringList(v.not_assessed) &&
    // A verdict here would mean the contract changed underneath us: refuse to show it.
    v.recommendation === null
  );
}
