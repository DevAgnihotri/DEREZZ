import { motion, MotionConfig } from "motion/react";
import type { ReactNode } from "react";

import { AGENT_ORDER, AgentIcon } from "@/components/agents/agents";
import { EASE, Icon, type IconName } from "@/components/demo/ui";
import { REVIEWERS, type ReviewerRole } from "@/lib/review/present";
import type { GoalImpact, WeekSort } from "@/lib/week-plan/types";

/**
 * The Monday Sort's AI team, shown honestly (ADR-029): while the sort runs, the four
 * agents and the code check that follow each other; once it is back, the team's reasoning
 * in the open (ADR-031): the bottleneck, the steps to the sort, what to watch for, then
 * each agent's argument in the order they ran. Per-task notes fold away. Model text is
 * rendered as text, never HTML.
 */

export const IMPACT_LOOK: Record<GoalImpact, { label: string; className: string; icon: IconName }> = {
  direct: { label: "Moves the goal", className: "bg-go-soft text-[#0f6a32] ring-go/20", icon: "target" },
  indirect: { label: "Helps indirectly", className: "bg-lavender-soft text-[#0a6658] ring-lavender/40", icon: "layers" },
  none: { label: "Not the goal now", className: "bg-shell text-quiet ring-charcoal/10", icon: "minus" },
};

export function ImpactChip({ impact }: { impact: GoalImpact }) {
  const look = IMPACT_LOOK[impact];
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${look.className}`}>
      <Icon name={look.icon} className="size-3" />
      {look.label}
    </span>
  );
}

const DOING: Record<ReviewerRole, string> = {
  analyst: "Reads the load and where the week breaks",
  strategist: "Finds the bottleneck and links each task to the goal",
  skeptic: "Argues for doing less and tests the others",
  verifier: "Checks every claim against your data",
};

/** While the sort runs: who takes part, in order. It does not claim which step is live. */
export function SortThinking({ modelOn, elapsed }: { modelOn: string; elapsed: number }) {
  return (
    <div
      className="relative mt-5 overflow-hidden rounded-[28px] bg-[#07090b] p-6 text-white sm:p-8"
      aria-live="polite"
    >
      <div aria-hidden className="absolute -right-20 -top-24 size-72 rounded-full bg-white/[0.08] blur-[80px]" />
      <div className="relative flex items-baseline justify-between gap-4">
        <p className="font-display text-2xl font-bold tracking-[-0.015em]">Your 4 AI agents are on it.</p>
        <span aria-hidden className="text-sm tabular-nums text-white/50">
          {elapsed}s
        </span>
      </div>
      <p className="relative mt-1 text-sm text-white/60">Each reads what the last one wrote. Usually under a minute, on {modelOn}.</p>
      <ol className="relative mt-6 grid gap-2.5 sm:grid-cols-4">
        {AGENT_ORDER.map((role, i) => (
          <li key={role} className="rounded-2xl bg-white/[0.06] p-3.5 ring-1 ring-white/10">
            <motion.span
              className="block w-fit"
              animate={{ opacity: [0.35, 1, 0.35] }}
              transition={{ duration: 2.4, repeat: Infinity, delay: i * 0.6 }}
            >
              <AgentIcon role={role} className="size-9 rounded-full" />
            </motion.span>
            <p className="kicker mt-3">
              {REVIEWERS[role].name} <span className="text-white/50">· {REVIEWERS[role].role}</span>
            </p>
            <p className="text-xs text-white/55">{DOING[role]}</p>
          </li>
        ))}
      </ol>
      <p className="relative mt-4 flex items-center gap-1.5 text-xs text-white/45">
        <Icon name="lock" className="size-3.5" />
        Then code checks the hours. The AI never does the maths.
      </p>
    </div>
  );
}

/** A small capital label over a block of reasoning. */
function Label({ children, className = "text-quiet" }: { children: ReactNode; className?: string }) {
  return <p className={`kicker ${className}`}>{children}</p>;
}

/** The proposal's headline: the bottleneck, what the week is for, how the team got there. */
export function SortVerdict({ sort, modelOn }: { sort: WeekSort; modelOn: string }) {
  const { strategist } = sort.team;
  return (
    <div className="relative mt-5 overflow-hidden rounded-[32px] bg-surface/70 p-6 shadow-[0_30px_60px_-40px_rgba(255,255,255,0.6)] ring-1 ring-go/20 backdrop-blur-xl sm:p-8">
      <div aria-hidden className="absolute -right-10 -top-16 size-56 rounded-full bg-white/[0.08] blur-[70px]" />
      <p className="relative flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium text-electric-ink">
        <Icon name="spark" className="size-4" />
        <span className="whitespace-nowrap">Proposed by your 4 AI agents</span>
        <span className="text-charcoal/25">·</span>
        <span className="whitespace-nowrap text-quiet">{modelOn}</span>
      </p>

      <div className="relative mt-6 rounded-2xl bg-raised p-5 text-white sm:p-6">
        <Label className="text-electric">The bottleneck</Label>
        <p className="font-display mt-2 text-xl font-bold leading-snug tracking-[-0.015em] sm:text-2xl">{strategist.bottleneck}</p>
      </div>

      <Label className="relative mt-7 text-quiet">This week is for</Label>
      <p className="font-display relative mt-1 text-[1.9rem] font-bold leading-[1.1] tracking-[-0.022em] text-charcoal sm:text-[2.4rem]">
        {strategist.focus}
      </p>
      <p className="relative mt-4 max-w-3xl text-[17px] leading-relaxed text-slate">{sort.summary}</p>

      {sort.reasoning.length ? (
        <div className="relative mt-7">
          <Label className="text-charcoal">How the team got here</Label>
          <ol className="mt-3 space-y-2.5">
            {sort.reasoning.map((step, i) => (
              <li key={step} className="flex gap-3">
                <span className="font-display grid size-7 shrink-0 place-items-center rounded-full bg-electric-soft text-sm font-bold text-electric-ink">
                  {i + 1}
                </span>
                <p className="pt-0.5 text-[16px] font-medium leading-relaxed text-charcoal">{step}</p>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <div className="relative mt-7 grid gap-3 lg:grid-cols-2 lg:items-start">
        <div className="flex gap-3 rounded-2xl bg-sun-soft/70 p-4 ring-1 ring-sun/40">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sun text-black">
            <Icon name="check" className="size-4" />
          </span>
          <div>
            <Label className="text-charcoal">Let it go</Label>
            <p className="mt-1 text-[15px] leading-relaxed text-charcoal">{sort.letting_go}</p>
          </div>
        </div>
        {sort.watch_for.length ? (
          <div className="flex gap-3 rounded-2xl bg-cut-soft/50 p-4 ring-1 ring-cut/15">
            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-cut text-black">
              <Icon name="flag" className="size-4" />
            </span>
            <div>
              <Label className="text-cut">Change the plan if</Label>
              <ul className="mt-1 divide-y divide-cut/10">
                {sort.watch_for.map((w) => (
                  <li key={w} className="flex gap-2 py-2 text-[15px] leading-relaxed text-charcoal first:pt-1 last:pb-0">
                    <Icon name="arrow" className="mt-1.5 size-3.5 shrink-0 text-cut" />
                    <span>{w}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : null}
      </div>

      <div className="relative mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-charcoal/[0.06] pt-5 text-sm text-slate">
        <span className="inline-flex items-center gap-2">
          <AgentIcon role="verifier" className="size-6 rounded-full" />
          <span>
            <strong className="font-semibold text-charcoal">{REVIEWERS.verifier.name}</strong>{" "}
            {sort.team.verifier.verdict_supported ? "checked every reason against your data" : "flagged something to check"}
          </span>
        </span>
        <span aria-hidden className="hidden text-charcoal/20 sm:inline">·</span>
        <span className="inline-flex items-center gap-1.5">
          <Icon name="lock" className="size-3.5 text-electric-ink" />
          {sort.checks.length} code checks passed, hours included
        </span>
        <a
          href="#team-title"
          className="ml-auto inline-flex items-center gap-1.5 font-semibold text-electric-ink underline-offset-4 hover:underline"
        >
          <Icon name="users" className="size-4" />
          See how your 4 AI agents got here
        </a>
      </div>
    </div>
  );
}

const reveal = {
  hidden: { opacity: 0, y: 16 },
  shown: { opacity: 1, y: 0, transition: { duration: 0.5, ease: EASE } },
};

/** One agent's turn: who, what it did, and its one-line finding. Detail folds away. */
function Turn({
  icon,
  name,
  role,
  doing,
  headline,
  children,
  details,
  last = false,
}: {
  icon: ReactNode;
  name: string;
  role?: string;
  doing: string;
  headline: ReactNode;
  children?: ReactNode;
  details?: ReactNode;
  last?: boolean;
}) {
  return (
    <motion.li variants={reveal} className="relative flex gap-4 sm:gap-5">
      <div className="relative flex flex-col items-center">
        <div className="relative z-10">{icon}</div>
        {last ? null : <div aria-hidden className="mt-2 w-px flex-1 bg-gradient-to-b from-charcoal/15 to-charcoal/0" />}
      </div>
      <div className="min-w-0 flex-1 pb-8">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="kicker text-charcoal">
            {name}
            {role ? <span className="text-quiet"> · {role}</span> : null}
          </span>
          <span className="text-quiet">{doing}</span>
        </p>
        <p className="font-display mt-1.5 text-xl font-bold leading-snug tracking-[-0.015em] text-charcoal sm:text-[1.45rem]">{headline}</p>
        {children ? <div className="mt-3 space-y-4">{children}</div> : null}
        {details ? (
          <details className="group mt-3">
            <summary className="inline-flex cursor-pointer list-none items-center gap-1.5 rounded-full px-0 text-sm font-medium text-electric-ink transition-colors hover:text-charcoal [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Task by task</span>
              <span className="hidden group-open:inline">Hide task by task</span>
              <Icon name="arrow" className="size-3.5 rotate-90 transition-transform group-open:-rotate-90" />
            </summary>
            <div className="mt-3 rounded-2xl bg-surface/80 p-4 text-[15px] leading-relaxed text-slate ring-1 ring-charcoal/[0.06]">
              {details}
            </div>
          </details>
        ) : null}
      </div>
    </motion.li>
  );
}

function Reasons({ items }: { items: { title: string; text: string; extra?: ReactNode }[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-3">
      {items.map((item) => (
        <li key={item.title}>
          <p className="flex flex-wrap items-center gap-2 font-semibold text-charcoal">
            {item.title}
            {item.extra}
          </p>
          <p className="mt-0.5">{item.text}</p>
        </li>
      ))}
    </ul>
  );
}

function Paragraph({ children }: { children: ReactNode }) {
  return <p className="mt-1 max-w-3xl text-[16px] leading-relaxed text-slate">{children}</p>;
}

function Points({ items, icon, tone }: { items: string[]; icon: IconName; tone: string }) {
  return (
    <ul className="mt-2 space-y-2">
      {items.map((item) => (
        <li key={item} className="flex gap-2.5 text-[15px] leading-relaxed text-charcoal">
          <Icon name={icon} className={`mt-1 size-4 shrink-0 ${tone}`} />
          {item}
        </li>
      ))}
    </ul>
  );
}

const roleIcon = (role: ReviewerRole) => <AgentIcon role={role} className="size-10 rounded-full" />;

/** What each agent concluded, in the order they ran, then what code checked. */
export function SortStory({ sort, titles }: { sort: WeekSort; titles: Record<string, string> }) {
  const { analyst, strategist, skeptic, verifier } = sort.team;
  const title = (id: string) => titles[id] ?? id;
  const concerns = verifier.findings.filter((f) => f.severity !== "info");
  const turn = (role: ReviewerRole) => ({ icon: roleIcon(role), name: REVIEWERS[role].name, role: REVIEWERS[role].role });
  return (
    <MotionConfig reducedMotion="user">
      <section
        aria-labelledby="team-title"
        className="mt-6 rounded-[32px] bg-surface/60 p-6 ring-1 ring-charcoal/[0.06] backdrop-blur-xl sm:p-8"
      >
        <p className="kicker text-electric-ink">Four agents, one after another</p>
        <h3 id="team-title" className="mt-1 text-3xl font-bold tracking-[-0.022em] text-charcoal">
          How your AI agents got here
        </h3>
        <motion.ol
          className="mt-8"
          initial="hidden"
          whileInView="shown"
          viewport={{ once: true, margin: "-80px" }}
          transition={{ staggerChildren: 0.18 }}
        >
          <Turn
            {...turn("analyst")}
            doing={DOING.analyst}
            headline={analyst.headline}
            details={analyst.tasks.length ? <Reasons items={analyst.tasks.map((t) => ({ title: title(t.id), text: t.note }))} /> : undefined}
          >
            <Paragraph>{analyst.load_reading}</Paragraph>
            {analyst.pressure_points.length ? (
              <div>
                <Label className="text-charcoal">Where the week breaks</Label>
                <Points items={analyst.pressure_points} icon="info" tone="text-defer" />
              </div>
            ) : null}
          </Turn>
          <Turn
            {...turn("strategist")}
            doing={DOING.strategist}
            headline={strategist.headline}
            details={
              <Reasons
                items={strategist.links.map((l) => ({ title: title(l.id), text: l.why, extra: <ImpactChip impact={l.impact} /> }))}
              />
            }
          >
            <Paragraph>{strategist.reasoning}</Paragraph>
            <ul className="flex flex-wrap gap-1.5">
              {strategist.links.map((l) => (
                <li
                  key={l.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-surface/80 py-1 pl-3 pr-1 text-sm text-charcoal ring-1 ring-charcoal/[0.06]"
                >
                  {title(l.id)}
                  <ImpactChip impact={l.impact} />
                </li>
              ))}
            </ul>
          </Turn>
          <Turn {...turn("skeptic")} doing={DOING.skeptic} headline={skeptic.headline}>
            <div>
              <Label className="text-cut">Where I push back</Label>
              <Paragraph>{skeptic.challenge}</Paragraph>
            </div>
            <p className="flex items-start gap-3 rounded-2xl bg-cut-soft/60 p-4 text-[17px] font-semibold leading-snug tracking-[-0.01em] text-charcoal ring-1 ring-cut/15">
              <Icon name="question" className="mt-0.5 size-5 shrink-0 text-cut" />
              <span>
                <span className="kicker mb-1 block text-cut">The hard question</span>
                {skeptic.hard_question}
              </span>
            </p>
            {skeptic.cuts.length ? (
              <div>
                <Label className="text-charcoal">What can wait</Label>
                <ul className="mt-2 space-y-3">
                  {skeptic.cuts.map((c) => (
                    <li key={c.id} className="rounded-2xl bg-surface/80 p-4 ring-1 ring-charcoal/[0.06]">
                      <p className="font-display text-[17px] font-bold text-charcoal">{title(c.id)}</p>
                      <p className="mt-1 text-[15px] leading-relaxed text-slate">{c.case}</p>
                      <p className="mt-2 text-sm leading-relaxed text-charcoal">
                        <span className="kicker mr-1.5 text-defer">If this is wrong</span>
                        {c.risk_if_wrong}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </Turn>
          <Turn
            {...turn("verifier")}
            doing={DOING.verifier}
            headline={
              <span className="inline-flex items-center gap-2">
                <Icon name="check" className="size-5 text-go" />
                Supported by the data
              </span>
            }
          >
            <Paragraph>{verifier.summary}</Paragraph>
            {concerns.length ? (
              <ul className="space-y-1.5">
                {concerns.map((f) => (
                  <li key={f.detail} className="flex gap-2 text-[15px] text-slate">
                    <Icon name="info" className="mt-1 size-3.5 shrink-0 text-defer" />
                    {f.detail}
                  </li>
                ))}
              </ul>
            ) : null}
          </Turn>
          <Turn
            icon={
              <span className="grid size-10 place-items-center rounded-full bg-raised text-white">
                <Icon name="lock" className="size-[18px]" />
              </span>
            }
            name="Code"
            doing="Checks the maths"
            headline={sort.revisions > 0 ? "Sent the team back once, then passed" : "Every check passed"}
            last
          >
            <ul className="flex flex-wrap gap-1.5">
              {sort.checks.map((c) => (
                <li key={c} className="inline-flex items-center gap-1.5 rounded-full bg-go-soft/70 px-3 py-1 text-sm text-charcoal ring-1 ring-go/15">
                  <Icon name="check" className="size-3.5 text-go" />
                  {c}
                </li>
              ))}
            </ul>
          </Turn>
        </motion.ol>
      </section>
    </MotionConfig>
  );
}
