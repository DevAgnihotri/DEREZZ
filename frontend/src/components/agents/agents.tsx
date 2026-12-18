import { DotField, type DotShape } from "@/components/visual/dot-field";
import { REVIEWERS, type ReviewerRole } from "@/lib/review/present";

/**
 * The four AI agents, the same everywhere: a name, a role and a dot-matrix form each. The
 * icon is a small, still version of the agent's own turning form, in the same palette.
 * All four are roles played by one model; the UI says "AI agent" so nobody mistakes them
 * for people.
 */

export const AGENT_ORDER: readonly ReviewerRole[] = ["analyst", "strategist", "skeptic", "verifier"];

export const AGENT_SHAPE: Record<ReviewerRole, DotShape> = {
  analyst: "box",
  strategist: "torus",
  skeptic: "octa",
  verifier: "blob",
};

/** "AGENT 01" and so on. */
export const agentTag = (role: ReviewerRole) => `Agent 0${AGENT_ORDER.indexOf(role) + 1}`;

/** The motion graphics' greys, dark to light. */
const DOTS = ["#3d3d3d", "#6b6b6b", "#a3a3a3", "#d6d6d6", "#ffffff"];
const GRID = 11;

type Dot = { x: number; y: number; light: number };

/**
 * How bright a dot is (0 to 1) at (x, y) in [-1, 1], for each agent's form, lit from the
 * top left like the turning forms; null when the dot is outside the form.
 */
const FORM: Record<ReviewerRole, (x: number, y: number) => number | null> = {
  // A cube seen from a corner: a bright top face, a mid left face, a dim right face.
  analyst: (x, y) => {
    const ax = Math.abs(x);
    if (ax > 0.86 || Math.abs(y) + ax / Math.sqrt(3) > 1.0) return null;
    if (y < -ax / Math.sqrt(3)) return 1;
    return x < 0 ? 0.55 : 0.2;
  },
  // A ring, brighter on the side facing the light.
  strategist: (x, y) => {
    const r = Math.hypot(x, y);
    if (r < 0.42 || r > 0.95) return null;
    return 0.55 + 0.45 * ((-x - y) / (r * Math.SQRT2));
  },
  // A diamond whose four faces catch the light differently.
  skeptic: (x, y) => {
    if (Math.abs(x) + Math.abs(y) > 1.0) return null;
    if (y <= 0) return x <= 0 ? 1 : 0.7;
    return x <= 0 ? 0.45 : 0.2;
  },
  // A sphere with a highlight up and to the left.
  verifier: (x, y) => {
    if (Math.hypot(x, y) > 0.98) return null;
    return Math.max(0.05, 1 - Math.hypot(x + 0.4, y + 0.4) / 1.35) ** 1.3;
  },
};

function dotsFor(role: ReviewerRole): Dot[] {
  const dots: Dot[] = [];
  for (let row = 0; row < GRID; row++) {
    for (let col = 0; col < GRID; col++) {
      const x = (col / (GRID - 1)) * 2 - 1;
      const y = (row / (GRID - 1)) * 2 - 1;
      const light = FORM[role](x, y);
      if (light !== null) dots.push({ x: col, y: row, light: Math.min(1, Math.max(0, light)) });
    }
  }
  return dots;
}

const AGENT_DOTS = Object.fromEntries(AGENT_ORDER.map((role) => [role, dotsFor(role)])) as Record<ReviewerRole, Dot[]>;

/**
 * An agent's mark: its turning form as a small lit dot matrix on the dark tile the forms
 * live on. The brightest dots twinkle slowly; reduced motion keeps them still.
 */
export function AgentIcon({ role, className = "size-10" }: { role: ReviewerRole; className?: string }) {
  const step = 3.1;
  const pad = (36 - step * (GRID - 1)) / 2;
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-[#07090b] ring-1 ring-white/10 ${className}`}
      aria-hidden
    >
      <span className="absolute inset-0 bg-[radial-gradient(circle_at_35%_30%,rgba(255,255,255,0.08),transparent_65%)]" />
      <svg viewBox="0 0 36 36" className="relative size-[82%]">
        {Array.from({ length: GRID * GRID }, (_, i) => (
          <circle key={`g${i}`} cx={pad + (i % GRID) * step} cy={pad + Math.floor(i / GRID) * step} r={0.35} fill="rgba(255,255,255,0.08)" />
        ))}
        {AGENT_DOTS[role].map((d) => {
          const shade = DOTS[Math.round(d.light * (DOTS.length - 1))];
          const bright = d.light > 0.8;
          return (
            <circle
              key={`${d.x}-${d.y}`}
              cx={pad + d.x * step}
              cy={pad + d.y * step}
              r={Number((0.55 + d.light * 0.85).toFixed(3))}
              fill={shade}
              className={bright ? "animate-twinkle motion-reduce:animate-none" : undefined}
              style={bright ? { animationDelay: `${((d.x + d.y) % 5) * 0.45}s` } : undefined}
            />
          );
        })}
      </svg>
    </span>
  );
}

/** A dark agent card with its own turning form. */
export function AgentCard({ role }: { role: ReviewerRole }) {
  const r = REVIEWERS[role];
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-[28px] bg-[#07090b] p-6 text-white ring-1 ring-white/10 transition-transform duration-500">
      <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.07)_1px,transparent_1.2px)] bg-[length:6px_6px]" aria-hidden />
      <div className="relative flex items-center justify-between">
        <AgentIcon role={role} />
        <span className="rounded-full border border-white/15 px-2.5 py-1 text-sm font-semibold text-white/60">
          {agentTag(role)}
        </span>
      </div>
      <DotField shape={AGENT_SHAPE[role]} cell={5} size={0.78} className="relative -mx-6 my-2 h-52" speed={0.8} />
      <p className="relative text-sm font-semibold text-electric">AI agent · {r.role}</p>
      <h3 className="relative mt-1 text-3xl font-bold tracking-tight">{r.name}</h3>
      <p className="relative mt-1 text-white/65">{r.job[0].toUpperCase() + r.job.slice(1)}.</p>
    </article>
  );
}
