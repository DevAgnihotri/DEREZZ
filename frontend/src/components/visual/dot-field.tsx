import { useReducedMotion } from "motion/react";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { gpuWebGL, noSubscribe, program } from "@/lib/scene/webgl";

/**
 * A turning 3D form drawn as a grid of lit dots, in greys. Each dot ray-marches a signed
 * distance field on the GPU (one fragment shader, no per-frame CPU work); its size and
 * brightness come from the light. The form leans toward the cursor. Without hardware
 * WebGL it draws one still frame on the CPU instead. Decorative only: hidden from
 * assistive tech, never shows data, holds still under reduced motion, pauses off screen.
 */

export type DotShape = "blob" | "torus" | "box" | "octa";

type Props = {
  shape?: DotShape;
  /** Distance between dots, in CSS pixels. */
  cell?: number;
  /** Where the form sits, as fractions of the width and height. */
  center?: readonly [number, number];
  /** Used instead of `center` below 768 px wide. */
  mobileCenter?: readonly [number, number];
  /** The form's diameter as a fraction of the shorter side. */
  size?: number;
  speed?: number;
  /** Strength of the soft halo around bright dots, 0 to 1. */
  glow?: number;
  className?: string;
};

const SHAPE_ID: Record<DotShape, number> = { blob: 0, torus: 1, box: 2, octa: 3 };
const BOUND = 1.4;

const VERTEX = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() { gl_Position = vec4(P[gl_VertexID], 0.0, 1.0); }`;

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform float uCell;
uniform vec2 uCenter;
uniform float uScale;
uniform float uTime;
uniform vec2 uTilt;
uniform int uShape;
uniform float uGlow;
out vec4 color;
const float BOUND = ${BOUND.toFixed(2)};

float sdf(vec3 p, float t) {
  if (uShape == 0) {
    float fold = 0.26 * sin(2.1 * p.x + t) * sin(2.6 * p.y + 1.3 * t) * sin(1.9 * p.z + 0.7 * t)
      + 0.09 * sin(5.0 * p.x + 4.0 * p.y - 1.8 * t) * cos(3.0 * p.z + t);
    return (length(vec3(p.x * 1.08, p.y * 0.82 + 0.12 * sin(t * 0.6 + p.x * 2.0), p.z * 1.05)) - 0.98 + fold) * 0.6;
  }
  if (uShape == 1) {
    return (length(vec2(length(p.xz) - 0.78, p.y)) - 0.33 + 0.05 * sin(4.0 * p.x + t)) * 0.9;
  }
  if (uShape == 2) {
    vec3 q = abs(p) - vec3(0.52);
    return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - 0.14;
  }
  return (abs(p.x) + abs(p.y) + abs(p.z) - 1.1) * 0.57735;
}

void main() {
  vec2 frag = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 cc = (floor(frag / uCell) + 0.5) * uCell;
  vec2 uv = (cc - uCenter) / uScale;
  uv.y = -uv.y;
  float rr = dot(uv, uv);
  if (rr > BOUND * BOUND) discard;

  float a = uTime * 0.4 + uTilt.y;
  float b = -0.25 + uTilt.x;
  mat3 R = mat3(cos(a), 0.0, -sin(a), 0.0, 1.0, 0.0, sin(a), 0.0, cos(a))
         * mat3(1.0, 0.0, 0.0, 0.0, cos(b), sin(b), 0.0, -sin(b), cos(b));

  float z = -sqrt(BOUND * BOUND - rr);
  float zEnd = -z;
  bool hit = false;
  for (int s = 0; s < 44; s++) {
    float d = sdf(R * vec3(uv, z), uTime);
    if (d < 0.004) { hit = true; break; }
    z += d;
    if (z > zEnd) break;
  }
  if (!hit) discard;

  vec3 p = vec3(uv, z);
  const vec2 e = vec2(0.012, 0.0);
  vec3 n = normalize(vec3(
    sdf(R * (p + e.xyy), uTime) - sdf(R * (p - e.xyy), uTime),
    sdf(R * (p + e.yxy), uTime) - sdf(R * (p - e.yxy), uTime),
    sdf(R * (p + e.yyx), uTime) - sdf(R * (p - e.yyx), uTime)));
  float diffuse = max(0.0, dot(n, normalize(vec3(-0.4, 0.6, -0.7))));
  float rim = pow(1.0 - abs(n.z), 2.0);
  float spec = pow(diffuse, 32.0);
  float lit = min(1.0, 0.06 + 0.75 * pow(diffuse, 1.6) + 0.85 * pow(rim, 1.3) + 0.6 * spec);
  float level = floor(lit * 6.0) / 6.0 + 1.0 / 6.0;

  float radius = uCell * (0.1 + 0.3 * level);
  float dd = length(frag - cc);
  float dotA = smoothstep(radius + 0.8, radius - 0.8, dd) * (0.12 + 0.88 * level);
  float halo = uGlow * 0.22 * level * smoothstep(uCell * 0.75, radius, dd);
  float alpha = max(dotA, halo);
  if (alpha <= 0.002) discard;
  color = vec4(vec3(0.5 + 0.5 * level), alpha);
}`;

export function DotField({
  shape = "blob",
  cell = 6,
  center = [0.5, 0.5],
  mobileCenter,
  size = 0.8,
  speed = 1,
  glow = 0.8,
  className = "",
}: Props) {
  const reduce = useReducedMotion() ?? false;
  const gpu = useSyncExternalStore(noSubscribe, gpuWebGL, () => false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [cx0, cy0] = center;
  const [mx0, my0] = mobileCenter ?? center;

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const layout = () => {
      const r = wrap.getBoundingClientRect();
      const mobile = r.width < 768;
      return {
        w: r.width,
        h: r.height,
        cx: (mobile ? mx0 : cx0) * r.width,
        cy: (mobile ? my0 : cy0) * r.height,
        scale: (Math.min(r.width, r.height) * size) / 2 / 1.05,
      };
    };
    if (!gpu) return stillFrame(canvas, shape, cell, layout);

    const gl = canvas.getContext("webgl2", { alpha: true, antialias: false, premultipliedAlpha: false });
    if (!gl) return;
    let prog: WebGLProgram;
    try {
      prog = program(gl, VERTEX, FRAGMENT);
    } catch {
      return;
    }
    const U = Object.fromEntries(
      ["uRes", "uCell", "uCenter", "uScale", "uTime", "uTilt", "uShape", "uGlow"].map((n) => [n, gl.getUniformLocation(prog, n)]),
    );
    const vao = gl.createVertexArray();
    let dpr = 1;
    let view = layout();
    let visible = true;
    let raf = 0;
    let last = 0;
    const start = performance.now();
    const pointer = { x: 0, y: 0 };
    const tilt = { x: 0, y: 0 };

    const resize = () => {
      view = layout();
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(view.w * dpr));
      canvas.height = Math.max(1, Math.round(view.h * dpr));
    };

    const frame = (now: number) => {
      if (view.w === 0 || view.h === 0) return;
      const t = reduce ? 2 : ((now - start) / 1000) * speed;
      tilt.x += (pointer.y * 0.6 - tilt.x) * 0.06;
      tilt.y += (pointer.x * 0.9 - tilt.y) * 0.06;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(prog);
      gl.bindVertexArray(vao);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(U.uRes, canvas.width, canvas.height);
      gl.uniform1f(U.uCell, cell * dpr);
      gl.uniform2f(U.uCenter, view.cx * dpr, view.cy * dpr);
      gl.uniform1f(U.uScale, view.scale * dpr);
      gl.uniform1f(U.uTime, t);
      gl.uniform2f(U.uTilt, tilt.x, tilt.y);
      gl.uniform1i(U.uShape, SHAPE_ID[shape]);
      gl.uniform1f(U.uGlow, glow);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      // 30 frames a second is plenty for a slow turn, and halves the GPU's work.
      if (!visible || now - last < 33) return;
      last = now;
      frame(now);
    };
    const onMove = (e: PointerEvent) => {
      pointer.x = Math.max(-1, Math.min(1, (e.clientX / window.innerWidth) * 2 - 1));
      pointer.y = Math.max(-1, Math.min(1, (e.clientY / window.innerHeight) * 2 - 1));
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      frame(performance.now());
    });
    ro.observe(wrap);
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    io.observe(wrap);
    frame(performance.now());
    if (!reduce) {
      window.addEventListener("pointermove", onMove, { passive: true });
      raf = requestAnimationFrame(loop);
    }
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [gpu, shape, cell, cx0, cy0, mx0, my0, size, speed, glow, reduce]);

  return (
    <div ref={wrapRef} aria-hidden className={`pointer-events-none overflow-hidden ${className}`}>
      {/* Keyed so a switch between the GPU and the still frame gets a fresh canvas. */}
      <canvas key={gpu ? "gl" : "2d"} ref={canvasRef} className="absolute inset-0 h-full w-full" />
    </div>
  );
}

/* ---------- The still frame, on the CPU, for browsers without hardware WebGL. ---------- */

function sdf(shape: DotShape, x: number, y: number, z: number, t: number): number {
  switch (shape) {
    case "blob": {
      const fold =
        0.26 * Math.sin(2.1 * x + t) * Math.sin(2.6 * y + 1.3 * t) * Math.sin(1.9 * z + 0.7 * t) +
        0.09 * Math.sin(5 * x + 4 * y - 1.8 * t) * Math.cos(3 * z + t);
      return (Math.hypot(x * 1.08, y * 0.82 + 0.12 * Math.sin(t * 0.6 + x * 2), z * 1.05) - 0.98 + fold) * 0.6;
    }
    case "torus":
      return (Math.hypot(Math.hypot(x, z) - 0.78, y) - 0.33 + 0.05 * Math.sin(4 * x + t)) * 0.9;
    case "box": {
      const qx = Math.abs(x) - 0.52;
      const qy = Math.abs(y) - 0.52;
      const qz = Math.abs(z) - 0.52;
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - 0.14;
    }
    case "octa":
      return (Math.abs(x) + Math.abs(y) + Math.abs(z) - 1.1) * 0.57735;
  }
}

type Layout = { w: number; h: number; cx: number; cy: number; scale: number };

function stillFrame(canvas: HTMLCanvasElement, shape: DotShape, cell: number, layout: () => Layout) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const draw = () => {
    const { w, h, cx, cy, scale } = layout();
    if (w === 0 || h === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const t = 2;
    const a = t * 0.4;
    const b = -0.25;
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    const field = (x: number, y: number, z: number) => {
      const y1 = y * cb - z * sb;
      const z1 = y * sb + z * cb;
      return sdf(shape, x * ca + z1 * sa, y1, -x * sa + z1 * ca, t);
    };
    ctx.fillStyle = "#ffffff";
    for (let py = cell / 2; py < h; py += cell) {
      for (let px = cell / 2; px < w; px += cell) {
        const u = (px - cx) / scale;
        const v = -(py - cy) / scale;
        const rr = u * u + v * v;
        if (rr > BOUND * BOUND) continue;
        const zEnd = Math.sqrt(BOUND * BOUND - rr);
        let z = -zEnd;
        let hit = false;
        for (let s = 0; s < 44 && z < zEnd; s++) {
          const d = field(u, v, z);
          if (d < 0.004) {
            hit = true;
            break;
          }
          z += d;
        }
        if (!hit) continue;
        const e = 0.012;
        const nx = field(u + e, v, z) - field(u - e, v, z);
        const ny = field(u, v + e, z) - field(u, v - e, z);
        const nz = field(u, v, z + e) - field(u, v, z - e);
        const nl = Math.hypot(nx, ny, nz) || 1;
        const diffuse = Math.max(0, (-0.4 * nx + 0.6 * ny - 0.7 * nz) / nl);
        const rim = (1 - Math.abs(nz / nl)) ** 2;
        const lit = Math.min(1, 0.06 + 0.75 * diffuse ** 1.6 + 0.85 * rim ** 1.3);
        ctx.globalAlpha = 0.12 + 0.88 * lit;
        ctx.beginPath();
        ctx.arc(px, py, cell * (0.1 + 0.3 * lit), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  };
  draw();
  const ro = new ResizeObserver(draw);
  ro.observe(canvas.parentElement ?? canvas);
  return () => ro.disconnect();
}
