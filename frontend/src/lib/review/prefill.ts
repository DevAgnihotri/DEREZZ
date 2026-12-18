/**
 * The Monday Sort → review hand-off (ADR-026).
 *
 * Task titles are the founder's business data, so they never go in the URL (where browser
 * history, logs and shared links would keep them). The Monday Sort writes a one-time
 * hand-off to the tab's sessionStorage, scoped to the context, and links to
 * `/review/{id}?from=monday`. The review takes it once, deletes it, and ignores it if it
 * is older than HANDOFF_TTL_MS or malformed. Nothing is sent to the server: the founder
 * sees the values in the form and the API validates them again on submit.
 */

import { MAX_EXISTING, type CommitmentRow } from "./form.ts";

export type ReviewPrefill = { existing: CommitmentRow[]; idea: { title: string; hours: string } | null };

/** The storage calls used; window.sessionStorage in the browser, a Map-backed stand-in in tests. */
export type HandoffStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export const HANDOFF_TTL_MS = 30 * 60 * 1000;
export const FROM_MONDAY = { from: "monday" } as const;

const VERSION = 1;
const MAX_TITLE = 200;
const MAX_IDEA = 120;
const HOURS = /^\d{1,3}(\.\d{1,2})?$/;

const keyFor = (contextId: string) => `DEREZZ.monday-handoff.${contextId}`;

/** True when the review was opened from the Monday Sort (`?from=monday`). */
export function isFromMonday(params: Record<string, string | string[] | undefined>): boolean {
  return params.from === FROM_MONDAY.from;
}

/** Store this week's tasks (and optionally one idea) for the review of the same context. */
export function saveHandoff(
  store: HandoffStore,
  contextId: string,
  thisWeek: readonly { title: string; hours: string }[],
  idea: { title: string; hours: string } | null,
  now: number,
): void {
  store.setItem(
    keyFor(contextId),
    JSON.stringify({
      v: VERSION,
      at: now,
      tasks: thisWeek.slice(0, MAX_EXISTING).map((t) => [t.title.slice(0, MAX_TITLE), t.hours.slice(0, 8)]),
      idea: idea ? [idea.title.slice(0, MAX_IDEA), idea.hours.slice(0, 8)] : null,
    }),
  );
}

const cleanHours = (h: string) => (HOURS.test(h.trim()) ? h.trim() : "");
const isPair = (t: unknown): t is [string, string] =>
  Array.isArray(t) && t.length === 2 && typeof t[0] === "string" && typeof t[1] === "string";

/** Read and delete the hand-off. Null when there is none, it expired, or it is malformed. */
export function takeHandoff(store: HandoffStore, contextId: string, now: number): ReviewPrefill | null {
  const key = keyFor(contextId);
  const raw = store.getItem(key);
  store.removeItem(key);
  if (raw === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const { v, at, tasks, idea } = data as Record<string, unknown>;
  if (v !== VERSION || typeof at !== "number" || at > now || now - at > HANDOFF_TTL_MS) return null;

  const existing = (Array.isArray(tasks) ? tasks : [])
    .filter(isPair)
    .map(([d, h]) => ({ description: d.trim().slice(0, MAX_TITLE), hours: cleanHours(h) }))
    .filter((t) => t.description !== "")
    .slice(0, MAX_EXISTING);
  const ideaTitle = isPair(idea) ? idea[0].trim().slice(0, MAX_IDEA) : "";
  const prefill = { existing, idea: ideaTitle && isPair(idea) ? { title: ideaTitle, hours: cleanHours(idea[1]) } : null };
  return prefill.existing.length || prefill.idea ? prefill : null;
}
