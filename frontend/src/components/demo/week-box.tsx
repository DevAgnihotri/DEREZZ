import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react";
import type { CSSProperties, PointerEvent, ReactNode } from "react";

import { COMMITMENTS, HOURS } from "@/lib/demo/scenario";

import { EASE } from "./ui";

/**
 * The landing page's centerpiece: this week as a glass box 15 hours tall, holding the
 * committed work as solid slabs, with a 10-hour initiative that does not fit.
 *
 * It is built from CSS 3D transforms animated by Motion rather than WebGL: the scene is
 * a handful of boxes, so a 3D engine would add weight without adding meaning, and there
 * is no canvas to fall back from. Every figure comes from the scenario constants. The
 * visual is decorative; callers describe the same state in text.
 */

export type BoxPhase = "idle" | "over" | "trade" | "do" | "defer" | "drop";

/** Pixels per hour, and the footprint of the box and of the slabs inside it. */
const U = 14;
const W = 200;
const S = 180;
const INSET = (W - S) / 2;
const CAP = HOURS.capacity * U;

type Shade = { top: string; front: string; side: string; ink: string };

const SHADES: Record<string, Shade> = {
  interviews: { top: "#fafafa", front: "#e4e4e4", side: "#c2c2c2", ink: "#000000" },
  onboarding: { top: "#a8a8a8", front: "#8e8e8e", side: "#727272", ink: "#000000" },
  signup: { top: "#d6d6d6", front: "#bcbcbc", side: "#9d9d9d", ink: "#000000" },
  proposal: { top: "#3a3a3a", front: "#262626", side: "#1a1a1a", ink: "#ffffff" },
};

const HATCH = "repeating-linear-gradient(135deg, #c9302c 0 7px, #ec6a62 7px 14px)";

const face: CSSProperties = { position: "absolute", left: 0, top: 0, backfaceVisibility: "visible" };

/** The three faces a viewer can see from this angle: top, front and left. */
function Cuboid({ h, shade, label, hatch = false, opacity = 1 }: { h: number; shade: Shade; label?: string; hatch?: boolean; opacity?: number }) {
  // Opacity goes on each face: below 1 on a preserve-3d parent would flatten the box.
  const fade = { initial: false as const, animate: { opacity }, transition: { duration: 0.6 } };
  const overlay = (
    <motion.div
      aria-hidden
      className="absolute inset-0"
      style={{ background: HATCH }}
      initial={false}
      animate={{ opacity: hatch ? 1 : 0 }}
      transition={{ duration: 0.5 }}
    />
  );
  return (
    <>
      <motion.div {...fade} style={{ ...face, width: S, height: S, transform: `translateZ(${h}px)`, background: shade.top, borderRadius: 4 }}>
        {overlay}
      </motion.div>
      <motion.div
        {...fade}
        style={{ ...face, top: S - h, width: S, height: h, transformOrigin: "bottom", transform: "rotateX(-90deg)", background: shade.front }}
        className="overflow-hidden"
      >
        {overlay}
        {label ? (
          <span className="absolute left-3 top-1.5 whitespace-nowrap text-[11px] font-semibold" style={{ color: hatch ? "#fff" : shade.ink }}>
            {label}
          </span>
        ) : null}
      </motion.div>
      <motion.div {...fade} style={{ ...face, width: h, height: S, transformOrigin: "left", transform: "rotateY(-90deg)", background: shade.side }}>
        {overlay}
      </motion.div>
    </>
  );
}

function Slab({ children, x = 0, y = 0, z }: { children: ReactNode; x?: number; y?: number; z: number }) {
  return (
    <motion.div
      style={{ position: "absolute", left: INSET, top: INSET, width: S, height: S, transformStyle: "preserve-3d" }}
      initial={false}
      animate={{ x, y, z }}
      transition={{ type: "spring", stiffness: 70, damping: 16, mass: 1 }}
    >
      {children}
    </motion.div>
  );
}

const glass: CSSProperties = {
  ...face,
  background: "linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0.12))",
  border: "1px solid rgba(255,255,255,0.28)",
};

/** Where each piece sits in each phase. Positions are layout, not arithmetic on hours. */
const find = (id: string) => {
  const commitment = COMMITMENTS.find((c) => c.id === id);
  if (!commitment) throw new Error(`Unknown commitment: ${id}`);
  return commitment;
};
const interviews = find("interviews");
const onboarding = find("onboarding");
const signup = find("signup");
const STACK = {
  interviews: 0,
  onboarding: interviews.hours * U,
  signup: (interviews.hours + onboarding.hours) * U,
  top: HOURS.committed * U,
};
const LOWER = HOURS.remaining * U;
const UPPER = HOURS.shortfall * U;

function proposalPose(phase: BoxPhase) {
  switch (phase) {
    case "idle":
      return { z: CAP + 40, x: 0, y: 0, opacity: 1 };
    case "over":
    case "trade":
      return { z: STACK.top, x: 0, y: 0, opacity: 1 };
    case "do":
      return { z: STACK.onboarding, x: 0, y: 0, opacity: 1 };
    case "defer":
      return { z: 0, x: 0, y: -(S + 110), opacity: 0.8 };
    case "drop":
      return { z: CAP + 260, x: 0, y: 0, opacity: 0 };
  }
}

const STATUS: Record<BoxPhase, { text: string; tone: string }> = {
  idle: { text: `${HOURS.committed} of ${HOURS.capacity} h committed`, tone: "bg-surface text-charcoal" },
  over: { text: `${HOURS.plannedWithProposal} h planned · ${HOURS.shortfall} h over`, tone: "bg-cut text-black" },
  trade: { text: `${HOURS.displacement} h of beta work would stop`, tone: "bg-cut text-black" },
  do: { text: `${HOURS.plannedAfterPause} of ${HOURS.capacity} h · ${HOURS.displacement} h paused`, tone: "bg-go text-black" },
  defer: { text: `${HOURS.committed} of ${HOURS.capacity} h · migration later`, tone: "bg-sun text-black" },
  drop: { text: `${HOURS.committed} of ${HOURS.capacity} h · migration dropped`, tone: "bg-raised text-white" },
};

export function WeekBox({
  phase,
  drift,
  className = "",
  sceneClassName = "",
}: {
  phase: BoxPhase;
  drift?: MotionValue<number>;
  className?: string;
  /** Scales the 3D scene only, so the status label keeps its size. */
  sceneClassName?: string;
}) {
  const reduce = useReducedMotion();
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  const spring = { stiffness: 60, damping: 18 };
  const rx = useSpring(useTransform(py, [-0.5, 0.5], [62, 52]), spring);
  const rzBase = useSpring(useTransform(px, [-0.5, 0.5], [-50, -34]), spring);
  const fallback = useMotionValue(0);
  const scroll = drift ?? fallback;
  const rz = useTransform(() => rzBase.get() + scroll.get());

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width - 0.5);
    py.set((e.clientY - r.top) / r.height - 0.5);
  };
  const onLeave = () => {
    px.set(0);
    py.set(0);
  };

  const pausing = phase === "do";
  const flagged = phase === "trade";
  const over = phase === "over" || phase === "trade";
  const rimColor = over ? "#ef4444" : phase === "do" ? "#ffffff" : "#d4d4d4";
  const pose = proposalPose(phase);
  const status = STATUS[phase];

  return (
    <div className={`relative select-none ${className}`} onPointerMove={onMove} onPointerLeave={onLeave} aria-hidden>
      <div className={`absolute inset-0 origin-center [perspective:1800px] ${sceneClassName}`}>
        <div className="absolute left-1/2 top-[70%] size-0 [transform-style:preserve-3d]">
          <motion.div
            className="absolute will-change-transform"
            style={{ width: W, height: W, left: -W / 2, top: -W / 2, rotateX: rx, rotateZ: rz, transformStyle: "preserve-3d" }}
          >
            {/* Floor, with a soft shadow, and the hour ruler on the back walls. */}
            <div
              style={{
                ...face,
                width: W,
                height: W,
                borderRadius: 10,
                background: "radial-gradient(circle at 60% 40%, #1c1c1c, #070707)",
                boxShadow: "0 40px 80px -10px rgba(255,255,255,0.25), 0 0 0 1px rgba(255,255,255,0.18)",
              }}
            />
            <div
              style={{
                ...glass,
                top: -CAP,
                width: W,
                height: CAP,
                transformOrigin: "bottom",
                transform: "rotateX(-90deg)",
                backgroundImage: `repeating-linear-gradient(to top, rgba(255,255,255,0.16) 0 1px, transparent 1px ${U}px), ${glass.background}`,
              }}
            />
            <div
              style={{
                ...glass,
                left: W,
                width: CAP,
                height: W,
                transformOrigin: "left",
                transform: "rotateY(-90deg)",
                backgroundImage: `repeating-linear-gradient(to left, rgba(255,255,255,0.16) 0 1px, transparent 1px ${U}px), ${glass.background}`,
              }}
            />

            <Slab z={STACK.interviews}>
              <Cuboid h={interviews.hours * U} shade={SHADES.interviews} label={`${interviews.title} · ${interviews.hours} h`} />
            </Slab>
            <Slab z={pausing ? 0 : STACK.onboarding} x={pausing ? S + 70 : 0}>
              <Cuboid
                h={onboarding.hours * U}
                shade={SHADES.onboarding}
                label={`${onboarding.title} · ${onboarding.hours} h`}
                hatch={flagged}
                opacity={pausing ? 0.5 : 1}
              />
            </Slab>
            <Slab z={pausing ? onboarding.hours * U : STACK.signup} x={pausing ? S + 70 : 0}>
              <Cuboid h={signup.hours * U} shade={SHADES.signup} label={`${signup.title} · ${signup.hours} h`} hatch={flagged} opacity={pausing ? 0.5 : 1} />
            </Slab>

            <Slab z={pose.z} x={pose.x} y={pose.y}>
              <motion.div
                style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d" }}
                animate={phase === "idle" && !reduce ? { z: [0, 14, 0] } : { z: 0 }}
                transition={phase === "idle" ? { duration: 5, repeat: Infinity, ease: "easeInOut" } : { duration: 0.4 }}
              >
                <Cuboid h={LOWER} shade={SHADES.proposal} label={`Backend migration · ${HOURS.proposal} h`} opacity={pose.opacity} />
                <div style={{ position: "absolute", inset: 0, transform: `translateZ(${LOWER}px)`, transformStyle: "preserve-3d" }}>
                  <Cuboid h={UPPER} shade={SHADES.proposal} hatch={phase === "over"} opacity={pose.opacity} />
                </div>
              </motion.div>
            </Slab>

            {/* Front glass walls, then the rim: the 15-hour line. */}
            <div style={{ ...glass, top: W - CAP, width: W, height: CAP, transformOrigin: "bottom", transform: "rotateX(-90deg)" }} />
            <div style={{ ...glass, width: CAP, height: W, transformOrigin: "left", transform: "rotateY(-90deg)" }} />
            <motion.div
              style={{ ...face, width: W, height: W, transform: `translateZ(${CAP}px)`, borderRadius: 4, borderStyle: "solid", borderWidth: 2.5 }}
              initial={false}
              animate={{ borderColor: rimColor, boxShadow: `0 0 28px ${over ? "rgba(201,48,44,0.45)" : "rgba(255,255,255,0.25)"}` }}
              transition={{ duration: 0.6 }}
            />
          </motion.div>
        </div>
      </div>

      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={phase}
          initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -10, filter: "blur(6px)" }}
          transition={{ duration: 0.5, ease: EASE }}
          className={`absolute bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full px-4 py-2 font-mono text-xs font-semibold shadow-[0_12px_30px_-12px_rgba(23,25,35,0.45)] ring-1 ring-charcoal/10 ${status.tone}`}
        >
          {status.text}
        </motion.span>
      </AnimatePresence>
    </div>
  );
}

/** The same state in words, for captions and assistive technology. */
export const PHASE_TEXT: Record<BoxPhase, string> = {
  idle: `This week holds ${HOURS.capacity} hours; ${HOURS.committed} are committed. A ${HOURS.proposal}-hour migration waits above.`,
  over: `Adding the ${HOURS.proposal}-hour migration plans ${HOURS.plannedWithProposal} hours against ${HOURS.capacity}: ${HOURS.shortfall} hours over.`,
  trade: `To fit, ${HOURS.displacement} hours of existing beta work would have to stop.`,
  do: `DO: the migration goes in and ${HOURS.displacement} hours of signup-dependent work pause. ${HOURS.plannedAfterPause} of ${HOURS.capacity} hours planned.`,
  defer: `DEFER: the migration is set aside. The week stays at ${HOURS.committed} of ${HOURS.capacity} hours.`,
  drop: `DROP: the migration leaves the plan. The week stays at ${HOURS.committed} of ${HOURS.capacity} hours.`,
};
