/**
 * The site's dot forms as point clouds on their surfaces, with a normal per point so the
 * scene can light them. Every form has the same number of points, so any form can morph
 * into any other point by point. Pure and deterministic (a seeded generator), so a form
 * looks the same on every visit and is unit-tested.
 */

export type ShapeName = "stack" | "cube" | "torus" | "octa" | "sphere" | "rings";

export type PointCloud = {
  /** x, y, z per point. */
  positions: Float32Array;
  /** Unit surface normal per point. */
  normals: Float32Array;
};

/** Small, fast, seeded generator (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Box = { cx: number; cy: number; cz: number; w: number; h: number; d: number };
type Sampler = (rand: () => number, out: Float32Array, nOut: Float32Array, i: number) => void;

function write(out: Float32Array, nOut: Float32Array, i: number, p: readonly number[], n: readonly number[]) {
  out[i * 3] = p[0];
  out[i * 3 + 1] = p[1];
  out[i * 3 + 2] = p[2];
  nOut[i * 3] = n[0];
  nOut[i * 3 + 1] = n[1];
  nOut[i * 3 + 2] = n[2];
}

/** A point on a box's surface, faces chosen by area so the density is even. */
function boxPoint(box: Box, rand: () => number): { p: number[]; n: number[] } {
  const { w, h, d } = box;
  const areas = [h * d, h * d, w * d, w * d, w * h, w * h];
  const total = areas.reduce((s, a) => s + a, 0);
  let pick = rand() * total;
  let face = 0;
  while (face < 5 && pick > areas[face]) pick -= areas[face++];
  const u = rand() - 0.5;
  const v = rand() - 0.5;
  const axis = face >> 1;
  const sign = face % 2 === 0 ? 1 : -1;
  const p = [0, 0, 0];
  const n = [0, 0, 0];
  const size = [w, h, d];
  const others = [0, 1, 2].filter((k) => k !== axis);
  p[axis] = (sign * size[axis]) / 2;
  p[others[0]] = u * size[others[0]];
  p[others[1]] = v * size[others[1]];
  n[axis] = sign;
  return { p: [p[0] + box.cx, p[1] + box.cy, p[2] + box.cz], n };
}

function boxes(list: readonly Box[]): Sampler {
  const areas = list.map((b) => 2 * (b.w * b.h + b.h * b.d + b.w * b.d));
  const total = areas.reduce((s, a) => s + a, 0);
  return (rand, out, nOut, i) => {
    let pick = rand() * total;
    let k = 0;
    while (k < list.length - 1 && pick > areas[k]) pick -= areas[k++];
    const { p, n } = boxPoint(list[k], rand);
    write(out, nOut, i, p, n);
  };
}

/**
 * The week as a stack of slabs, one per task, rising out of a dotted wireframe box: the
 * week's hours. The slabs overflow the box: the site's one picture of "too much for one
 * week". Heights follow the hours (4, 3, 5, 8, 4: 24 h against a 15 h box).
 */
const HOURS = [4, 3, 5, 8, 4];
const CAPACITY = 15;
const STACK_HEIGHT = 2.0;
const STACK_BOTTOM = -1.0;
const SLAB_GAP = 0.07;
const SLAB = 1.3;
const UNIT = STACK_HEIGHT / HOURS.reduce((s, h) => s + h, 0);
const STACK: Box[] = (() => {
  let y = STACK_BOTTOM;
  return HOURS.map((hours, i) => {
    const h = hours * UNIT - SLAB_GAP;
    const box = { cx: (i % 2 === 0 ? 1 : -1) * 0.025 * i, cy: y + h / 2, cz: 0, w: SLAB, h, d: SLAB };
    y += hours * UNIT;
    return box;
  });
})();

/** The twelve edges of the week's box, as a sampler of points along them. */
function frame(w: number, h: number, d: number, cy: number): Sampler {
  const x = w / 2;
  const z = d / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  const edges: [number[], number[]][] = [
    [[-x, y0, -z], [x, y0, -z]], [[-x, y0, z], [x, y0, z]], [[-x, y1, -z], [x, y1, -z]], [[-x, y1, z], [x, y1, z]],
    [[-x, y0, -z], [-x, y0, z]], [[x, y0, -z], [x, y0, z]], [[-x, y1, -z], [-x, y1, z]], [[x, y1, -z], [x, y1, z]],
    [[-x, y0, -z], [-x, y1, -z]], [[x, y0, -z], [x, y1, -z]], [[-x, y0, z], [-x, y1, z]], [[x, y0, z], [x, y1, z]],
  ];
  return (rand, out, nOut, i) => {
    const [a, b] = edges[Math.floor(rand() * edges.length)];
    const t = rand();
    // Lit as if facing up, so the frame stays visible from every side.
    write(out, nOut, i, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t], [0, 1, 0]);
  };
}

/** Mix samplers: each point goes to one of them with the given share. */
function mixed(parts: readonly [Sampler, number][]): Sampler {
  return (rand, out, nOut, i) => {
    let pick = rand();
    for (const [sampler, share] of parts) {
      if (pick < share) return sampler(rand, out, nOut, i);
      pick -= share;
    }
    parts[parts.length - 1][0](rand, out, nOut, i);
  };
}

const WEEK_BOX_HEIGHT = CAPACITY * UNIT;
const WEEK_FRAME = frame(SLAB + 0.22, WEEK_BOX_HEIGHT, SLAB + 0.22, STACK_BOTTOM + WEEK_BOX_HEIGHT / 2);

const SAMPLERS: Record<ShapeName, Sampler> = {
  stack: mixed([[boxes(STACK), 0.9], [WEEK_FRAME, 0.1]]),
  cube: mixed([[boxes([{ cx: 0, cy: 0, cz: 0, w: 1.4, h: 1.4, d: 1.4 }]), 0.88], [frame(1.66, 1.66, 1.66, 0), 0.12]]),
  sphere: (rand, out, nOut, i) => {
    const z = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - z * z);
    const n = [r * Math.cos(a), z, r * Math.sin(a)];
    write(out, nOut, i, [n[0] * 1.1, n[1] * 1.1, n[2] * 1.1], n);
  },
  torus: (rand, out, nOut, i) => {
    const R = 0.95;
    const r = 0.36;
    // Rejection keeps the density even: the outer side of the ring has more surface.
    let u = 0;
    let v = 0;
    do {
      u = rand() * Math.PI * 2;
      v = rand() * Math.PI * 2;
    } while (rand() > (R + r * Math.cos(v)) / (R + r));
    const n = [Math.cos(v) * Math.cos(u), Math.sin(v), Math.cos(v) * Math.sin(u)];
    const p = [(R + r * Math.cos(v)) * Math.cos(u), r * Math.sin(v), (R + r * Math.cos(v)) * Math.sin(u)];
    write(out, nOut, i, p, n);
  },
  octa: (rand, out, nOut, i) => {
    // A point on one of the eight faces |x| + |y| + |z| = s, picked evenly.
    const s = 1.25;
    let a = rand();
    let b = rand();
    if (a + b > 1) {
      a = 1 - a;
      b = 1 - b;
    }
    const sx = rand() < 0.5 ? -1 : 1;
    const sy = rand() < 0.5 ? -1 : 1;
    const sz = rand() < 0.5 ? -1 : 1;
    const c = 1 - a - b;
    const k = 1 / Math.sqrt(3);
    write(out, nOut, i, [sx * a * s, sy * b * s * 1.1, sz * c * s], [sx * k, sy * k, sz * k]);
  },
  rings: (rand, out, nOut, i) => {
    // Four rings, one per agent, tilted around one centre: four views, one answer.
    const ring = Math.floor(rand() * 4);
    const tilt = (ring * Math.PI) / 4;
    const R = 1.05;
    const r = 0.07;
    const u = rand() * Math.PI * 2;
    const v = rand() * Math.PI * 2;
    const lx = (R + r * Math.cos(v)) * Math.cos(u);
    const ly = r * Math.sin(v);
    const lz = (R + r * Math.cos(v)) * Math.sin(u);
    const nx = Math.cos(v) * Math.cos(u);
    const ny = Math.sin(v);
    const nz = Math.cos(v) * Math.sin(u);
    const c = Math.cos(tilt);
    const s = Math.sin(tilt);
    // Tilt each ring about the x axis, then turn it about y, so the four cross.
    const ry = (q: number[]) => {
      const [x, y, z] = q;
      const y1 = y * c - z * s;
      const z1 = y * s + z * c;
      return [x * c + z1 * s, y1, -x * s + z1 * c];
    };
    write(out, nOut, i, ry([lx, ly, lz]), ry([nx, ny, nz]));
  },
};

export const SHAPES = Object.keys(SAMPLERS) as ShapeName[];

/** `count` points on the named form. Same name and count, same cloud. */
export function sampleShape(name: ShapeName, count: number, seed = 7): PointCloud {
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const rand = seeded(seed + SHAPES.indexOf(name) * 101);
  const sampler = SAMPLERS[name];
  for (let i = 0; i < count; i++) sampler(rand, positions, normals, i);
  return { positions, normals };
}

/** Where a page's form sits and how strong it is. */
export type ScenePreset = {
  shape: ShapeName;
  /** Centre as fractions of the viewport (0 left / top, 1 right / bottom). */
  x: number;
  y: number;
  /** Radius as a fraction of the viewport's height. */
  size: number;
  opacity: number;
  /** "hero": full strength at the top, fading as the page scrolls. "ambient": always dim. */
  mode: "hero" | "ambient";
};

type Layout = { desktop: ScenePreset; mobile: ScenePreset };

const hero = (shape: ShapeName): Layout => ({
  desktop: { shape, x: 0.73, y: 0.53, size: 0.25, opacity: 1, mode: "hero" },
  mobile: { shape, x: 0.5, y: 0.29, size: 0.125, opacity: 1, mode: "hero" },
});

const ambient = (shape: ShapeName, opacity = 0.34): Layout => ({
  desktop: { shape, x: 0.95, y: 0.84, size: 0.2, opacity, mode: "ambient" },
  mobile: { shape, x: 0.92, y: 0.9, size: 0.11, opacity: opacity * 0.7, mode: "ambient" },
});

/**
 * The form for each page. The landing, the explainer and the Monday Sort lead with it;
 * the form-heavy pages keep it dim at the edge so it never sits under text.
 */
export function presetFor(pathname: string, mobile: boolean): ScenePreset {
  const layout = layoutFor(pathname);
  return mobile ? layout.mobile : layout.desktop;
}

function layoutFor(pathname: string): Layout {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return hero("stack");
  if (path === "/how-it-works") {
    return {
      desktop: { shape: "rings", x: 0.76, y: 0.27, size: 0.17, opacity: 1, mode: "hero" },
      mobile: { shape: "rings", x: 0.8, y: 0.17, size: 0.09, opacity: 0.8, mode: "hero" },
    };
  }
  if (path.startsWith("/week/")) {
    return {
      desktop: { shape: "stack", x: 0.79, y: 0.36, size: 0.16, opacity: 0.95, mode: "hero" },
      mobile: { shape: "stack", x: 0.84, y: 0.17, size: 0.08, opacity: 0.8, mode: "hero" },
    };
  }
  if (path.startsWith("/review/")) return ambient("octa");
  if (path.endsWith("/capacity")) return ambient("stack");
  if (path.startsWith("/intake")) return ambient("cube");
  if (path.startsWith("/demo")) return ambient("torus", 0.26);
  return ambient("sphere");
}
