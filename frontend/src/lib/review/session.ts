/**
 * Helpers for a review session: the AI review, its challenges (3.2) and the founder's
 * decision (3.3). Display and request shaping only; the API checks every rule again and
 * does all the capacity arithmetic. Type-only imports, so `node --test` can run this file.
 */

import type { Segment } from "../../components/demo/ui";
import type { DecisionCapacity, DecisionRequest, InitiativeReview, Recommendation, ReviewSession, Verdict } from "./types";

/** Mirrors the API's limit for a fresh review; the API enforces it and reports the rest. */
export const MAX_CHALLENGES = 2;
export const CHALLENGE_MIN = 10;
export const CHALLENGE_MAX = 1500;
export const REASON_MAX = 1000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A just-finished review, before any challenge or decision. */
export function sessionFromReview(review: InitiativeReview): ReviewSession {
  return {
    review_id: review.review_id,
    storage: "server",
    storage_note:
      "Kept on this server under this page's private link, for this demo only. There are no accounts yet, so it is not saved to any account.",
    review,
    reconsiderations: [],
    challenges_left: MAX_CHALLENGES,
    challenge_running: false,
    decision: null,
  };
}

/** The AI's latest proposal: the last reconsideration, else the original review. */
export function currentRecommendation(session: ReviewSession): Recommendation {
  const last = session.reconsiderations.at(-1);
  return last ? last.recommendation : session.review.recommendation;
}

/** `?review=<id>` on the review page, when it is a well-formed id. */
export function reviewIdFrom(params: Record<string, string | string[] | undefined>): string | null {
  const value = params.review;
  return typeof value === "string" && UUID.test(value) ? value : null;
}

export function challengeProblem(text: string): string | null {
  const length = text.trim().length;
  if (length < CHALLENGE_MIN) return `Write at least ${CHALLENGE_MIN} characters: what did the AI miss?`;
  if (length > CHALLENGE_MAX) return `Keep it under ${CHALLENGE_MAX} characters.`;
  return null;
}

const sameIds = (a: readonly string[], b: readonly string[]) => {
  const left = new Set(a.map((i) => i.toLowerCase()));
  const right = new Set(b.map((i) => i.toLowerCase()));
  return left.size === right.size && [...left].every((i) => right.has(i));
};

/** Taking the AI's proposal as it stands; anything else is an override that needs a reason. */
export function followsAi(verdict: Verdict, paused: readonly string[], ai: Recommendation): boolean {
  return verdict === ai.verdict && sameIds(verdict === "DO" ? paused : [], ai.paused_commitment_ids);
}

export type DecisionDraft = { verdict: Verdict; reason: string; paused: string[]; acknowledge: boolean };

/** The paused work a fresh choice starts with: the AI's suggestion, when it said DO. */
export function startingPaused(verdict: Verdict, ai: Recommendation): string[] {
  return verdict === "DO" && ai.verdict === "DO" ? [...ai.paused_commitment_ids] : [];
}

export function decisionRequest(contextVersion: number, draft: DecisionDraft): DecisionRequest {
  const reason = draft.reason.trim();
  return {
    context_version: contextVersion,
    verdict: draft.verdict,
    reason: reason === "" ? null : reason.slice(0, REASON_MAX),
    paused_commitment_ids: draft.verdict === "DO" ? draft.paused : [],
    acknowledge_over_capacity: draft.verdict === "DO" && draft.acknowledge,
  };
}

const say = (f: { hours: number; bound: string }) =>
  `${f.bound === "at_least" ? "at least " : f.bound === "at_most" ? "at most " : ""}${f.hours} h`;

export const PLAN_HEADLINE: Record<DecisionCapacity["state"], (c: DecisionCapacity) => string> = {
  fits: (c) => `Fits · ${say(c.free)} free`,
  over: (c) => `Over by ${say(c.over)} · not feasible`,
  unknown: () => "Can't be confirmed · estimates missing",
};

/**
 * Bar segments for the decided week. Every number is one the API's engine returned; the
 * bar only lays them side by side.
 */
export function planBar(c: DecisionCapacity): { segments: Segment[]; scale: number } {
  if (c.state === "over") {
    return {
      segments: [
        { id: "within", label: "Your week", hours: c.capacity.hours, tone: "blue" },
        { id: "over", label: "Over", hours: c.over.hours, tone: "over" },
      ],
      scale: c.planned.hours,
    };
  }
  const segments: Segment[] = [{ id: "planned", label: "Planned", hours: c.planned.hours, tone: c.state === "fits" ? "blue" : "ink" }];
  if (c.free.hours > 0) segments.push({ id: "free", label: c.state === "fits" ? "Free" : "Maybe free", hours: c.free.hours, tone: "free" });
  return { segments, scale: Math.max(c.capacity.hours, c.planned.hours) };
}

/**
 * Form answers rebuilt from a restored review, so "Change my answers" starts from them.
 * The API returns the tasks, week, idea title and hours; the idea's longer answers are
 * not sent back, so those fields start empty.
 */
export function valuesFromReview(review: InitiativeReview): {
  week: string;
  existing: { description: string; hours: string }[];
  idea: { title: string; hours: string };
} {
  const hours = (h: number | null) => (h === null ? "" : String(h));
  return {
    week: review.capacity.week,
    existing: review.capacity.existing.map((c) => ({ description: c.description, hours: hours(c.estimated_hours) })),
    idea: { title: review.capacity.proposal.description, hours: hours(review.capacity.proposal.estimated_hours) },
  };
}
