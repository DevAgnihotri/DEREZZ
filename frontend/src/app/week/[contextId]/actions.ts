import { aiRunRefusal } from "@/lib/ai-guard";
import { assessWeekPlan, guessWeekEstimates, sortWeekPlan } from "@/lib/strategic-context/api-client";
import { isAiRouteMap, type AiRouteMap } from "@/lib/ai-routing";
import { isContextId } from "@/lib/strategic-context/types";
import { MAX_NOTE, MAX_TASKS, placeErrors, planFailureMessage, planRequest, type TaskRow } from "@/lib/week-plan/form";
import { PILES, type EstimateGuesses, type WeekPlanAssessment, type WeekSort } from "@/lib/week-plan/types";

/**
 * The Monday Sort's Server Actions. Public POST endpoints like every Server Action, so
 * their input is re-checked here. They ask the API and return what it says: nothing is
 * stored, changed or approved, and the model key never leaves the API.
 */

export type PlanFailure = { ok: false; message: string; code: string | null; byRow: Record<string, string> };
export type GuessOutcome = { ok: true; result: EstimateGuesses } | PlanFailure;
export type SortOutcome = { ok: true; result: WeekSort } | PlanFailure;

const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;

function isRows(v: unknown): v is TaskRow[] {
  return (
    Array.isArray(v) &&
    v.length <= MAX_TASKS &&
    v.every((r: unknown) => {
      if (typeof r !== "object" || r === null) return false;
      const row = r as Record<string, unknown>;
      return (
        isText(row.id, 40) &&
        /^task-\d{1,4}$/.test(row.id) &&
        isText(row.title, 400) &&
        isText(row.hours, 20) &&
        (row.pile === null || PILES.includes(row.pile as never)) &&
        isText(row.note, MAX_NOTE) &&
        typeof row.must === "boolean"
      );
    })
  );
}

const validCall = (contextId: unknown, version: unknown, rows: unknown): rows is TaskRow[] =>
  isContextId(contextId as string) && Number.isInteger(version) && (version as number) >= 1 && isRows(rows);

const INVALID: PlanFailure = {
  ok: false,
  message: "This request was not valid. Reload the page and try again.",
  code: null,
  byRow: {},
};

/** Live totals for the founder's own tasks and piles: the free, deterministic check. */
export type TotalsOutcome =
  | { ok: true; result: WeekPlanAssessment }
  // Inputs the API refused, keyed like PlanFailure.byRow, so the task can be marked.
  | { ok: false; byRow: Record<string, string> };

export async function weekTotalsAction(
  contextId: string,
  contextVersion: number,
  rows: TaskRow[],
): Promise<TotalsOutcome | null> {
  if (!validCall(contextId, contextVersion, rows)) return null;
  const body = planRequest(rows, contextVersion, true);
  if (body.items.length === 0) return null;
  const result = await assessWeekPlan(contextId, body);
  if (result.ok) return { ok: true, result: result.data };
  if (result.kind === "validation") return { ok: false, byRow: placeErrors(result.fields ?? [], rows).byRow };
  return null;
}

async function fail(
  result: { kind: string; code: string | null; message: string; fields?: { field: string; message: string }[] },
  rows: TaskRow[],
): Promise<PlanFailure> {
  if (result.kind === "validation") {
    const { byRow, unplaced } = placeErrors(result.fields ?? [], rows);
    return { ok: false, message: [result.message, ...unplaced].join(" "), code: result.code, byRow };
  }
  return { ok: false, message: planFailureMessage(result.kind, result.code, result.message), code: result.code, byRow: {} };
}

/** Too many AI runs from this visitor just now: say so instead of calling the model. */
async function limited(): Promise<PlanFailure | null> {
  const refusal = await aiRunRefusal();
  return refusal === null ? null : { ok: false, message: refusal, code: "rate_limited", byRow: {} };
}

const validRoutes = (value: unknown): value is AiRouteMap => isAiRouteMap(value) && Object.keys(value).length > 0;

export async function guessEstimatesAction(
  contextId: string,
  contextVersion: number,
  rows: TaskRow[],
  aiRoutes: AiRouteMap,
): Promise<GuessOutcome> {
  if (!validCall(contextId, contextVersion, rows) || !validRoutes(aiRoutes)) return INVALID;
  const refused = await limited();
  if (refused) return refused;
  const result = await guessWeekEstimates(contextId, planRequest(rows, contextVersion, false), aiRoutes);
  return result.ok ? { ok: true, result: result.data } : fail(result, rows);
}

export async function sortWeekAction(
  contextId: string,
  contextVersion: number,
  rows: TaskRow[],
  aiRoutes: AiRouteMap,
): Promise<SortOutcome> {
  if (!validCall(contextId, contextVersion, rows) || !validRoutes(aiRoutes)) return INVALID;
  const refused = await limited();
  if (refused) return refused;
  const result = await sortWeekPlan(contextId, planRequest(rows, contextVersion, false), aiRoutes);
  return result.ok ? { ok: true, result: result.data } : fail(result, rows);
}
