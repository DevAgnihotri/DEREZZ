import { motion } from "motion/react";
import Link from "@/components/router-link";

import { COMMITMENTS, COMPANY, HOURS, SAMPLE_HISTORY } from "@/lib/demo/scenario";

import { useDemo } from "./demo-state";
import { CURRENT_WEEK } from "./weeks";
import { CapacityBar, card, surface, CountUp, EASE, Eyebrow, Icon, Reveal, VerdictBadge } from "./ui";

const METRICS = [
  { label: "Weekly capacity", value: HOURS.capacity, suffix: " h", note: "Your hours for building", tone: "bg-surface" },
  { label: "Committed", value: HOURS.committed, suffix: " h", note: `${COMMITMENTS.length} commitments`, tone: "bg-lavender-soft" },
  { label: "Still free", value: HOURS.remaining, suffix: " h", note: "Before anything new", tone: "bg-sun-soft" },
] as const;

export function Dashboard() {
  const { decision, initiative } = useDemo();

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pb-24 pt-28 sm:pt-32">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE }}>
        <Eyebrow>
          {COMPANY.name} · Week {COMPANY.week} · sample company
        </Eyebrow>
        <h1 className="mt-4 max-w-3xl text-[clamp(2.5rem,6vw,4.5rem)] font-bold leading-[0.98] tracking-[-0.012em]">
          {HOURS.remaining} hours left. <span className="font-display font-bold tracking-[-0.02em] text-electric-ink">Spend them well.</span>
        </h1>
      </motion.div>

      <div className="mt-10 grid grid-cols-3 gap-2.5 sm:gap-4 lg:grid-cols-4">
        {METRICS.map((m, i) => (
          <motion.div
            key={m.label}
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: EASE, delay: 0.1 + i * 0.08 }}
            whileHover={{ y: -4 }}
            className={`${card} border border-rule ${m.tone} p-4 sm:p-6`}
          >
            <p className="text-xs font-medium text-slate sm:text-sm">{m.label}</p>
            <p className="font-display mt-3 text-3xl font-bold tracking-[-0.022em] sm:mt-5 sm:text-5xl">
              <CountUp value={m.value} suffix={m.suffix} />
            </p>
            <p className="mt-2 hidden text-sm text-quiet sm:block">{m.note}</p>
          </motion.div>
        ))}
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: EASE, delay: 0.34 }}
          whileHover={{ y: -4 }}
          className={`${card} col-span-3 bg-electric p-6 text-black lg:col-span-1`}
        >
          <p className="text-sm font-medium text-charcoal/80">Current goal</p>
          <p className="mt-5 font-display text-2xl font-bold leading-tight tracking-[-0.015em]">{COMPANY.goal}</p>
          <p className="mt-2 text-sm text-charcoal/80">Constraint: {COMPANY.constraint.toLowerCase()}</p>
        </motion.div>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Reveal className={`${surface} p-6 sm:p-8 lg:col-span-2`}>
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-xl font-bold tracking-tight">This week’s capacity</h2>
            <p className="font-mono text-xs text-quiet">
              {HOURS.committed} of {HOURS.capacity} h committed
            </p>
          </div>
          <div className="mt-8">
            <CapacityBar
              segments={CURRENT_WEEK}
              scale={HOURS.capacity}
              capacity={HOURS.capacity}
              label={`${HOURS.committed} of ${HOURS.capacity} hours committed, ${HOURS.remaining} free.`}
            />
          </div>
          <ul className="mt-8 divide-y divide-rule">
            {COMMITMENTS.map((c) => (
              <li key={c.id} className="flex items-center gap-4 py-3.5">
                <span
                  aria-hidden
                  className={`size-3 shrink-0 rounded-full ${c.id === "interviews" ? "bg-electric" : c.id === "onboarding" ? "bg-lavender" : "bg-sun"}`}
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{c.title}</span>
                  <span className="block truncate text-sm text-quiet">{c.note}</span>
                </span>
                <span className="font-mono text-sm tabular-nums">{c.hours} h</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 flex items-start gap-2 text-xs text-quiet">
            <Icon name="lock" className="mt-px size-3.5 shrink-0" />
            Sample week. These figures are fixed values that match what the deterministic capacity check returns for these commitments; nothing is calculated on this page.
          </p>
        </Reveal>

        <Reveal className={`${card} flex flex-col overflow-hidden bg-raised p-6 text-white sm:p-8`} delay={0.1}>
          <div aria-hidden className="absolute -right-16 -top-16 size-56 rounded-full bg-lavender/40 blur-3xl" />
          <h2 className="relative text-xl font-bold tracking-tight">Something new competing for your week?</h2>
          <p className="relative mt-3 text-white/70">
            Describe it and get a sample DO, DEFER or DROP call with the trade-off spelled out.
          </p>
          <div className="relative mt-auto pt-8">
            <Link href="/demo/evaluate" className="group inline-flex w-full items-center justify-center gap-2 rounded-full bg-white px-6 py-3.5 text-[12px] caps text-black transition-[background-color,transform] duration-300 hover:bg-sun">
              {initiative ? "Evaluate another initiative" : "Evaluate an initiative"}
              <Icon name="arrow" className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
            </Link>
          </div>
        </Reveal>
      </div>

      <Reveal className={`${surface} mt-6 p-6 sm:p-8`}>
        <h2 className="text-xl font-bold tracking-tight">Recent decisions</h2>
        <ul className="mt-4 divide-y divide-rule">
          {decision && initiative ? (
            <motion.li
              initial={{ opacity: 0, backgroundColor: "rgba(249,214,107,0.5)" }}
              animate={{ opacity: 1, backgroundColor: "rgba(249,214,107,0)" }}
              transition={{ duration: 1.6 }}
              className="-mx-3 flex flex-col gap-2 rounded-xl px-3 py-4 sm:flex-row sm:items-center"
            >
              <span className="w-24 shrink-0">
                <VerdictBadge verdict={decision.chosen} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{initiative.title}</span>
                <span className="block text-sm text-quiet">
                  {decision.chosen === decision.recommended ? "Accepted the sample recommendation." : `Overrode the sample recommendation (${decision.recommended}).`}
                </span>
              </span>
              <span className="font-mono text-xs text-quiet">Just now · this tab only</span>
            </motion.li>
          ) : null}
          {SAMPLE_HISTORY.map((item) => (
            <li key={item.title} className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center">
              <span className="w-24 shrink-0">
                <VerdictBadge verdict={item.verdict} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{item.title}</span>
                <span className="block text-sm text-quiet">{item.note}</span>
              </span>
              <span className="font-mono text-xs text-quiet">{item.when}</span>
            </li>
          ))}
        </ul>
      </Reveal>
    </div>
  );
}
