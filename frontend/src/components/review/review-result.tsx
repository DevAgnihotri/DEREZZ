import { AnimatePresence, motion } from "motion/react";
import { useState, type ReactNode } from "react";

import { card, EASE, Eyebrow, Icon, surface, VerdictBadge, type IconName } from "@/components/demo/ui";
import { resultRows } from "@/lib/capacity/present";
import {
  commitmentName,
  LEVEL_LABEL,
  modelDisplayName,
  reviewAnnouncement,
  SOURCE_LABEL,
  traceLabel,
  VERDICT_MEANING,
  VERDICT_PLAIN,
  REVIEWERS,
  type ReviewerRole,
} from "@/lib/review/present";
import type { InitiativeReview } from "@/lib/review/types";

import { AgentIcon } from "@/components/agents/agents";

import { LiveLabel } from "./live-label";

/**
 * A live AI review. Every string from the model is rendered as React text, so it can
 * never become markup. Capacity figures come from the API's deterministic engine.
 */
const VERDICT_TINT = {
  DO: "border-go/30 bg-go-soft",
  DEFER: "border-sun bg-sun-soft",
  DROP: "border-cut/30 bg-cut-soft",
} as const;

export function ReviewResult({
  review,
  children,
}: {
  review: InitiativeReview;
  /** Shown right under the AI's answer: the buttons to the founder's next steps. */
  children?: ReactNode;
}) {
  const r = review.recommendation;
  const paused = r.paused_commitment_ids.map((id) => commitmentName(review, id));

  return (
    <article aria-labelledby="result-title" className="space-y-6">
      <p className="sr-only">{reviewAnnouncement(review)}</p>

      <motion.section
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: EASE }}
        className={`${card} overflow-hidden border-2 p-6 sm:p-9 ${VERDICT_TINT[r.verdict]}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <LiveLabel model={modelDisplayName(review.model)} />
          <span className="inline-flex items-center gap-1.5 rounded-full border border-charcoal/15 px-3 py-1 text-xs font-semibold text-slate">
            <Icon name="lock" className="size-3.5" /> Proposal · not approved
          </span>
        </div>
        <h2 id="result-title" className="mt-6 flex flex-wrap items-center gap-4">
          <span className="sr-only">AI recommendation: </span>
          <VerdictBadge verdict={r.verdict} size="lg" />
          <span className="font-display text-3xl font-bold tracking-[-0.02em] sm:text-4xl">{VERDICT_PLAIN[r.verdict]}</span>
          <span className="basis-full text-base font-normal text-slate">
            {VERDICT_MEANING[r.verdict]} Suggested by {modelDisplayName(review.model)}; you decide.
          </span>
        </h2>
        <p className="mt-5 max-w-3xl text-xl leading-relaxed text-charcoal sm:text-2xl">{r.executive_summary}</p>
        <div className="mt-6 flex flex-wrap gap-2">
          <Pill>{LEVEL_LABEL[r.uncertainty.level]}</Pill>
          {review.validation.revisions > 0 ? <Pill>Revised once after failing a check</Pill> : null}
        </div>
        {r.uncertainty.reasons.length ? <Bullets items={r.uncertainty.reasons} className="mt-4" /> : null}
        <p className="mt-6 rounded-2xl bg-surface/70 px-4 py-3 text-sm text-slate">{review.disclaimer}</p>
        {children}
      </motion.section>

      <section aria-labelledby="capacity-title" className={`${surface} p-6 sm:p-8`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="capacity-title" className="text-xl font-bold tracking-tight">
            What it does to your week
          </h2>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-shell px-3 py-1 text-xs font-semibold text-slate">
            <Icon name="check" className="size-3.5" /> Calculated by code
          </span>
        </div>
        <dl className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {resultRows(review.capacity).map((row) => (
            <div key={row.label} className="rounded-2xl bg-shell/70 p-4">
              <dt className="text-xs font-medium text-quiet">{row.label}</dt>
              <dd className="mt-1 font-mono text-lg font-semibold tabular-nums">{row.value}</dd>
            </div>
          ))}
        </dl>
        <Bullets items={review.capacity.explanation} className="mt-5" />
        <h3 className="mt-6 kicker font-sans">What your review team reads from it</h3>
        <p className="mt-2 text-[15px] leading-relaxed text-slate">{r.capacity_impact}</p>
        {paused.length ? (
          <p className="mt-4 rounded-2xl bg-electric-soft px-4 py-3 text-sm text-charcoal">
            <span className="font-semibold">Suggested to pause (your call): </span>
            {paused.join(", ")}
          </p>
        ) : null}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <TextCard title="Strategic alignment" icon="compass">
          {r.strategic_alignment}
        </TextCard>
        <TextCard title="Opportunity cost" icon="pause">
          {r.opportunity_cost}
        </TextCard>
      </div>

      <Reviewers review={review} />

      <details className="group rounded-[28px] bg-surface/40 p-6 ring-1 ring-charcoal/[0.06] backdrop-blur-xl sm:p-8">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 [&::-webkit-details-marker]:hidden">
          <span>
            <span className="block text-xl font-semibold tracking-tight">The full reasoning</span>
            <span className="mt-1 block text-sm text-quiet">Evidence, assumptions, open questions and how it was checked.</span>
          </span>
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-shell text-charcoal transition-transform group-open:rotate-45">
            <Icon name="plus" className="size-4" />
          </span>
        </summary>
        <div className="mt-6 space-y-6">
      <section aria-labelledby="evidence-title" className={`${surface} p-6 sm:p-8`}>
        <h2 id="evidence-title" className="text-xl font-bold tracking-tight">
          Evidence used
        </h2>
        {r.evidence.length ? (
          <ul className="mt-4 space-y-3">
            {r.evidence.map((item, i) => (
              <li key={i} className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3">
                <span className="shrink-0 rounded-full bg-shell px-2.5 py-0.5 font-mono text-[11px] text-slate">{SOURCE_LABEL[item.source]}</span>
                <span className="text-[15px] leading-relaxed">{item.statement}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-slate">No evidence was cited.</p>
        )}
      </section>

      <div className="grid gap-6 md:grid-cols-2">
        <ListCard title="Assumptions" icon="info" items={r.assumptions} />
        <ListCard title="Missing evidence" icon="question" items={r.missing_evidence} />
        <ListCard title="Objections that still stand" icon="x" items={r.objections} />
        <ListCard title="What would change the verdict" icon="reset" items={r.what_would_change} />
      </div>


      <section aria-labelledby="checks-title" className={`${surface} p-6 sm:p-8`}>
        <h2 id="checks-title" className="text-xl font-bold tracking-tight">
          How it was checked
        </h2>
        <div className="mt-5 grid gap-6 md:grid-cols-2">
          <div>
            <h3 className="flex items-center gap-2 kicker font-sans">
              <Icon name="shield" /> {REVIEWERS.verifier.name}, verifier (AI)
            </h3>
            <p className="mt-2 text-[15px] text-slate">{review.agents.verifier.summary}</p>
            {review.agents.verifier.findings.length ? (
              <ul className="mt-3 space-y-2">
                {review.agents.verifier.findings.map((f, i) => (
                  <li key={i} className="text-sm text-slate">
                    <span className="mr-2 rounded-full bg-shell px-2 py-0.5 font-mono text-[11px] uppercase">
                      {f.severity} · {f.concern}
                    </span>
                    {f.detail}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <div>
            <h3 className="flex items-center gap-2 kicker font-sans">
              <Icon name="check" /> Plain code
            </h3>
            <Bullets items={review.validation.checks} className="mt-2" />
          </div>
        </div>
        <h3 className="mt-6 kicker font-sans">Steps run</h3>
        <ol className="mt-2 flex flex-wrap gap-1.5" aria-label="Steps run, in order">
          {review.trace.map((node, i) => (
            <li key={i} className="rounded-full border border-rule px-2.5 py-1 font-mono text-[11px] text-slate">
              {i + 1}. {traceLabel(node)}
            </li>
          ))}
        </ol>
      </section>
        </div>
      </details>

    </article>
  );
}

const ROLES: { key: ReviewerRole; icon: IconName }[] = [
  { key: "analyst", icon: "chart" },
  { key: "strategist", icon: "compass" },
  { key: "skeptic", icon: "question" },
  { key: "verifier", icon: "shield" },
];

function Reviewers({ review }: { review: InitiativeReview }) {
  const [open, setOpen] = useState<string | null>(null);
  const { analyst, strategist, skeptic, verifier } = review.agents;
  const detail: Record<(typeof ROLES)[number]["key"], { stance: string; body: ReactNode }> = {
    analyst: {
      stance: `${analyst.headline} Leans ${analyst.leaning}.`,
      body: (
        <>
          <Labelled label="Capacity">{analyst.capacity_reading}</Labelled>
          <Labelled label="Opportunity cost">{analyst.opportunity_cost}</Labelled>
          {analyst.at_risk_commitment_ids.length ? (
            <Labelled label="Work at risk">{analyst.at_risk_commitment_ids.map((id) => commitmentName(review, id)).join(", ")}</Labelled>
          ) : null}
          {analyst.evidence_assessment.length ? (
            <Labelled label="Claims graded">
              <ul className="mt-1 space-y-1">
                {analyst.evidence_assessment.map((g, i) => (
                  <li key={i}>
                    <span className="font-mono text-[11px] uppercase text-quiet">{g.strength}</span> {g.claim}
                  </li>
                ))}
              </ul>
            </Labelled>
          ) : null}
          {analyst.evidence_gaps.length ? <Labelled label="Gaps">{analyst.evidence_gaps.join(" · ")}</Labelled> : null}
        </>
      ),
    },
    strategist: {
      stance: `${strategist.headline} Leans ${strategist.leaning}.`,
      body: (
        <>
          <Labelled label={`Alignment: ${strategist.alignment}`}>{strategist.alignment_rationale}</Labelled>
          <Labelled label="Effect on the goal">{strategist.goal_impact}</Labelled>
          <Labelled label={`Distraction risk: ${strategist.distraction_risk}`}>{strategist.distraction_rationale}</Labelled>
          {strategist.dependencies.length ? <Labelled label="Dependencies">{strategist.dependencies.join(" · ")}</Labelled> : null}
          {strategist.constraint_conflicts.length ? (
            <Labelled label="Conflicts with your constraints">{strategist.constraint_conflicts.join(" · ")}</Labelled>
          ) : null}
        </>
      ),
    },
    skeptic: {
      stance: `${skeptic.headline} Leans ${skeptic.leaning}.`,
      body: (
        <>
          <Labelled label="Best case for it">{skeptic.strongest_case_for}</Labelled>
          {skeptic.objections.length ? (
            <Labelled label="Objections">
              <ul className="mt-1 space-y-1">
                {skeptic.objections.map((o, i) => (
                  <li key={i}>
                    <span className="font-mono text-[11px] uppercase text-quiet">{o.severity}</span> {o.point}
                  </li>
                ))}
              </ul>
            </Labelled>
          ) : null}
          {skeptic.unsupported_assumptions.length ? (
            <Labelled label="Unsupported assumptions">{skeptic.unsupported_assumptions.join(" · ")}</Labelled>
          ) : null}
          {skeptic.alternatives.length ? <Labelled label="Alternatives">{skeptic.alternatives.join(" · ")}</Labelled> : null}
        </>
      ),
    },
    verifier: {
      stance: verifier.verdict_supported ? "Finds the verdict supported." : "Questions the verdict.",
      body: <Labelled label="Summary">{verifier.summary}</Labelled>,
    },
  };

  return (
    <section aria-labelledby="reviewers-title">
      <h2 id="reviewers-title" className="text-2xl font-bold tracking-tight">
        What each AI agent said
      </h2>
      <div className="mt-5 grid grid-cols-1 items-start gap-3 md:grid-cols-2">
        {ROLES.map((role, i) => {
          const expanded = open === role.key;
          const panelId = `reviewer-${role.key}`;
          return (
            <motion.div
              key={role.key}
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, ease: EASE, delay: 0.1 + i * 0.08 }}
              className={`${surface} overflow-hidden`}
            >
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setOpen(expanded ? null : role.key)}
                className="flex w-full items-center gap-4 p-5 text-left transition-colors hover:bg-shell/60"
              >
                <AgentIcon role={role.key} className="size-11" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-quiet">
                    {REVIEWERS[role.key].name} · AI agent · {REVIEWERS[role.key].role}
                  </span>
                  <span className="block font-semibold">{detail[role.key].stance}</span>
                </span>
                <motion.span animate={{ rotate: expanded ? 45 : 0 }} className="text-quiet">
                  <Icon name="plus" />
                </motion.span>
              </button>
              <AnimatePresence initial={false}>
                {expanded ? (
                  <motion.div
                    id={panelId}
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.4, ease: EASE }}
                  >
                    <div className="space-y-3 px-5 pb-5 text-[15px] leading-relaxed text-slate sm:pl-20">{detail[role.key].body}</div>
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

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <Eyebrow className="!text-[10px]">{label}</Eyebrow>
      <div className="mt-1">{children}</div>
    </div>
  );
}

function Pill({ children }: { children: ReactNode }) {
  return <span className="rounded-full bg-sun-soft px-3 py-1 text-xs font-semibold text-charcoal">{children}</span>;
}

function Bullets({ items, className = "" }: { items: readonly string[]; className?: string }) {
  return (
    <ul className={`space-y-2 text-[15px] leading-relaxed text-slate ${className}`}>
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span aria-hidden className="mt-2.5 size-1.5 shrink-0 rounded-full bg-raised/30" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
}

function TextCard({ title, icon, children }: { title: string; icon: IconName; children: ReactNode }) {
  return (
    <section className={`${surface} p-6`}>
      <h2 className="flex items-center gap-2 kicker font-sans">
        <Icon name={icon} /> {title}
      </h2>
      <p className="mt-3 text-[15px] leading-relaxed text-slate">{children}</p>
    </section>
  );
}

function ListCard({ title, icon, items }: { title: string; icon: IconName; items: readonly string[] }) {
  return (
    <section className={`${surface} p-6`}>
      <h2 className="flex items-center gap-2 kicker font-sans">
        <Icon name={icon} /> {title}
      </h2>
      {items.length ? <Bullets items={items} className="mt-3" /> : <p className="mt-3 text-sm text-quiet">None given.</p>}
    </section>
  );
}
