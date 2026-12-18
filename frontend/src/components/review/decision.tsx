import { motion, useReducedMotion } from "motion/react";
import { useCallback, useId, useState, useTransition } from "react";

import { decideReviewAction, type ReviewOutcome } from "@/app/review/[contextId]/actions";
import { btnPrimary, CapacityBar, card, EASE, field, Icon, surface, VerdictBadge, VerdictGlyph } from "@/components/demo/ui";
import { commitmentName, VERDICT_MEANING, VERDICT_PLAIN } from "@/lib/review/present";
import { currentRecommendation, followsAi, PLAN_HEADLINE, planBar, REASON_MAX, startingPaused } from "@/lib/review/session";
import type { Decision, ReviewSession, Verdict } from "@/lib/review/types";
import { capitalizeField } from "@/lib/text";

/**
 * Milestone 3.3: the founder's own decision. Kept visibly apart from the AI's verdict: a
 * dark panel to decide, then the bright outcome. The API checks every rule again and
 * computes the decided week's hours; nothing here changes a commitment.
 */

const VERDICTS: Verdict[] = ["DO", "DEFER", "DROP"];
const SURFACE = { DO: "bg-go-soft", DEFER: "bg-sun-soft", DROP: "bg-cut-soft" } as const;

const NEXT_STEPS: Record<Verdict, string[]> = {
  DO: [
    "Block the time in your own calendar; nothing here does it for you.",
    "If you chose work to pause, tell anyone who was expecting it.",
    "Check in at the end of the week: did it move your main goal?",
  ],
  DEFER: [
    "Write down what would make it worth doing (the review lists what would change the verdict).",
    "Put a date in your own calendar to look at it again.",
    "Keep this week on the work that moves your main goal.",
  ],
  DROP: [
    "Tell anyone who asked for it, so it stops coming back.",
    "Note why, in case the same idea returns.",
    "Spend the hours on the work that moves your main goal.",
  ],
};

export function DecisionPanel({
  session,
  contextId,
  contextVersion,
  onSession,
}: {
  session: ReviewSession;
  contextId: string;
  contextVersion: number;
  onSession: (session: ReviewSession) => void;
}) {
  const id = useId();
  const ai = currentRecommendation(session);
  const reconsidered = session.reconsiderations.length > 0;
  const [verdict, setVerdict] = useState<Verdict>(ai.verdict);
  const [paused, setPaused] = useState<string[]>(startingPaused(ai.verdict, ai));
  const [reason, setReason] = useState("");
  const [acknowledge, setAcknowledge] = useState(false);
  const [error, setError] = useState<Extract<ReviewOutcome, { ok: false }> | null>(null);
  const [pending, startTransition] = useTransition();

  const override = !followsAi(verdict, paused, ai);
  const errors = error?.fieldErrors ?? {};
  const askAck = verdict === "DO" && Boolean(errors.acknowledge_over_capacity);
  const existing = session.review.capacity.existing;

  const choose = (next: Verdict) => {
    setVerdict(next);
    setPaused(startingPaused(next, ai));
    setAcknowledge(false);
    setError(null);
  };
  const togglePaused = (cid: string) => setPaused((p) => (p.includes(cid) ? p.filter((x) => x !== cid) : [...p, cid]));

  const record = () => {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      let result: ReviewOutcome;
      try {
        result = await decideReviewAction(contextId, contextVersion, session.review_id, { verdict, reason, paused, acknowledge });
      } catch {
        result = {
          ok: false,
          message: "We can't tell whether your decision was recorded. Reload the page to see.",
          code: null,
          retryable: false,
          fieldErrors: {},
        };
      }
      if (result.ok) onSession(result.session);
      else setError(result);
    });
  };

  return (
    <section id="decide" aria-labelledby={`${id}-title`} className={`${card} scroll-mt-24 bg-raised p-6 text-white sm:p-9`}>
      <p className="text-sm font-semibold text-white/60">Your call · not the AI&apos;s</p>
      <h2 id={`${id}-title`} className="mt-2 text-3xl font-bold tracking-tight">
        Make your decision
      </h2>
      <p className="mt-2 max-w-2xl text-white/75">
        The AI&apos;s verdict is a proposal. Nothing is recorded until you choose here. Recording it changes nothing else: no work is paused or
        added for you.
      </p>
      <p className="mt-4 flex flex-wrap items-center gap-2 text-sm text-white/75">
        AI&apos;s {reconsidered ? "current proposal (after your challenge)" : "proposal"}: <VerdictBadge verdict={ai.verdict} />
        {reconsidered && ai.verdict !== session.review.recommendation.verdict ? (
          <span>
            (first said <span className="font-semibold text-white">{session.review.recommendation.verdict}</span>)
          </span>
        ) : null}
      </p>

      <fieldset className="mt-6">
        <legend className="text-sm font-semibold">What will you do?</legend>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          {VERDICTS.map((v) => {
            const selected = verdict === v;
            return (
              <label
                key={v}
                className={`relative flex cursor-pointer flex-col gap-2 rounded-2xl border p-4 transition-colors ${
                  selected ? "border-white bg-surface text-charcoal" : "border-white/20 hover:border-white/50"
                }`}
              >
                <input type="radio" name={`${id}-verdict`} value={v} checked={selected} onChange={() => choose(v)} className="sr-only" />
                <span className="flex items-center justify-between gap-2">
                  <VerdictBadge verdict={v} />
                  {v === ai.verdict ? (
                    <span className={`rounded-full px-2 py-0.5 font-mono text-[10px] uppercase ${selected ? "bg-electric-soft text-electric-ink" : "bg-white/10"}`}>
                      AI&apos;s proposal
                    </span>
                  ) : null}
                </span>
                <span className="font-semibold">{VERDICT_PLAIN[v]}</span>
                <span className={`text-sm ${selected ? "text-slate" : "text-white/60"}`}>{VERDICT_MEANING[v]}</span>
              </label>
            );
          })}
        </div>
      </fieldset>

      {verdict === "DO" && existing.length ? (
        <fieldset className="mt-6" aria-describedby={errors.paused_commitment_ids ? `${id}-paused-error` : undefined}>
          <legend className="text-sm font-semibold">Pause anything to make room? (optional)</legend>
          <p className="mt-1 text-sm text-white/60">This only records your plan. You pause the work yourself.</p>
          <ul className="mt-3 grid gap-2 sm:grid-cols-2">
            {existing.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-white/15 px-3 py-2 text-sm hover:border-white/40">
                  <input type="checkbox" checked={paused.includes(c.id)} onChange={() => togglePaused(c.id)} className="size-4 accent-electric" />
                  <span className="min-w-0 flex-1">{c.description}</span>
                  <span className="font-mono text-xs text-white/60">{c.estimated_hours === null ? "no estimate" : `${c.estimated_hours} h`}</span>
                </label>
              </li>
            ))}
          </ul>
          {errors.paused_commitment_ids ? (
            <p id={`${id}-paused-error`} className="mt-2 text-sm font-medium text-[#ff9a96]">
              {errors.paused_commitment_ids}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      <label htmlFor={`${id}-reason`} className="mt-6 block text-sm font-semibold">
        Why? {override ? <span className="text-sun">Required: you are deciding differently from the AI.</span> : <span className="text-white/60">(optional)</span>}
      </label>
      <textarea
        id={`${id}-reason`}
        value={reason}
        onChange={(e) => setReason(capitalizeField(e.target))}
        rows={3}
        maxLength={REASON_MAX}
        aria-invalid={errors.reason ? true : undefined}
        aria-describedby={errors.reason ? `${id}-reason-error` : undefined}
        placeholder={override ? "Our two pilot customers need it before they sign." : "Anything you want to remember about this call."}
        className={`${field} mt-2`}
      />
      {errors.reason ? (
        <p id={`${id}-reason-error`} className="mt-1.5 text-sm font-medium text-[#ff9a96]">
          {errors.reason}
        </p>
      ) : null}

      {askAck ? (
        <div role="alert" className="mt-6 rounded-2xl border border-[#ff9a96]/50 bg-cut/20 p-4">
          <p className="font-semibold">{errors.acknowledge_over_capacity}</p>
          <label className="mt-3 flex cursor-pointer items-start gap-3 text-sm">
            <input type="checkbox" checked={acknowledge} onChange={(e) => setAcknowledge(e.target.checked)} className="mt-0.5 size-4 accent-electric" />
            <span>I understand this week will not fit (or can&apos;t be shown to fit). Record it anyway, marked as not feasible.</span>
          </label>
        </div>
      ) : null}

      {error && !Object.keys(errors).length ? (
        <p role="alert" className="mt-6 flex items-start gap-2 rounded-2xl bg-white/10 p-4 text-sm">
          <Icon name="info" className="mt-0.5 size-4 shrink-0" />
          <span>{error.message}</span>
        </p>
      ) : null}

      <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
        <button
          type="button"
          onClick={record}
          disabled={pending || (askAck && !acknowledge)}
          className={`${btnPrimary} bg-surface !text-charcoal hover:!text-white`}
        >
          <Icon name="check" /> {pending ? "Recording…" : override ? `Record my decision: ${verdict}` : `Accept the AI's ${verdict}`}
        </button>
        <p className="text-xs text-white/60">Final for this review.</p>
      </div>
    </section>
  );
}

export function DecisionOutcome({ session, decision }: { session: ReviewSession; decision: Decision }) {
  const reduce = useReducedMotion();
  const c = decision.capacity;
  const bar = planBar(c);
  const headline = PLAN_HEADLINE[c.state](c);
  const stateTone = c.state === "over" ? "bg-cut text-black" : c.state === "fits" ? "bg-go text-black" : "bg-raised text-white";
  const changed = decision.ai_verdict !== decision.original_ai_verdict;
  const paused = c.paused_commitment_ids.map((cid) => commitmentName(session.review, cid));
  // Take focus once when the outcome appears, so keyboard and screen reader users land on it.
  const focusOnMount = useCallback((node: HTMLHeadingElement | null) => node?.focus({ preventScroll: true }), []);

  return (
    <section aria-labelledby="decision-title" className="scroll-mt-24 space-y-6" id="decision-outcome">
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: EASE }}
        className={`${card} overflow-hidden ${SURFACE[decision.verdict]} p-6 sm:p-10`}
      >
        <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-[auto_1fr]">
          <div className="relative grid place-items-center">
            <motion.span
              aria-hidden
              className="absolute size-28 rounded-full border-2 border-charcoal/20 sm:size-36"
              initial={{ scale: 0.6, opacity: 0.8 }}
              animate={{ scale: 1.6, opacity: 0 }}
              transition={{ duration: 1.2, ease: "easeOut", delay: 0.35 }}
            />
            <motion.div
              initial={reduce ? false : { scale: 1.8, opacity: 0, rotate: -10 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.15 }}
            >
              <VerdictGlyph verdict={decision.verdict} className="size-24 sm:size-32" />
            </motion.div>
          </div>
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-raised px-3 py-1 text-xs font-semibold text-white">
              <Icon name="check" className="size-3.5" /> Recorded · your decision
            </span>
            <h2
              id="decision-title"
              ref={focusOnMount}
              tabIndex={-1}
              className="mt-4 text-[clamp(2.5rem,7vw,5.5rem)] font-semibold leading-[0.92] tracking-[-0.012em] outline-none"
            >
              <span className="kicker block font-sans text-quiet">Your decision:</span> {decision.verdict}
            </h2>
            <p className="mt-3 text-lg text-slate">{VERDICT_MEANING[decision.verdict]}</p>
            <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
              <span className="text-quiet">AI first said</span>
              <VerdictBadge verdict={decision.original_ai_verdict} />
              {changed ? (
                <>
                  <Icon name="arrow" className="size-4 text-quiet" />
                  <span className="text-quiet">after your challenge</span>
                  <VerdictBadge verdict={decision.ai_verdict} />
                </>
              ) : null}
              <Icon name="arrow" className="size-4 text-quiet" />
              <span className="text-quiet">You</span>
              <VerdictBadge verdict={decision.verdict} />
            </div>
            <p className="mt-4 font-medium">
              {decision.follows_ai ? "You accepted the AI's proposal." : `You overrode the AI's proposal (${decision.ai_verdict}).`}
            </p>
            {decision.reason ? <p className="mt-3 max-w-2xl border-l-2 border-charcoal/15 pl-4 text-xl font-medium leading-snug text-charcoal">{decision.reason}</p> : null}
          </div>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_0.7fr]">
        <section aria-labelledby="decided-week-title" className={`${surface} p-6 sm:p-8`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id="decided-week-title" className="kicker font-sans text-quiet">
              This week, after your decision
            </h3>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-shell px-3 py-1 text-xs font-semibold text-slate">
              <Icon name="check" className="size-3.5" /> Calculated by code
            </span>
          </div>
          <p className="mt-3">
            <span className={`inline-block rounded-full px-3.5 py-1.5 font-mono text-sm font-semibold ${stateTone}`}>{headline}</span>
          </p>
          <p className="mt-3 max-w-xl text-slate">{c.statement}</p>
          {paused.length ? (
            <p className="mt-2 text-sm text-slate">
              You plan to pause: <span className="font-semibold text-charcoal">{paused.join(", ")}</span> ({c.paused.hours} h). Nothing was paused for
              you.
            </p>
          ) : null}
          {decision.acknowledged_over_capacity ? (
            <p className="mt-2 text-sm font-medium text-cut">You recorded this knowing the week does not fit, or can&apos;t be shown to.</p>
          ) : null}
          <div className="mt-10">
            <CapacityBar segments={bar.segments} scale={bar.scale} capacity={c.capacity.hours} label={headline} />
          </div>
        </section>

        <section aria-labelledby="recorded-title" className={`${card} bg-raised p-6 text-white sm:p-8`}>
          <h3 id="recorded-title" className="kicker font-sans text-white/60">
            Suggested next steps (yours to do)
          </h3>
          <ol className="mt-5 space-y-4">
            {NEXT_STEPS[decision.verdict].map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 font-mono text-xs">{i + 1}</span>
                <span className="text-white/85">{step}</span>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className="flex items-start gap-2 rounded-[28px] border border-dashed border-charcoal/20 p-6 text-sm text-slate">
        <Icon name="lock" className="mt-0.5 size-4 shrink-0" />
        <p>
          {decision.note} {session.storage_note}
        </p>
      </div>
    </section>
  );
}
