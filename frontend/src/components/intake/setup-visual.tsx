import { motion } from "motion/react";

import { AgentIcon } from "@/components/agents/agents";
import { DotField } from "@/components/visual/dot-field";
import { REVIEWERS } from "@/lib/review/present";
import { SETUP_STEPS, stepRecap } from "@/lib/strategic-context/cards";
import type { FormValues } from "@/lib/strategic-context/types";

/**
 * The dark panel beside the setup form: the thread of answers so far. Each step is a dot on
 * one line; a finished step shows what it added, so the founder sees the company set up the
 * goal, the goal set up the week, and the week set up the hard question. Navigation only.
 */
export function SetupVisual({
  step,
  values,
  onJump,
}: {
  step: number;
  values: FormValues;
  onJump: (i: number) => void;
}) {
  const current = SETUP_STEPS[step];
  return (
    <aside className="relative overflow-hidden rounded-[32px] bg-[#07090b] p-6 text-white sm:p-8">
      <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.07)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
      <div aria-hidden className="absolute -right-24 -top-24 size-80 rounded-full bg-white/[0.08] blur-[90px]" />
      <p className="relative inline-flex items-center gap-2 rounded-full bg-white/[0.07] px-3 py-1.5 text-xs font-medium text-white/70 ring-1 ring-white/10">
        <span className="size-1.5 animate-pulse rounded-full bg-electric" />
        {current ? `${REVIEWERS[current.agent].name} (${REVIEWERS[current.agent].role}) reads this step` : "Ready for your agents"}
      </p>
      <DotField shape="blob" cell={5} size={0.78} className="relative -mx-6 h-40 sm:-mx-8 sm:h-44" speed={0.8} />
      <p className="kicker relative text-electric">The thread</p>
      <p className="relative mt-2 font-display text-2xl font-bold leading-tight tracking-[-0.015em]">
        Each answer sets up the next question.
      </p>

      <ol className="relative mt-6">
        {SETUP_STEPS.map((s, i) => {
          const recap = stepRecap(i, values);
          const done = i < step;
          const here = i === step;
          const last = i === SETUP_STEPS.length - 1;
          return (
            <li key={s.title} className="relative flex gap-4 pb-5 last:pb-0">
              {last ? null : (
                <span aria-hidden className="absolute left-[17px] top-10 h-[calc(100%-2.5rem)] w-px bg-white/10">
                  <motion.span
                    className="block w-px origin-top bg-electric"
                    initial={false}
                    animate={{ height: done ? "100%" : "0%" }}
                    transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                  />
                </span>
              )}
              <span
                className={`relative grid size-9 shrink-0 place-items-center rounded-full ring-1 transition-all duration-500 ${
                  here ? "ring-electric shadow-[0_0_24px_rgba(255,255,255,0.45)]" : done ? "ring-electric/50" : "opacity-40 ring-white/15"
                }`}
              >
                <AgentIcon role={s.agent} className="size-9 rounded-full" />
              </span>
              <button
                type="button"
                onClick={() => onJump(i)}
                className="min-w-0 flex-1 rounded-xl text-left outline-offset-4"
              >
                <span className={`block text-[11px] caps ${here ? "text-electric" : "text-white/45"}`}>
                  {i + 1} · {s.title}
                </span>
                <span
                  className={`mt-0.5 line-clamp-2 text-[15px] font-semibold leading-snug tracking-[-0.01em] ${
                    recap ? "text-white" : here ? "text-white/70" : "text-white/35"
                  }`}
                >
                  {recap ?? s.ask}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <p className="relative mt-6 border-t border-white/10 pt-4 text-xs leading-relaxed text-white/50">
        On Monday, {REVIEWERS.analyst.name}, {REVIEWERS.strategist.name} and {REVIEWERS.skeptic.name} read the whole thread
        before they sort a single task. {REVIEWERS.verifier.name} checks their work.
      </p>
    </aside>
  );
}
