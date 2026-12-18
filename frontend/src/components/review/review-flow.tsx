import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "@/components/router-link";
import { useEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";

import { liveWeekAction, reviewInitiativeAction, type ReviewOutcome } from "@/app/review/[contextId]/actions";
import { btnPrimary, btnSecondary, EASE, field, Icon, surface, VerdictBadge, type IconName } from "@/components/demo/ui";
import type { CapacityAssessment } from "@/lib/capacity/types";
import {
  EMPTY_INITIATIVE,
  existingInput,
  IDEA_STARTERS,
  initiativeInput,
  MAX_EXISTING,
  requestFromValues,
  TASK_SUGGESTIONS,
  type CommitmentRow,
  type InitiativeValues,
  type ReviewFormValues,
  type WeekChoice,
} from "@/lib/review/form";
import { takeHandoff, type ReviewPrefill } from "@/lib/review/prefill";
import { roleRouteSummary, type AiCatalog, type AiRouteMap } from "@/lib/ai-routing";
import { REVIEWERS, VERDICT_PLAIN, type ReviewerRole } from "@/lib/review/present";
import { currentRecommendation, sessionFromReview, valuesFromReview } from "@/lib/review/session";
import type { InitiativeReview, ReviewSession } from "@/lib/review/types";

import { AgentIcon } from "@/components/agents/agents";

import { ChallengePanel, ReconsiderationCard } from "./challenge";
import { DecisionOutcome, DecisionPanel } from "./decision";
import { ReviewResult } from "./review-result";
import { useElapsed } from "./use-elapsed";

import { WeekBar } from "./week-bar";
import { capitalizeField } from "@/lib/text";

type Step = 1 | 2 | 3 | 4 | 5;

const STEPS: { n: Step; label: string }[] = [
  { n: 1, label: "Your week" },
  { n: 2, label: "Your idea" },
  { n: 3, label: "AI answer" },
  { n: 4, label: "Push back" },
  { n: 5, label: "Your call" },
];

type Question = { name: Exclude<keyof InitiativeValues, "hours">; label: string; placeholder: string; hint?: string; long?: boolean; optional?: boolean };

const QUESTIONS: Question[] = [
  { name: "title", label: "What is the idea, in a few words?", placeholder: "Rebuild our backend" },
  { name: "description", label: "What would the work involve?", placeholder: "Move our server code to a new framework", long: true },
  { name: "whyNow", label: "Why do it now rather than later?", placeholder: "It will be harder once people rely on it", long: true },
  { name: "benefit", label: "What do you hope it gets you?", placeholder: "Fewer outages as we grow", long: true },
];

const EVIDENCE: Question = {
  name: "evidence",
  label: "Anything that backs this up?",
  placeholder: "3 customers asked for it, or the server crashed twice last week",
  hint: "Things you have actually seen or heard. Leave it blank if there is nothing yet.",
  long: true,
  optional: true,
};

const HOUR_PICKS = ["1", "2", "4", "8", "16"];
// The shared field style is full width; small number boxes set their own width.
const compactField = field.replace("w-full", "");
const LIVE_DELAY_MS = 450;

/** Re-runs the free capacity check shortly after the founder stops typing. */
function useLiveWeek(contextId: string, contextVersion: number, values: ReviewFormValues, withIdea: boolean, active: boolean) {
  const [assessment, setAssessment] = useState<CapacityAssessment | null>(null);
  const [checking, setChecking] = useState(false);
  const latest = useRef(0);
  const key = JSON.stringify([values.week, values.existing, values.initiative.hours, values.initiative.title, withIdea]);
  useEffect(() => {
    if (!active) return;
    const id = ++latest.current;
    const timer = window.setTimeout(async () => {
      setChecking(true);
      try {
        const result = await liveWeekAction(contextId, contextVersion, JSON.parse(JSON.stringify(values)) as ReviewFormValues, withIdea);
        // Ignore answers to older keystrokes; keep the last good bar on a failed check.
        if (id === latest.current && result) setAssessment(result);
      } catch {
        // The bar is a helper: a failed check leaves the previous state on screen.
      } finally {
        if (id === latest.current) setChecking(false);
      }
    }, LIVE_DELAY_MS);
    return () => window.clearTimeout(timer);
    // `key` captures every input the check depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, active, contextId, contextVersion]);
  return { assessment, checking };
}

function stepOfError(fieldErrors: Record<string, string>): Step | null {
  const names = Object.keys(fieldErrors);
  if (names.some((n) => n === "week" || n.startsWith("existing."))) return 1;
  if (names.some((n) => n.startsWith("initiative."))) return 2;
  return null;
}

export function ReviewFlow({
  contextId,
  contextVersion,
  weeks,
  capacityHours,
  aiCatalog,
  aiRoutes,
  aiConfigured,
  fromMonday = false,
  initialSession = null,
  restoreMissing = false,
}: {
  contextId: string;
  contextVersion: number;
  weeks: WeekChoice[];
  capacityHours: number;
  aiCatalog: AiCatalog | null;
  /** Validated role-to-option choices from the shared routing board. */
  aiRoutes: AiRouteMap;
  /** false only when the catalog says no model is configured; null when unknown. */
  aiConfigured: boolean | null;
  /** Opened from the Monday Sort: pick up its one-time hand-off from sessionStorage. */
  fromMonday?: boolean;
  /** A review restored from `?review=<id>` (after a reload or coming back to the page). */
  initialSession?: ReviewSession | null;
  /** `?review=<id>` named a review the API no longer has (for example after a restart). */
  restoreMissing?: boolean;
}) {
  const reduce = useReducedMotion();
  const [step, setStep] = useState<Step>(initialSession ? (initialSession.decision ? 5 : 3) : 1);
  const [values, setValues] = useState<ReviewFormValues>(() => {
    if (!initialSession) {
      return { week: weeks[0]?.value ?? "", existing: [{ description: "", hours: "" }], initiative: EMPTY_INITIATIVE };
    }
    const restored = valuesFromReview(initialSession.review);
    return {
      week: weeks.some((w) => w.value === restored.week) ? restored.week : (weeks[0]?.value ?? ""),
      existing: restored.existing.length ? restored.existing : [{ description: "", hours: "" }],
      initiative: { ...EMPTY_INITIATIVE, ...restored.idea },
    };
  });
  // The active review with its challenges and decision. Its id is kept in the URL
  // (`?review=`), so going back to this page or reloading restores it from the API.
  const [session, setSession] = useState<ReviewSession | null>(initialSession);
  // "found": the Monday Sort's tasks were filled in; "missing": opened from it, but the
  // hand-off was already used, expired or unavailable.
  const [handoff, setHandoff] = useState<{ state: "found"; prefill: ReviewPrefill } | { state: "missing" } | null>(null);
  const tookHandoff = useRef(false);
  useEffect(() => {
    // Once per mount (React's development double effects reuse this ref).
    if (!fromMonday || tookHandoff.current) return;
    // sessionStorage exists only in the browser, so the hand-off is read after hydration;
    // reading it during render would make the server and client HTML differ.
    tookHandoff.current = true;
    let prefill: ReviewPrefill | null = null;
    try {
      prefill = takeHandoff(window.sessionStorage, contextId, Date.now());
    } catch {
      prefill = null;
    }
    if (!prefill) {
      setHandoff({ state: "missing" });
      return;
    }
    const found = prefill;
    setValues((v) => ({
      ...v,
      existing: found.existing.length ? found.existing : v.existing,
      initiative: found.idea ? { ...v.initiative, title: found.idea.title, hours: found.idea.hours } : v.initiative,
    }));
    setHandoff({ state: "found", prefill: found });
  }, [fromMonday, contextId]);
  const [outcome, setOutcome] = useState<ReviewOutcome | null>(null);
  const [streamSteps, setStreamSteps] = useState<
    Array<{ node: string; label: string; status: "running" | "done" | "failed"; output: string; handoff: string | null }>
  >([]);
  const [pending, startTransition] = useTransition();
  const elapsed = useElapsed(pending);
  const live = useLiveWeek(contextId, contextVersion, values, step === 2, step < 3);
  const rootRef = useRef<HTMLDivElement>(null);
  // Set when the founder moves between steps, so the new step's heading takes focus once
  // it has animated in (not on first load).
  const movedRef = useRef(false);
  const hourRefs = useRef<(HTMLInputElement | null)[]>([]);
  // A row whose hours box should get focus after the next render (a task just added).
  const focusRow = useRef<number | null>(null);

  const modelName = aiCatalog
    ? roleRouteSummary(aiCatalog, aiRoutes, ["analyst", "strategist", "skeptic", "verifier", "synthesize"])
    : "the AI team";
  const errors = outcome && !outcome.ok ? outcome.fieldErrors : {};

  const goTo = (next: Step) => {
    movedRef.current = true;
    setStep(next);
    rootRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
  };

  useEffect(() => {
    if (focusRow.current === null) return;
    hourRefs.current[focusRow.current]?.focus();
    focusRow.current = null;
  });

  const showSession = (next: ReviewSession | null) => {
    setSession(next);
    const url = next ? `${window.location.pathname}?review=${encodeURIComponent(next.review_id)}` : window.location.pathname;
    window.history.replaceState(window.history.state, "", url);
  };

  const runReview = () => {
    setOutcome(null);
    setSession(null);
    setStreamSteps([]);
    goTo(3);
    startTransition(async () => {
      try {
        const { body } = requestFromValues(values, contextVersion);
        const res = await fetch(`/strategic-contexts/${contextId}/reviews/stream`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(aiRoutes ? { "X-AI-Routes": JSON.stringify(aiRoutes) } : {}),
          },
          body: JSON.stringify(body),
        });
        if (!res.ok || !res.body) {
          throw new Error(`Review stream failed (${res.status})`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let finalReview: InitiativeReview | null = null;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith("data:")) continue;
            const evt = JSON.parse(line.slice(5).trim()) as {
              type: string;
              node?: string;
              label?: string;
              status?: "running" | "done" | "failed";
              output?: string;
              handoff?: string | null;
              data?: InitiativeReview;
              message?: string;
            };
            if (evt.type === "step" && evt.node) {
              const stepItem = {
                node: evt.node,
                label: evt.label ?? evt.node,
                status: evt.status ?? "running",
                output: evt.output ?? "",
                handoff: evt.handoff ?? null,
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
            } else if (evt.type === "result" && evt.data) {
              finalReview = evt.data;
            } else if (evt.type === "error") {
              setOutcome({
                ok: false,
                message: evt.message ?? "The review did not complete.",
                code: null,
                retryable: true,
                fieldErrors: {},
              });
              return;
            }
          }
        }

        if (finalReview) {
          const sess = sessionFromReview(finalReview);
          setOutcome({ ok: true, session: sess });
          showSession(sess);
        }
      } catch (err) {
        // Fallback to non-streaming action if stream endpoint fails before starting
        try {
          const result = await reviewInitiativeAction(contextId, contextVersion, values, aiRoutes);
          setOutcome(result);
          if (result.ok) showSession(result.session);
          const errorStep = result.ok ? null : stepOfError(result.fieldErrors);
          if (errorStep) goTo(errorStep);
        } catch {
          setOutcome({
            ok: false,
            message:
              err instanceof Error
                ? err.message
                : "The review request did not complete. Nothing was saved or changed. Try again.",
            code: null,
            retryable: true,
            fieldErrors: {},
          });
        }
      }
    });
  };

  const reviewAnother = () => {
    setValues((v) => ({ ...v, initiative: EMPTY_INITIATIVE }));
    setOutcome(null);
    showSession(null);
    goTo(2);
  };

  const setRow = (index: number, patch: Partial<CommitmentRow>) =>
    setValues((v) => ({ ...v, existing: v.existing.map((row, i) => (i === index ? { ...row, ...patch } : row)) }));
  const setIdea = (name: keyof InitiativeValues, value: string) => setValues((v) => ({ ...v, initiative: { ...v.initiative, [name]: value } }));

  const addTask = (description = "") => {
    const blank = values.existing.findIndex((r) => r.description.trim() === "" && r.hours.trim() === "");
    if (blank >= 0 && description) {
      setRow(blank, { description });
      focusRow.current = blank;
      return;
    }
    if (values.existing.length >= MAX_EXISTING) return;
    setValues((v) => ({ ...v, existing: [...v.existing, { description, hours: "" }] }));
    focusRow.current = values.existing.length;
  };

  const nudge = (index: number, delta: number) => {
    // Editing the founder's own input, not a capacity calculation.
    const current = Number(values.existing[index].hours);
    const base = Number.isFinite(current) ? current : 0;
    setRow(index, { hours: String(Math.max(0, base + delta)) });
  };

  const describedBy = (name: string, hint?: boolean) =>
    [hint ? `${name}-hint` : null, errors[name] ? `${name}-error` : null].filter(Boolean).join(" ") || undefined;

  const used = new Set(values.existing.map((r) => r.description.trim().toLowerCase()));
  const suggestions = TASK_SUGGESTIONS.filter((s) => !used.has(s.toLowerCase()));
  const aiOff = aiConfigured === false || Object.keys(aiRoutes).length === 0;

  const onNext = (event: FormEvent) => {
    event.preventDefault();
    goTo(2);
  };
  const onReview = (event: FormEvent) => {
    event.preventDefault();
    if (!pending && !aiOff) runReview();
  };

  return (
    <div ref={rootRef} className="mx-auto w-full max-w-3xl scroll-mt-24 px-5 pb-12 pt-10 sm:px-8">
      {handoff ? <HandoffNote handoff={handoff} contextId={contextId} /> : null}
      {restoreMissing && !session ? (
        <p role="status" className="mb-6 flex items-start gap-2 rounded-2xl bg-sun-soft px-4 py-3 text-sm text-charcoal">
          <Icon name="info" className="mt-0.5 size-4 shrink-0" />
          That review can&apos;t be found. The link may be wrong, or the server was reset. Run a new review below.
        </p>
      ) : null}
      <Progress step={step} />

      <AnimatePresence mode="wait" initial={false}>
        {step === 1 ? (
          <StepPanel key="week">
            <form onSubmit={onNext} noValidate className={`${surface} p-6 sm:p-8`}>
              <StepHeading movedRef={movedRef} kicker="Step 1 · Your week">
                What are you already doing that week?
              </StepHeading>
              <p className="mt-2 text-slate">
                Your tasks and rough hours.
              </p>

              <label htmlFor="week" className="mt-6 block text-sm font-semibold">
                Which week?
              </label>
              <select
                id="week"
                value={values.week}
                onChange={(e) => setValues((v) => ({ ...v, week: e.target.value }))}
                className={`${field} mt-2`}
                aria-invalid={errors.week ? true : undefined}
                aria-describedby={describedBy("week")}
              >
                {weeks.map((w) => (
                  <option key={w.value} value={w.value}>
                    {w.label}
                  </option>
                ))}
              </select>
              <FieldError name="week" message={errors.week} />

              <div className="mt-6">
                <WeekBar assessment={live.assessment} withIdea={false} checking={live.checking} capacityHours={capacityHours} />
              </div>

              <ol className="mt-6 space-y-3">
                <AnimatePresence initial={false}>
                  {values.existing.map((row, index) => {
                    const d = existingInput("description", index);
                    const h = existingInput("hours", index);
                    return (
                      <motion.li
                        key={index}
                        layout
                        initial={{ opacity: 0, y: -8 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.3, ease: EASE }}
                        className="rounded-2xl bg-shell/70 p-3"
                      >
                        <div className="flex flex-wrap items-end gap-2 sm:flex-nowrap">
                          <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                            <label htmlFor={d} className="text-xs font-semibold text-slate">
                              Task {index + 1}
                            </label>
                            <input
                              id={d}
                              value={row.description}
                              placeholder={index === 0 ? "Talking to customers" : undefined}
                              onChange={(e) => setRow(index, { description: capitalizeField(e.target) })}
                              className={`${field} mt-1`}
                              aria-invalid={errors[d] ? true : undefined}
                              aria-describedby={describedBy(d)}
                            />
                          </div>
                          <div className="shrink-0">
                            <label htmlFor={h} className="text-xs font-semibold text-slate">
                              Hours
                            </label>
                            <div className="mt-1 flex items-center gap-1">
                              <StepperButton label={`Fewer hours for task ${index + 1}`} icon="minus" onClick={() => nudge(index, -1)} />
                              <input
                                id={h}
                                ref={(el) => {
                                  hourRefs.current[index] = el;
                                }}
                                inputMode="decimal"
                                value={row.hours}
                                placeholder="0"
                                onChange={(e) => setRow(index, { hours: e.target.value })}
                                className={`${compactField} w-16 text-center font-mono`}
                                aria-invalid={errors[h] ? true : undefined}
                                aria-describedby={describedBy(h)}
                              />
                              <StepperButton label={`More hours for task ${index + 1}`} icon="plus" onClick={() => nudge(index, 1)} />
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setValues((v) => ({ ...v, existing: v.existing.filter((_, i) => i !== index) }))}
                            className="mb-1 grid size-10 shrink-0 place-items-center rounded-full text-quiet transition-colors hover:bg-surface hover:text-cut"
                            aria-label={`Remove task ${index + 1}`}
                          >
                            <Icon name="x" />
                          </button>
                        </div>
                        <FieldError name={d} message={errors[d]} />
                        <FieldError name={h} message={errors[h]} />
                      </motion.li>
                    );
                  })}
                </AnimatePresence>
              </ol>

              {values.existing.length < MAX_EXISTING ? (
                <div className="mt-4">
                  <p className="text-sm font-semibold text-quiet">Tap to add a common task</p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {suggestions.map((s) => (
                      <Chip key={s} onClick={() => addTask(s)}>
                        <Icon name="plus" className="size-3.5" /> {s}
                      </Chip>
                    ))}
                    <Chip onClick={() => addTask()}>
                      <Icon name="plus" className="size-3.5" /> Add another task
                    </Chip>
                  </div>
                </div>
              ) : null}

              <div className="mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-quiet">Nothing planned? Skip ahead.</p>
                <button type="submit" className={btnPrimary}>
                  Next: your idea <Icon name="arrow" className="size-4 transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>
            </form>
          </StepPanel>
        ) : null}

        {step === 2 ? (
          <StepPanel key="idea">
            <form onSubmit={onReview} noValidate className={`${surface} p-6 sm:p-8`}>
              <StepHeading movedRef={movedRef} kicker="Step 2 · Your idea">
                What new thing are you thinking of taking on?
              </StepHeading>
              <p className="mt-2 text-slate">Anything competing for your hours.</p>

              <div className="mt-5 rounded-2xl bg-electric-soft/60 p-4">
                <p className="text-sm font-semibold">Start from one of these:</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {IDEA_STARTERS.map((starter) => (
                    <Chip
                      key={starter.label}
                      tone="white"
                      pressed={values.initiative.title === starter.values.title}
                      onClick={() => setValues((v) => ({ ...v, initiative: starter.values }))}
                    >
                      <Icon name="spark" className="size-3.5" /> {starter.label}
                    </Chip>
                  ))}
                </div>
              </div>

              <div className="mt-6 space-y-5">
                {QUESTIONS.map((q) => (
                  <QuestionField key={q.name} q={q} value={values.initiative[q.name]} onChange={(v) => setIdea(q.name, v)} error={errors[initiativeInput(q.name)]} describedBy={describedBy} />
                ))}

                <fieldset>
                  <legend className="text-sm font-semibold">
                    How many hours would it take that week? <span className="font-normal text-quiet">(optional)</span>
                  </legend>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {HOUR_PICKS.map((h) => (
                      <Chip key={h} pressed={values.initiative.hours === h} onClick={() => setIdea("hours", h)}>
                        {h} h
                      </Chip>
                    ))}
                    <Chip pressed={values.initiative.hours === ""} onClick={() => setIdea("hours", "")}>
                      Not sure
                    </Chip>
                    <label htmlFor={initiativeInput("hours")} className="sr-only">
                      Or type the hours
                    </label>
                    <input
                      id={initiativeInput("hours")}
                      inputMode="decimal"
                      value={values.initiative.hours}
                      placeholder="other"
                      onChange={(e) => setIdea("hours", e.target.value)}
                      className={`${compactField} w-24 text-center font-mono`}
                      aria-invalid={errors[initiativeInput("hours")] ? true : undefined}
                      aria-describedby={describedBy(initiativeInput("hours"))}
                    />
                  </div>
                  <FieldError name={initiativeInput("hours")} message={errors[initiativeInput("hours")]} />
                </fieldset>

                <div>
                  <p className="text-sm font-semibold">Your week with this idea</p>
                  <div className="mt-2">
                    <WeekBar assessment={live.assessment} withIdea checking={live.checking} capacityHours={capacityHours} />
                  </div>
                </div>

                <QuestionField q={EVIDENCE} value={values.initiative.evidence} onChange={(v) => setIdea("evidence", v)} error={errors[initiativeInput("evidence")]} describedBy={describedBy} />
              </div>

              {aiOff ? (
                <p role="note" className="mt-6 rounded-2xl bg-sun-soft p-4 text-sm text-charcoal">
                  AI reviews are switched off on this server: no AI key is set for the API. Your week check above still works.
                </p>
              ) : (
                <p className="mt-6 flex items-start gap-2 text-sm text-quiet">
                  <Icon name="spark" className="mt-0.5 size-4 shrink-0 text-electric-ink" />
                  <span>
                    Your AI agents TRON (Analyst), CLU (Strategist), RINZLER (Skeptic) and QUORRA (Verifier) use <strong className="font-semibold text-charcoal">{modelName}</strong> for this review only.
                  </span>
                </p>
              )}

              <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
                <button type="button" onClick={() => goTo(1)} className={btnSecondary}>
                  <Icon name="back" /> Back to your week
                </button>
                <button type="submit" disabled={pending || aiOff} className={btnPrimary}>
                  Get the AI&apos;s answer <Icon name="arrow" className="size-4 transition-transform group-hover:translate-x-0.5" />
                </button>
              </div>
            </form>
          </StepPanel>
        ) : null}

        {step === 3 ? (
          <StepPanel key="result">
            <FocusHeading movedRef={movedRef} className="sr-only outline-none">
              The AI&apos;s answer
            </FocusHeading>
            <div aria-live="polite" role="status">
              {pending ? <Thinking modelName={modelName} elapsed={elapsed} /> : null}
            </div>

            {streamSteps.length > 0 ? (
              <div className="mb-6 rounded-[28px] bg-raised p-5 text-xs text-white ring-1 ring-white/10 sm:p-6">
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

            {outcome && !outcome.ok ? (
              <div role="alert" className={`${surface} border-cut/30 bg-cut-soft p-6`}>
                <p className="flex items-start gap-2 font-semibold text-charcoal">
                  <Icon name="info" className="mt-0.5 size-5 shrink-0 text-cut" />
                  <span>{outcome.message}</span>
                </p>
                <div className="mt-4 flex flex-wrap gap-3">
                  {outcome.retryable ? (
                    <button type="button" onClick={runReview} disabled={pending} className={btnPrimary}>
                      <Icon name="reset" /> Try again
                    </button>
                  ) : null}
                  <button type="button" onClick={() => goTo(2)} className={btnSecondary}>
                    <Icon name="back" /> Back to my answers
                  </button>
                </div>
              </div>
            ) : null}

            {session ? (
              <>
                <ReviewResult review={session.review}>
                  <nav aria-label="Your next steps" className="mt-6 flex flex-col gap-3 sm:flex-row">
                    {session.decision ? (
                      <button type="button" onClick={() => goTo(5)} className={btnPrimary}>
                        See your decision <Icon name="arrow" className="size-4" />
                      </button>
                    ) : (
                      <>
                        <button type="button" onClick={() => goTo(5)} className={btnPrimary}>
                          <Icon name="check" /> I agree, make my call
                        </button>
                        <button type="button" onClick={() => goTo(4)} className={btnSecondary}>
                          <Icon name="question" /> I disagree, push back
                        </button>
                      </>
                    )}
                  </nav>
                </ReviewResult>
                <StartOver onChange={() => goTo(2)} onAnother={reviewAnother} />
              </>
            ) : null}
          </StepPanel>
        ) : null}

        {step === 4 && session ? (
          <StepPanel key="push-back">
            <div className="space-y-6">
              <div className={`${surface} p-6 sm:p-8`}>
                <StepHeading movedRef={movedRef} kicker="Step 4 · Push back">
                  Think the AI got it wrong? Tell it why.
                </StepHeading>
                <LatestAnswer session={session} />
              </div>
              {session.reconsiderations.length ? (
                <section aria-label="Your challenges and the AI's answers" className="space-y-6">
                  {session.reconsiderations.map((round) => (
                    <ReconsiderationCard key={round.round} round={round} />
                  ))}
                </section>
              ) : null}
              {session.decision ? (
                <p className="rounded-2xl bg-shell px-4 py-3 text-sm text-slate">You have made your call on this review, so it can&apos;t be challenged again.</p>
              ) : session.challenges_left > 0 ? (
                <ChallengePanel
                  key={session.reconsiderations.length}
                  session={session}
                  contextId={contextId}
                  contextVersion={contextVersion}
                  modelName={aiCatalog ? roleRouteSummary(aiCatalog, aiRoutes, ["challenge_assessor", "reconsider", "verifier"]) : modelName}
                  aiRoutes={aiRoutes}
                  onSession={showSession}
                />
              ) : (
                <p className="rounded-2xl bg-shell px-4 py-3 text-sm text-slate">
                  This review has had all its challenges. Make your call, or change your answers to run a new review.
                </p>
              )}
              <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                <button type="button" onClick={() => goTo(3)} className={btnSecondary}>
                  <Icon name="back" /> Back to the AI&apos;s answer
                </button>
                <button type="button" onClick={() => goTo(5)} className={btnPrimary}>
                  Next: make my call <Icon name="arrow" className="size-4" />
                </button>
              </div>
            </div>
          </StepPanel>
        ) : null}

        {step === 5 && session ? (
          <StepPanel key="decide">
            <div className="space-y-6">
              <div className={`${surface} p-6 sm:p-8`}>
                <StepHeading movedRef={movedRef} kicker="Step 5 · Your call">
                  {session.decision ? "Your decision is recorded." : "It's your company. You decide."}
                </StepHeading>
              </div>
              {session.decision ? (
                <DecisionOutcome session={session} decision={session.decision} />
              ) : (
                <DecisionPanel
                  key={`decide-${session.reconsiderations.length}`}
                  session={session}
                  contextId={contextId}
                  contextVersion={contextVersion}
                  onSession={showSession}
                />
              )}
              <div className="flex flex-col gap-3 sm:flex-row">
                <button type="button" onClick={() => goTo(session.decision ? 3 : 4)} className={btnSecondary}>
                  <Icon name="back" /> {session.decision ? "Back to the AI's answer" : "Back to push back"}
                </button>
              </div>
              <StartOver onChange={() => goTo(2)} onAnother={reviewAnother} />
            </div>
          </StepPanel>
        ) : null}
      </AnimatePresence>

      <p className="mt-6 text-center text-xs text-quiet">Your week: {capacityHours} hours available, from your goal setup.</p>
    </div>
  );
}

function Progress({ step }: { step: Step }) {
  return (
    <nav aria-label="Progress" className="mb-6">
      <ol className="flex items-center gap-2">
        {STEPS.map((s, i) => {
          const done = step > s.n;
          const current = step === s.n;
          return (
            <li key={s.n} className="flex flex-1 items-center gap-2" aria-current={current ? "step" : undefined}>
              <span
                className={`grid size-8 shrink-0 place-items-center rounded-full font-mono text-sm font-semibold transition-colors duration-300 ${
                  current ? "bg-raised text-white" : done ? "bg-electric text-black" : "bg-shell text-quiet"
                }`}
              >
                {done ? <Icon name="check" /> : s.n}
              </span>
              <span className={`hidden whitespace-nowrap text-sm font-medium sm:inline ${current ? "text-charcoal" : "text-quiet"}`}>{s.label}</span>
              {i < STEPS.length - 1 ? (
                <span aria-hidden className="relative h-1 flex-1 overflow-hidden rounded-full bg-shell">
                  <motion.span className="absolute inset-y-0 left-0 rounded-full bg-electric" animate={{ width: done ? "100%" : "0%" }} transition={{ duration: 0.5, ease: EASE }} />
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function StepPanel({ children }: { children: ReactNode }) {
  return (
    <motion.div initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.35, ease: EASE }}>
      {children}
    </motion.div>
  );
}

type Moved = React.RefObject<boolean>;

/** A step heading that takes focus when it appears after a step change. */
function FocusHeading({ children, movedRef, className }: { children: ReactNode; movedRef: Moved; className: string }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!movedRef.current) return;
    movedRef.current = false;
    ref.current?.focus({ preventScroll: true });
  }, [movedRef]);
  return (
    <h2 ref={ref} tabIndex={-1} className={className}>
      {children}
    </h2>
  );
}

function StepHeading({ children, kicker, movedRef }: { children: ReactNode; kicker: string; movedRef: Moved }) {
  return (
    <>
      <p className="text-sm font-semibold text-quiet">{kicker}</p>
      <FocusHeading movedRef={movedRef} className="mt-2 text-2xl tracking-tight outline-none sm:text-3xl">
        {children}
      </FocusHeading>
    </>
  );
}

function Chip({ children, onClick, pressed, tone = "shell" }: { children: ReactNode; onClick: () => void; pressed?: boolean; tone?: "shell" | "white" }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.94 }}
      onClick={onClick}
      aria-pressed={pressed}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ${
        pressed
          ? "border-electric bg-electric text-black"
          : `${tone === "white" ? "bg-surface" : "bg-shell/70"} border-rule text-charcoal hover:border-charcoal/30`
      }`}
    >
      {children}
    </motion.button>
  );
}

function StepperButton({ label, icon, onClick }: { label: string; icon: IconName; onClick: () => void }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.88 }}
      onClick={onClick}
      aria-label={label}
      className="grid size-10 shrink-0 place-items-center rounded-full bg-surface text-charcoal ring-1 ring-rule transition-colors hover:ring-charcoal/30"
    >
      <Icon name={icon} />
    </motion.button>
  );
}

function QuestionField({
  q,
  value,
  onChange,
  error,
  describedBy,
}: {
  q: Question;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  describedBy: (name: string, hint?: boolean) => string | undefined;
}) {
  const id = initiativeInput(q.name);
  const common = {
    id,
    value,
    placeholder: q.placeholder,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy(id, Boolean(q.hint)),
  } as const;
  return (
    <div>
      <label htmlFor={id} className="text-sm font-semibold">
        {q.label}
        {q.optional ? <span className="font-normal text-quiet"> (optional)</span> : null}
      </label>
      {q.long ? (
        <textarea {...common} rows={2} onChange={(e) => onChange(capitalizeField(e.target))} className={`${field} mt-2 min-h-20 resize-none [field-sizing:content]`} />
      ) : (
        <input {...common} onChange={(e) => onChange(capitalizeField(e.target))} className={`${field} mt-2`} />
      )}
      {q.hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-xs text-quiet">
          {q.hint}
        </p>
      ) : null}
      <FieldError name={id} message={error} />
    </div>
  );
}

const THINKING: ReviewerRole[] = ["analyst", "strategist", "skeptic", "verifier"];

/** The AI's latest answer in one line, at the top of the Push back and Your call steps. */
function LatestAnswer({ session }: { session: ReviewSession }) {
  const r = currentRecommendation(session);
  return (
    <p className="mt-4 flex flex-wrap items-center gap-3 text-slate">
      <span>{session.reconsiderations.length ? "The AI's latest answer:" : "The AI's answer:"}</span>
      <VerdictBadge verdict={r.verdict} />
      <span className="font-semibold text-charcoal">{VERDICT_PLAIN[r.verdict]}</span>
    </p>
  );
}

function StartOver({ onChange, onAnother }: { onChange: () => void; onAnother: () => void }) {
  return (
    <div className="mt-8 flex flex-col gap-3 border-t border-rule pt-6 sm:flex-row">
      <button type="button" onClick={onChange} className={btnSecondary}>
        <Icon name="back" /> Change my answers
      </button>
      <button type="button" onClick={onAnother} className={btnSecondary}>
        <Icon name="plus" /> Review another idea
      </button>
    </div>
  );
}

/** Honest waiting: who is involved and real elapsed time, with no invented progress. */
function Thinking({ modelName, elapsed }: { modelName: string; elapsed: number }) {
  return (
    <div className={`${surface} p-6 sm:p-8`}>
      <p className="text-lg font-semibold">Your 4 AI agents are on it ({modelName}).</p>
      <p className="mt-1 text-sm text-quiet">
        Usually under a minute.{" "}
        <span aria-hidden className="font-mono tabular-nums">
          {elapsed} s
        </span>
      </p>
      <ul className="mt-6 grid gap-3 sm:grid-cols-2">
        {THINKING.map((role, i) => (
          <li key={role} className="flex items-center gap-3 rounded-2xl bg-shell/70 p-3">
            <motion.span animate={{ opacity: [0.45, 1, 0.45] }} transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.3 }}>
              <AgentIcon role={role} className="size-10" />
            </motion.span>
            <span className="text-sm">
              <span className="font-semibold">{REVIEWERS[role].name}</span> <span className="text-slate">({REVIEWERS[role].role})</span> <span className="text-quiet">{REVIEWERS[role].job}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function FieldError({ name, message }: { name: string; message?: string }) {
  if (!message) return null;
  return (
    <p id={`${name}-error`} className="mt-1.5 text-sm font-medium text-cut">
      {message}
    </p>
  );
}

function HandoffNote({
  handoff,
  contextId,
}: {
  handoff: { state: "found"; prefill: ReviewPrefill } | { state: "missing" };
  contextId: string;
}) {
  const back = (text: string) => (
    <Link href={`/week/${contextId}`} className="font-semibold underline underline-offset-4">
      {text}
    </Link>
  );
  return (
    <p className="mb-6 rounded-2xl bg-electric-soft px-4 py-3 text-sm text-charcoal">
      {handoff.state === "found" ? (
        <>
          From your Monday Sort: this week&apos;s tasks are filled in
          {handoff.prefill.idea ? <> and <strong className="font-semibold text-charcoal">{handoff.prefill.idea.title}</strong> is the idea to check</> : null}. Check them, then carry on.{" "}
          {back("Back to my week")}
        </>
      ) : (
        <>Your Monday Sort tasks could not be carried over (they are kept for one visit, for 30 minutes). Add them below, or {back("go back to my week")}.</>
      )}
    </p>
  );
}
