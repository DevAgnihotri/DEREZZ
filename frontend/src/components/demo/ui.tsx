import { motion, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef, type ReactNode } from "react";

import type { InitiativeValues, Verdict } from "@/lib/demo/scenario";

/** Shared easing: a long, soft settle that reads as "premium" rather than "bouncy". */
export const EASE = [0.16, 1, 0.3, 1] as const;

export const btnPrimary =
  "group relative inline-flex items-center justify-center gap-2 rounded-full bg-white px-5 py-2.5 text-sm text-black transition-[background-color,transform] duration-300 hover:bg-neutral-200 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50";

/** The main call to action: the one white pill on the page. */
export const btnHero =
  "group relative inline-flex items-center justify-center gap-2 rounded-full bg-white px-6 py-3 text-[15px] text-black transition-[background-color,transform] duration-300 hover:bg-neutral-200 active:scale-[0.98]";

export const btnSecondary =
  "group inline-flex items-center justify-center gap-2 rounded-full border border-white/15 px-5 py-2.5 text-sm text-charcoal transition-[border-color,background-color] duration-300 hover:border-white/35 hover:bg-white/[0.04] active:scale-[0.98]";

/** Shape and shadow only, so a card can take any fill without conflicting classes. */
export const card = "relative rounded-[20px]";
export const surface = `${card} border border-rule bg-surface`;

export const field =
  "block w-full rounded-xl border border-rule bg-white/[0.03] px-4 py-3 text-[15px] text-charcoal transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-quiet/70 hover:border-white/25 focus:border-white/60 focus:bg-white/[0.05] focus:shadow-[0_0_0_4px_rgba(255,255,255,0.08)] focus:outline-none aria-[invalid=true]:border-error aria-[invalid=true]:shadow-[0_0_0_4px_rgba(251,113,133,0.15)]";

export type IconName =
  | "arrow"
  | "back"
  | "check"
  | "x"
  | "pause"
  | "reset"
  | "flask"
  | "compass"
  | "chart"
  | "question"
  | "shield"
  | "plus"
  | "minus"
  | "info"
  | "lock"
  | "spark"
  | "users"
  | "bug"
  | "flag"
  | "code"
  | "brush"
  | "pen"
  | "trend"
  | "clock"
  | "calendar"
  | "target"
  | "layers"
  | "enter";

const PATHS: Record<IconName, ReactNode> = {
  arrow: <path d="M5 12h14m-6-6 6 6-6 6" />,
  back: <path d="M19 12H5m6 6-6-6 6-6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  pause: <path d="M9 6v12M15 6v12" />,
  reset: <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5" />,
  flask: <path d="M9 3h6M10 3v6L4.8 18.2A2 2 0 0 0 6.5 21h11a2 2 0 0 0 1.7-2.8L14 9V3M7.5 15h9" />,
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2 5-5 2 2-5z" />
    </>
  ),
  chart: <path d="M4 20h16M7 16v-5m5 5V8m5 8v-3" />,
  question: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01" />
    </>
  ),
  shield: <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6zm-3 9 2 2 4-4" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  spark: <path d="M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5m7 7L18 18M6 18l2.5-2.5m7-7L18 6" />,
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M18.5 14.5a6.5 6.5 0 0 1 3 5.5" />
    </>
  ),
  bug: (
    <>
      <rect x="7" y="8" width="10" height="12" rx="5" />
      <path d="M9 8a3 3 0 0 1 6 0M12 12v8M3 13h4m10 0h4M4 7l3 2m13-2-3 2M4 19l3-2m13 2-3-2" />
    </>
  ),
  flag: <path d="M5 21V4m0 0h11l-2 4 2 4H5" />,
  code: <path d="m8 7-5 5 5 5m8-10 5 5-5 5M14 4l-4 16" />,
  brush: <path d="M18.5 3.5a2.1 2.1 0 0 1 3 3L12 16l-3-3zM9 13l-3 .5C4 14 4 16 3 19c3 0 5.5-.5 6.5-2.5L10 16" />,
  pen: <path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16zM13.5 6.5l4 4" />,
  trend: <path d="M3 17 9 11l4 4 8-8M15 7h6v6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10h16M9 3v4m6-4v4" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  layers: <path d="m12 3 9 5-9 5-9-5zm-9 9 9 5 9-5M3 16l9 5 9-5" />,
  enter: <path d="M20 5v6a3 3 0 0 1-3 3H5m4-4-4 4 4 4" />,
};

export function Icon({ name, className = "size-4" }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {PATHS[name]}
    </svg>
  );
}

export const FIELD_LABELS: Record<keyof InitiativeValues, string> = {
  title: "Initiative name",
  description: "What does it involve?",
  whyNow: "Why now?",
  benefit: "What should it achieve?",
  effort: "Effort this week (hours)",
  evidence: "Supporting evidence",
};

/** States plainly that what follows is scripted sample output. */
export function DemoLabel({ children = "Demo · sample AI output", className = "" }: { children?: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border border-charcoal/10 bg-sun px-3 py-1 text-xs font-semibold text-black ${className}`}>
      <Icon name="flask" className="size-3.5" />
      {children}
    </span>
  );
}

export function Eyebrow({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <p className={`kicker text-electric-ink ${className}`}>{children}</p>;
}

/**
 * Each verdict has its own shape and symbol as well as a colour, so it never relies on
 * colour alone: DO is a circle with a tick, DEFER a rounded square with a pause, DROP a
 * diamond with a cross.
 */
export function VerdictGlyph({ verdict, className = "size-6" }: { verdict: Verdict; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden>
      {verdict === "DO" ? (
        <>
          <circle cx="12" cy="12" r="11" fill="var(--color-go)" />
          <path d="m7 12.5 3.2 3.2L17 8.8" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </>
      ) : verdict === "DEFER" ? (
        <>
          <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="var(--color-sun)" stroke="var(--color-charcoal)" strokeOpacity="0.18" />
          <path d="M9.5 7.5v9M14.5 7.5v9" stroke="var(--color-charcoal)" strokeWidth="2.4" strokeLinecap="round" />
        </>
      ) : (
        <>
          <rect x="4" y="4" width="16" height="16" rx="2.5" transform="rotate(45 12 12)" fill="var(--color-cut)" />
          <path d="m9 9 6 6m0-6-6 6" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

// Solid traffic-light colours: green go, yellow wait, red stop.
const BADGE_TONE: Record<Verdict, string> = {
  DO: "bg-go text-black shadow-[0_6px_16px_-8px_var(--color-go)]",
  DEFER: "bg-sun text-black shadow-[0_6px_16px_-8px_var(--color-sun)]",
  DROP: "bg-cut text-black shadow-[0_6px_16px_-8px_var(--color-cut)]",
};

export function VerdictBadge({ verdict, size = "sm" }: { verdict: Verdict; size?: "sm" | "lg" }) {
  const lg = size === "lg";
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full font-bold tracking-wide ${BADGE_TONE[verdict]} ${
        lg ? "py-1.5 pl-1.5 pr-4 text-base" : "py-1 pl-1 pr-2.5 text-xs"
      }`}
    >
      <VerdictGlyph verdict={verdict} className={lg ? "size-7" : "size-[18px]"} />
      {verdict}
    </span>
  );
}

/** Fades content up once, the first time it scrolls into view. */
export function Reveal({
  children,
  className = "",
  delay = 0,
  as = "div",
}: {
  children: ReactNode;
  className?: string;
  delay?: number;
  /** "li" when the reveal sits directly inside a list, so the list stays valid. */
  as?: "div" | "li";
}) {
  const Tag = as === "li" ? motion.li : motion.div;
  return (
    <Tag
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -8% 0px" }}
      transition={{ duration: 0.9, ease: EASE, delay }}
    >
      {children}
    </Tag>
  );
}

/**
 * Counts up to a fixed value when it first scrolls into view. The value itself is
 * rendered on the server and kept for assistive technology; only the visible digits move.
 */
export function CountUp({ value, suffix = "" }: { value: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  useEffect(() => {
    const el = ref.current;
    if (!el || !inView || reduce) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / 1000);
      el.textContent = `${Math.round(value * (1 - Math.pow(1 - p, 3)))}${suffix}`;
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      el.textContent = `${value}${suffix}`;
    };
  }, [inView, reduce, value, suffix]);
  return (
    <span className="tabular-nums">
      <span ref={ref} aria-hidden>
        {value}
        {suffix}
      </span>
      <span className="sr-only">
        {value}
        {suffix}
      </span>
    </span>
  );
}

export type Tone = "blue" | "lavender" | "sun" | "ink" | "free" | "over" | "paused";

export const TONE_CLASS: Record<Tone, string> = {
  blue: "bg-electric text-black",
  lavender: "bg-lavender text-black",
  sun: "bg-sun text-black",
  ink: "bg-raised text-white",
  free: "bg-[repeating-linear-gradient(135deg,transparent_0_6px,rgba(23,25,35,0.07)_6px_12px)] text-quiet ring-1 ring-inset ring-charcoal/10",
  over: "bg-[repeating-linear-gradient(135deg,var(--color-cut)_0_6px,#e8625e_6px_12px)] text-white",
  paused: "bg-shell text-quiet line-through decoration-charcoal/40 border border-dashed border-charcoal/30",
};

export type Segment = { id: string; label: string; hours: number; tone: Tone };

/**
 * A week as a horizontal bar. Hours are given, never summed here: `scale` is the
 * largest figure on the bar and `capacity` marks the line. Both come from the scenario
 * constants that mirror the capacity API.
 */
export function CapacityBar({
  segments,
  scale,
  capacity,
  label,
}: {
  segments: readonly Segment[];
  scale: number;
  capacity: number;
  label: string;
}) {
  return (
    <figure className="w-full">
      <div className="relative">
        <div role="img" aria-label={label} className="flex h-16 w-full gap-1 sm:h-20">
          {segments.map((segment, i) => (
            <motion.div
              key={segment.id}
              initial={{ scaleX: 0, opacity: 0 }}
              whileInView={{ scaleX: 1, opacity: 1 }}
              viewport={{ once: true }}
              transition={{ duration: 0.9, ease: EASE, delay: 0.1 + i * 0.08 }}
              style={{ width: `${(segment.hours / scale) * 100}%`, originX: 0 }}
              className={`flex min-w-0 flex-col justify-between overflow-hidden rounded-xl px-2.5 py-2 first:rounded-l-2xl last:rounded-r-2xl ${TONE_CLASS[segment.tone]}`}
            >
              <span className="truncate text-[11px] font-semibold leading-tight sm:text-xs">{segment.label}</span>
              <span className="font-mono text-[11px] tabular-nums opacity-80">{segment.hours} h</span>
            </motion.div>
          ))}
        </div>
        {capacity < scale ? (
          <div aria-hidden className="pointer-events-none absolute -bottom-3 -top-3 border-l-2 border-dashed border-charcoal" style={{ left: `${(capacity / scale) * 100}%` }}>
            <span className="absolute -top-6 -translate-x-1/2 whitespace-nowrap rounded-full bg-raised px-2 py-0.5 font-mono text-[10px] text-white">
              {capacity} h limit
            </span>
          </div>
        ) : null}
      </div>
    </figure>
  );
}
