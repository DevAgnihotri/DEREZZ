import { motion } from "motion/react";
import { useId, useState, useTransition, type ReactNode } from "react";

import { challengeReviewAction, type ReviewOutcome } from "@/app/review/[contextId]/actions";
import { btnPrimary, card, EASE, field, Icon, surface, VerdictBadge } from "@/components/demo/ui";
import { CLAIM_STATUS_LABEL, LEVEL_LABEL, modelDisplayName, SOURCE_LABEL, traceLabel, VERDICT_PLAIN } from "@/lib/review/present";
import { CHALLENGE_MAX, challengeProblem } from "@/lib/review/session";
import type { AiRouteMap } from "@/lib/ai-routing";
import type { Reconsideration, ReviewSession } from "@/lib/review/types";

import { LiveLabel } from "./live-label";
import { useElapsed } from "./use-elapsed";
import { capitalizeField } from "@/lib/text";

/**
 * Milestone 3.2: the founder challenges the AI's proposal with counterevidence or an
 * objection, and the AI reconsiders. The challenge text is the founder's own and every
 * AI string is rendered as plain React text.
 */

const CLAIM_TONE = {
  consistent_with_data: "bg-go-soft text-charcoal",
  contradicted_by_data: "bg-cut-soft text-charcoal",
  unverified_claim: "bg-sun-soft text-charcoal",
} as const;

export function ChallengePanel({
  session,
  contextId,
  contextVersion,
  modelName,
  aiRoutes,
  onSession,
}: {
  session: ReviewSession;
  contextId: string;
  contextVersion: number;
  modelName: string;
  aiRoutes: AiRouteMap;
  onSession: (session: ReviewSession) => void;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<Extract<ReviewOutcome, { ok: false }> | null>(null);
  const [pending, startTransition] = useTransition();
  const elapsed = useElapsed(pending);
  const problem = challengeProblem(text);
  const left = session.challenges_left;
  const fieldError = (touched ? problem : null) ?? error?.fieldErrors.counterevidence ?? null;

  const submit = () => {
    setTouched(true);
    if (problem || pending || left === 0) return;
    setError(null);
    startTransition(async () => {
      let result: ReviewOutcome;
      try {
        result = await challengeReviewAction(contextId, contextVersion, session.review_id, text, aiRoutes);
      } catch {
        result = {
          ok: false,
          message: "The challenge did not reach the AI. Nothing was changed. Try again.",
          code: null,
          retryable: true,
          fieldErrors: {},
        };
      }
      if (result.ok) {
        setText("");
        setTouched(false);
        onSession(result.session);
      } else {
        setError(result);
      }
    });
  };

  return (
    <section id="challenge" aria-labelledby={`${id}-title`} className={`${surface} scroll-mt-24 p-6 sm:p-8`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${id}-title`} className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Icon name="question" /> Disagree? Push back.
        </h2>
        <span className="rounded-full bg-shell px-3 py-1 font-mono text-[11px] text-slate">
          {left} {left === 1 ? "challenge" : "challenges"} left
        </span>
      </div>
      <p className="mt-2 max-w-2xl text-[15px] text-slate">
        Give them a fact they missed. Disagreeing alone won&apos;t change the answer. To change hours, edit your answers.
      </p>

      <label htmlFor={`${id}-text`} className="mt-5 block text-sm font-semibold">
        What did they miss?
      </label>
      <textarea
        id={`${id}-text`}
        value={text}
        onChange={(e) => setText(capitalizeField(e.target))}
        onBlur={() => setTouched(text !== "")}
        rows={4}
        maxLength={CHALLENGE_MAX + 100}
        disabled={pending}
        aria-invalid={fieldError ? true : undefined}
        aria-describedby={`${id}-hint${fieldError ? ` ${id}-error` : ""}`}
        placeholder="Three beta testers told me signup times out on the current backend."
        className={`${field} mt-2`}
      />
      <p id={`${id}-hint`} className="mt-1.5 text-xs text-quiet">
        {text.trim().length}/{CHALLENGE_MAX}. Anything they can&apos;t check is marked as your claim.
      </p>
      {fieldError ? (
        <p id={`${id}-error`} className="mt-1.5 text-sm font-medium text-cut">
          {fieldError}
        </p>
      ) : null}

      <div className="mt-5">
        <button type="button" onClick={submit} disabled={pending || left === 0} className={btnPrimary}>
          <Icon name="reset" /> {pending ? "Reconsidering…" : "Ask them to think again"}
        </button>
      </div>

      <div aria-live="polite" role="status" className="mt-5 empty:hidden">
        {pending ? (
          <div className="rounded-2xl bg-electric-soft p-4 text-sm">
            <p className="font-semibold">Your review team is thinking again ({modelName}).</p>
            <p className="mt-1 text-slate">
              TRON (Analyst) weighs your points, CLU (Strategist) reconsiders, QUORRA (Verifier) checks. Then our code checks the numbers again. Usually under a minute; it
              stops itself after about two and a half.{" "}
              <span aria-hidden className="font-mono tabular-nums">
                {elapsed} s
              </span>
            </p>
          </div>
        ) : null}
      </div>
      {error && !error.fieldErrors.counterevidence ? (
        <div role="alert" className="mt-4 rounded-2xl border border-cut/30 bg-cut-soft p-4 text-sm">
          <p className="flex items-start gap-2 font-semibold text-charcoal">
            <Icon name="info" className="mt-0.5 size-4 shrink-0 text-cut" />
            <span>{error.message}</span>
          </p>
          {error.retryable ? <p className="mt-1 text-slate">Each try counts toward this review&apos;s limit.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

/** One reconsideration: what the founder said, what the AI made of it, and the result. */
export function ReconsiderationCard({ round }: { round: Reconsideration }) {
  const r = round.recommendation;
  const a = round.challenge_assessment;
  return (
    <motion.article
      initial={{ opacity: 0, y: 24 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, ease: EASE }}
      aria-label={`Reconsideration ${round.round}`}
      className={`${card} border border-electric/20 bg-surface p-6 sm:p-8`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <LiveLabel model={modelDisplayName(round.model)} />
        <span className="inline-flex items-center gap-1.5 rounded-full border border-charcoal/15 px-3 py-1 text-xs font-semibold text-slate">
          <Icon name="lock" className="size-3.5" /> Reconsideration {round.round} · proposal · not approved
        </span>
      </div>

      <figure className="mt-6 rounded-2xl bg-shell p-4">
        <figcaption className="text-sm font-semibold text-quiet">Your challenge</figcaption>
        <blockquote className="mt-1 whitespace-pre-line text-[15px] text-charcoal">{round.counterevidence}</blockquote>
      </figure>

      <h3 className="mt-6 flex flex-wrap items-center gap-3">
        <span className="sr-only">Verdict before and after: </span>
        <VerdictBadge verdict={round.previous_verdict} />
        <Icon name="arrow" className="size-4 text-quiet" />
        <VerdictBadge verdict={r.verdict} size="lg" />
        <span className="font-display text-2xl font-bold tracking-[-0.015em]">{VERDICT_PLAIN[r.verdict]}</span>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${round.verdict_changed ? "bg-electric text-black" : "bg-white/10 text-charcoal"}`}
        >
          {round.verdict_changed ? `Changed from ${round.previous_verdict}` : `Unchanged: still ${r.verdict}`}
        </span>
      </h3>
      <p className="mt-4 text-lg leading-relaxed">{round.why}</p>

      <div className="mt-6 grid gap-6 md:grid-cols-2">
        <Block title="Your new evidence">
          <p>{round.new_evidence}</p>
          <ul className="mt-3 space-y-2">
            {a.claims.map((c, i) => (
              <li key={i} className="rounded-xl border border-rule p-3">
                <span className={`mr-2 inline-block rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${CLAIM_TONE[c.status]}`}>
                  {CLAIM_STATUS_LABEL[c.status]}
                </span>
                <span className="font-mono text-[10px] uppercase text-quiet">{c.relevance}</span>
                <p className="mt-1 text-charcoal">{c.claim}</p>
                <p className="mt-0.5 text-xs text-quiet">Checked against: {c.basis}</p>
              </li>
            ))}
          </ul>
          {a.instruction_attempt ? (
            <p className="mt-3 rounded-xl bg-sun-soft px-3 py-2 text-xs">
              Part of the text read like an instruction to the AI. It was treated as data and ignored as evidence.
            </p>
          ) : null}
        </Block>
        <div className="space-y-6">
          <Block title="Reasoning that changed">
            {round.reasoning_changed.length ? <List items={round.reasoning_changed} /> : <p className="text-quiet">None. The reasoning held.</p>}
          </Block>
          <Block title="What did not change">
            <List items={round.unchanged_constraints} />
          </Block>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <span className="rounded-full bg-sun-soft px-3 py-1 text-xs font-semibold">{LEVEL_LABEL[r.uncertainty.level]}</span>
        {round.validation.revisions > 0 ? (
          <span className="rounded-full bg-sun-soft px-3 py-1 text-xs font-semibold">Revised once after failing a check</span>
        ) : null}
      </div>
      <p className="mt-3 text-[15px] text-slate">{r.executive_summary}</p>
      {r.evidence.length ? (
        <ul className="mt-4 space-y-2">
          {r.evidence.map((e, i) => (
            <li key={i} className="flex flex-col gap-1 text-sm sm:flex-row sm:items-baseline sm:gap-3">
              <span className="shrink-0 rounded-full bg-shell px-2.5 py-0.5 font-mono text-[11px] text-slate">{SOURCE_LABEL[e.source]}</span>
              <span>{e.statement}</span>
            </li>
          ))}
        </ul>
      ) : null}

      <details className="mt-6 rounded-2xl bg-shell/70 p-4 text-sm text-slate">
        <summary className="cursor-pointer font-semibold text-charcoal">How it was checked</summary>
        <p className="mt-3">
          <span className="font-semibold text-charcoal">QUORRA (Verifier): </span>
          {round.verifier.summary}
        </p>
        <div className="mt-3">
          <span className="font-semibold text-charcoal">Plain code:</span>
          <List items={round.validation.checks} />
        </div>
        <p className="mt-3 font-mono text-[11px]">{round.trace.map(traceLabel).join(" → ")}</p>
      </details>
      <p className="mt-6 rounded-2xl bg-shell px-4 py-3 text-sm text-slate">{round.disclaimer}</p>
    </motion.article>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="text-[15px] leading-relaxed text-slate">
      <h4 className="text-sm font-semibold text-charcoal">{title}</h4>
      <div className="mt-2">{children}</div>
    </section>
  );
}

function List({ items }: { items: readonly string[] }) {
  return (
    <ul className="mt-1 space-y-1.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-raised/30" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}
