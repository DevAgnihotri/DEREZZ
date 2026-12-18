import type { CapacityAssessment } from "@/lib/capacity/types";
import {
  isRetryable,
  liveCheckRequest,
  MAX_EXISTING,
  placeFieldErrors,
  requestFromValues,
  reviewFailureMessage,
  type ReviewFieldErrors,
  type ReviewFormValues,
} from "@/lib/review/form";
import {
  CHALLENGE_MAX,
  CHALLENGE_MIN,
  decisionRequest,
  REASON_MAX,
  sessionFromReview,
  type DecisionDraft,
} from "@/lib/review/session";
import type { ReviewSession, Verdict } from "@/lib/review/types";
import { isAiRouteMap, type AiRouteMap } from "@/lib/ai-routing";
import { aiRunRefusal } from "@/lib/ai-guard";
import { assessCapacity, challengeReview, decideReview, reviewInitiative } from "@/lib/strategic-context/api-client";
import { isContextId } from "@/lib/strategic-context/types";

/**
 * Live AI review, challenge and decision. Public POST endpoints like every Server Action,
 * so everything they are given is re-checked. They call the API and return its answer:
 * nothing is approved here, no commitment is changed, and the model key never leaves the
 * API. The review session lives on the server under the page's private link.
 */

export type ReviewOutcome =
  | { ok: true; session: ReviewSession }
  | { ok: false; message: string; code: string | null; retryable: boolean; fieldErrors: ReviewFieldErrors };

const INVALID: Extract<ReviewOutcome, { ok: false }> = {
  ok: false,
  message: "This request was not valid. Reload the page and try again.",
  code: null,
  retryable: false,
  fieldErrors: {},
};

/** Too many AI runs from this visitor just now: say so instead of calling the model. */
async function limited(): Promise<Extract<ReviewOutcome, { ok: false }> | null> {
  const refusal = await aiRunRefusal();
  return refusal === null ? null : { ok: false, message: refusal, code: "rate_limited", retryable: true, fieldErrors: {} };
}

const validRef = (contextId: string, contextVersion: number, reviewId: string) =>
  isContextId(contextId) && isContextId(reviewId) && Number.isInteger(contextVersion) && contextVersion >= 1;

const isText = (v: unknown): v is string => typeof v === "string" && v.length <= 5000;
const isRow = (v: unknown) =>
  typeof v === "object" && v !== null && isText((v as Record<string, unknown>).description) && isText((v as Record<string, unknown>).hours);

function isFormValues(v: unknown): v is ReviewFormValues {
  if (typeof v !== "object" || v === null) return false;
  const values = v as Record<string, unknown>;
  const initiative = values.initiative as Record<string, unknown> | null;
  return (
    isText(values.week) &&
    Array.isArray(values.existing) &&
    values.existing.length <= MAX_EXISTING &&
    values.existing.every(isRow) &&
    typeof initiative === "object" &&
    initiative !== null &&
    ["title", "description", "whyNow", "benefit", "hours", "evidence"].every((k) => isText(initiative[k]))
  );
}

const validRoutes = (value: unknown): value is AiRouteMap => isAiRouteMap(value) && Object.keys(value).length > 0;

export async function reviewInitiativeAction(
  contextId: string,
  contextVersion: number,
  values: ReviewFormValues,
  aiRoutes: AiRouteMap,
): Promise<ReviewOutcome> {
  if (!isContextId(contextId) || !Number.isInteger(contextVersion) || contextVersion < 1 || !isFormValues(values) || !validRoutes(aiRoutes)) {
    return INVALID;
  }

  const refused = await limited();
  if (refused) return refused;
  const { body, rowOfExisting } = requestFromValues(values, contextVersion);
  const result = await reviewInitiative(contextId, body, aiRoutes);
  if (result.ok) return { ok: true, session: sessionFromReview(result.data) };

  if (result.kind === "validation") {
    const { fieldErrors, unplaced } = placeFieldErrors(result.fields, rowOfExisting);
    return {
      ok: false,
      message: [result.message, ...unplaced].join(" "),
      code: result.code,
      retryable: false,
      fieldErrors,
    };
  }
  return {
    ok: false,
    message: reviewFailureMessage(result.kind, result.code, result.message),
    code: result.code,
    retryable: isRetryable(result.kind, result.code),
    fieldErrors: {},
  };
}

/** Ask the AI to reconsider in light of the founder's counterevidence (3.2). */
export async function challengeReviewAction(
  contextId: string,
  contextVersion: number,
  reviewId: string,
  counterevidence: string,
  aiRoutes: AiRouteMap,
): Promise<ReviewOutcome> {
  if (!validRef(contextId, contextVersion, reviewId) || typeof counterevidence !== "string" || !validRoutes(aiRoutes)) return INVALID;
  const text = counterevidence.trim();
  if (text.length < CHALLENGE_MIN || text.length > CHALLENGE_MAX) {
    return { ...INVALID, message: "Check your challenge.", fieldErrors: { counterevidence: `Use ${CHALLENGE_MIN} to ${CHALLENGE_MAX} characters.` } };
  }
  const refused = await limited();
  if (refused) return refused;
  const result = await challengeReview(contextId, reviewId, { context_version: contextVersion, counterevidence: text }, aiRoutes);
  return result.ok ? { ok: true, session: result.data } : failed(result);
}

const VERDICTS: readonly Verdict[] = ["DO", "DEFER", "DROP"];

function isDraft(v: unknown): v is DecisionDraft {
  if (typeof v !== "object" || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    VERDICTS.includes(d.verdict as Verdict) &&
    typeof d.reason === "string" &&
    d.reason.length <= REASON_MAX + 200 &&
    Array.isArray(d.paused) &&
    d.paused.length <= MAX_EXISTING &&
    d.paused.every((id) => typeof id === "string" && id.length <= 64) &&
    typeof d.acknowledge === "boolean"
  );
}

/** Record the founder's own decision (3.3). No model call. */
export async function decideReviewAction(
  contextId: string,
  contextVersion: number,
  reviewId: string,
  draft: DecisionDraft,
): Promise<ReviewOutcome> {
  if (!validRef(contextId, contextVersion, reviewId) || !isDraft(draft)) return INVALID;
  const result = await decideReview(contextId, reviewId, decisionRequest(contextVersion, draft));
  return result.ok ? { ok: true, session: result.data } : failed(result);
}

function failed(result: { kind: string; code: string | null; message: string; fields: { field: string; message: string }[] }): ReviewOutcome {
  const fieldErrors: ReviewFieldErrors = {};
  for (const f of result.fields) fieldErrors[f.field] ??= f.message;
  return {
    ok: false,
    message: result.kind === "validation" ? result.message : reviewFailureMessage(result.kind, result.code, result.message),
    code: result.code,
    retryable: result.kind !== "validation" && isRetryable(result.kind, result.code),
    fieldErrors,
  };
}

/**
 * The live week bar: the free, deterministic capacity check (no AI), re-run as the
 * founder types. Returns null when the inputs can't be checked yet (for example a
 * half-typed number); the bar then keeps its last good state.
 */
export async function liveWeekAction(
  contextId: string,
  contextVersion: number,
  values: ReviewFormValues,
  withIdea: boolean,
): Promise<CapacityAssessment | null> {
  if (!isContextId(contextId) || !Number.isInteger(contextVersion) || contextVersion < 1 || !isFormValues(values)) {
    return null;
  }
  const result = await assessCapacity(contextId, liveCheckRequest(values, contextVersion, withIdea === true));
  return result.ok ? result.data : null;
}
