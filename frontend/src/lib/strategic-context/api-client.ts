import {
  classifyFetchError,
  failureMessage,
  isOutcomeUnknown,
  redactIds,
  type Failure,
  type Operation,
} from "./outcomes";
import { isCapacityAssessment, type AssessmentRequest, type CapacityAssessment } from "../capacity/types";
import {
  isAiStatus,
  isAiProviders,
  isInitiativeReview,
  isReviewSession,
  type AiStatus,
  type AiProviders,
  type AiProviderId,
  type DecisionRequest,
  type InitiativeReview,
  type ReviewRequest,
  type ReviewSession,
} from "../review/types";
import {
  isEstimateGuesses,
  isWeekPlanAssessment,
  isWeekSort,
  type EstimateGuesses,
  type WeekPlanAssessment,
  type WeekPlanRequest,
  type WeekSort,
} from "../week-plan/types";
import {
  FIELD_NAMES,
  STAGES,
  type DetailsInput,
  type FieldErrors,
  type FieldName,
  type StrategicContext,
} from "./types";
import { isAiCatalog, type AiCatalog, type AiRouteMap } from "../ai-routing";

/**
 * Browser client for the API. Same-origin requests use Vite's development/preview
 * proxy; VITE_API_BASE_URL can opt into an explicit origin.
 */

const TIMEOUT_MS = 5000;
/**
 * An AI review makes five or more model calls. The API stops itself after its own
 * deadline (240 s by default) and answers 504; this is a little longer, so that answer
 * arrives instead of a bare client timeout.
 */
const REVIEW_TIMEOUT_MS = 265_000;
// A Monday Sort step is one model call, plus at most one retry.
const PLAN_TIMEOUT_MS = 140_000;

export type ApiFailureKind = "validation" | "not_found" | "conflict" | "unavailable" | "unexpected";

export type ApiFailure = {
  ok: false;
  kind: ApiFailureKind;
  /** API error code when the API sent one, e.g. "already_confirmed". */
  code: string | null;
  message: string;
  /** Strategic-context field errors, keyed by form field. */
  fieldErrors: FieldErrors;
  /** Every field error as the API sent it (paths such as "existing.2.estimated_hours"). */
  fields: ApiFieldError[];
  /** True when a write may or may not have been applied (timeout, 5xx, ...). */
  outcomeUnknown: boolean;
};

export type ApiFieldError = { field: string; message: string };

export type ApiResult<T = StrategicContext> = { ok: true; data: T } | ApiFailure;

function apiBaseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");
}

function failure(
  kind: ApiFailureKind,
  message: string,
  extra: Partial<Pick<ApiFailure, "code" | "fieldErrors" | "fields" | "outcomeUnknown">> = {},
): ApiFailure {
  return {
    ok: false,
    kind,
    message,
    code: extra.code ?? null,
    fieldErrors: extra.fieldErrors ?? {},
    fields: extra.fields ?? [],
    outcomeUnknown: extra.outcomeUnknown ?? false,
  };
}

/** A failure the founder can't fix by editing the form: say truthfully what we know. */
function transportFailure(operation: Operation, cause: Failure): ApiFailure {
  const kind: ApiFailureKind = cause === "unreadable" || cause === "rejected" ? "unexpected" : "unavailable";
  return failure(kind, failureMessage(operation, cause), {
    outcomeUnknown: isOutcomeUnknown(operation, cause),
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const isString = (value: unknown): value is string => typeof value === "string";
const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString);
const isWholeNumber = (value: unknown): value is number => Number.isInteger(value);

/** The API is ours, but its responses still cross a process boundary: check the shape. */
function isStrategicContext(value: unknown): value is StrategicContext {
  if (!isRecord(value) || !isRecord(value.details)) return false;
  const d = value.details;
  return (
    isString(value.id) &&
    (value.status === "draft" || value.status === "confirmed") &&
    isWholeNumber(value.version) &&
    isString(value.created_at) &&
    isString(value.updated_at) &&
    (value.confirmed_at === null || isString(value.confirmed_at)) &&
    isString(d.company_name) &&
    isString(d.product_description) &&
    (STAGES as readonly unknown[]).includes(d.stage) &&
    isWholeNumber(d.team_size) &&
    isString(d.primary_goal) &&
    isString(d.goal_baseline) &&
    isString(d.putting_off) &&
    (d.goal_deadline === null || isString(d.goal_deadline)) &&
    isStringList(d.secondary_goals) &&
    isWholeNumber(d.weekly_capacity_hours) &&
    isStringList(d.constraints) &&
    isStringList(d.booked) &&
    isStringList(d.week_deadlines)
  );
}

type ErrorEnvelope = {
  code: string | null;
  message: string | null;
  fieldErrors: FieldErrors;
  fields: ApiFieldError[];
};

function parseErrorEnvelope(body: unknown): ErrorEnvelope {
  const error = isRecord(body) && isRecord(body.error) ? body.error : {};
  const fieldErrors: FieldErrors = {};
  const fields: ApiFieldError[] = [];
  for (const item of Array.isArray(error.fields) ? error.fields : []) {
    if (!isRecord(item) || !isString(item.field) || !isString(item.message)) continue;
    fields.push({ field: item.field, message: item.message });
    // "constraints.2" → "constraints": list items map back to their textarea.
    const name = item.field.split(".")[0];
    if ((FIELD_NAMES as readonly string[]).includes(name)) {
      fieldErrors[name as FieldName] ??= item.message;
    }
  }
  return {
    code: isString(error.code) ? error.code : null,
    message: isString(error.message) ? error.message : null,
    fieldErrors,
    fields,
  };
}

async function request<T>(
  operation: Operation,
  path: string,
  init: { method: string; body?: unknown; timeoutMs?: number; aiProvider?: AiProviderId; aiRoutes?: AiRouteMap },
  isExpected: (value: unknown) => value is T,
): Promise<ApiResult<T>> {
  // Never log request bodies, and never a full draft id (it is the only key to a draft).
  const where = `[api] ${init.method} ${redactIds(path)}`;
  const url = `${apiBaseUrl()}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      method: init.method,
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        ...(init.aiProvider ? { "x-ai-provider": init.aiProvider } : {}),
        ...(init.aiRoutes ? { "x-ai-routes": JSON.stringify(init.aiRoutes) } : {}),
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
      signal: AbortSignal.timeout(init.timeoutMs ?? TIMEOUT_MS),
    });
  } catch (error) {
    // No response. Automatic retries are deliberately absent: a create or confirm that
    // timed out may already have been applied.
    const cause = classifyFetchError(error);
    console.error(`${where} failed: ${cause}`);
    return transportFailure(operation, cause);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (response.ok) {
    if (isExpected(body)) return { ok: true, data: body };
    console.error(`${where}: unexpected response shape`);
    return transportFailure(operation, "unreadable");
  }

  const envelope = parseErrorEnvelope(body);
  switch (response.status) {
    case 422:
      return failure("validation", envelope.message ?? "Some fields need attention.", {
        code: envelope.code,
        fieldErrors: envelope.fieldErrors,
        fields: envelope.fields,
      });
    case 404:
      return failure("not_found", envelope.message ?? "This strategic context does not exist.", {
        code: envelope.code,
      });
    case 409:
      return failure("conflict", envelope.message ?? "This strategic context changed.", {
        code: envelope.code,
      });
    default:
      console.error(`${where}: HTTP ${response.status}${envelope.code ? ` ${envelope.code}` : ""}`);
      // AI failures carry our own message (never model output or founder text).
      if (envelope.code?.startsWith("ai_") && envelope.message) {
        return failure("unavailable", envelope.message, { code: envelope.code });
      }
      return transportFailure(operation, response.status >= 500 ? "server_error" : "rejected");
  }
}

const contextPath = (id: string) => `/strategic-contexts/${encodeURIComponent(id)}`;

export function createStrategicContext(details: DetailsInput): Promise<ApiResult> {
  return request("create", "/strategic-contexts", { method: "POST", body: details }, isStrategicContext);
}

export function getStrategicContext(id: string): Promise<ApiResult> {
  return request("load", contextPath(id), { method: "GET" }, isStrategicContext);
}

export function updateStrategicContext(
  id: string,
  version: number,
  details: DetailsInput,
): Promise<ApiResult> {
  return request("save", contextPath(id), { method: "PUT", body: { version, details } }, isStrategicContext);
}

export function confirmStrategicContext(id: string, version: number): Promise<ApiResult> {
  return request(
    "confirm",
    `${contextPath(id)}/confirmation`,
    { method: "POST", body: { version, confirmed: true } },
    isStrategicContext,
  );
}

/** Read-only: the API calculates and returns capacity facts; it stores nothing. */
export function assessCapacity(id: string, body: AssessmentRequest): Promise<ApiResult<CapacityAssessment>> {
  return request(
    "assess",
    `${contextPath(id)}/capacity-assessments`,
    { method: "POST", body },
    isCapacityAssessment,
  );
}

/**
 * AI review: four model roles over the deterministic capacity facts. The answer is a
 * proposal the founder has not approved; the API keeps it in memory under `review_id`
 * so it can be challenged and decided on. Nothing the founder owns is changed.
 */
export function reviewInitiative(
  id: string,
  body: ReviewRequest,
  aiRoutes: AiRouteMap,
): Promise<ApiResult<InitiativeReview>> {
  return request(
    "review",
    `${contextPath(id)}/initiative-reviews`,
    { method: "POST", body, timeoutMs: REVIEW_TIMEOUT_MS, aiRoutes },
    isInitiativeReview,
  );
}

const reviewPath = (id: string, reviewId: string) => `${contextPath(id)}/initiative-reviews/${encodeURIComponent(reviewId)}`;

/** The review with its challenges and decision, to restore the page. No model call. */
export function getReviewSession(id: string, reviewId: string): Promise<ApiResult<ReviewSession>> {
  return request("load", reviewPath(id, reviewId), { method: "GET" }, isReviewSession);
}

/**
 * The founder's counterevidence, weighed by a bounded AI reconsideration (3.2). The
 * answer is a revised or unchanged proposal; nothing is approved or changed.
 */
export function challengeReview(
  id: string,
  reviewId: string,
  body: { context_version: number; counterevidence: string },
  aiRoutes: AiRouteMap,
): Promise<ApiResult<ReviewSession>> {
  return request(
    "review",
    `${reviewPath(id, reviewId)}/reconsiderations`,
    { method: "POST", body, timeoutMs: REVIEW_TIMEOUT_MS, aiRoutes },
    isReviewSession,
  );
}

/** Records the founder's own decision (3.3). No model call; nothing else changes. */
export function decideReview(id: string, reviewId: string, body: DecisionRequest): Promise<ApiResult<ReviewSession>> {
  return request("decide", `${reviewPath(id, reviewId)}/decision`, { method: "POST", body }, isReviewSession);
}

/** Which model reviews use, or that none is configured. Never includes the key. */
export function getAiStatus(): Promise<ApiResult<AiStatus>> {
  return request("load", "/ai/status", { method: "GET" }, isAiStatus);
}

/** Configured role/model catalog. Keys never leave Django. */
export function getAiCatalog(): Promise<ApiResult<AiCatalog>> {
  return request("load", "/ai/catalog", { method: "GET" }, isAiCatalog);
}

/** Configured browser-selectable providers. Kept for compatibility with older screens. */
export function getAiProviders(): Promise<ApiResult<AiProviders>> {
  return request("load", "/ai/providers", { method: "GET" }, isAiProviders);
}

/** Monday Sort totals for the founder's own piles. Deterministic, no AI, stores nothing. */
export function assessWeekPlan(id: string, body: WeekPlanRequest): Promise<ApiResult<WeekPlanAssessment>> {
  return request("assess", `${contextPath(id)}/week-plans/assessment`, { method: "POST", body }, isWeekPlanAssessment);
}

/** AI time guesses for tasks with no hours. Suggestions only: nothing counts until confirmed. */
export function guessWeekEstimates(
  id: string,
  body: WeekPlanRequest,
  aiRoutes: AiRouteMap,
): Promise<ApiResult<EstimateGuesses>> {
  return request(
    "plan",
    `${contextPath(id)}/week-plans/estimate-guesses`,
    { method: "POST", body, timeoutMs: PLAN_TIMEOUT_MS, aiRoutes },
    isEstimateGuesses,
  );
}

/** An AI proposal of This week / Later / Drop. The founder's piles are not changed. */
export function sortWeekPlan(
  id: string,
  body: WeekPlanRequest,
  aiRoutes: AiRouteMap,
): Promise<ApiResult<WeekSort>> {
  return request(
    "plan",
    `${contextPath(id)}/week-plans/sort`,
    // Four agents and a possible revision: the sort waits as long as a review (ADR-029).
    { method: "POST", body, timeoutMs: REVIEW_TIMEOUT_MS, aiRoutes },
    isWeekSort,
  );
}
