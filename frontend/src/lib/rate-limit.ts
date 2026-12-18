/**
 * A sliding-window limit on AI runs per visitor. Pure, so `node --test` can run it.
 *
 * Why: there are no accounts, so anyone with the link spends the owner's free AI quota.
 * One visitor running sort after sort could use it up and leave the AI off for everyone
 * else (judges included). The limit is per server instance (serverless instances do not
 * share memory), so it slows abuse rather than stopping it; it never blocks the free
 * parts of the app, which need no model.
 */

export const AI_RUNS_PER_WINDOW = 12;
export const AI_WINDOW_MS = 10 * 60_000;
// Bounds memory: the oldest visitors are forgotten first.
const MAX_KEYS = 5_000;

export type Take = { ok: true } | { ok: false; retryAfterMs: number };

export class SlidingWindow {
  private readonly hits = new Map<string, number[]>();
  // Plain fields, not parameter properties: node --test strips types but cannot run those.
  private readonly limit: number;
  private readonly windowMs: number;

  constructor(limit: number, windowMs: number) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  /** Count one run for `key` at `now`, unless the window is already full. */
  take(key: string, now: number): Take {
    const recent = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return { ok: false, retryAfterMs: this.windowMs - (now - recent[0]) };
    }
    recent.push(now);
    // Re-insert so the map's order is least recently used first.
    this.hits.delete(key);
    this.hits.set(key, recent);
    while (this.hits.size > MAX_KEYS) {
      const oldest = this.hits.keys().next().value;
      if (oldest === undefined) break;
      this.hits.delete(oldest);
    }
    return { ok: true };
  }
}

/**
 * The visitor's address as the host reports it. Vercel sets `x-forwarded-for` itself
 * (a client cannot spoof the first entry there); without the header (local runs, tests)
 * there is no visitor to tell apart, so no limit applies.
 */
export function visitorKey(forwardedFor: string | null, realIp: string | null): string | null {
  const first = forwardedFor?.split(",")[0]?.trim();
  return first || realIp?.trim() || null;
}

export function tooManyMessage(retryAfterMs: number): string {
  const minutes = Math.max(1, Math.ceil(retryAfterMs / 60_000));
  return `You've asked the AI a lot in the last few minutes. Try again in about ${minutes} min, or sort the week yourself: the totals still work.`;
}
