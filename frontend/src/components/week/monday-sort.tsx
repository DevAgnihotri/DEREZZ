import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import Link from "@/components/router-link";
import { useCallback, useEffect, useRef, useState, useTransition, type ReactNode } from "react";

import { guessEstimatesAction, sortWeekAction, weekTotalsAction, type PlanFailure } from "@/app/week/[contextId]/actions";
import { TONE_CYCLE, toneColor, WeekCube, type CubeBlock, type CubePlace, type CubeStatus } from "@/components/cube/week-cube";
import { AGENT_ORDER, AgentIcon } from "@/components/agents/agents";
import { btnPrimary, btnSecondary, EASE, field, Icon, type IconName } from "@/components/demo/ui";
import { figureText } from "@/lib/capacity/present";
import {
  sortBlocker,
  applySort,
  attachGuesses,
  confirmGuess,
  filled,
  listPrompts,
  MAX_TASKS,
  newTask,
  orLost,
  PILE_HELP,
  PILE_LABEL,
  planRequest,
  reviewLink,
  type TaskRow,
  MAX_NOTE,
  withAnswer,
} from "@/lib/week-plan/form";
import { roleRouteSummary, type AiCatalog, type AiRouteMap } from "@/lib/ai-routing";
import { modelDisplayName, REVIEWERS } from "@/lib/review/present";
import { saveHandoff } from "@/lib/review/prefill";
import { logActivity } from "@/lib/company-activity";
import {
  PILES,
  type GoalImpact,
  type Pile,
  type TaskKind,
  type TaskReading,
  type WeekPlanAssessment,
  type WeekSort,
} from "@/lib/week-plan/types";
import { ImpactChip, SortStory, SortThinking, SortVerdict } from "./sort-team";
import { capitalizeField } from "@/lib/text";

/**
 * The Monday Sort (ADR-026, ADR-029). The founder pours in their tasks, confirms hours
 * (typing them, or accepting an AI guess), asks the four AI agents for a This week / Later /
 * Drop proposal, sees how each agent reasoned, moves anything they disagree with, and says
 * "This is my week".
 *
 * Every total on screen comes from the API's deterministic check, re-run as things change.
 * The browser adds nothing up. AI output is shown as suggestions, labelled with the model,
 * and nothing becomes the founder's until they act. Nothing is stored.
 */

type Phase = "list" | "sorted" | "accepted";

/**
 * Leave this week's tasks for the review in this tab only, never in the URL. If storage
 * is unavailable (some private modes), the review simply opens empty.
 */
function handOff(contextId: string, thisWeek: readonly TaskRow[], idea: { title: string; hours: string } | null) {
  try {
    saveHandoff(window.sessionStorage, contextId, thisWeek, idea, Date.now());
  } catch {
    // Storage refused: the link still works, without prefilled tasks.
  }
}

const LIVE_DELAY_MS = 400;
// After this long, say that the wait is bounded, so a slow answer doesn't look stuck.
const SLOW_AFTER_S = 15;

const compactField = field.replace("w-full", "");

type Totals = {
  /** The last good totals; null before the first answer or while an input is refused. */
  totals: WeekPlanAssessment | null;
  /** Inputs the API refused, by "task-N.hours" / "task-N.title". */
  refused: Record<string, string>;
  /** True when the totals answer the founder's latest edit, not an older one. */
  current: boolean;
};

/** Re-runs the free totals check shortly after the founder stops changing things. */
function useTotals(contextId: string, contextVersion: number, rows: TaskRow[]): Totals {
  const [state, setState] = useState<{ key: string; totals: WeekPlanAssessment | null; refused: Record<string, string> }>({
    key: "",
    totals: null,
    refused: {},
  });
  const latest = useRef(0);
  const key = JSON.stringify(filled(rows).map((r) => [r.id, r.title, r.hours, r.pile]));
  useEffect(() => {
    const id = ++latest.current;
    const timer = window.setTimeout(async () => {
      try {
        const outcome = await weekTotalsAction(contextId, contextVersion, JSON.parse(JSON.stringify(rows)) as TaskRow[]);
        // Ignore answers to older edits.
        if (id !== latest.current || !outcome) return;
        setState(outcome.ok ? { key, totals: outcome.result, refused: {} } : { key, totals: null, refused: outcome.byRow });
      } catch {
        // Totals are a helper: a failed check leaves the previous state on screen.
      }
    }, LIVE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // `key` captures every input the check depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, contextId, contextVersion]);
  if (filled(rows).length === 0) return { totals: null, refused: {}, current: true };
  return { totals: state.totals, refused: state.refused, current: state.key === key };
}

function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) return;
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => {
      window.clearInterval(timer);
      setSeconds(0);
    };
  }, [running]);
  return seconds;
}

const PLACE: Record<Pile, CubePlace> = { this_week: "in", later: "aside", drop: "gone" };

/** This week is green, Later yellow, Drop red: the same colours as DO, DEFER and DROP. */
const PILE_STYLE: Record<Pile, { icon: IconName; panel: string; badge: string; on: string; off: string; bar: string }> = {
  this_week: {
    icon: "calendar",
    panel: "bg-go-soft/60 ring-go/20",
    badge: "bg-go text-black",
    on: "bg-go text-black ring-go",
    off: "hover:bg-go-soft hover:text-go hover:ring-go/40",
    bar: "border-l-go",
  },
  later: {
    icon: "clock",
    panel: "bg-sun-soft/70 ring-sun/50",
    badge: "bg-sun text-black",
    on: "bg-sun text-black ring-sun",
    off: "hover:bg-sun-soft hover:text-defer hover:ring-sun",
    bar: "border-l-sun",
  },
  drop: {
    icon: "x",
    panel: "bg-cut-soft/60 ring-cut/20",
    badge: "bg-cut text-black",
    on: "bg-cut text-black ring-cut",
    off: "hover:bg-cut-soft hover:text-cut hover:ring-cut/40",
    bar: "border-l-cut",
  },
};

/** An icon for each list prompt. */
const PROMPT_ICON: Record<string, IconName> = {
  goal: "target",
  "put-off": "flag",
  deadline: "calendar",
  promise: "users",
  should: "question",
};

function cubeOf(rows: TaskRow[], totals: WeekPlanAssessment | null, phase: Phase): { blocks: CubeBlock[]; status?: CubeStatus } {
  if (!totals) return { blocks: [] };
  const toneOf = new Map(rows.map((r, i) => [r.id, TONE_CYCLE[i % TONE_CYCLE.length]]));
  const blocks: CubeBlock[] = totals.items
    .filter((i) => (i.estimated_hours ?? 0) > 0)
    .map((i) => ({
      id: i.id,
      label: i.title,
      hours: i.estimated_hours ?? 0,
      tone: toneOf.get(i.id),
      place: phase === "list" || i.pile === null ? "in" : PLACE[i.pile],
    }));
  const f = totals.figures;
  const cap = figureText(f.capacity);
  if (phase === "list") {
    const over = f.all_over.hours > 0;
    return {
      blocks,
      status: { text: over ? `${figureText(f.all_work)} of ${cap} · ${figureText(f.all_over)} over` : `${figureText(f.all_work)} of ${cap} · it fits`, tone: over ? "over" : "neutral" },
    };
  }
  const tone: CubeStatus["tone"] = f.fits === false ? "over" : f.fits ? "fit" : "wait";
  const tail = f.fits === false ? `${figureText(f.this_week_over)} over` : f.fits ? `${figureText(f.this_week_free)} free` : "some hours unknown";
  return { blocks, status: { text: `This week ${figureText(f.this_week)} of ${cap} · ${tail}`, tone } };
}

/** The same state as the cube, in words, from the API's figures. */
function totalsText(totals: WeekPlanAssessment | null, phase: Phase, refused: boolean): string {
  if (refused) return "Fix the marked task to see your totals.";
  if (!totals) return "Add a task to see your week fill up.";
  const f = totals.figures;
  const cap = figureText(f.capacity);
  if (phase === "list") {
    const unknown = totals.unestimated.length ? ` ${totals.unestimated.length} task(s) have no hours yet, so this is a minimum.` : "";
    return f.all_over.hours > 0
      ? `Everything together: ${figureText(f.all_work)} of work for your ${cap} week, ${figureText(f.all_over)} too much.${unknown}`
      : `Everything together: ${figureText(f.all_work)} of work for your ${cap} week. It fits.${unknown}`;
  }
  if (f.fits === false) return `This week: ${figureText(f.this_week)} of ${cap}, ${figureText(f.this_week_over)} over. Move something to Later or Drop.`;
  if (f.fits === null) return `This week: ${figureText(f.this_week)} of ${cap}. Some hours are unknown, so this is a minimum.`;
  return `This week: ${figureText(f.this_week)} of ${cap}, ${figureText(f.this_week_free)} free. Later: ${figureText(f.later)}. Drop: ${figureText(f.drop)}.`;
}

export function MondaySort({
  contextId,
  contextVersion,
  capacityHours,
  aiCatalog,
  aiRoutes,
  aiConfigured,
  goal,
  puttingOff,
}: {
  contextId: string;
  contextVersion: number;
  capacityHours: number;
  aiCatalog: AiCatalog | null;
  aiRoutes: AiRouteMap;
  aiConfigured: boolean | null;
  /** The founder's confirmed goal and what they keep putting off, for the list prompts. */
  goal: string;
  puttingOff: string;
}) {
  const reduce = useReducedMotion();
  const [phase, setPhase] = useState<Phase>("list");
  const [rows, setRows] = useState<TaskRow[]>([newTask(1)]);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const nextId = useRef(2);
  const [sort, setSort] = useState<WeekSort | null>(null);
  const [failure, setFailure] = useState<PlanFailure | null>(null);
  const [guessNote, setGuessNote] = useState<string | null>(null);
  const [streamSteps, setStreamSteps] = useState<
    Array<{ node: string; label: string; status: "running" | "done" | "failed"; output: string; handoff: string | null }>
  >([]);
  const [guessing, startGuess] = useTransition();
  const [sorting, startSort] = useTransition();
  const elapsed = useElapsed(sorting || guessing);
  const { totals, refused, current } = useTotals(contextId, contextVersion, rows);
  const moved = useRef(false);

  useEffect(() => {
    const valid = filled(rows);
    if (valid.length === 0) return;
    try {
      window.localStorage.setItem(
        `DEREZZ.tasks.${contextId}`,
        JSON.stringify(
          valid.map((r) => ({
            id: r.id,
            title: r.title,
            hours: r.hours,
            pile: r.pile ?? "this_week",
            note: r.note,
            must: r.must,
          })),
        ),
      );
    } catch {
      // ignore storage errors
    }
  }, [rows, contextId]);

  const model = aiCatalog ? roleRouteSummary(aiCatalog, aiRoutes, ["estimator"]) : "the AI model";
  const modelOn = aiCatalog
    ? roleRouteSummary(aiCatalog, aiRoutes, ["analyst", "strategist", "skeptic", "verifier", "sorter", "synthesize"])
    : "the AI team";
  const aiOff = aiConfigured === false || Object.keys(aiRoutes).length === 0;
  const tasks = filled(rows);
  const missing = tasks.filter((r) => r.hours.trim() === "");
  // Errors from the last AI request, then whatever the live check refuses right now.
  const byRow = { ...(failure?.byRow ?? {}), ...refused };
  const isRefused = Object.keys(refused).length > 0;

  // The next panel's heading mounts only after the old panel's exit animation
  // (AnimatePresence mode="wait"), so focus it when it mounts, not when the phase changes.
  const headingRef = useCallback(
    (el: HTMLHeadingElement | null) => {
      if (!el || !moved.current) return;
      moved.current = false;
      el.focus({ preventScroll: true });
      el.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    },
    [reduce],
  );

  // The running panel opens below the buttons, often below the fold: bring it into view
  // once, when it mounts, so the founder sees the agents at work.
  const showThinking = useCallback(
    (el: HTMLDivElement | null) => {
      el?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "center" });
    },
    [reduce],
  );

  const go = (next: Phase) => {
    moved.current = true;
    setFailure(null);
    setPhase(next);
  };

  const update = (id: string, patch: Partial<TaskRow>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const add = (title = "") => {
    if (rows.length >= MAX_TASKS) return;
    const blank = title && rows.find((r) => r.title.trim() === "");
    if (blank) {
      update(blank.id, { title });
      return;
    }
    setRows((rs) => [...rs, newTask(nextId.current++, title)]);
  };
  /** Open a blank row for a prompt (reusing an empty one) and put the cursor in it. */
  const startFrom = (prompt: string) => {
    const blank = rows.find((r) => r.title.trim() === "");
    let id = blank?.id;
    if (blank) update(blank.id, { prompt });
    else if (rows.length < MAX_TASKS) {
      const row = { ...newTask(nextId.current++), prompt };
      id = row.id;
      setRows((rs) => [...rs, row]);
    }
    if (id) window.setTimeout(() => document.querySelector<HTMLInputElement>(`[data-task-input="${id}-title"]`)?.focus(), 50);
  };
  const remove = (id: string) => setRows((rs) => (rs.length > 1 ? rs.filter((r) => r.id !== id) : [newTask(nextId.current++)]));
  const MOCK_WEEK_PRESETS: Array<{ label: string; tasks: Array<{ title: string; hours: string; note?: string }> }> = [
    {
      label: "Growth Week",
      tasks: [
        { title: "Follow up with 14 walker leads", hours: "4", note: "Highest chance of closing 4+ paying walkers this week" },
        { title: "Fix Stripe payout webhook", hours: "3", note: "Walkers are waiting on Friday payouts" },
        { title: "Rewrite onboarding screens", hours: "6" },
        { title: "Send Friday investor update", hours: "2" },
        { title: "Build AI breed matcher", hours: "4" },
      ],
    },
    {
      label: "SaaS Launch",
      tasks: [
        { title: "Ship pricing page & Stripe checkout", hours: "5", note: "Required before launch day" },
        { title: "Record 90-second product demo", hours: "3" },
        { title: "Set up dark mode toggle", hours: "4" },
        { title: "Email 25 beta waitlist users", hours: "2", note: "Direct conversion to paid" },
        { title: "Refactor database indexes", hours: "5" },
      ],
    },
    {
      label: "Fundraising Sprint",
      tasks: [
        { title: "Finalize 10-slide seed deck", hours: "5" },
        { title: "Warm intros to 12 angel investors", hours: "3", note: "Time-sensitive this week" },
        { title: "Fix mobile nav overflow bug", hours: "2" },
        { title: "Build custom analytics dashboard", hours: "6" },
        { title: "Prepare data room metrics sheet", hours: "3" },
      ],
    },
    {
      label: "Bug & Tech-Debt",
      tasks: [
        { title: "Fix login session timeout bug", hours: "3", note: "Blocking 4 active customers" },
        { title: "Add automated backup cron", hours: "2" },
        { title: "Migrate CSS framework", hours: "8" },
        { title: "Write E2E checkout test", hours: "3" },
        { title: "Redesign footer links", hours: "2" },
      ],
    },
  ];

  const loadMockTasks = (presetIndex = 0) => {
    const mocks = MOCK_WEEK_PRESETS[presetIndex]?.tasks ?? MOCK_WEEK_PRESETS[0].tasks;
    setRows(
      mocks.map((m, idx) => ({
        ...newTask(nextId.current++, m.title),
        hours: m.hours,
        note: m.note ?? "",
        tone: TONE_CYCLE[idx % TONE_CYCLE.length],
      })),
    );
    setSort(null);
    setFailure(null);
  };

  const nudge = (row: TaskRow, delta: number) => {
    // Editing the founder's own input, not a capacity calculation.
    const current = Number(row.hours);
    const base = Number.isFinite(current) ? current : 0;
    update(row.id, { hours: String(Math.max(0, base + delta)), guess: null });
  };

  const guess = () =>
    startGuess(async () => {
      setFailure(null);
      setGuessNote(null);
      const outcome = await orLost(guessEstimatesAction(contextId, contextVersion, rows, aiRoutes));
      if (!outcome.ok) {
        setFailure(outcome);
        return;
      }
      setRows((rs) => attachGuesses(rs, outcome.result.guesses));
      setGuessNote(outcome.result.disclaimer);
    });

  const [blockerShown, setBlockerShown] = useState(false);
  const sortBlock = sortBlocker(rows, isRefused);

  const onSortClick = () => {
    if (sortBlock) {
      setBlockerShown(true);
      if (sortBlock.focus) {
        document.querySelector<HTMLInputElement>(`[data-task-input="${sortBlock.focus.id}-${sortBlock.focus.field}"]`)?.focus();
      }
      return;
    }
    setBlockerShown(false);
    runSort();
  };

  const runSort = () =>
    startSort(async () => {
      setFailure(null);
      setStreamSteps([]);
      try {
        const res = await fetch(`/strategic-contexts/${contextId}/week-plan/sort/stream`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(aiRoutes ? { "X-AI-Routes": JSON.stringify(aiRoutes) } : {}),
          },
          body: JSON.stringify(planRequest(rows, contextVersion, false)),
        });
        if (!res.ok || !res.body) {
          throw new Error(`Sort stream failed (${res.status})`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalSort: WeekSort | null = null;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith("data:")) continue;
            const payload = JSON.parse(line.slice(5).trim()) as {
              type: string;
              node?: string;
              label?: string;
              status?: "running" | "done" | "failed";
              output?: string;
              handoff?: string | null;
              data?: WeekSort;
              message?: string;
            };
            if (payload.type === "step" && payload.node) {
              const stepItem = {
                node: payload.node,
                label: payload.label ?? payload.node,
                status: payload.status ?? "running",
                output: payload.output ?? "",
                handoff: payload.handoff ?? null,
              };
              setStreamSteps((prev) => {
                const idx = prev.findIndex((s) => s.node === stepItem.node && s.status === "running");
                if (idx !== -1) {
                  const next = [...prev];
                  next[idx] = stepItem;
                  return next;
                }
                return [...prev, stepItem];
              });
            } else if (payload.type === "result" && payload.data) {
              finalSort = payload.data;
            } else if (payload.type === "error") {
              setFailure({
                ok: false,
                message: payload.message ?? "Sort failed.",
                code: null,
                byRow: {},
              });
              return;
            }
          }
        }

        if (finalSort) {
          setSort(finalSort);
          setAnswered(new Set());
          setRows((rs) => applySort(rs, finalSort!));
          logActivity({
            kind: "monday-sort",
            title: "Monday Sort",
            summary: `Sorted ${filled(rows).length} tasks against ${capacityHours}h week`,
          });
          go("sorted");
        }
      } catch (err) {
        setFailure({
          ok: false,
          message: err instanceof Error ? err.message : "Could not run week sort.",
          code: null,
          byRow: {},
        });
      }
    });

  const sortMyself = () => {
    setSort(null);
    setRows((rs) => rs.map((r) => ({ ...r, pile: r.pile ?? "this_week", suggested: null, reason: null })));
    go("sorted");
  };

  const cube = cubeOf(rows, totals, phase);
  const words = totalsText(totals, phase, isRefused);
  const fits = totals?.figures.fits;
  const thisWeek = tasks.filter((r) => r.pile === "this_week");
  const titles = Object.fromEntries(rows.map((r) => [r.id, r.title]));
  const impacts: Record<string, GoalImpact> = Object.fromEntries((sort?.team.strategist.links ?? []).map((l) => [l.id, l.impact]));
  const readings: Record<string, TaskReading> = Object.fromEntries((sort?.team.analyst.readings ?? []).map((r) => [r.id, r]));
  const answer = (id: string, text: string) => {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, note: withAnswer(r.note, text) } : r)));
    setAnswered((a) => new Set(a).add(id));
  };

  return (
    <div className="mx-auto grid w-full max-w-[1320px] grid-cols-[minmax(0,1fr)] gap-8 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-12">
      <aside className="lg:order-2">
        <div className="relative overflow-hidden rounded-[32px] bg-surface p-5 shadow-[0_1px_0_rgba(23,25,35,0.04),0_30px_60px_-36px_rgba(23,25,35,0.35)] ring-1 ring-charcoal/[0.06] lg:sticky lg:top-24">
          <div aria-hidden className="absolute -right-16 -top-20 size-64 rounded-full bg-white/[0.07] blur-[70px]" />
          <p className="relative flex items-center justify-between text-sm font-semibold text-quiet">
            <span>Your {capacityHours} h week</span>
            <span className="flex items-center gap-3">
              {(["this_week", "later", "drop"] as const).map((p) => (
                <span key={p} className="flex items-center gap-1">
                  <span className={`size-2 rounded-full ${PILE_STYLE[p].badge.split(" ")[0]}`} />
                  {PILE_LABEL[p]}
                </span>
              ))}
            </span>
          </p>
          <WeekCube playful capacity={capacityHours} blocks={cube.blocks} status={cube.status} className="h-[240px] w-full sm:h-[380px]" sceneClassName="translate-y-2 scale-[0.42] min-[400px]:scale-[0.48] sm:translate-y-4 sm:scale-[0.78]" />
          <p className={`relative mt-2 text-base font-semibold ${(phase === "list" ? (totals?.figures.all_over.hours ?? 0) > 0 : fits === false) ? "text-cut" : "text-charcoal"}`} aria-live="polite">
            {words}
          </p>
          <p className="relative mt-1 flex items-center gap-1.5 text-xs text-quiet">
            <Icon name="lock" className="size-3.5" />
            {phase !== "list" ? "Later sits beside the box, Drop floats away. " : ""}Drag the box to turn it. Code does the maths, not the AI.
          </p>
        </div>
      </aside>

      <div className="min-w-0 lg:order-1">
        <AnimatePresence mode="wait" initial={false}>
          {phase === "list" ? (
            <Panel key="list">
              <Kicker>Step 1 of 2 · Pour it all in</Kicker>
              <h2 ref={headingRef} tabIndex={-1} className="mt-2 text-3xl font-bold tracking-[-0.02em] outline-none sm:text-4xl">
                What&apos;s on your plate?
              </h2>
              <p className="mt-2 text-lg text-slate">
                Write it all down. Most of it won&apos;t make this week, and that&apos;s the point.
              </p>

              <div className="mt-6 rounded-[22px] bg-surface/60 p-4 ring-1 ring-charcoal/[0.06] backdrop-blur">
                <p className="text-sm font-semibold text-quiet">Stuck? Think of</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {listPrompts(goal, puttingOff).map((p) => (
                    <Chip key={p.key} onClick={() => startFrom(p.placeholder)}>
                      <Icon name={PROMPT_ICON[p.key] ?? "plus"} className="size-3.5 text-electric-ink" />
                      {p.label}
                    </Chip>
                  ))}
                </div>
              </div>

              <LayoutGroup>
                <ul className="mt-5 space-y-3">
                  <AnimatePresence initial={false}>
                    {rows.map((row, index) => (
                      <motion.li
                        key={row.id}
                        layout
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.3, ease: EASE }}
                        className="rounded-2xl border border-rule bg-surface p-3 shadow-[0_1px_0_rgba(23,25,35,0.03)]"
                      >
                        <TaskEditor
                          tone={toneColor(TONE_CYCLE[index % TONE_CYCLE.length])}
                          row={row}
                          index={index}
                          errors={byRow}
                          onChange={(patch) => update(row.id, patch)}
                          onNudge={(d) => nudge(row, d)}
                          onRemove={() => remove(row.id)}
                          modelName={model}
                        />
                      </motion.li>
                    ))}
                  </AnimatePresence>
                </ul>
              </LayoutGroup>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => add()} disabled={rows.length >= MAX_TASKS} className={`${btnSecondary} !py-2.5`}>
                  <Icon name="plus" className="size-4" />
                  Add a task
                </button>
                {MOCK_WEEK_PRESETS.map((preset, idx) => (
                  <button key={preset.label} type="button" onClick={() => loadMockTasks(idx)} className={`${btnSecondary} !py-2.5`}>
                    <Icon name="spark" className="size-4" />
                    Mock: {preset.label}
                  </button>
                ))}
              </div>

              {missing.length ? (
                <div className="mt-6 rounded-2xl border border-sun bg-sun-soft p-4">
                  <p className="text-sm text-charcoal">
                    <strong>{missing.length === 1 ? "1 task has" : `${missing.length} tasks have`} no hours yet.</strong> Type your own, or let {model} guess.
                    A guess is only counted once you confirm it.
                  </p>
                  <button type="button" onClick={guess} disabled={guessing || aiOff} className={`${btnSecondary} mt-3 !py-2.5`}>
                    <Icon name="spark" className="size-4" />
                    {guessing ? `${model} is guessing… ${elapsed}s` : `Guess the missing hours with ${model}`}
                  </button>
                  <SlowNote show={guessing && elapsed >= SLOW_AFTER_S} seconds={100} />
                </div>
              ) : null}
              {guessNote ? <p className="mt-3 text-xs text-quiet">{guessNote}</p> : null}

              <Failure failure={failure} />

              <div className="mt-8 border-t border-rule pt-6">
                {aiOff ? (
                  <p role="note" className="mb-4 rounded-2xl bg-shell px-4 py-3 text-sm text-slate">
                    The AI is switched off on this server, so it can&apos;t sort for you. You can still sort your week yourself.
                  </p>
                ) : (
                  <p className="mb-4 flex flex-wrap items-center gap-2 text-sm text-slate">
                    <Icon name="users" className="size-4 shrink-0 text-electric-ink" />
                    <strong className="text-charcoal">4 AI agents</strong> ({modelOn}) sort it into
                    {(["this_week", "later", "drop"] as const).map((p) => (
                      <span key={p} className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.06em] ${PILE_STYLE[p].badge}`}>
                        {PILE_LABEL[p]}
                      </span>
                    ))}
                    You decide.
                  </p>
                )}
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={onSortClick}
                    disabled={sorting || aiOff}
                    aria-describedby={sortBlock ? "sort-blocker" : undefined}
                    className={btnPrimary}
                  >
                    <Icon name="spark" className="size-4" />
                    {sorting ? `Your 4 AI agents are sorting… ${elapsed}s` : `Sort my week with 4 AI agents`}
                  </button>
                  <button type="button" onClick={sortMyself} disabled={sorting || tasks.length === 0} className={btnSecondary}>
                    I&apos;ll sort it myself
                  </button>
                </div>
                {sorting ? (
                  <div ref={showThinking}>
                    <SortThinking modelOn={modelOn} elapsed={elapsed} />
                  </div>
                ) : null}
                {streamSteps.length > 0 ? (
                  <div className="mt-5 rounded-[28px] bg-raised p-5 text-xs text-white ring-1 ring-white/10 sm:p-6">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3">
                      <p className="font-semibold uppercase tracking-[0.14em] text-white/60">
                        Live agent pipeline
                      </p>
                      <span className="text-[11px] text-white/45">{streamSteps.length} steps</span>
                    </div>
                    <ul className="mt-4 space-y-3">
                      {streamSteps.map((s, i) => (
                        <li
                          key={`${s.node}-${i}`}
                          className="rounded-2xl border border-white/10 bg-black/45 p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-white">{s.label}</span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                s.status === "done"
                                  ? "bg-go/20 text-go"
                                  : s.status === "failed"
                                    ? "bg-cut/20 text-cut"
                                    : "animate-pulse bg-white/15 text-white"
                              }`}
                            >
                              {s.status}
                            </span>
                          </div>
                          {s.output ? (
                            <p className="mt-2 rounded-xl bg-white/[0.04] px-3 py-2 leading-relaxed text-white/80">
                              {s.output}
                            </p>
                          ) : null}
                          {s.handoff ? (
                            <p className="mt-2 text-[11px] text-white/50">→ {s.handoff}</p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <SlowNote show={sorting && elapsed >= SLOW_AFTER_S * 4} seconds={180} />
                {sortBlock ? (
                  <p
                    id="sort-blocker"
                    role={blockerShown ? "alert" : undefined}
                    className={
                      blockerShown
                        ? "mt-3 flex items-start gap-2 rounded-2xl border border-sun bg-sun-soft px-4 py-3 text-sm font-medium text-charcoal"
                        : "mt-3 text-xs text-quiet"
                    }
                  >
                    {blockerShown ? <Icon name="info" className="mt-0.5 size-4 shrink-0" /> : null}
                    <span>{sortBlock.message}</span>
                  </p>
                ) : null}
              </div>
            </Panel>
          ) : null}

          {phase === "sorted" ? (
            <Panel key="sorted">
              <Kicker>Step 2 of 2 · Make it yours</Kicker>
              <h2 ref={headingRef} tabIndex={-1} className="mt-2 text-3xl font-bold tracking-[-0.02em] outline-none sm:text-4xl">
                {sort ? "Here's a week that fits. Change anything." : "Sort your week."}
              </h2>
              {sort ? (
                <>
                  <SortVerdict sort={sort} modelOn={modelDisplayName(sort.model)} />
                </>
              ) : (
                <p className="mt-2 text-lg text-slate">Move what doesn&apos;t fit.</p>
              )}

              {answered.size > 0 && !aiOff ? (
                <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-sun bg-sun-soft px-4 py-3">
                  <p className="min-w-0 flex-1 text-sm text-charcoal">
                    <strong>Your {answered.size === 1 ? "answer is" : "answers are"} saved on the task.</strong> Sort again so the agents use {answered.size === 1 ? "it" : "them"}.
                  </p>
                  <button type="button" onClick={runSort} disabled={sorting} className={`${btnSecondary} !py-2`}>
                    <Icon name="spark" className="size-4" />
                    {sorting ? `Sorting again… ${elapsed}s` : "Sort again with my answers"}
                  </button>
                </div>
              ) : null}
              {sorting ? <SortThinking modelOn={modelOn} elapsed={elapsed} /> : null}

              <div className="mt-6 space-y-4">
                {PILES.map((pile) => (
                  <PileSection
                    key={pile}
                    pile={pile}
                    rows={tasks.filter((r) => r.pile === pile)}
                    total={totals ? figureText(totals.figures[pile]) : null}
                    impacts={impacts}
                    readings={readings}
                    answered={answered}
                    onAnswer={answer}
                    errors={byRow}
                    onMove={(id, to) => update(id, { pile: to })}
                    onNudge={nudge}
                    onHours={(id, hours) => update(id, { hours })}
                    contextId={contextId}
                    thisWeek={thisWeek}
                  />
                ))}
              </div>

              <Failure failure={failure} />

              <div className="mt-8 flex flex-col gap-3 border-t border-rule pt-6 sm:flex-row">
                <button type="button" onClick={() => go("accepted")} disabled={!current || fits !== true || thisWeek.length === 0} className={btnPrimary}>
                  <Icon name="check" className="size-4" />
                  This is my week
                </button>
                <button type="button" onClick={() => go("list")} className={btnSecondary}>
                  <Icon name="back" className="size-4" />
                  Back to my list
                </button>
              </div>
              {fits === false ? (
                <p className="mt-3 text-sm text-cut">This week is over your hours. Move something to Later or Drop first.</p>
              ) : fits === null ? (
                <p className="mt-3 text-sm text-quiet">Give every task in This week its hours first, so you know it fits.</p>
              ) : null}
              {sort ? <SortStory sort={sort} titles={titles} /> : null}
            </Panel>
          ) : null}

          {phase === "accepted" ? (
            <Panel key="accepted">
              <Kicker>Your week</Kicker>
              <h2 ref={headingRef} tabIndex={-1} className="mt-2 text-3xl font-bold tracking-[-0.02em] outline-none sm:text-4xl">
                Your week is set. Protect it.
              </h2>
              <p className="mt-2 text-lg text-slate">
                {totals ? `${figureText(totals.figures.this_week)} of your ${figureText(totals.figures.capacity)}. ` : null}Not saved yet: keep this tab open.
              </p>
              <ol className="mt-5 space-y-2">
                {thisWeek.map((r, i) => (
                  <li key={r.id} className="flex items-center gap-3 rounded-2xl border border-rule bg-surface px-4 py-3">
                    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-go text-xs font-bold text-black">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate font-medium text-charcoal">{r.title}</span>
                    <span className="font-mono text-sm text-quiet">{r.hours} h</span>
                  </li>
                ))}
              </ol>

              {sort ? (
                <div className="mt-5 grid gap-3 sm:grid-cols-2 sm:items-start">
                  <div className="rounded-2xl bg-electric-soft/60 p-4 ring-1 ring-go/15">
                    <p className="kicker text-electric-ink">What your agents said it is for</p>
                    <p className="mt-1.5 font-semibold leading-snug text-charcoal">{sort.team.strategist.focus}</p>
                  </div>
                  {sort.watch_for.length ? (
                    <div className="rounded-2xl bg-cut-soft/50 p-4 ring-1 ring-cut/15">
                      <p className="kicker text-cut">Change the plan if</p>
                      <ul className="mt-1.5 space-y-1.5">
                        {sort.watch_for.map((w) => (
                          <li key={w} className="flex gap-2 text-sm leading-snug text-charcoal">
                            <Icon name="arrow" className="mt-0.5 size-3.5 shrink-0 text-cut" />
                            <span>{w}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div className="mt-8 rounded-[24px] bg-raised p-6 text-white">
                <p className="font-display text-2xl font-bold tracking-[-0.015em]">Something new came up?</p>
                <p className="mt-1 text-white/70">Check it against this week before you say yes.</p>
                <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                  {AGENT_ORDER.map((role) => (
                    <li key={role} className="flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-3 py-2 ring-1 ring-white/10">
                      <AgentIcon role={role} className="size-7 rounded-lg" />
                      <span className="text-sm">
                        <span className="font-semibold">{REVIEWERS[role].name}</span> <span className="text-white/60">· {REVIEWERS[role].role}</span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-xs text-white/50">All four run on {modelOn}. They say DO, DEFER or DROP; you decide.</p>
                <Link
                  href={reviewLink(contextId)}
                  onClick={() => handOff(contextId, thisWeek, null)}
                  className="mt-4 inline-flex items-center gap-2 rounded-full bg-surface px-5 py-3 text-[12px] caps text-charcoal transition-transform"
                >
                  Check a new idea against this week
                  <Icon name="arrow" className="size-4" />
                </Link>
              </div>
              <button type="button" onClick={() => go("sorted")} className={`${btnSecondary} mt-4`}>
                <Icon name="back" className="size-4" />
                Change my week
              </button>
            </Panel>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}

function TaskEditor({
  tone,
  row,
  index,
  errors,
  onChange,
  onNudge,
  onRemove,
  modelName,
}: {
  /** The colour of this task's block in the box. */
  tone: string;
  row: TaskRow;
  index: number;
  errors: Record<string, string>;
  onChange: (patch: Partial<TaskRow>) => void;
  onNudge: (delta: number) => void;
  onRemove: () => void;
  modelName: string;
}) {
  const n = index + 1;
  const hoursError = errors[`${row.id}.hours`];
  const titleError = errors[`${row.id}.title`];
  const noteError = errors[`${row.id}.note`];
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <span aria-hidden className="h-10 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: tone }} />
        <label className="min-w-0 flex-1 basis-48">
          <span className="sr-only">Task {n}</span>
          <input
            data-task-input={`${row.id}-title`}
            className={field}
            value={row.title}
            placeholder={row.prompt ?? `Task ${n}, e.g. Call 5 walkers who signed up`}
            maxLength={200}
            aria-invalid={titleError ? true : undefined}
            onChange={(e) => onChange({ title: capitalizeField(e.target) })}
          />
        </label>
        <div className="flex items-center gap-1.5">
          <Stepper label={`Fewer hours for task ${n}`} icon="minus" onClick={() => onNudge(-1)} />
          <label>
            <span className="sr-only">Hours for task {n}</span>
            <input
              data-task-input={`${row.id}-hours`}
              className={`${compactField} w-[4.5rem] text-center tabular-nums`}
              inputMode="decimal"
              value={row.hours}
              placeholder="h?"
              aria-invalid={hoursError ? true : undefined}
              onChange={(e) => onChange({ hours: e.target.value, guess: null })}
            />
          </label>
          <Stepper label={`More hours for task ${n}`} icon="plus" onClick={() => onNudge(1)} />
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove task ${n}`}
            className="grid size-10 place-items-center rounded-full text-quiet transition-colors hover:bg-cut-soft hover:text-cut"
          >
            <Icon name="x" className="size-4" />
          </button>
        </div>
      </div>
      {titleError || hoursError ? <p className="mt-1.5 text-sm text-cut">{titleError ?? hoursError}</p> : null}
      <div className="mt-2 flex flex-wrap items-center gap-2 pl-3.5">
        <label className="min-w-0 flex-1 basis-56">
          <span className="sr-only">Your note on task {n}</span>
          <input
            data-task-input={`${row.id}-note`}
            className={`${field} !py-2 text-sm`}
            value={row.note}
            placeholder="In your words: what it is, or why it matters (optional)"
            maxLength={MAX_NOTE}
            aria-invalid={noteError ? true : undefined}
            onChange={(e) => onChange({ note: capitalizeField(e.target) })}
          />
        </label>
        <MustToggle on={row.must} label={`Must do task ${n} this week`} onClick={() => onChange({ must: !row.must })} />
      </div>
      {noteError ? <p className="mt-1.5 text-sm text-cut">{noteError}</p> : null}
      <AnimatePresence initial={false}>
        {row.guess ? (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden"
          >
            <div className="mt-2 rounded-xl border border-dashed border-lavender bg-lavender-soft px-3 py-2.5 text-sm">
              <p className="text-charcoal">
                <span className="mr-1.5 rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-[#6b54d6]">Guess</span>
                {modelName} guesses <strong>{row.guess.low_hours}–{row.guess.high_hours} h</strong>, most likely {row.guess.likely_hours} h.{" "}
                <span className="text-slate">{row.guess.basis}</span>
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => row.guess && onChange(confirmGuess(row, row.guess.likely_hours))}
                  className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-black hover:bg-neutral-200 hover:text-black"
                >
                  Use {row.guess.likely_hours} h
                </button>
                <span className="text-xs text-quiet">or type your own hours above. Not counted until you choose.</span>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function PileSection({
  pile,
  rows,
  total,
  impacts,
  readings,
  answered,
  errors,
  onMove,
  onNudge,
  onHours,
  onAnswer,
  contextId,
  thisWeek,
}: {
  pile: Pile;
  rows: TaskRow[];
  total: string | null;
  /** CLU's reading of each task, from the last AI sort. */
  impacts: Record<string, GoalImpact>;
  /** TRON's plain reading of each task, and its question if the title is too vague. */
  readings: Record<string, TaskReading>;
  /** Tasks whose question the founder has answered since the last sort. */
  answered: ReadonlySet<string>;
  onAnswer: (id: string, answer: string) => void;
  errors: Record<string, string>;
  onMove: (id: string, to: Pile) => void;
  onNudge: (row: TaskRow, delta: number) => void;
  onHours: (id: string, hours: string) => void;
  contextId: string;
  thisWeek: TaskRow[];
}) {
  const look = PILE_STYLE[pile];
  return (
    <section aria-labelledby={`pile-${pile}`} className={`rounded-[24px] p-3 ring-1 sm:p-4 ${look.panel}`}>
      <div className="flex items-center justify-between gap-3 px-1">
        <h3 id={`pile-${pile}`} className="flex items-center gap-2.5 text-lg">
          <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-xs font-extrabold uppercase tracking-[0.08em] ${look.badge}`}>
            <Icon name={look.icon} className="size-3.5" />
            {PILE_LABEL[pile]}
          </span>
          <span className="hidden text-sm font-normal text-slate sm:inline">{PILE_HELP[pile]}</span>
        </h3>
        {total ? <span className="shrink-0 whitespace-nowrap font-mono text-sm font-semibold text-charcoal">{total}</span> : null}
      </div>
      <ul className="mt-3 space-y-2">
        <AnimatePresence initial={false}>
          {rows.map((row) => (
            <motion.li
              key={row.id}
              layout
              layoutId={row.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.35, ease: EASE }}
              className={`rounded-2xl border-l-4 bg-surface p-3.5 shadow-[0_1px_2px_rgba(23,25,35,0.06)] ${look.bar}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <p className="min-w-0 flex-1 font-semibold text-charcoal">{row.title}</p>
                <div className="flex items-center gap-1.5">
                  <Stepper label={`Fewer hours for ${row.title}`} icon="minus" onClick={() => onNudge(row, -1)} small />
                  <label>
                    <span className="sr-only">Hours for {row.title}</span>
                    <input
                      className={`${compactField} w-16 !px-2 !py-1.5 text-center text-sm tabular-nums`}
                      inputMode="decimal"
                      value={row.hours}
                      aria-invalid={errors[`${row.id}.hours`] ? true : undefined}
                      onChange={(e) => onHours(row.id, e.target.value)}
                    />
                  </label>
                  <span className="text-sm text-quiet">h</span>
                  <Stepper label={`More hours for ${row.title}`} icon="plus" onClick={() => onNudge(row, 1)} small />
                </div>
              </div>
              {impacts[row.id] || row.must || readings[row.id] ? (
                <p className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {row.must ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-raised px-2.5 py-0.5 text-[11px] font-bold text-white">
                      <Icon name="flag" className="size-3" />
                      Must do
                    </span>
                  ) : null}
                  {readings[row.id] ? <KindChip kind={readings[row.id].kind} /> : null}
                  {impacts[row.id] ? <ImpactChip impact={impacts[row.id]} /> : null}
                </p>
              ) : null}
              {readings[row.id] ? (
                <p className="mt-1.5 text-sm text-slate">
                  <span className="font-semibold text-charcoal">Read as:</span> {readings[row.id].meaning}
                </p>
              ) : null}
              {row.note ? (
                <p className="mt-1 text-sm text-slate">
                  <span className="font-semibold text-charcoal">Your note:</span> {row.note}
                </p>
              ) : null}
              {readings[row.id]?.question && !answered.has(row.id) ? (
                <AnswerBox title={row.title} question={readings[row.id].question} onAnswer={(a) => onAnswer(row.id, a)} />
              ) : null}
              {answered.has(row.id) ? (
                <p className="mt-1 text-xs font-semibold text-go">Added to your note. Sort again to use it.</p>
              ) : null}
              {row.reason ? (
                <p className="mt-1.5 text-sm text-slate">
                  <span className="font-semibold text-electric-ink">AI agents:</span> {row.reason}
                </p>
              ) : null}
              {row.suggested && row.suggested !== row.pile ? (
                <p className="mt-1 text-xs text-quiet">You moved this. The AI agents suggested {PILE_LABEL[row.suggested]}.</p>
              ) : null}
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5" role="group" aria-label={`Where ${row.title} goes`}>
                {PILES.map((to) => (
                  <button
                    key={to}
                    type="button"
                    aria-pressed={row.pile === to}
                    onClick={() => onMove(row.id, to)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-[0.06em] ring-1 transition-colors ${
                      row.pile === to ? PILE_STYLE[to].on : `bg-surface text-charcoal ring-charcoal/10 ${PILE_STYLE[to].off}`
                    }`}
                  >
                    <Icon name={PILE_STYLE[to].icon} className="size-3" />
                    {PILE_LABEL[to]}
                  </button>
                ))}
                {pile !== "this_week" ? (
                  <Link
                    href={reviewLink(contextId)}
                    onClick={() => handOff(contextId, thisWeek, { title: row.title, hours: row.hours })}
                    className="ml-auto text-xs font-semibold text-electric-ink underline-offset-4 hover:underline"
                  >
                    Not sure? Get a full second opinion
                  </Link>
                ) : null}
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
        {rows.length === 0 ? <li className="rounded-2xl border border-dashed border-charcoal/15 bg-surface/50 px-4 py-3 text-sm text-quiet">Nothing here.</li> : null}
      </ul>
    </section>
  );
}

const KIND_LABEL: Record<TaskKind, string> = {
  company: "Company work",
  personal: "Your own life",
  promise: "A promise",
  unclear: "Unclear",
};

function KindChip({ kind }: { kind: TaskKind }) {
  const look = kind === "unclear" ? "bg-sun-soft text-charcoal ring-sun" : "bg-shell text-slate ring-charcoal/10";
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${look}`}>{KIND_LABEL[kind]}</span>;
}

function MustToggle({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title="Pinned tasks stay in This week, whatever the AI thinks"
      onClick={onClick}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-bold ring-1 transition-colors ${
        on ? "bg-raised text-white ring-charcoal" : "bg-surface text-slate ring-charcoal/10 hover:text-charcoal hover:ring-charcoal/25"
      }`}
    >
      <Icon name="flag" className="size-3.5" />
      Must do this week
    </button>
  );
}

/** TRON's question about a vague task, with a one-line answer that joins the task's note. */
function AnswerBox({ title, question, onAnswer }: { title: string; question: string; onAnswer: (answer: string) => void }) {
  const [answer, setAnswer] = useState("");
  return (
    <form
      className="mt-2 rounded-xl border border-sun bg-sun-soft p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        if (answer.trim()) onAnswer(answer);
      }}
    >
      <p className="flex items-start gap-1.5 text-sm text-charcoal">
        <Icon name="question" className="mt-0.5 size-4 shrink-0" />
        <span>
          <span className="font-semibold">TRON asks:</span> {question}
        </span>
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <label className="min-w-0 flex-1 basis-48">
          <span className="sr-only">Your answer about {title}</span>
          <input
            className={`${field} !py-1.5 text-sm`}
            value={answer}
            maxLength={MAX_NOTE}
            placeholder="A few words is enough"
            onChange={(e) => setAnswer(capitalizeField(e.target))}
          />
        </label>
        <button type="submit" disabled={!answer.trim()} className="rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-black hover:bg-neutral-200 hover:text-black disabled:opacity-40">
          Answer
        </button>
      </div>
    </form>
  );
}

function SlowNote({ show, seconds }: { show: boolean; seconds: number }) {
  return (
    <p aria-live="polite" className="mt-2 text-xs text-quiet">
      {show
        ? `Still waiting for the AI. If it doesn't answer, this stops by itself within about ${seconds} seconds and tells you. Nothing changes until you choose.`
        : null}
    </p>
  );
}

function Failure({ failure }: { failure: PlanFailure | null }) {
  if (!failure) return null;
  return (
    <div role="alert" className="mt-5 rounded-2xl border border-cut/30 bg-cut-soft px-4 py-3 text-sm text-charcoal">
      {failure.message}
    </div>
  );
}

function Panel({ children }: { children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.35, ease: EASE }}>
      {children}
    </motion.div>
  );
}

function Kicker({ children }: { children: ReactNode }) {
  return <p className="kicker text-electric-ink">{children}</p>;
}

function Chip({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      onClick={onClick}
      className="inline-flex items-center gap-2 rounded-full border border-rule bg-surface py-1.5 pl-1.5 pr-3.5 text-sm font-semibold text-charcoal shadow-[0_1px_2px_rgba(23,25,35,0.05)] transition-colors hover:border-charcoal/30"
    >
      {children}
    </motion.button>
  );
}

function Stepper({ label, icon, onClick, small = false }: { label: string; icon: IconName; onClick: () => void; small?: boolean }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.88 }}
      onClick={onClick}
      aria-label={label}
      className={`grid shrink-0 place-items-center rounded-full bg-surface text-charcoal ring-1 ring-rule transition-colors hover:ring-charcoal/30 ${small ? "size-8" : "size-10"}`}
    >
      <Icon name={icon} className={small ? "size-3.5" : "size-4"} />
    </motion.button>
  );
}

/** Which model the sorted week names: the configured one, unless a backup answered. */
