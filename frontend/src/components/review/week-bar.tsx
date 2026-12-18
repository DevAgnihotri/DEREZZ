import { AnimatePresence, motion } from "motion/react";

import { FLAT_TONE, TONE_CYCLE, WeekCube, type CubeBlock, type CubeStatus } from "@/components/cube/week-cube";
import { EASE } from "@/components/demo/ui";
import { figureText } from "@/lib/capacity/present";
import type { CapacityAssessment, Figure } from "@/lib/capacity/types";

/**
 * The founder's week as a cube, with a flat bar underneath as its legend, refilling as
 * they type. Every figure comes from the
 * API's capacity check (no AI, no arithmetic here). Widths are layout only: each block is
 * its hours over the larger of capacity and the planned total, so the limit line is
 * always visible.
 */

type Block = { id: string; label: string; hours: number; tone: string };

const hoursOf = (f: Figure | null) => (f ? f.hours : 0);

/** The cube's short status pill, from the API's figures. */
function pill(a: CapacityAssessment, withIdea: boolean): CubeStatus {
  const f = a.figures;
  const cap = figureText(f.capacity);
  if (!withIdea || f.proposal === null || f.proposed_total === null) {
    return hoursOf(f.existing_overage) > 0
      ? { text: `${figureText(f.existing_allocated)} of ${cap} · ${figureText(f.existing_overage)} over`, tone: "over" }
      : { text: `${figureText(f.existing_allocated)} of ${cap} · ${figureText(f.remaining)} free`, tone: "neutral" };
  }
  const total = figureText(f.proposed_total);
  switch (f.balance) {
    case "surplus":
      return { text: `${total} of ${cap} · it fits`, tone: "fit" };
    case "exact_fit":
      return { text: `${total} of ${cap} · exactly full`, tone: "fit" };
    case "shortfall":
      return { text: `${total} of ${cap} · ${figureText(f.balance_amount)} over`, tone: "over" };
    default:
      return { text: `${total} of ${cap} · some hours unknown`, tone: "wait" };
  }
}

function summary(a: CapacityAssessment, withIdea: boolean): { text: string; over: boolean } {
  const f = a.figures;
  const cap = figureText(f.capacity);
  if (!withIdea) {
    const overload = hoursOf(f.existing_overage) > 0;
    return overload
      ? { text: `${figureText(f.existing_allocated)} planned of ${cap}: you are already ${figureText(f.existing_overage)} over.`, over: true }
      : { text: `${figureText(f.existing_allocated)} planned of ${cap}, so ${figureText(f.remaining)} free.`, over: false };
  }
  if (f.proposal === null || f.proposed_total === null) {
    return { text: "Add an hour estimate for the idea to see how it fits.", over: false };
  }
  const total = figureText(f.proposed_total);
  switch (f.balance) {
    case "surplus":
      return { text: `With this idea: ${total} planned of ${cap}, ${figureText(f.balance_amount)} to spare.`, over: false };
    case "exact_fit":
      return { text: `With this idea your week is exactly full: ${total} of ${cap}.`, over: false };
    case "shortfall":
      return { text: `With this idea: ${total} planned of ${cap}, ${figureText(f.balance_amount)} over.`, over: true };
    default:
      return { text: `With this idea: ${total} planned of ${cap}. Some hours are unknown, so this is a range.`, over: false };
  }
}

const CUBE_BOX = "h-[300px] w-full sm:h-[360px]";
const CUBE_SCENE = "translate-y-5 scale-[0.6] sm:translate-y-3 sm:scale-[0.76]";

export function WeekBar({
  assessment,
  withIdea,
  checking,
  capacityHours,
}: {
  assessment: CapacityAssessment | null;
  withIdea: boolean;
  checking: boolean;
  /** Draws the empty box before the first check comes back. */
  capacityHours: number;
}) {
  if (assessment === null) {
    return (
      <figure className="rounded-2xl bg-shell/70 p-4">
        <WeekCube playful capacity={capacityHours} blocks={[]} className={CUBE_BOX} sceneClassName={CUBE_SCENE} />
        <figcaption className="mt-2 text-sm text-quiet" aria-live="polite">
          {checking ? "Checking your week…" : `This box is your ${capacityHours} h week. Add a task with hours to see it fill up.`}
        </figcaption>
      </figure>
    );
  }

  const f = assessment.figures;
  const tasks = assessment.existing.filter((c) => (c.estimated_hours ?? 0) > 0);
  const blocks: Block[] = tasks.map((c, i) => ({
    id: c.id,
    label: c.description,
    hours: c.estimated_hours ?? 0,
    tone: FLAT_TONE[TONE_CYCLE[i % TONE_CYCLE.length]],
  }));
  const cubeBlocks: CubeBlock[] = tasks.map((c, i) => ({
    id: c.id,
    label: c.description,
    hours: c.estimated_hours ?? 0,
    place: "in",
    tone: TONE_CYCLE[i % TONE_CYCLE.length],
  }));
  const ideaHours = assessment.proposal.estimated_hours ?? 0;
  if (withIdea && ideaHours > 0) {
    blocks.push({ id: "idea", label: `New: ${assessment.proposal.description}`, hours: ideaHours, tone: FLAT_TONE.idea });
    cubeBlocks.push({ id: "idea", label: `New: ${assessment.proposal.description}`, hours: ideaHours, place: "in", tone: "idea" });
  }
  const free = withIdea ? (f.balance === "surplus" ? hoursOf(f.balance_amount) : 0) : hoursOf(f.remaining);
  const capacity = f.capacity.hours;
  const planned = withIdea && f.proposed_total ? f.proposed_total.hours : f.existing_allocated.hours;
  const scale = Math.max(capacity, planned, 1);
  const { text, over } = summary(assessment, withIdea);
  const limitAt = capacity / scale;
  const unknown = assessment.existing.filter((c) => c.estimated_hours === null).map((c) => c.description);

  return (
    <figure className="rounded-2xl bg-shell/70 p-4">
      <WeekCube playful capacity={capacity} blocks={cubeBlocks} status={pill(assessment, withIdea)} className={CUBE_BOX} sceneClassName={CUBE_SCENE} />
      <div className="relative mt-2 pt-6">
        <div className="flex h-11 w-full gap-1 overflow-hidden rounded-xl" role="img" aria-label={text}>
          <AnimatePresence initial={false}>
            {blocks.map((b) => (
              <motion.div
                key={b.id}
                layout
                initial={{ opacity: 0, width: 0 }}
                animate={{ opacity: 1, width: `${(b.hours / scale) * 100}%` }}
                exit={{ opacity: 0, width: 0 }}
                transition={{ duration: 0.5, ease: EASE }}
                className={`flex min-w-0 shrink-0 flex-col justify-between overflow-hidden rounded-lg px-2 py-1.5 ${b.tone}`}
                title={`${b.label}: ${b.hours} h`}
              >
                <span className="truncate text-[11px] font-semibold leading-tight">{b.label}</span>
                <span className="font-mono text-[10px] tabular-nums opacity-80">{b.hours} h</span>
              </motion.div>
            ))}
            {free > 0 ? (
              <motion.div
                key="free"
                layout
                initial={{ opacity: 0 }}
                animate={{ opacity: 1, width: `${(free / scale) * 100}%` }}
                exit={{ opacity: 0, width: 0 }}
                transition={{ duration: 0.5, ease: EASE }}
                className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(23,25,35,0.07)_6px_12px)] text-[11px] font-medium text-quiet ring-1 ring-inset ring-charcoal/10"
              >
                <span className="truncate px-1">free</span>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>
        <motion.div
          aria-hidden
          className="pointer-events-none absolute bottom-[-6px] top-1 border-l-2 border-dashed border-charcoal"
          animate={{ left: `${limitAt * 100}%` }}
          transition={{ duration: 0.5, ease: EASE }}
        >
          <span className={`absolute -top-1 whitespace-nowrap ${limitAt > 0.85 ? "-translate-x-full" : "-translate-x-1/2"}`}>
            <span className="whitespace-nowrap rounded-full bg-raised px-2 py-0.5 font-mono text-[10px] text-white">
              your {capacity} h
            </span>
          </span>
        </motion.div>
      </div>
      <figcaption className={`mt-4 text-sm font-medium ${over ? "text-cut" : "text-charcoal"}`} aria-live="polite">
        {text}
        {unknown.length ? <span className="block text-xs font-normal text-quiet">No hours yet for: {unknown.join(", ")}.</span> : null}
      </figcaption>
    </figure>
  );
}
