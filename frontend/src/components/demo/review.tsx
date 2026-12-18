import { AgentIcon } from "@/components/agents/agents";
import { REVIEWERS, type ReviewerRole } from "@/lib/review/present";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "@/components/router-link";
import { useRouter } from "@/lib/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import {
  EXAMPLE_COUNTEREVIDENCE,
  HOURS,
  SAMPLE_INITIATIVE,
  VERDICT_MEANING,
  WHAT_CHANGED,
  type Recommendation,
  type Verdict,
} from "@/lib/demo/scenario";
import { editedFields, type ChallengeResult } from "@/lib/demo/simulate";

import { useDemo } from "./demo-state";
import { FIT_WEEK, OVER_WEEK } from "./weeks";
import {
  btnPrimary,
  btnSecondary,
  CapacityBar,
  card,
  DemoLabel,
  EASE,
  Eyebrow,
  field,
  FIELD_LABELS,
  Icon,
  surface,
  VerdictBadge,
  VerdictGlyph,
} from "./ui";
import { capitalizeField } from "@/lib/text";

const VERDICTS: readonly Verdict[] = ["DO", "DEFER", "DROP"];
const RECHECK_MS = 900;

function Panel({ title, icon, items, delay }: { title: string; icon: ReactNode; items: readonly ReactNode[]; delay: number }) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-5% 0px" }}
      transition={{ duration: 0.8, ease: EASE, delay }}
      className={`${surface} p-6`}
    >
      <h3 className="flex items-center gap-2 kicker font-sans">
        {icon}
        {title}
      </h3>
      <ul className="mt-4 space-y-3 text-[15px] leading-relaxed text-slate">
        {items.map((item, i) => (
          <li key={i} className="flex gap-2.5">
            <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-raised/30" />
            <span className="min-w-0">{item}</span>
          </li>
        ))}
      </ul>
    </motion.section>
  );
}

function Reviewers({ recommendation }: { recommendation: Recommendation }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="mt-12" aria-labelledby="reviewers-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="reviewers-title" className="text-2xl font-bold tracking-tight">
          How the reviewers saw it
        </h2>
        <DemoLabel>Sample reviewer output</DemoLabel>
      </div>
      <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
        {recommendation.agents.map((agent, i) => {
          const expanded = open === agent.role;
          return (
            <motion.div
              key={`${recommendation.id}-${agent.role}`}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE, delay: 0.1 + i * 0.08 }}
              className={`${surface} overflow-hidden`}
            >
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setOpen(expanded ? null : agent.role)}
                className="flex w-full items-center gap-4 p-5 text-left transition-colors hover:bg-shell/60"
              >
                <AgentIcon role={agent.role.toLowerCase() as ReviewerRole} className="size-11" />
                <span className="min-w-0 flex-1">
                  <span className="kicker block text-quiet">
                    {REVIEWERS[agent.role.toLowerCase() as ReviewerRole].name} · {agent.role}
                  </span>
                  <span className="block font-semibold">{agent.stance}</span>
                </span>
                <motion.span animate={{ rotate: expanded ? 45 : 0 }} className="text-quiet">
                  <Icon name="plus" />
                </motion.span>
              </button>
              <AnimatePresence initial={false}>
                {expanded ? (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.4, ease: EASE }}
                  >
                    <p className="px-5 pb-5 pl-20 text-[15px] leading-relaxed text-slate">{agent.detail}</p>
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}

function Challenge() {
  const reduce = useReducedMotion();
  const { submitChallenge } = useDemo();
  const [text, setText] = useState("");
  const [error, setError] = useState(false);
  const [checking, setChecking] = useState(false);
  const [last, setLast] = useState<ChallengeResult | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!text.trim()) {
      setError(true);
      return;
    }
    setChecking(true);
    setLast(null);
    timer.current = window.setTimeout(
      () => {
        setChecking(false);
        const result = submitChallenge(text);
        setLast(result);
        if (result.outcome === "revised") {
          setText("");
          window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
        }
      },
      reduce ? 0 : RECHECK_MS,
    );
  };

  return (
    <section aria-labelledby="challenge-title" className={`${card} overflow-hidden bg-lavender-soft p-6 sm:p-8`}>
      <h2 id="challenge-title" className="text-2xl font-bold tracking-tight">
        Disagree? Challenge it.
      </h2>
      <p className="mt-2 max-w-xl text-slate">
        Add something the review did not know. The sample review is re-run against it; only new information changes the call.
      </p>
      <form onSubmit={onSubmit} noValidate className="mt-6">
        <label htmlFor="challenge-text" className="text-sm font-semibold">
          Your new information
        </label>
        <textarea
          id="challenge-text"
          rows={3}
          value={text}
          onChange={(e) => {
            setText(capitalizeField(e.target));
            setError(false);
          }}
          placeholder="What changed, or what the review missed."
          className={`${field} mt-2 resize-none [field-sizing:content] min-h-24`}
          aria-invalid={error || undefined}
          aria-describedby={error ? "challenge-error" : undefined}
        />
        {error ? (
          <p id="challenge-error" className="mt-2 text-sm font-medium text-cut">
            Write the new information first.
          </p>
        ) : null}
        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
          <button type="submit" disabled={checking} className={btnPrimary}>
            {checking ? "Re-checking the sample review…" : "Re-evaluate"}
          </button>
          <button
            type="button"
            onClick={() => {
              setText(EXAMPLE_COUNTEREVIDENCE);
              setError(false);
            }}
            className="rounded-full px-4 py-2 text-left text-sm font-medium text-electric-ink underline-offset-4 hover:underline"
          >
            Use the example: Beta users can’t sign up…
          </button>
        </div>
      </form>
      <div aria-live="polite">
        <AnimatePresence>
          {last?.outcome === "unchanged" ? (
            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mt-5 flex items-start gap-2 rounded-2xl bg-surface px-4 py-3 text-sm text-slate"
            >
              <Icon name="info" className="mt-0.5 size-4 shrink-0 text-electric-ink" />
              <span>
                That doesn’t change the sample call. This prototype recognises one scripted case: evidence that the current backend blocks beta signups.
              </span>
            </motion.p>
          ) : null}
        </AnimatePresence>
      </div>
    </section>
  );
}

function Decide({ recommendation }: { recommendation: Recommendation }) {
  const router = useRouter();
  const { decide } = useDemo();
  const [chosen, setChosen] = useState<Verdict | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const override = chosen !== null && chosen !== recommendation.verdict;

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (!chosen) {
      setError("Choose DO, DEFER or DROP.");
      return;
    }
    if (override && !reason.trim()) {
      setError("Add a short reason for overriding the sample recommendation.");
      document.getElementById("decision-reason")?.focus();
      return;
    }
    decide({ chosen, recommended: recommendation.verdict, reason: override ? reason.trim() : "" });
    router.push("/demo/outcome");
  };

  return (
    <section aria-labelledby="decide-title" className={`${card} bg-raised p-6 text-white sm:p-8`}>
      <h2 id="decide-title" className="text-2xl font-bold tracking-tight">
        Your call
      </h2>
      <p className="mt-2 text-white/70">The recommendation is a proposal. Nothing is final until you choose.</p>
      <form onSubmit={onSubmit} noValidate className="mt-6">
        {error ? (
          <p role="alert" className="mb-4 rounded-2xl bg-cut-soft px-4 py-3 text-sm font-medium text-cut">
            {error}
          </p>
        ) : null}
        <fieldset>
          <legend className="sr-only">Decision</legend>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-1">
            {VERDICTS.map((verdict) => {
              const on = chosen === verdict;
              return (
                <label
                  key={verdict}
                  className={`relative flex cursor-pointer items-center gap-3 rounded-2xl border p-4 transition-[border-color,background-color] duration-300 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sun ${
                    on ? "border-white bg-surface text-charcoal" : "border-white/15 bg-white/[0.04] hover:border-white/40"
                  }`}
                >
                  <input
                    type="radio"
                    name="decision"
                    value={verdict}
                    checked={on}
                    onChange={() => {
                      setChosen(verdict);
                      setError(null);
                    }}
                    className="sr-only"
                  />
                  <VerdictGlyph verdict={verdict} className="size-9 shrink-0" />
                  <span className="min-w-0">
                    <span className="block font-bold tracking-wide">{verdict}</span>
                    <span className={`block text-xs ${on ? "text-quiet" : "text-white/60"}`}>
                      {verdict === recommendation.verdict ? "Sample recommendation" : VERDICT_MEANING[verdict]}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        <AnimatePresence initial={false}>
          {override ? (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.4, ease: EASE }}
              className="overflow-hidden"
            >
              <label htmlFor="decision-reason" className="mt-5 block text-sm font-semibold">
                Why? You’re overriding the sample recommendation ({recommendation.verdict}).
              </label>
              <textarea
                id="decision-reason"
                rows={2}
                value={reason}
                onChange={(e) => {
                  setReason(capitalizeField(e.target));
                  setError(null);
                }}
                placeholder="A sentence is enough. It stays with the decision."
                className={`${field} mt-2 resize-none`}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2 text-xs text-white/60">
            <Icon name="lock" className="size-3.5" />
            Kept in this tab only. Nothing is saved.
          </p>
          <button
            type="submit"
            className="group inline-flex items-center justify-center gap-2 rounded-full bg-sun px-6 py-3.5 text-sm font-semibold text-black transition-transform duration-300"
          >
            Record my decision
            <Icon name="arrow" className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
          </button>
        </div>
      </form>
    </section>
  );
}

/**
 * The verdict, keyed by recommendation so a revision exits and enters as a new card.
 * A revised verdict takes focus when it arrives, so screen readers hear the change.
 */
function VerdictHero({ recommendation, challengeResult }: { recommendation: Recommendation; challengeResult: ChallengeResult | null }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const revised = recommendation.id === "revised";
  useEffect(() => {
    if (revised) heading.current?.focus({ preventScroll: true });
  }, [revised]);
  return (
    <motion.section
      initial={{ opacity: 0, y: 30, filter: "blur(8px)" }}
      animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
      exit={{ opacity: 0, y: -20, filter: "blur(8px)" }}
      transition={{ duration: 0.7, ease: EASE }}
      className={`${card} mt-6 overflow-hidden ${VERDICT_SURFACE[recommendation.verdict]} p-6 sm:p-10`}
    >
      {revised ? (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.6, ease: EASE }}
          className="mb-8 rounded-2xl bg-surface/80 p-4 sm:p-5"
        >
          <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-quiet">
            What changed · simulated re-evaluation
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <span className="opacity-60 line-through decoration-charcoal/40">
              <VerdictBadge verdict="DEFER" />
            </span>
            <Icon name="arrow" className="size-4 text-quiet" />
            <VerdictBadge verdict="DO" />
          </div>
          <p className="mt-3 text-[15px] leading-relaxed text-slate">{WHAT_CHANGED}</p>
          {challengeResult ? (
            <p className="mt-2 text-sm text-quiet">
              Your information: {challengeResult.text} <span className="font-medium">(unverified)</span>
            </p>
          ) : null}
        </motion.div>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[auto_1fr]">
        <motion.div
          initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          transition={{ type: "spring", stiffness: 160, damping: 14, delay: 0.15 }}
        >
          <VerdictGlyph verdict={recommendation.verdict} className="size-20 sm:size-28" />
        </motion.div>
        <div className="min-w-0">
          <h1 ref={heading} id="verdict-title" tabIndex={-1} className="outline-none">
            <span className="kicker block font-sans text-quiet">Sample recommendation:</span>{" "}
            <span className="font-display mt-1 block text-[clamp(3rem,9vw,6.5rem)] font-bold leading-[0.9] tracking-[-0.012em]">{recommendation.verdict}</span>
          </h1>
          <p className="mt-5 max-w-3xl font-display text-[clamp(1.6rem,3.2vw,2.6rem)] font-bold leading-[1.1] tracking-[-0.01em]">{recommendation.headline}</p>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate">{recommendation.summary}</p>
        </div>
      </div>
    </motion.section>
  );
}

const VERDICT_SURFACE: Record<Verdict, string> = {
  DO: "bg-go-soft",
  DEFER: "bg-sun-soft",
  DROP: "bg-cut-soft",
};

export function Review() {
  const { initiative, recommendation, challengeResult, submitInitiative } = useDemo();

  if (!initiative) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 pb-24 pt-32 text-center">
        <Eyebrow>Step 3 · Decision review</Eyebrow>
        <h1 className="mt-4 text-4xl font-bold tracking-[-0.022em] sm:text-5xl">Nothing to review yet.</h1>
        <p className="mt-4 text-lg text-slate">Describe an initiative first, or load the sample one straight into the review.</p>
        <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
          <Link href="/demo/evaluate" className={btnPrimary}>
            Evaluate an initiative
          </Link>
          <button type="button" onClick={() => submitInitiative({ ...SAMPLE_INITIATIVE })} className={btnSecondary}>
            Use the sample initiative
          </button>
        </div>
      </div>
    );
  }

  const edited = editedFields(initiative);
  const revised = recommendation.id === "revised";

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pb-24 pt-28 sm:pt-32">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Eyebrow>Step 3 · Decision review · {initiative.title}</Eyebrow>
        <DemoLabel>Demo · sample AI output · no model called</DemoLabel>
      </div>

      {edited.length > 0 ? (
        <p className="mt-4 flex items-start gap-2 rounded-2xl border border-electric/20 bg-electric-soft px-4 py-3 text-sm text-charcoal">
          <Icon name="info" className="mt-0.5 size-4 shrink-0 text-electric-ink" />
          <span>
            You changed {edited.map((f) => FIELD_LABELS[f].toLowerCase().replace(/\?$/, "")).join(", ")}. This scripted review was written for the sample
            initiative, {SAMPLE_INITIATIVE.title} ({SAMPLE_INITIATIVE.effort} h), and does not consider those changes.
          </span>
        </p>
      ) : null}

      <AnimatePresence mode="wait" initial={false}>
        <VerdictHero key={recommendation.id} recommendation={recommendation} challengeResult={challengeResult} />
      </AnimatePresence>

      <motion.section
        key={`tradeoff-${recommendation.id}`}
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: EASE, delay: 0.2 }}
        className={`${surface} mt-6 p-6 sm:p-8`}
        aria-labelledby="tradeoff-title"
      >
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
          <div>
            <h2 id="tradeoff-title" className="kicker font-sans text-quiet">
              The trade-off
            </h2>
            <p className="mt-3 font-display text-2xl font-bold leading-snug tracking-[-0.015em]">{recommendation.tradeoff}</p>
            <dl className="mt-6 grid grid-cols-3 gap-2">
              {[
                ["Needs", `${HOURS.proposal} h`],
                ["Free", `${HOURS.remaining} h`],
                [revised ? "Paused" : "Would stop", `${HOURS.displacement} h`],
              ].map(([k, v]) => (
                <div key={k} className="rounded-2xl bg-shell px-3 py-3">
                  <dt className="text-[11px] font-extrabold uppercase tracking-[0.1em] text-quiet">{k}</dt>
                  <dd className="mt-1 font-display text-[1.75rem] font-bold leading-none tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="pt-4">
            <CapacityBar
              segments={revised ? FIT_WEEK : OVER_WEEK}
              scale={HOURS.plannedWithProposal}
              capacity={HOURS.capacity}
              label={
                revised
                  ? `With ${HOURS.displacement} hours paused, the week plans ${HOURS.plannedAfterPause} of ${HOURS.capacity} hours.`
                  : `With the migration added, the week plans ${HOURS.plannedWithProposal} hours against ${HOURS.capacity}: ${HOURS.shortfall} over.`
              }
            />
            <p className="mt-4 flex items-center gap-2 text-xs text-quiet">
              <Icon name="lock" className="size-3.5 shrink-0" />
              Hours match the deterministic capacity check. The model never does the arithmetic.
            </p>
          </div>
        </div>
      </motion.section>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
        <Panel
          title="Evidence"
          icon={<Icon name="check" className="size-4 text-go" />}
          delay={0}
          items={recommendation.evidence.map((e) => (
            <>
              {e.text} <span className="whitespace-nowrap text-xs font-medium text-quiet">· {e.source}</span>
            </>
          ))}
        />
        <Panel title="Assumptions" icon={<Icon name="question" className="size-4 text-electric-ink" />} delay={0.08} items={recommendation.assumptions} />
        <Panel title="What would change this" icon={<Icon name="reset" className="size-4 text-electric-ink" />} delay={0.16} items={recommendation.wouldChange} />
        <Panel title="Not assessed" icon={<Icon name="x" className="size-4 text-cut" />} delay={0.24} items={recommendation.notAssessed} />
      </div>

      <Reviewers recommendation={recommendation} />

      <div className="mt-12 grid grid-cols-1 gap-6 lg:grid-cols-2">
        {revised ? (
          <section className={`${card} bg-lavender-soft p-6 sm:p-8`}>
            <h2 className="text-2xl font-bold tracking-tight">Challenge applied</h2>
            <p className="mt-2 text-slate">
              The sample recommendation now reflects your information. It rests on that report, which has not been verified.
            </p>
          </section>
        ) : (
          <Challenge />
        )}
        <Decide key={recommendation.id} recommendation={recommendation} />
      </div>
    </div>
  );
}
