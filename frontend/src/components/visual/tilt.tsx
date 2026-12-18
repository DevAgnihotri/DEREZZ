import { motion, useMotionTemplate, useMotionValue, useReducedMotion, useSpring, useTransform } from "motion/react";
import type { PointerEvent, ReactNode } from "react";

/**
 * A card that tilts toward the pointer in 3D, with a soft light that follows it. Children
 * marked `data-depth` lift off the card (see `Depth`). Only a fine pointer that can hover
 * tilts it; touch and reduced motion leave it flat. Purely visual: no state, no content.
 */
export function Tilt({
  children,
  className = "",
  max = 9,
  glare = true,
  rounded = "rounded-[28px]",
}: {
  children: ReactNode;
  className?: string;
  /** Largest tilt in degrees. */
  max?: number;
  glare?: boolean;
  /** The card's corner radius, so the glare stays inside it. */
  rounded?: string;
}) {
  const reduce = useReducedMotion();
  const px = useMotionValue(0.5);
  const py = useMotionValue(0.5);
  const spring = { stiffness: 220, damping: 22, mass: 0.6 };
  const rotateX = useSpring(useTransform(py, [0, 1], [max, -max]), spring);
  const rotateY = useSpring(useTransform(px, [0, 1], [-max, max]), spring);
  const gx = useTransform(px, (v) => `${v * 100}%`);
  const gy = useTransform(py, (v) => `${v * 100}%`);
  const light = useMotionTemplate`radial-gradient(420px circle at ${gx} ${gy}, rgba(255,255,255,0.08), transparent 45%)`;
  const glow = useSpring(0, { stiffness: 200, damping: 30 });

  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (reduce || e.pointerType !== "mouse") return;
    const r = e.currentTarget.getBoundingClientRect();
    px.set((e.clientX - r.left) / r.width);
    py.set((e.clientY - r.top) / r.height);
    glow.set(1);
  };
  const leave = () => {
    px.set(0.5);
    py.set(0.5);
    glow.set(0);
  };

  return (
    <div className={`[perspective:1100px] ${className}`} onPointerMove={move} onPointerLeave={leave}>
      <motion.div
        style={reduce ? undefined : { rotateX, rotateY, transformStyle: "preserve-3d" }}
        className={`relative h-full ${rounded}`}
      >
        {children}
        {glare && !reduce ? (
          <motion.div
            aria-hidden
            style={{ background: light, opacity: glow }}
            className={`pointer-events-none absolute inset-0 ${rounded} mix-blend-soft-light`}
          />
        ) : null}
      </motion.div>
    </div>
  );
}

/** Lifts its children toward the viewer inside a `Tilt`, for a layered, parallax feel. */
export function Depth({ z = 40, children, className = "" }: { z?: number; children: ReactNode; className?: string }) {
  return (
    <div className={className} style={{ transform: `translateZ(${z}px)`, transformStyle: "preserve-3d" }}>
      {children}
    </div>
  );
}
