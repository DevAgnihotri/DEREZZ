import { COMMITMENTS, HOURS } from "@/lib/demo/scenario";

import type { Segment, Tone } from "./ui";

/**
 * The three shapes the sample week can take, as bar segments. Hours are the scenario's
 * constants, which mirror the capacity API; nothing here adds them up.
 */

const TONE: Record<string, Tone> = { interviews: "blue", onboarding: "lavender", signup: "sun" };
const byId = Object.fromEntries(COMMITMENTS.map((c) => [c.id, c]));
const commitment = (id: string, tone: Tone = TONE[id], suffix = ""): Segment => ({
  id,
  label: `${byId[id].title}${suffix}`,
  hours: byId[id].hours,
  tone,
});

/** As planned: 12 of 15 hours committed, 3 free. */
export const CURRENT_WEEK: readonly Segment[] = [
  ...COMMITMENTS.map((c) => commitment(c.id)),
  { id: "free", label: "Free", hours: HOURS.remaining, tone: "free" },
];

/** With the migration added on top: it runs 7 hours past the line. */
export const OVER_WEEK: readonly Segment[] = [
  ...COMMITMENTS.map((c) => commitment(c.id)),
  { id: "migration", label: "Migration", hours: HOURS.remaining, tone: "ink" },
  { id: "over", label: "Over capacity", hours: HOURS.shortfall, tone: "over" },
];

/** With signup-dependent work paused: the migration fits exactly. */
export const FIT_WEEK: readonly Segment[] = [
  commitment("interviews"),
  { id: "migration", label: "Backend migration", hours: HOURS.proposal, tone: "ink" },
  commitment("onboarding", "paused", " (paused)"),
  commitment("signup", "paused", " (paused)"),
];
