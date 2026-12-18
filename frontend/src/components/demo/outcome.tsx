import { motion } from "motion/react";
import Link from "@/components/router-link";
import { useRouter } from "@/lib/navigation";

import { HOURS, VERDICT_MEANING } from "@/lib/demo/scenario";
import { outcomeFor, relationOf } from "@/lib/demo/simulate";

import { useDemo } from "./demo-state";
import { btnPrimary, btnSecondary, CapacityBar, card, DemoLabel, EASE, Eyebrow, Icon, surface, VerdictBadge, VerdictGlyph } from "./ui";
import { CURRENT_WEEK, FIT_WEEK, OVER_WEEK } from "./weeks";

const SURFACE = { DO: "bg-go-soft", DEFER: "bg-sun-soft", DROP: "bg-cut-soft" } as const;

export function Outcome() {
  const router = useRouter();
  const { decision, initiative, recommendation, reset } = useDemo();

  if (!decision || !initiative) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center px-5 pb-24 pt-32 text-center">
        <Eyebrow>Step 4 · Decision outcome</Eyebrow>
        <h1 className="mt-4 text-4xl font-bold tracking-[-0.022em] sm:text-5xl">No decision yet.</h1>
        <p className="mt-4 text-lg text-slate">Review an initiative and make the call; the outcome appears here.</p>
        <div className="mt-8 flex justify-center">
          <Link href="/demo/review" className={btnPrimary}>
            Go to the review
          </Link>
        </div>
      </div>
    );
  }

  const outcome = outcomeFor(decision.chosen, recommendation);
  const relation = relationOf(decision.recommended, decision.chosen);
  const { state } = outcome.capacity;
  const bar =
    state === "fits"
      ? { segments: FIT_WEEK, scale: HOURS.plannedWithProposal }
      : state === "over"
        ? { segments: OVER_WEEK, scale: HOURS.plannedWithProposal }
        : { segments: CURRENT_WEEK, scale: HOURS.capacity };
  const stateTone = state === "over" ? "bg-cut text-black" : state === "fits" ? "bg-go text-black" : "bg-raised text-white";

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pb-24 pt-28 sm:pt-32">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Eyebrow>Step 4 · Decision outcome · {initiative.title}</Eyebrow>
        <DemoLabel>Sample outcome · this tab only</DemoLabel>
      </div>

      <motion.section
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.8, ease: EASE }}
        className={`${card} mt-6 overflow-hidden ${SURFACE[decision.chosen]} p-6 sm:p-10`}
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
              initial={{ scale: 1.8, opacity: 0, rotate: -10 }}
              animate={{ scale: 1, opacity: 1, rotate: 0 }}
              transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.15 }}
            >
              <VerdictGlyph verdict={decision.chosen} className="size-24 sm:size-32" />
            </motion.div>
          </div>
          <div className="min-w-0">
            <h1 className="text-[clamp(2.5rem,7vw,5.5rem)] font-bold leading-[0.92] tracking-[-0.012em]">
              <span className="kicker block font-sans text-quiet">Your decision:</span> {decision.chosen}
            </h1>
            <p className="mt-3 text-lg text-slate">{VERDICT_MEANING[decision.chosen]}.</p>
            <div className="mt-6 flex flex-wrap items-center gap-3 text-sm">
              <span className="text-quiet">Sample recommendation</span>
              <VerdictBadge verdict={decision.recommended} />
              <Icon name="arrow" className="size-4 text-quiet" />
              <span className="text-quiet">You</span>
              <VerdictBadge verdict={decision.chosen} />
            </div>
            <p className="mt-4 font-medium">
              {relation === "accepted"
                ? "You accepted the sample recommendation."
                : `You overrode the sample recommendation (${decision.recommended}).`}
            </p>
            {decision.reason ? <p className="mt-3 max-w-2xl border-l-2 border-charcoal/15 pl-4 text-xl font-medium leading-snug text-charcoal">{decision.reason}</p> : null}
          </div>
        </div>
      </motion.section>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_0.7fr]">
        <motion.section
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: EASE, delay: 0.15 }}
          className={`${surface} p-6 sm:p-8`}
          aria-labelledby="week-title"
        >
          <h2 id="week-title" className="kicker font-sans text-quiet">
            This week, after your decision
          </h2>
          <p className="mt-3">
            <span className={`inline-block rounded-full px-3.5 py-1.5 font-mono text-sm font-semibold ${stateTone}`}>{outcome.capacity.headline}</span>
          </p>
          <p className="mt-3 max-w-xl text-slate">{outcome.capacity.detail}</p>
          <div className="mt-10">
            <CapacityBar segments={bar.segments} scale={bar.scale} capacity={HOURS.capacity} label={outcome.capacity.headline} />
          </div>
        </motion.section>

        <motion.section
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: EASE, delay: 0.25 }}
          className={`${card} bg-raised p-6 text-white sm:p-8`}
          aria-labelledby="next-title"
        >
          <h2 id="next-title" className="kicker font-sans text-white/60">
            Suggested next steps
          </h2>
          <ol className="mt-5 space-y-4">
            {outcome.nextSteps.map((step, i) => (
              <motion.li
                key={step}
                initial={{ opacity: 0, x: -12 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.6, ease: EASE, delay: 0.45 + i * 0.12 }}
                className="flex gap-3"
              >
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white/10 font-mono text-xs">{i + 1}</span>
                <span className="text-white/85">{step}</span>
              </motion.li>
            ))}
          </ol>
        </motion.section>
      </div>

      <div className="mt-8 flex flex-col gap-4 rounded-[28px] border border-dashed border-charcoal/20 p-6 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2 text-sm text-slate">
          <Icon name="lock" className="mt-0.5 size-4 shrink-0" />
          Nothing was saved. Reloading clears this decision. In the real product, nothing is final until you approve it either.
        </p>
        <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
          <Link href="/demo/dashboard" className={btnPrimary}>
            Back to dashboard
          </Link>
          <button
            type="button"
            onClick={() => {
              reset();
              router.push("/demo");
            }}
            className={btnSecondary}
          >
            Restart demo
          </button>
        </div>
      </div>
    </div>
  );
}
