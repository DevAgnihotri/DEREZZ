import { AgentIcon } from "@/components/agents/agents";
import { REVIEWERS, type ReviewerRole } from "@/lib/review/present";
import { motion, useInView, useScroll, useTransform } from "motion/react";
import Link from "@/components/router-link";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { Mark } from "@/components/brand/mark";
import { AGENT_FOCUS, AGENT_ROLES, HOURS, INITIAL_RECOMMENDATION, VERDICT_MEANING, type Verdict } from "@/lib/demo/scenario";

import { btnPrimary, btnSecondary, DemoLabel, EASE, Eyebrow, Icon, Reveal, VerdictBadge, VerdictGlyph } from "./ui";
import { PHASE_TEXT, WeekBox, type BoxPhase } from "./week-box";

const VERDICTS: readonly Verdict[] = ["DO", "DEFER", "DROP"];

export function Backdrop() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 -z-10 overflow-hidden">
      <div className="absolute -right-[10%] -top-[20%] size-[70vw] max-w-[900px] rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.08),transparent)] blur-2xl" />
      <div className="absolute -left-[15%] top-[35%] size-[55vw] max-w-[700px] rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.05),transparent)] blur-2xl" />
      <div className="absolute right-[15%] top-[45%] size-[40vw] max-w-[520px] rounded-full bg-[radial-gradient(closest-side,rgba(255,255,255,0.08),transparent)] blur-2xl" />
      <div className="absolute inset-0 bg-[radial-gradient(rgba(23,25,35,0.09)_1px,transparent_1px)] bg-[length:26px_26px] [mask-image:radial-gradient(ellipse_70%_60%_at_50%_40%,black,transparent)]" />
    </div>
  );
}

/** A headline line that rises out of a mask, the way a title card cuts in. */
export function MaskLine({ children, delay }: { children: ReactNode; delay: number }) {
  return (
    <span className="block overflow-hidden pb-[0.06em]">
      <motion.span
        className="block"
        initial={{ y: "105%" }}
        animate={{ y: "0%" }}
        transition={{ duration: 1.1, ease: EASE, delay }}
      >
        {children}
      </motion.span>
    </span>
  );
}

function Hero() {
  const ref = useRef<HTMLElement>(null);
  const [added, setAdded] = useState(false);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start start", "end start"] });
  const lineA = useTransform(scrollYProgress, [0, 1], [0, -90]);
  const lineB = useTransform(scrollYProgress, [0, 1], [0, 70]);
  const lift = useTransform(scrollYProgress, [0, 1], [0, -80]);
  const phase: BoxPhase = added ? "over" : "idle";

  return (
    <section ref={ref} className="relative overflow-hidden px-5 pb-12 pt-28 sm:pt-32">
      <Backdrop />
      <div className="mx-auto grid max-w-[1320px] grid-cols-1 items-center gap-4 lg:grid-cols-12 lg:gap-0">
        <div className="relative z-10 lg:col-span-7">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.1 }}>
            <DemoLabel>Prototype · scripted demo, no AI model called</DemoLabel>
          </motion.div>

          <h1 className="mt-6 text-[clamp(3.25rem,9vw,8.75rem)] font-bold leading-[0.88] tracking-[-0.012em]">
            <motion.span className="block" style={{ x: lineA }}>
              <MaskLine delay={0.15}>Decide what</MaskLine>
            </motion.span>{" "}
            <motion.span className="block" style={{ x: lineB }}>
              <MaskLine delay={0.3}>
                <span className="pr-[0.12em] font-display font-bold tracking-[-0.02em] text-electric-ink">not</span> to build.
              </MaskLine>
            </motion.span>
          </h1>

          <motion.div initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.6 }}>
            <p className="mt-8 max-w-lg text-lg leading-relaxed text-slate sm:text-xl">
              A skeptical second opinion for early-stage founders. Every new idea gets a clear call,{" "}
              <strong className="font-semibold text-charcoal">do it, defer it or drop it</strong>, with the evidence, the trade-off, and your approval.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Link href="/demo/dashboard" className={btnPrimary}>
                Open the prototype
                <Icon name="arrow" className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
              </Link>
              <a href="#problem" className={btnSecondary}>
                See how it decides
              </a>
            </div>
          </motion.div>
        </div>

        <motion.div className="relative lg:col-span-5" style={{ y: lift }}>
          <motion.div initial={{ opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 1.2, ease: EASE, delay: 0.35 }}>
            <div className="relative mx-auto h-[440px] w-full max-w-[560px] sm:h-[560px] lg:h-[640px]">
              <WeekBox phase={phase} className="h-full w-full" sceneClassName="scale-[0.66] sm:scale-[0.85] lg:scale-100" />
              <FloatingChip className="-left-6 top-[30%]" verdict="DROP" text="Paid ads before product fit" />
              <FloatingChip className="-right-2 top-[8%] [animation-delay:-2s]" verdict="DO" text="Talk to ten users" />
            </div>
          </motion.div>
          <div className="mt-3 flex flex-col items-center gap-3 text-center">
            <button
              type="button"
              aria-pressed={added}
              onClick={() => setAdded((v) => !v)}
              className="group inline-flex items-center gap-2 rounded-full border border-charcoal/15 bg-surface/80 px-4 py-2 text-[12px] caps backdrop-blur transition-[border-color,transform] hover:border-charcoal/40"
            >
              <Icon name={added ? "minus" : "plus"} className="size-4" />
              {added ? "Take the migration back out" : `Try adding a ${HOURS.proposal} h backend migration`}
            </button>
            <p aria-live="polite" className="max-w-sm text-sm text-quiet">
              {PHASE_TEXT[phase]}
            </p>
          </div>
        </motion.div>
      </div>
    </section>
  );
}

function FloatingChip({ className, verdict, text }: { className: string; verdict: Verdict; text: string }) {
  return (
    <div
      aria-hidden
      className={`absolute hidden animate-float items-center gap-2 rounded-full border border-charcoal/[0.06] bg-surface/85 py-1.5 pl-1.5 pr-4 text-xs font-medium text-slate shadow-[0_18px_40px_-20px_rgba(23,25,35,0.45)] backdrop-blur-md md:flex ${className}`}
    >
      <VerdictBadge verdict={verdict} />
      {text}
    </div>
  );
}

const TICKER = [
  ["DROP", "Paid ads before product fit"],
  ["DO", "Ten user interviews this week"],
  ["DEFER", "Rebuild the backend"],
  ["DROP", "A second landing page"],
  ["DO", "Fix the signup error"],
  ["DEFER", "Public changelog"],
] as const;

export function Ticker() {
  const items = [...TICKER, ...TICKER];
  return (
    <div aria-hidden className="relative overflow-hidden border-y border-charcoal/[0.07] bg-surface py-4 [mask-image:linear-gradient(90deg,transparent,black_10%,black_90%,transparent)]">
      <div className="flex w-max animate-marquee gap-10">
        {items.map(([verdict, text], i) => (
          <span key={i} className="flex items-center gap-3 whitespace-nowrap text-lg font-medium tracking-tight text-slate">
            <VerdictGlyph verdict={verdict} className="size-5" />
            {text}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Reports when its middle crosses the middle of the viewport. */
function Chapter({ id, index, onActive, children }: { id: string; index: number; onActive: (i: number) => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const active = useInView(ref, { margin: "-48% 0px -48% 0px" });
  useEffect(() => {
    if (active) onActive(index);
  }, [active, index, onActive]);
  return (
    <div ref={ref} id={id} className="flex min-h-[78svh] scroll-mt-24 flex-col justify-center py-16 lg:min-h-[92svh]">
      {children}
    </div>
  );
}

/**
 * The scroll story around the sample week. `live` swaps the prototype's wording for the
 * home page's: the same scripted example, introduced as an example of the live review.
 */
export function Story({ live }: { live?: { model: string | null } } = {}) {
  const ref = useRef<HTMLElement>(null);
  const [chapter, setChapter] = useState(-1);
  const [choice, setChoice] = useState<Verdict | null>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start end", "end start"] });
  const drift = useTransform(scrollYProgress, [0, 1], [10, -14]);

  const phase: BoxPhase =
    chapter < 0 ? "idle" : chapter === 0 ? "over" : chapter === 1 ? "trade" : choice ? (choice.toLowerCase() as BoxPhase) : "over";

  return (
    <section ref={ref} className="relative bg-shell px-5">
      <div className="mx-auto max-w-[1320px] pt-24 sm:pt-32">
        <Reveal className="max-w-3xl">
          <Eyebrow>How it decides</Eyebrow>
          <h2 className="mt-4 text-[clamp(2.5rem,6.5vw,5.5rem)] font-bold leading-[0.95] tracking-[-0.012em]">
            One week. <span className="font-display font-bold tracking-[-0.02em] text-quiet">Three questions.</span>
          </h2>
        </Reveal>

        <div className="grid grid-cols-1 gap-x-16 lg:grid-cols-2">
          <div className="sticky top-[68px] z-10 -mx-5 h-[44svh] bg-gradient-to-b from-shell from-85% to-transparent px-5 lg:order-2 lg:top-[8vh] lg:mx-0 lg:h-[84vh] lg:bg-none lg:px-0">
            <WeekBox phase={phase} drift={drift} className="h-full w-full" sceneClassName="scale-[0.5] sm:scale-[0.7] lg:scale-[0.95]" />
          </div>

          <div className="lg:order-1">
            <Chapter id="problem" index={0} onActive={setChapter}>
              <Eyebrow>01 · The problem</Eyebrow>
              <h3 className="mt-4 text-4xl font-bold leading-[1.02] tracking-[-0.022em] sm:text-5xl">
                Every week has a ceiling. <span className="text-quiet">Ideas don’t.</span>
              </h3>
              <p className="mt-6 max-w-md text-lg leading-relaxed text-slate">
                LaunchPad AI, a sample pre-seed startup, has {HOURS.capacity} hours this week and {HOURS.committed} are promised to beta work.
                A {HOURS.proposal}-hour backend migration looks urgent. Added on top, the week plans {HOURS.plannedWithProposal} hours:{" "}
                <strong className="font-semibold text-cut">{HOURS.shortfall} over</strong>.
              </p>
              <p className="mt-4 flex items-center gap-2 text-sm text-quiet">
                <Icon name="lock" className="size-4" />
                Hours come from the deterministic capacity check, never from a model.
              </p>
            </Chapter>

            <Chapter id="reasoning" index={1} onActive={setChapter}>
              <Eyebrow>02 · The reasoning</Eyebrow>
              <h3 className="mt-4 text-4xl font-bold leading-[1.02] tracking-[-0.022em] sm:text-5xl">
                Four AI agents argue it out. <span className="text-quiet">Out loud.</span>
              </h3>
              <p className="mt-6 max-w-md text-lg leading-relaxed text-slate">
                Making room would stop {HOURS.displacement} hours of beta work.{" "}
                {live
                  ? `${live.model ?? "The AI"} plays four AI agents who ask whether that trade is worth it. The words below are an example.`
                  : "In the real product, four AI agents argue whether that trade is worth it. Here, their words are scripted."}
              </p>
              <ul className="mt-8 grid max-w-lg grid-cols-1 gap-2.5">
                {AGENT_ROLES.map((role, i) => {
                  const agent = INITIAL_RECOMMENDATION.agents.find((a) => a.role === role);
                  return (
                    <motion.li
                      key={role}
                      initial={{ opacity: 0, x: -16 }}
                      whileInView={{ opacity: 1, x: 0 }}
                      viewport={{ once: true, margin: "-20% 0px" }}
                      transition={{ duration: 0.7, ease: EASE, delay: i * 0.1 }}
                      className="flex items-center gap-4 rounded-2xl border border-charcoal/[0.06] bg-surface px-4 py-3"
                    >
                      <AgentIcon role={role.toLowerCase() as ReviewerRole} className="size-10" />
                      <span className="min-w-0">
                        <span className="block text-sm">
                          <span className="kicker">
                            {REVIEWERS[role.toLowerCase() as ReviewerRole].name} · {role}
                          </span>{" "}
                          <span className="text-quiet">{AGENT_FOCUS[role]}</span>
                        </span>
                        <span className="block truncate text-sm text-slate">{agent?.stance}</span>
                      </span>
                    </motion.li>
                  );
                })}
              </ul>
              <DemoLabel className="mt-5 self-start">{live ? "Example reasoning" : "Sample reasoning · scripted"}</DemoLabel>
            </Chapter>

            <Chapter id="your-call" index={2} onActive={setChapter}>
              <Eyebrow>03 · Your call</Eyebrow>
              <h3 className="mt-4 text-4xl font-bold leading-[1.02] tracking-[-0.022em] sm:text-5xl">
                You decide. <span className="font-display font-bold tracking-[-0.02em] text-electric-ink">Always.</span>
              </h3>
              <p className="mt-6 max-w-md text-lg leading-relaxed text-slate">
                {live ? "In this example the suggestion is to wait (DEFER)" : "The sample recommendation is DEFER"}, but it is only a proposal. Nothing is final until you choose. Try each one and watch the week.
              </p>
              <div role="group" aria-label="Make the call" className="mt-8 grid max-w-lg grid-cols-1 gap-2.5 sm:grid-cols-3">
                {VERDICTS.map((verdict) => {
                  const on = choice === verdict;
                  return (
                    <button
                      key={verdict}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setChoice(verdict)}
                      className={`flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left transition-[border-color,background-color,transform,box-shadow] duration-300 sm:flex-col sm:items-start ${
                        on
                          ? "border-charcoal bg-surface shadow-[0_18px_40px_-22px_rgba(23,25,35,0.6)]"
                          : "border-charcoal/10 bg-surface/60 hover:border-charcoal/30"
                      }`}
                    >
                      <VerdictGlyph verdict={verdict} className="size-8" />
                      <span>
                        <span className="block font-bold tracking-wide">{verdict}</span>
                        <span className="block text-xs text-quiet">{VERDICT_MEANING[verdict]}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <p aria-live="polite" className="mt-5 min-h-12 max-w-md text-sm text-slate">
                {choice ? PHASE_TEXT[phase] : "Pick one to see what it does to this week."}
              </p>
            </Chapter>
          </div>
        </div>
      </div>
    </section>
  );
}

function RealVersusSample() {
  const real = [
    ["Founder intake and confirmation", "Your company, goal, capacity and constraints, confirmed by you."],
    ["Deterministic capacity check", "Hours, totals and overcommitment from tested code, not a model."],
    ["Browser-tested end to end", "The live intake and capacity flows run under Playwright in CI."],
  ] as const;
  const sample = [
    ["Reviewer reasoning", "Strategist, Analyst, Skeptic and Verifier output is pre-written."],
    ["DO / DEFER / DROP recommendations", "Scripted for one sample initiative. No model is called."],
    ["Re-evaluation after a challenge", "One scripted case changes the call; anything else does not."],
  ] as const;
  return (
    <section className="px-5 py-24 sm:py-32">
      <div className="mx-auto grid max-w-[1320px] grid-cols-1 gap-5 lg:grid-cols-2">
        <Reveal className="rounded-[32px] bg-raised p-8 text-white sm:p-12">
          <Eyebrow className="text-white/60">Working today</Eyebrow>
          <ul className="mt-8 space-y-6">
            {real.map(([title, body]) => (
              <li key={title} className="flex gap-4">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-electric">
                  <Icon name="check" className="size-4" />
                </span>
                <span>
                  <span className="block text-lg font-semibold">{title}</span>
                  <span className="text-white/70">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal className="rounded-[32px] bg-surface p-8 ring-1 ring-sun/30 sm:p-12" delay={0.1}>
          <Eyebrow className="!text-sun">Scripted in this prototype</Eyebrow>
          <ul className="mt-8 space-y-6">
            {sample.map(([title, body]) => (
              <li key={title} className="flex gap-4">
                <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-sun/15 text-sun">
                  <Icon name="flask" className="size-4" />
                </span>
                <span>
                  <span className="block text-lg font-semibold">{title}</span>
                  <span className="text-charcoal/75">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

function Closing() {
  return (
    <section className="relative overflow-hidden px-5 pb-28">
      <Reveal className="relative mx-auto max-w-[1320px] overflow-hidden rounded-[40px] bg-electric px-6 py-20 text-center text-black sm:px-12 sm:py-28">
        <div aria-hidden className="absolute -right-24 -top-24 size-96 rounded-full bg-lavender/60 blur-3xl" />
        <div aria-hidden className="absolute -bottom-32 -left-16 size-96 rounded-full bg-sun/40 blur-3xl" />
        <h2 className="relative mx-auto max-w-4xl text-[clamp(2.5rem,7vw,6rem)] font-bold leading-[0.95] tracking-[-0.012em]">
          Most roadmaps only grow. <span className="font-display font-bold tracking-[-0.02em]">Yours gets shorter.</span>
        </h2>
        <p className="relative mx-auto mt-6 max-w-lg text-lg text-charcoal/75">
          Walk through a full review with the sample startup: dashboard, initiative, recommendation, challenge and decision.
        </p>
        <div className="relative mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/demo/dashboard"
            className="group inline-flex items-center gap-2 rounded-full bg-surface px-7 py-4 text-[12px] caps text-charcoal shadow-[0_18px_40px_-16px_rgba(23,25,35,0.6)] transition-transform duration-300"
          >
            Open the prototype
            <Icon name="arrow" className="size-4 transition-transform duration-300 group-hover:translate-x-1" />
          </Link>
          <Link
            href="/intake"
            className="rounded-full bg-[#ff6a55] px-7 py-4 text-[12px] caps text-black shadow-[0_16px_34px_-18px_rgba(255,106,85,0.75)] ring-2 ring-black/10 transition-[background-color,transform] hover:-translate-y-0.5 hover:bg-[#ff806f]"
          >
            Try it with your company
          </Link>
        </div>
      </Reveal>
    </section>
  );
}

export function Landing() {
  return (
    <>
      <Hero />
      <Ticker />
      <Story />
      <RealVersusSample />
      <Closing />
      <footer className="border-t border-charcoal/[0.07] px-5 py-10">
        <div className="mx-auto flex max-w-[1320px] flex-col items-center justify-between gap-5 text-sm text-quiet sm:flex-row">
          <div className="flex items-center gap-2.5">
            <Mark className="size-6 text-charcoal" />
            <span>Scripted demo with a sample startup. The real product runs 4 live AI agents on your own week.</span>
          </div>
          <Link href="/" className="transition-colors hover:text-charcoal">
            Product overview
          </Link>
        </div>
      </footer>
    </>
  );
}
