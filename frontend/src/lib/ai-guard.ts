import { AI_RUNS_PER_WINDOW, AI_WINDOW_MS, SlidingWindow, tooManyMessage } from "./rate-limit";

const aiRuns = new SlidingWindow(AI_RUNS_PER_WINDOW, AI_WINDOW_MS);
const VISITOR_KEY = "browser";

/** A conservative per-tab UX guard. Django remains authoritative and must enforce server limits. */
export async function aiRunRefusal(): Promise<string | null> {
  const taken = aiRuns.take(VISITOR_KEY, Date.now());
  return taken.ok ? null : tooManyMessage(taken.retryAfterMs);
}
