import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from "motion/react";
import { useRef, type CSSProperties, type PointerEvent } from "react";

import { EASE } from "@/components/demo/ui";

/**
 * A week as a glass box: its height is the founder's hours, and each piece of work is a
 * slab stacked inside. Whatever rises past the rim is hatched red. A new idea can hover
 * above the box; set-aside work sits beside it; dropped work floats away.
 *
 * Every hour figure is given by the caller (from the API, or fixed example copy). The
 * stacking below turns hours into pixels for layout only and states nothing as fact: the
 * caller supplies the status text, and the cube is hidden from assistive technology, so
 * the caller must describe the same state in words.
 *
 * CSS 3D transforms animated by Motion, like the prototype's WeekBox: a handful of boxes
 * needs no 3D engine.
 */

export type CubeTone = "blue" | "lavender" | "sun" | "slate" | "sky" | "idea";

export type CubePlace = "in" | "hover" | "aside" | "gone";

export type CubeBlock = {
  id: string;
  label: string;
  hours: number;
  place: CubePlace;
  tone?: CubeTone;
};

export type CubeStatus = { text: string; tone: "neutral" | "over" | "fit" | "wait" };

type Shade = { top: string; front: string; side: string; ink: string };

const SHADES: Record<CubeTone, Shade> = {
  blue: { top: "#fafafa", front: "#e4e4e4", side: "#c2c2c2", ink: "#000000" },
  lavender: { top: "#a8a8a8", front: "#8e8e8e", side: "#727272", ink: "#000000" },
  sun: { top: "#d6d6d6", front: "#bcbcbc", side: "#9d9d9d", ink: "#000000" },
  slate: { top: "#636363", front: "#4c4c4c", side: "#3a3a3a", ink: "#ffffff" },
  sky: { top: "#c4c4c4", front: "#a9a9a9", side: "#8a8a8a", ink: "#000000" },
  idea: { top: "#3a3a3a", front: "#262626", side: "#1a1a1a", ink: "#ffffff" },
};

/** A block's main colour, so a list row can match its block in the box. */
export const toneColor = (tone: CubeTone): string => SHADES[tone].front;

/** Tones handed out in order to blocks that don't name one. */
export const TONE_CYCLE: readonly CubeTone[] = ["blue", "lavender", "sun", "slate", "sky"];

/** The same tones as flat Tailwind classes, for legends and bars beside the cube. */
export const FLAT_TONE: Record<CubeTone, string> = {
  blue: "bg-electric text-black",
  lavender: "bg-lavender text-black",
  sun: "bg-sun text-black",
  slate: "bg-[#4c4c4c] text-white",
  sky: "bg-[#a9a9a9] text-black",
  idea: "bg-raised text-white",
};

const STATUS_TONE: Record<CubeStatus["tone"], string> = {
  neutral: "bg-surface text-charcoal",
  over: "bg-cut text-black",
  fit: "bg-go text-black",
  wait: "bg-sun text-black",
};

const HATCH = "repeating-linear-gradient(135deg, #c9302c 0 7px, #ec6a62 7px 14px)";

/** Footprint of the box and of the slabs inside it, and the rim height in pixels. */
const W = 200;
const S = 180;
const INSET = (W - S) / 2;
const ASIDE_GAP = 70;
/** How far the box moves left when work is set aside, so box and aside pile centre together. */
const ASIDE_SHIFT = 95;
const RIM = 196;
/** The tallest a stack may be drawn, so a badly overbooked week still fits the scene. */
const MAX_STACK = 430;
/** Below this many pixels a slab is too thin to carry a readable label. */
const LABEL_MIN = 17;

const face: CSSProperties = { position: "absolute", left: 0, top: 0, backfaceVisibility: "visible" };

const glass: CSSProperties = {
  ...face,
  background: "linear-gradient(180deg, rgba(255,255,255,0.10), rgba(255,255,255,0.12))",
  border: "1px solid rgba(255,255,255,0.28)",
};

function Cuboid({ h, shade, label, hatch, opacity }: { h: number; shade: Shade; label?: string; hatch: boolean; opacity: number }) {
  // Opacity goes on each face: below 1 on a preserve-3d parent would flatten the box.
  const fade = { initial: false as const, animate: { opacity }, transition: { duration: 0.5 } };
  const overlay = hatch ? <div aria-hidden className="absolute inset-0" style={{ background: HATCH }} /> : null;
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
        {label && h >= LABEL_MIN ? (
          <span className="absolute left-3 top-1 max-w-[160px] truncate whitespace-nowrap text-[11px] font-semibold" style={{ color: hatch ? "#fff" : shade.ink }}>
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

type Placed = {
  block: CubeBlock;
  shade: Shade;
  z: number;
  x: number;
  h: number;
  /** Pixels from the slab's base where it crosses the rim; null if it never does. */
  cut: number | null;
  opacity: number;
};

/** Layout only: where each slab sits, in pixels. No figure here is shown as a fact. */
function place(blocks: readonly CubeBlock[], capacity: number): { placed: Placed[]; unit: number } {
  const visible = blocks.filter((b) => b.hours > 0);
  const tall = visible.filter((b) => b.place === "in" || b.place === "hover").reduce((sum, b) => sum + b.hours, 0);
  const unit = Math.min(RIM / Math.max(capacity, 1), MAX_STACK / Math.max(tall, capacity, 1));
  const rim = capacity * unit;
  let inside = 0;
  let beside = 0;
  let above = 0;
  const placed = visible.map((block, i): Placed => {
    const shade = SHADES[block.tone ?? TONE_CYCLE[i % TONE_CYCLE.length]];
    const h = block.hours * unit;
    switch (block.place) {
      case "in": {
        const z = inside;
        inside += h;
        const cut = z + h > rim + 0.5 ? Math.max(rim - z, 0) : null;
        return { block, shade, z, x: 0, h, cut, opacity: 1 };
      }
      case "hover": {
        const z = Math.max(rim, inside) + 46 + above;
        above += h + 6;
        return { block, shade, z, x: 0, h, cut: null, opacity: 1 };
      }
      case "aside": {
        const z = beside;
        beside += h;
        return { block, shade, z, x: S + ASIDE_GAP, h, cut: null, opacity: 0.55 };
      }
      case "gone":
        return { block, shade, z: rim + 280, x: 0, h, cut: null, opacity: 0 };
    }
  });
  return { placed, unit };
}

function Slab({ p, floating }: { p: Placed; floating: boolean }) {
  const { block, shade, h, cut } = p;
  const label = `${block.label} · ${block.hours} h`;
  return (
    <motion.div
      style={{ position: "absolute", left: INSET, top: INSET, width: S, height: S, transformStyle: "preserve-3d" }}
      initial={{ z: p.z + 160, x: p.x, opacity: 0 }}
      animate={{ z: p.z, x: p.x, opacity: 1 }}
      exit={{ z: p.z + 200, opacity: 0 }}
      transition={{ type: "spring", stiffness: 70, damping: 16, mass: 1 }}
    >
      <motion.div
        style={{ position: "absolute", inset: 0, transformStyle: "preserve-3d" }}
        animate={floating ? { z: [0, 12, 0] } : { z: 0 }}
        transition={floating ? { duration: 5, repeat: Infinity, ease: "easeInOut" } : { duration: 0.4 }}
      >
        {cut === null ? (
          <Cuboid h={h} shade={shade} label={label} hatch={false} opacity={p.opacity} />
        ) : (
          <>
            {cut > 0 ? <Cuboid h={cut} shade={shade} label={label} hatch={false} opacity={p.opacity} /> : null}
            <div style={{ position: "absolute", inset: 0, transform: `translateZ(${cut}px)`, transformStyle: "preserve-3d" }}>
              <Cuboid h={h - cut} shade={shade} label={cut > 0 ? undefined : label} hatch opacity={p.opacity} />
            </div>
          </>
        )}
      </motion.div>
    </motion.div>
  );
}

export function WeekCube({
  capacity,
  blocks,
  status,
  className = "",
  sceneClassName = "",
  playful = false,
}: {
  capacity: number;
  blocks: readonly CubeBlock[];
  status?: CubeStatus;
  className?: string;
  /** Scales the 3D scene only, so the status label keeps its size. */
  sceneClassName?: string;
  /** Follows the cursor strongly and can be dragged to spin (the home page). */
  playful?: boolean;
}) {
  const reduce = useReducedMotion();
  const px = useMotionValue(0);
  const py = useMotionValue(0);
  // Extra turn from dragging; springs back to the resting angle on release.
  const spin = useMotionValue(0);
  const spring = playful ? { stiffness: 140, damping: 15 } : { stiffness: 60, damping: 18 };
  const rx = useSpring(useTransform(py, [-0.5, 0.5], playful ? [72, 38] : [62, 52]), spring);
  const tilt = useTransform(px, [-0.5, 0.5], playful ? [-78, -14] : [-50, -34]);
  const rz = useSpring(useTransform(() => tilt.get() + spin.get()), spring);
  const drag = useRef<{ x: number; base: number } | null>(null);

  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    if (reduce) return;
    if (playful && drag.current) {
      spin.set(drag.current.base + (e.clientX - drag.current.x) * 0.6);
      return;
    }
    if (e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width - 0.5);
    py.set((e.clientY - r.top) / r.height - 0.5);
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!playful || reduce) return;
    drag.current = { x: e.clientX, base: spin.get() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onUp = () => {
    drag.current = null;
    spin.set(0);
  };
  const onLeave = () => {
    if (drag.current) return;
    px.set(0);
    py.set(0);
  };

  const { placed, unit } = place(blocks, capacity);
  const rim = capacity * unit;
  const over = status?.tone === "over";
  const rimColor = over ? "#ef4444" : status?.tone === "fit" ? "#ffffff" : "#d4d4d4";

  return (
    <div
      className={`relative select-none ${playful ? "cursor-grab touch-pan-y active:cursor-grabbing" : ""} ${className}`}
      onPointerMove={onMove}
      onPointerLeave={onLeave}
      onPointerDown={onDown}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      aria-hidden
    >
      <div className={`absolute inset-0 origin-center [perspective:1800px] ${sceneClassName}`}>
        {/* Set-aside work sits to the right of the box, so the box moves left to keep the
            two centred together instead of pushing the aside pile off a narrow card. */}
        <div
          className="absolute top-[68%] size-0 transition-[left] duration-500 [transform-style:preserve-3d]"
          // In scene pixels, so the shift scales with the scene on every screen size.
          style={{ left: placed.some((p) => p.block.place === "aside") ? `calc(50% - ${ASIDE_SHIFT}px)` : "50%" }}
        >
          <motion.div
            className="absolute will-change-transform"
            style={{ width: W, height: W, left: -W / 2, top: -W / 2, rotateX: rx, rotateZ: rz, transformStyle: "preserve-3d" }}
          >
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
            {/* Back walls, with a line for every hour while the hours are few enough to read. */}
            {(["back", "left"] as const).map((wall) => {
              const lines = unit >= 6 ? `repeating-linear-gradient(to ${wall === "back" ? "top" : "left"}, rgba(255,255,255,0.16) 0 1px, transparent 1px ${unit}px), ` : "";
              const style: CSSProperties =
                wall === "back"
                  ? { ...glass, top: -rim, width: W, height: rim, transformOrigin: "bottom", transform: "rotateX(-90deg)" }
                  : { ...glass, left: W, width: rim, height: W, transformOrigin: "left", transform: "rotateY(-90deg)" };
              return <motion.div key={wall} style={{ ...style, backgroundImage: `${lines}${glass.background}` }} />;
            })}

            <AnimatePresence>
              {placed.map((p) => (
                <Slab key={p.block.id} p={p} floating={p.block.place === "hover" && !reduce} />
              ))}
            </AnimatePresence>

            <div style={{ ...glass, top: W - rim, width: W, height: rim, transformOrigin: "bottom", transform: "rotateX(-90deg)" }} />
            <div style={{ ...glass, width: rim, height: W, transformOrigin: "left", transform: "rotateY(-90deg)" }} />
            <motion.div
              style={{ ...face, width: W, height: W, transform: `translateZ(${rim}px)`, borderRadius: 4, borderStyle: "solid", borderWidth: 2.5 }}
              initial={false}
              animate={{ borderColor: rimColor, boxShadow: `0 0 28px ${over ? "rgba(201,48,44,0.45)" : "rgba(255,255,255,0.25)"}` }}
              transition={{ duration: 0.6 }}
            />
          </motion.div>
        </div>
      </div>

      {status ? (
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={status.text}
            initial={{ opacity: 0, y: 10, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -10, filter: "blur(6px)" }}
            transition={{ duration: 0.45, ease: EASE }}
            className={`absolute bottom-2 left-1/2 max-w-[92%] -translate-x-1/2 truncate whitespace-nowrap rounded-full px-4 py-2 font-mono text-xs font-semibold shadow-[0_12px_30px_-12px_rgba(23,25,35,0.45)] ring-1 ring-charcoal/10 ${STATUS_TONE[status.tone]}`}
          >
            {status.text}
          </motion.span>
        </AnimatePresence>
      ) : null}
    </div>
  );
}
