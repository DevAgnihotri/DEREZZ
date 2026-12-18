import { AnimatePresence, motion } from "motion/react";
import Link from "@/components/router-link";
import { useState, type ReactNode } from "react";

import { FLAT_TONE, WeekCube, type CubeBlock, type CubePlace } from "@/components/cube/week-cube";
import { AgentCard, AgentIcon, AGENT_ORDER } from "@/components/agents/agents";
import { MaskLine } from "@/components/demo/landing";
import { btnHero, btnPrimary, btnSecondary, EASE, Eyebrow, Icon, Reveal, type IconName, VerdictGlyph } from "@/components/demo/ui";
import {
  comingNext,
  guarantees,
  homeBox,
  howItWorks,
  mondayExample,
  PILE_LABEL,
  pipeline,
  workingToday,
  type MondayPile,
} from "@/content/home";
import { DotField } from "@/components/visual/dot-field";
import { Depth, Tilt } from "@/components/visual/tilt";

import { SectionLink, SiteShell } from "./shell";

/**
 * The home page and the How it works page. The only live value is the model's name,
 * passed in from the API's /ai/status. The box in the hero is hand-written content the
 * visitor plays with; the page never says a model sorted it. Copy is kept short on
 * purpose: a line, not a paragraph.
 */

const PLACE: Record<MondayPile, CubePlace> = { "this-week": "in", later: "aside", drop: "gone" };
const ALL = mondayExample.tasks.map((t) => t.id);
const PILE_TONE: Record<MondayPile, string> = { "this-week": "bg-go text-black", later: "bg-sun text-black", drop: "bg-cut text-black" };
const VERB_TONE = { DO: "bg-go text-black", DEFER: "bg-sun text-black", DROP: "bg-cut text-black" } as const;

function MondayCube() {
  const [ids, setIds] = useState<string[]>([]);
  const [sorted, setSorted] = useState(false);
  const box = homeBox(ids, sorted);
  const blocks: CubeBlock[] = mondayExample.tasks
    .filter((t) => ids.includes(t.id))
    .map((t) => ({ id: t.id, label: t.label, hours: t.hours, tone: t.tone, place: sorted ? PLACE[t.pile] : "in" }));

  const toggle = (id: string) => {
    setSorted(false);
    setIds((now) => (now.includes(id) ? now.filter((i) => i !== id) : [...now, id]));
  };
  const sort = () => {
    if (ids.length === 0) setIds(ALL);
    setSorted(true);
  };

  return (
    <div>
      <div className="relative mx-auto h-[400px] w-full max-w-[560px] sm:h-[480px] lg:h-[540px]">
        <WeekCube
          playful
          capacity={mondayExample.capacityHours}
          blocks={blocks}
          status={box.status}
          className="h-full w-full"
          sceneClassName="translate-y-4 scale-[0.52] sm:translate-y-0 sm:scale-[0.78] lg:scale-90"
        />
      </div>

      <div className="flex flex-col items-center gap-4 text-center">
        <ul className="flex max-w-xl flex-wrap justify-center gap-2" aria-label="Tasks for this week">
          {mondayExample.tasks.map((t) => {
            const on = ids.includes(t.id);
            return (
              <li key={t.id}>
                <motion.button
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggle(t.id)}
                  whileHover={{ scale: 1.05, rotate: on ? 0 : -1.5 }}
                  whileTap={{ scale: 0.9 }}
                  className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-sm font-medium transition-colors ${
                    on ? "border-charcoal bg-raised text-white" : "border-charcoal/10 bg-surface text-charcoal hover:border-charcoal/40"
                  }`}
                >
                  <span className={`size-2.5 rounded-full ${FLAT_TONE[t.tone]}`} aria-hidden />
                  {t.label}
                  <span className={`font-mono text-xs ${on ? "text-white/60" : "text-quiet"}`}>{t.hours}h</span>
                </motion.button>
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap justify-center gap-2">
          {ids.length < ALL.length ? (
            <button type="button" onClick={() => (setSorted(false), setIds(ALL))} className={btnSecondary}>
              <Icon name="plus" className="size-4" />
              Pour in everything
            </button>
          ) : null}
          {!sorted ? (
            <button type="button" onClick={sort} className={btnPrimary}>
              <Icon name="spark" className="size-4" />
              Sort my week
            </button>
          ) : null}
          {ids.length > 0 ? (
            <button type="button" onClick={() => (setSorted(false), setIds([]))} className={btnSecondary}>
              <Icon name="reset" className="size-4" />
              Empty
            </button>
          ) : null}
        </div>
        <p aria-live="polite" className="text-sm font-medium text-slate">
          {box.text}
        </p>
      </div>

      <AnimatePresence initial={false}>
        {sorted ? (
          <motion.ul
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            transition={{ duration: 0.5, ease: EASE }}
            className="mx-auto mt-5 grid max-w-md gap-1.5"
          >
            {mondayExample.tasks
              .filter((t) => ids.includes(t.id))
              .map((t) => (
                <li key={t.id} className="flex items-center gap-3 rounded-2xl bg-surface/90 px-3.5 py-2.5 text-left ring-1 ring-charcoal/[0.06] backdrop-blur">
                  <span className={`size-2.5 shrink-0 rounded-full ${FLAT_TONE[t.tone]}`} aria-hidden />
                  <span className="min-w-0 flex-1 text-sm font-medium text-charcoal">{t.label}</span>
                  <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${PILE_TONE[t.pile]}`}>
                    {PILE_LABEL[t.pile]}
                  </span>
                </li>
              ))}
          </motion.ul>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function Hero({ model }: { model: string | null }) {
  return (
    <section className="relative px-6 sm:px-10">
      {/* The dot form itself is the site-wide scene (components/scene), drawn behind this. */}
      <div className="relative mx-auto flex min-h-[calc(100svh-5rem)] max-w-[1320px] flex-col justify-end pb-14 pt-[46svh] sm:pt-[52svh] md:justify-center md:pt-16 lg:pb-24">
        <div className="lg:max-w-[46%]">
          <motion.p
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.7, ease: EASE, delay: 0.05 }}
            className="flex items-center gap-2 text-sm font-medium text-white/60"
          >
            <span className="font-semibold text-white">DEREZZ</span>
            <span aria-hidden>×</span>
            <span>4 AI agents</span>
          </motion.p>
          <h1 className="mt-5 text-[clamp(2.6rem,5.4vw,5rem)] font-semibold leading-[1.02] tracking-[-0.035em]">
            <MaskLine delay={0.15}>Every great company</MaskLine>{" "}
            <MaskLine delay={0.27}>
              said <span className="text-[#ff6a55]">no</span> to
            </MaskLine>{" "}
            <MaskLine delay={0.39}>
              <span className="text-white/40">almost everything.</span>
            </MaskLine>
          </h1>

          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE, delay: 0.6 }}>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-white/60">
              Build yours, one focused week at a time. Your 4 AI agents help you cut the rest.
            </p>
            <p className="mt-6 flex flex-wrap items-center gap-2 text-sm text-white/60">
              <span className="sr-only">Every new idea gets one answer: </span>
              {(["DO", "DEFER", "DROP"] as const).map((v) => (
                <span key={v} className={`rounded-full px-3 py-0.5 text-xs font-bold tracking-wide ${VERB_TONE[v]}`}>
                  {v}
                </span>
              ))}
              <span className="ml-1">You decide.</span>
            </p>
            <div className="mt-9 flex flex-col items-start gap-3 sm:flex-row sm:items-center">
              <Link href="/intake" className={btnHero}>
                Get started
                <Icon name="arrow" className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" />
              </Link>
              <SectionLink id="team" className={ghost}>
                Meet your AI agents
              </SectionLink>
            </div>
            <p className="mt-8 flex items-center gap-2 text-xs font-medium text-white/40">
              <span className={`size-1.5 rounded-full ${model ? "animate-pulse bg-white" : "bg-white/30"}`} aria-hidden />
              {model ? <span>Live AI · {model}</span> : <span>The AI review is switched off on this server right now.</span>}
            </p>
          </motion.div>
        </div>
      </div>
      <p className="pointer-events-none absolute bottom-6 right-6 hidden text-xs text-white/30 lg:block sm:right-10">
        Move the cursor across the form. Click empty space to scatter it.
      </p>
    </section>
  );
}

function TryIt() {
  return (
    <section className="px-5 py-24 sm:py-32">
      <div className="mx-auto grid max-w-[1320px] items-center gap-10 lg:grid-cols-12">
        <Reveal className="lg:col-span-5">
          <Eyebrow>Try it</Eyebrow>
          <h2 className="mt-4 text-[clamp(2.4rem,5vw,4.4rem)] font-bold leading-[0.95] tracking-[-0.012em]">
            Too much for <span className="text-quiet">one week?</span>
          </h2>
          <p className="mt-4 text-lg text-slate">Tap tasks in. Sort. Drag the box.</p>
        </Reveal>
        <div className="lg:col-span-7">
          <MondayCube />
        </div>
      </div>
    </section>
  );
}

function Team() {
  return (
    <section id="team" className="scroll-mt-24 px-5 py-24 sm:py-32">
      <div className="mx-auto max-w-[1320px]">
        <Reveal className="text-center">
          <Eyebrow>DEREZZ</Eyebrow>
          <h2 className="mt-4 text-[clamp(2.2rem,4.8vw,4.2rem)] font-bold leading-[0.95] tracking-[-0.012em]">Your 4 AI agents.</h2>
          <p className="mt-4 text-lg text-slate">Four views. One answer. Your call.</p>
        </Reveal>
        <ul className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {AGENT_ORDER.map((role, i) => (
            <Reveal as="li" key={role} delay={i * 0.08} className="h-full">
              <Tilt className="h-full">
                <AgentCard role={role} />
              </Tilt>
            </Reveal>
          ))}
        </ul>
      </div>
    </section>
  );
}

// Dark cards; the verdict's colour is only on its word and its light, like the theme.
const ANSWERS = [
  { v: "DO", line: "Worth it. Now.", tone: "text-go", glow: "bg-[radial-gradient(circle_at_20%_0%,rgba(74,222,128,0.16),transparent_60%)]" },
  { v: "DEFER", line: "Good idea. Later.", tone: "text-sun", glow: "bg-[radial-gradient(circle_at_20%_0%,rgba(250,204,21,0.14),transparent_60%)]" },
  { v: "DROP", line: "Not worth your week.", tone: "text-cut", glow: "bg-[radial-gradient(circle_at_20%_0%,rgba(248,113,113,0.16),transparent_60%)]" },
] as const;

function Answers() {
  return (
    <section className="px-5 pb-24 sm:pb-32">
      <ul className="mx-auto grid max-w-[1320px] gap-4 md:grid-cols-3">
        {ANSWERS.map((a, i) => (
          <Reveal as="li" key={a.v} delay={i * 0.08} className="h-full">
            <Tilt className="h-full" rounded="rounded-[32px]" max={11}>
              <div
                className={`relative flex h-full flex-col justify-between gap-16 overflow-hidden rounded-[32px] bg-surface p-8 ring-1 ring-white/10 [transform-style:preserve-3d] sm:p-10 ${a.glow}`}
              >
                <Depth z={50}>
                  <VerdictGlyph verdict={a.v} className="size-10" />
                </Depth>
                <Depth z={30}>
                  <p className={`font-display text-5xl font-semibold tracking-[-0.035em] sm:text-6xl ${a.tone}`}>{a.v}</p>
                  <p className="mt-2 text-lg text-white/60">{a.line}</p>
                </Depth>
              </div>
            </Tilt>
          </Reveal>
        ))}
      </ul>
    </section>
  );
}

// One small icon per step; colours echo the pages they lead to (green week, yellow defer).
const STEP_LOOK: Record<(typeof howItWorks)[number]["step"], { icon: IconName; tone: string }> = {
  "01": { icon: "pen", tone: "bg-electric-soft text-electric-ink" },
  "02": { icon: "calendar", tone: "bg-go-soft text-go" },
  "03": { icon: "users", tone: "bg-lavender-soft text-charcoal" },
  "04": { icon: "question", tone: "bg-sun-soft text-charcoal" },
  "05": { icon: "check", tone: "bg-raised text-electric" },
};

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-24 px-5 py-20 sm:py-28">
      <div className="mx-auto max-w-[1320px]">
        <Reveal className="max-w-3xl">
          <Eyebrow>How it works</Eyebrow>
          <h1 className="mt-4 text-[clamp(2.6rem,6vw,5rem)] font-bold leading-[0.95] tracking-[-0.012em]">
            Five steps. <span className="text-quiet">You decide.</span>
          </h1>
        </Reveal>
        <ol className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {howItWorks.map((item, i) => (
            <Reveal as="li" key={item.step} delay={i * 0.08} className="h-full">
              <Tilt className="h-full">
                <div className="flex h-full flex-col rounded-[28px] bg-surface p-7 shadow-[0_24px_50px_-30px_rgba(23,25,35,0.35)] ring-1 ring-charcoal/[0.06] [transform-style:preserve-3d]">
                  <Depth z={40} className="flex items-center justify-between">
                    <span className={`grid size-12 place-items-center rounded-2xl shadow-[0_10px_20px_-10px_rgba(23,25,35,0.4)] ${STEP_LOOK[item.step].tone}`}>
                      <Icon name={STEP_LOOK[item.step].icon} className="size-5" />
                    </span>
                    <span className="font-mono text-sm text-quiet">{item.step}</span>
                  </Depth>
                  <Depth z={20}>
                    <h2 className="mt-8 text-2xl font-bold tracking-tight">{item.title}</h2>
                    <p className="mt-2 text-slate">{item.body}</p>
                  </Depth>
                </div>
              </Tilt>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

const NODE_ICON: Partial<Record<(typeof pipeline)[number]["who"], IconName>> = {
  thread: "pen",
  team: "users",
  code: "lock",
  you: "check",
};

/** The Sort, under the hood: the order the API runs it, as one line of linked nodes. */
function UnderTheHood() {
  return (
    <section id="under-the-hood" className="scroll-mt-24 px-5 pb-20 sm:pb-28">
      <Reveal className="relative mx-auto max-w-[1320px] overflow-hidden rounded-[40px] bg-[#07090b] px-6 py-12 text-white sm:px-12 sm:py-16">
        <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
        <div aria-hidden className="absolute -left-32 -top-32 size-96 rounded-full bg-electric/10 blur-[110px]" />
        <div className="relative max-w-2xl">
          <Eyebrow className="text-electric">Under the hood</Eyebrow>
          <h2 className="mt-4 text-[clamp(2rem,4.2vw,3.4rem)] font-bold leading-[1] tracking-[-0.015em]">
            One press of Sort. <span className="text-white/45">Eight steps, in order.</span>
          </h2>
          <p className="mt-4 text-lg text-white/60">Each agent reads what the one before it wrote, so the argument builds instead of repeating.</p>
        </div>

        <ol className="relative mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {pipeline.map((node, i) => {
            const agent = node.who === "analyst" || node.who === "strategist" || node.who === "skeptic" || node.who === "verifier";
            const icon = NODE_ICON[node.who];
            return (
              <motion.li
                key={node.who}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, margin: "-60px" }}
                transition={{ duration: 0.5, ease: EASE, delay: i * 0.06 }}
                className={`relative flex flex-col rounded-[24px] p-5 ring-1 ${
                  node.who === "you" ? "bg-electric text-black ring-electric" : "bg-white/[0.05] ring-white/10"
                }`}
              >
                <div className="flex items-center justify-between">
                  {agent ? (
                    <AgentIcon role={node.who} className="size-10 rounded-xl" />
                  ) : (
                    <span
                      className={`grid size-10 place-items-center rounded-xl ${node.who === "you" ? "bg-black text-white" : "bg-white/10 text-electric"}`}
                    >
                      {icon ? <Icon name={icon} className="size-5" /> : null}
                    </span>
                  )}
                  <span className={`font-mono text-xs ${node.who === "you" ? "text-black/50" : "text-white/50"}`}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                </div>
                <h3 className="mt-6 text-xl font-bold tracking-[-0.015em]">{node.name}</h3>
                <p className={`mt-1.5 text-[15px] leading-relaxed ${node.who === "you" ? "text-black/70" : "text-white/60"}`}>{node.does}</p>
              </motion.li>
            );
          })}
        </ol>

        <ul className="relative mt-10 grid gap-4 border-t border-white/10 pt-8 md:grid-cols-3">
          {guarantees.map((g) => (
            <li key={g} className="flex gap-3 text-sm leading-relaxed text-white/70">
              <Icon name="check" className="mt-0.5 size-4 shrink-0 text-electric" />
              {g}
            </li>
          ))}
        </ul>
      </Reveal>
    </section>
  );
}

function Today() {
  return (
    <section id="today" className="scroll-mt-24 px-5 pb-20 sm:pb-28">
      <div className="mx-auto grid max-w-[1320px] grid-cols-1 gap-4 lg:grid-cols-3">
        <Reveal className="rounded-[32px] bg-raised p-8 text-white sm:p-10 lg:col-span-2">
          <Eyebrow className="text-white/50">Works today</Eyebrow>
          <ul className="mt-6 flex flex-wrap gap-2">
            {workingToday.map((title) => (
              <li key={title} className="flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 font-medium">
                <Icon name="check" className="size-4 text-electric" />
                {title}
              </li>
            ))}
          </ul>
        </Reveal>
        <Reveal className="rounded-[32px] bg-surface p-8 ring-1 ring-sun/30 sm:p-10" delay={0.1}>
          <Eyebrow className="!text-sun">Coming next</Eyebrow>
          <ul className="mt-6 flex flex-wrap gap-2">
            {comingNext.map((title) => (
              <li key={title} className="rounded-full bg-sun/10 px-4 py-2 font-medium text-sun">
                {title}
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}

const PRODUCT_LINKS: readonly {
  href: string;
  icon: IconName;
  title: string;
  body: string;
  tag: string;
  tone: string;
}[] = [
  {
    href: "/intake",
    icon: "target",
    title: "Set up your company",
    body: "Tell the agents your goal, starting point and real weekly hours.",
    tag: "Start here",
    tone: "bg-electric text-black",
  },
  {
    href: "/intake",
    icon: "calendar",
    title: "Plan your week",
    body: "Confirm a setup, then sort every task into This week, Later or Drop.",
    tag: "After setup",
    tone: "bg-go text-black",
  },
  {
    href: "/intake",
    icon: "spark",
    title: "Review a new idea",
    body: "Use a confirmed setup to get a DO, DEFER or DROP second opinion.",
    tag: "After setup",
    tone: "bg-sun text-black",
  },
  {
    href: "/intake",
    icon: "clock",
    title: "Check capacity",
    body: "Run the no-AI hours check from your confirmed company page.",
    tag: "No AI",
    tone: "bg-surface text-charcoal",
  },
  {
    href: "/how-it-works",
    icon: "layers",
    title: "See how it works",
    body: "Follow the rules, agent hand-offs and founder checkpoints.",
    tag: "Learn",
    tone: "bg-surface text-charcoal",
  },
  {
    href: "/demo",
    icon: "users",
    title: "Take the scripted tour",
    body: "Explore the full scripted journey without saving or calling an AI model.",
    tag: "Demo",
    tone: "bg-cut text-black",
  },
];

const DEMO_LINKS = [
  ["Demo home", "/demo"],
  ["Dashboard", "/demo/dashboard"],
  ["Evaluate an idea", "/demo/evaluate"],
  ["Review", "/demo/review"],
  ["Decision outcome", "/demo/outcome"],
] as const;

function ExploreProduct() {
  return (
    <section aria-labelledby="explore-title" className="relative overflow-hidden px-5 pb-28 sm:pb-32">
      <div className="relative mx-auto max-w-[1320px] overflow-hidden rounded-[40px] border border-white/10 bg-[#07090b] px-5 py-12 text-white sm:px-10 sm:py-16 lg:px-14">
        <div
          aria-hidden
          className="absolute inset-0 bg-[radial-gradient(circle_at_85%_5%,rgba(255,255,255,0.10),transparent_34%),radial-gradient(circle_at_5%_90%,rgba(255,255,255,0.06),transparent_32%)]"
        />
        <DotField shape="blob" cell={7} size={0.72} className="absolute inset-y-0 right-0 w-[48%] opacity-25" speed={0.45} />

        <Reveal className="relative max-w-3xl">
          <Eyebrow className="!text-white/50">Explore the product</Eyebrow>
          <h2 id="explore-title" className="mt-4 text-[clamp(2.2rem,5vw,4.3rem)] font-bold leading-[0.96] tracking-[-0.02em]">
            Every useful way <span className="text-white/40">into the product.</span>
          </h2>
          <p className="mt-4 max-w-2xl text-lg leading-relaxed text-white/60">
            Start with your company setup. Your private confirmed page then opens the Monday Sort, idea review and capacity check with the right context already attached.
          </p>
        </Reveal>

        <ul className="relative mt-10 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {PRODUCT_LINKS.map((item, index) => (
            <Reveal as="li" key={item.title} delay={index * 0.05} className="h-full">
              <Tilt className="h-full">
                <Link
                  href={item.href}
                  className="group flex h-full min-h-52 flex-col rounded-[26px] border border-white/10 bg-white/[0.055] p-5 backdrop-blur transition-[background-color,border-color] hover:border-white/25 hover:bg-white/[0.09] sm:p-6"
                >
                  <span className="flex items-center justify-between gap-3">
                    <span className="grid size-11 place-items-center rounded-2xl bg-white/10 text-white ring-1 ring-white/10">
                      <Icon name={item.icon} className="size-5" />
                    </span>
                    <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.08em] ${item.tone}`}>
                      {item.tag}
                    </span>
                  </span>
                  <span className="mt-7 block text-2xl font-bold tracking-[-0.02em]">{item.title}</span>
                  <span className="mt-2 block flex-1 text-sm leading-relaxed text-white/55">{item.body}</span>
                  <span className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-white/85">
                    {item.href === "/intake" && item.tag !== "Start here" ? "Set up to unlock" : "Open page"}
                    <Icon name="arrow" className="size-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </Link>
              </Tilt>
            </Reveal>
          ))}
        </ul>

        <nav aria-label="Demo tour pages" className="relative mt-8 border-t border-white/10 pt-7">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-white/35">Jump through the demo tour</p>
          <ul className="mt-3 flex flex-wrap gap-2">
            {DEMO_LINKS.map(([label, href]) => (
              <li key={href}>
                <Link
                  href={href}
                  className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-4 py-2.5 text-sm text-white/70 ring-1 ring-white/10 transition-colors hover:bg-white/[0.11] hover:text-white"
                >
                  {label}
                  <Icon name="arrow" className="size-3.5" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </section>
  );
}

function Closing({ secondary }: { secondary: ReactNode }) {
  return (
    <section className="relative overflow-hidden px-5 pb-28">
      <Reveal className="relative mx-auto max-w-[1320px] overflow-hidden rounded-[40px] bg-raised px-6 py-24 text-center text-white sm:px-12 sm:py-32">
        <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
        <DotField shape="torus" cell={6} size={0.95} className="absolute inset-0 opacity-40" speed={0.6} />
        <h2 className="relative mx-auto max-w-4xl text-[clamp(2.2rem,5vw,4.4rem)] font-bold leading-[0.95] tracking-[-0.012em]">
          Say no. <span className="text-electric">Build what matters.</span>
        </h2>
        <div className="relative mt-12 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link
            href="/intake"
            className="group inline-flex items-center gap-3 rounded-full bg-electric px-9 py-5 text-[15px] caps text-black ring-4 ring-electric/20 transition-transform duration-300 hover:scale-[1.03]"
          >
            Get started
            <Icon name="arrow" className="size-5 transition-transform duration-300 group-hover:translate-x-1" />
          </Link>
          {secondary}
        </div>
      </Reveal>
    </section>
  );
}

const ghost = "rounded-full px-5 py-3 text-[15px] text-white/80 ring-1 ring-white/20 transition-colors hover:bg-white/[0.06] hover:text-white";

function StudioShowcase() {
  return (
    <section className="relative overflow-hidden px-5 py-20 sm:py-28">
      <div className="mx-auto max-w-[1320px]">
        <Reveal className="text-center">
          <Eyebrow>AI Founder Studio</Eyebrow>
          <h2 className="mt-4 text-[clamp(2.2rem,4.8vw,4.2rem)] font-bold leading-[0.95] tracking-[-0.012em]">
            Cut scope. <span className="text-quiet">Ship specs.</span>
          </h2>
          <p className="mt-4 text-lg text-slate">
            Two 3D AI tools with live simple-English streaming, per-feature model selection, and instant mock import.
          </p>
        </Reveal>

        <div className="mt-14 grid gap-6 md:grid-cols-2">
          <Reveal delay={0.05}>
            <Tilt className="h-full" rounded="rounded-[32px]" max={8}>
              <div className="relative flex h-full flex-col overflow-hidden rounded-[32px] bg-surface ring-1 ring-white/10 [transform-style:preserve-3d]">
                <div className="relative h-64 w-full overflow-hidden border-b border-white/10 bg-raised">
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
                  <DotField shape="octa" cell={6} size={0.82} speed={0.55} glow={0} className="h-full w-full" />
                  <span className="absolute left-6 top-6 inline-flex items-center rounded-full bg-black/70 px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-white/80 ring-1 ring-white/15 backdrop-blur-md">
                    MoSCoW Matrix
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-8 sm:p-10">
                  <div>
                    <Depth z={30}>
                      <h3 className="font-display text-3xl font-semibold tracking-tight text-white">
                        The Scope Cutter
                      </h3>
                    </Depth>
                    <Depth z={20}>
                      <p className="mt-3 text-sm leading-relaxed text-white/70">
                        Turn a sprawling 20-feature idea into a clean MVP scope document in seconds.
                      </p>
                      <div className="mt-5 flex flex-wrap gap-1.5 text-[11px] text-white/75">
                        <span className="rounded-full bg-go/15 px-2.5 py-1 text-go">Essential</span>
                        <span className="rounded-full bg-white/10 px-2.5 py-1">Later</span>
                        <span className="rounded-full bg-cut/15 px-2.5 py-1 text-cut">Not required</span>
                        <span className="rounded-full bg-white/10 px-2.5 py-1">Dependencies</span>
                      </div>
                    </Depth>
                  </div>

                  <Depth z={20}>
                    <Link
                      href="/scope-cutter"
                      className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black transition hover:bg-neutral-200"
                    >
                      Open Scope Cutter
                      <Icon name="arrow" className="size-4" />
                    </Link>
                  </Depth>
                </div>
              </div>
            </Tilt>
          </Reveal>

          <Reveal delay={0.12}>
            <Tilt className="h-full" rounded="rounded-[32px]" max={8}>
              <div className="relative flex h-full flex-col overflow-hidden rounded-[32px] bg-surface ring-1 ring-white/10 [transform-style:preserve-3d]">
                <div className="relative h-64 w-full overflow-hidden border-b border-white/10 bg-raised">
                  <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
                  <DotField shape="blob" cell={6} size={0.82} speed={0.55} glow={0} className="h-full w-full" />
                  <span className="absolute left-6 top-6 inline-flex items-center rounded-full bg-black/70 px-3 py-1 text-[11px] font-medium uppercase tracking-wider text-white/80 ring-1 ring-white/15 backdrop-blur-md">
                    Plain English → Spec
                  </span>
                </div>

                <div className="flex flex-1 flex-col justify-between p-8 sm:p-10">
                  <div>
                    <Depth z={30}>
                      <h3 className="font-display text-3xl font-semibold tracking-tight text-white">
                        Instant PRD Generator
                      </h3>
                    </Depth>
                    <Depth z={20}>
                      <p className="mt-3 text-sm leading-relaxed text-white/70">
                        Describe your product in plain English and export a structured PRD ready for engineering.
                      </p>
                      <div className="mt-5 flex flex-wrap gap-1.5 text-[11px] text-white/75">
                        <span className="rounded-full bg-white/10 px-2.5 py-1">User Stories</span>
                        <span className="rounded-full bg-white/10 px-2.5 py-1">Acceptance Criteria</span>
                        <span className="rounded-full bg-white/10 px-2.5 py-1">Edge Cases</span>
                        <span className="rounded-full bg-white/10 px-2.5 py-1">MD / PDF</span>
                      </div>
                    </Depth>
                  </div>

                  <Depth z={20}>
                    <Link
                      href="/prd-generator"
                      className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black transition hover:bg-neutral-200"
                    >
                      Open PRD Generator
                      <Icon name="arrow" className="size-4" />
                    </Link>
                  </Depth>
                </div>
              </div>
            </Tilt>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

export function Home({ model }: { model: string | null }) {
  return (
    <SiteShell>
      <Hero model={model} />
      <StudioShowcase />
      <Team />
      <TryIt />
      <Answers />
      <Closing
        secondary={
          <Link href="/how-it-works" className={ghost}>
            How it works
          </Link>
        }
      />
      <ExploreProduct />
    </SiteShell>
  );
}

export function HowItWorksPage() {
  return (
    <SiteShell>
      <HowItWorks />
      <UnderTheHood />
      <Today />
      <Closing
        secondary={
          <SectionLink id="team" className={ghost}>
            Meet your AI agents
          </SectionLink>
        }
      />
    </SiteShell>
  );
}
