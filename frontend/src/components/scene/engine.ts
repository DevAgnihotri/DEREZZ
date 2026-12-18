/**
 * The site-wide dot scene: one WebGL 2 canvas, one draw call. A point cloud on the
 * page's form is lit in greys; points left of a moving line stay a fine, solid-looking
 * surface, points right of it snap to a screen grid and pulse as a dot matrix. The line
 * follows the cursor, the cursor pushes dots aside, a click on empty space scatters them,
 * and a new page morphs the cloud into its own form. All of it runs on the GPU; the CPU
 * only sets a dozen numbers per frame.
 */

import { presetFor, sampleShape, seeded, type PointCloud, type ScenePreset, type ShapeName } from "@/lib/scene/shapes";
import { program } from "@/lib/scene/webgl";

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPosA;
layout(location = 1) in vec3 aNorA;
layout(location = 2) in vec3 aPosB;
layout(location = 3) in vec3 aNorB;
layout(location = 4) in float aSeed;
uniform float uMorph;
uniform mat3 uRot;
uniform vec2 uCenter;
uniform float uScale;
uniform float uAspect;
uniform float uTime;
uniform float uSplit;
uniform vec2 uMouse;
uniform float uMouseOn;
uniform float uCell;
uniform vec2 uRes;
uniform float uDot;
uniform float uOpacity;
uniform float uBurst;
out float vLight;
out float vAlpha;
out float vGrid;
void main() {
  // Points leave in a wave, not all at once.
  float m = smoothstep(0.0, 1.0, clamp((uMorph - aSeed * 0.4) / 0.8, 0.0, 1.0));
  vec3 p = mix(aPosA, aPosB, m);
  vec3 n = normalize(mix(aNorA, aNorB, m) + vec3(1e-4));
  p += n * (sin(m * 3.14159) * 0.35 + uBurst * (0.35 + aSeed));
  p += n * 0.012 * sin(uTime * 1.3 + aSeed * 40.0);
  vec3 r = uRot * p;
  vec3 rn = uRot * n;
  float persp = 4.0 / (4.0 - r.z);
  vec2 ndc = uCenter + vec2(r.x / uAspect, r.y) * uScale * persp;

  vec2 d = (ndc - uMouse) * vec2(uAspect, 1.0);
  float dist = length(d);
  ndc += (d / max(dist, 1e-3)) * uMouseOn * exp(-dist * dist * 28.0) * 0.07 * vec2(1.0 / uAspect, 1.0);

  // A key light from the top left and a weaker fill from the right, so each face of a
  // box gets its own grey and the form reads as solid.
  float key = max(0.0, dot(rn, normalize(vec3(-0.45, 0.6, 0.65))));
  float fill = max(0.0, dot(rn, normalize(vec3(0.8, 0.1, 0.5))));
  float light = clamp(0.16 + 0.78 * key + 0.28 * fill + 0.3 * pow(1.0 - abs(rn.z), 3.0), 0.0, 1.0);

  float grid = step(uSplit, ndc.x);
  vec2 px = (ndc * 0.5 + 0.5) * uRes;
  vec2 cell = (floor(px / uCell) + 0.5) * uCell;
  float pulse = 0.5 + 0.5 * sin(uTime * 2.2 - cell.x * 0.012 + cell.y * 0.009 + aSeed * 1.5);
  if (grid > 0.5) px = cell;
  gl_Position = vec4(px / uRes * 2.0 - 1.0, 0.0, 1.0);

  float back = rn.z < 0.0 ? 0.22 * grid : 1.0;
  vAlpha = uOpacity * back;
  gl_PointSize = vAlpha <= 0.001 ? 0.0
    : grid > 0.5 ? uCell * (0.16 + 0.5 * light * (0.5 + 0.5 * pulse))
    : uDot * (0.75 + 0.5 * light);
  vLight = light;
  vGrid = grid;
}`;

const FRAGMENT = `#version 300 es
precision mediump float;
in float vLight;
in float vAlpha;
in float vGrid;
out vec4 color;
void main() {
  float r = length(gl_PointCoord - 0.5);
  float a = vGrid > 0.5 ? smoothstep(0.5, 0.36, r) : smoothstep(0.5, 0.15, r);
  if (a <= 0.0) discard;
  // The solid side is many soft, overlapping points that blend into even faces; the
  // grid side is crisp, separate dots.
  float shade = vGrid > 0.5 ? 0.6 + 0.4 * vLight : vLight;
  color = vec4(vec3(shade), a * vAlpha * (vGrid > 0.5 ? 0.9 : 0.62));
}`;

const INTERACTIVE = "a, button, input, textarea, select, label, summary, [role=button], [contenteditable=true]";
const MORPH_SECONDS = 1.15;

export type SceneHandle = {
  /** Show the form for this path; morphs unless it is the first one. */
  go(pathname: string): void;
  stop(): void;
};

type Anim = { x: number; y: number; size: number; opacity: number };

export function startScene(canvas: HTMLCanvasElement, reduce: boolean): SceneHandle | null {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: true, premultipliedAlpha: false, powerPreference: "high-performance" });
  if (!gl) return null;
  let prog: WebGLProgram;
  try {
    prog = program(gl, VERTEX, FRAGMENT);
  } catch {
    return null;
  }

  const phone = () => window.matchMedia("(max-width: 640px)").matches;
  const count = phone() ? 30000 : 70000;
  let drawCount = count;

  const seeds = new Float32Array(count);
  const rand = seeded(99);
  for (let i = 0; i < count; i++) seeds[i] = rand();

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffer = (location: number, size: number, data: Float32Array) => {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, gl.FLOAT, false, 0, 0);
    return b;
  };
  const empty = new Float32Array(count * 3);
  const bufPosA = buffer(0, 3, empty);
  const bufNorA = buffer(1, 3, empty);
  const bufPosB = buffer(2, 3, empty);
  const bufNorB = buffer(3, 3, empty);
  buffer(4, 1, seeds);

  const u = (name: string) => gl.getUniformLocation(prog, name);
  const U = {
    morph: u("uMorph"),
    rot: u("uRot"),
    center: u("uCenter"),
    scale: u("uScale"),
    aspect: u("uAspect"),
    time: u("uTime"),
    split: u("uSplit"),
    mouse: u("uMouse"),
    mouseOn: u("uMouseOn"),
    cell: u("uCell"),
    res: u("uRes"),
    dot: u("uDot"),
    opacity: u("uOpacity"),
    burst: u("uBurst"),
  };

  const clouds = new Map<ShapeName, PointCloud>();
  const cloud = (shape: ShapeName): PointCloud => {
    let c = clouds.get(shape);
    if (!c) {
      c = sampleShape(shape, count);
      clouds.set(shape, c);
    }
    return c;
  };

  const upload = (b: WebGLBuffer | null, data: Float32Array) => {
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
  };

  let from: PointCloud | null = null;
  let to: PointCloud | null = null;
  let shape: ShapeName | null = null;
  let morphStart = -1e9;
  let target: ScenePreset | null = null;
  const anim: Anim = { x: 0.5, y: 0.5, size: 0.3, opacity: 0 };
  const start = performance.now();
  const pointer = { x: 0, y: 0, tx: 0, ty: 0, lastMove: -1e9 };
  let burstAt = -1e9;
  let yaw = 0.6;
  let pitch = 0.5;
  let split = 0;
  let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let raf = 0;
  let running = false;
  let slowFrames = 0;
  let lastFrame = 0;

  /** Where each point is right now, so a morph started mid-morph does not jump. */
  const current = (now: number): PointCloud => {
    if (!from || !to) return to ?? cloud("sphere");
    const t = ((now - morphStart) / 1000 / MORPH_SECONDS) * 1.2;
    if (t >= 1.2) return to;
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const x = Math.min(1, Math.max(0, (t - seeds[i] * 0.4) / 0.8));
      const m = x * x * (3 - 2 * x);
      for (let k = 0; k < 3; k++) {
        const j = i * 3 + k;
        positions[j] = from.positions[j] + (to.positions[j] - from.positions[j]) * m;
        normals[j] = from.normals[j] + (to.normals[j] - from.normals[j]) * m;
      }
    }
    return { positions, normals };
  };

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, slowFrames > 0 ? 1 : 1.5);
    const w = Math.max(1, Math.round(window.innerWidth * dpr));
    const h = Math.max(1, Math.round(window.innerHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const draw = (now: number) => {
    const t = (now - start) / 1000;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (target) {
      const k = reduce ? 1 : 0.06;
      anim.x += (target.x - anim.x) * k;
      anim.y += (target.y - anim.y) * k;
      anim.size += (target.size - anim.size) * k;
      anim.opacity += (target.opacity - anim.opacity) * (reduce ? 1 : 0.05);
    }
    // A hero form steps back as the page scrolls; an ambient one stays put.
    const scrolled = target?.mode === "hero" ? Math.min(1, window.scrollY / (vh * 0.85)) : 0;
    const opacity = anim.opacity * (1 - scrolled);

    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (opacity < 0.01 || !to) return;

    pointer.x += (pointer.tx - pointer.x) * 0.08;
    pointer.y += (pointer.ty - pointer.y) * 0.08;
    const idle = (now - pointer.lastMove) / 1000;
    const mouseOn = reduce ? 0 : Math.max(0, 1 - Math.max(0, idle - 1.5) / 1.5);
    yaw = reduce ? 0.6 : 0.6 + t * 0.16 + pointer.x * 0.45 + window.scrollY * 0.0012;
    pitch = 0.5 - (reduce ? 0 : pointer.y * 0.2);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    // Column-major: yaw about y, then pitch about x.
    const rot = new Float32Array([cy, sy * sp, -sy * cp, 0, cp, sp, sy, -cy * sp, cy * cp]);

    const centerX = anim.x * 2 - 1;
    const centerY = -(anim.y * 2 - 1) + 0.3 * scrolled;
    const scale = anim.size * 2;
    // The dissolve line drifts across the form; while the cursor moves it follows it.
    const drift = centerX + (scale / (vw / vh)) * 0.25 * Math.sin(t * 0.35);
    const follow = Math.min(1, mouseOn);
    const wanted = drift + (pointer.tx - drift) * follow;
    split += (wanted - split) * (reduce ? 1 : 0.07);

    const morph = reduce ? 1.2 : Math.min(1.2, ((now - morphStart) / 1000 / MORPH_SECONDS) * 1.2);
    const burst = reduce ? 0 : Math.exp(-((now - burstAt) / 1000) * 2.4) * 0.9;

    gl.useProgram(prog);
    gl.bindVertexArray(vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(U.morph, morph);
    gl.uniformMatrix3fv(U.rot, false, rot);
    gl.uniform2f(U.center, centerX, centerY);
    gl.uniform1f(U.scale, scale);
    gl.uniform1f(U.aspect, vw / vh);
    gl.uniform1f(U.time, reduce ? 2 : t);
    gl.uniform1f(U.split, split);
    gl.uniform2f(U.mouse, pointer.x, pointer.y);
    gl.uniform1f(U.mouseOn, mouseOn);
    gl.uniform1f(U.cell, (vw < 640 ? 7 : 9) * dpr);
    gl.uniform2f(U.res, canvas.width, canvas.height);
    gl.uniform1f(U.dot, Math.max(2, (vw < 640 ? 2.4 : 3.3) * dpr));
    gl.uniform1f(U.opacity, opacity);
    gl.uniform1f(U.burst, burst);
    gl.drawArrays(gl.POINTS, 0, drawCount);
  };

  const loop = (now: number) => {
    raf = requestAnimationFrame(loop);
    // Slow machine: draw fewer points at a lower resolution rather than stutter.
    if (lastFrame && now - lastFrame > 28) slowFrames++;
    else if (slowFrames > 0 && slowFrames < 40) slowFrames = Math.max(0, slowFrames - 1);
    if (slowFrames === 40) {
      slowFrames = 41;
      drawCount = Math.round(count * 0.55);
      resize();
    }
    lastFrame = now;
    draw(now);
  };

  const play = () => {
    if (reduce || running || document.hidden) return;
    running = true;
    lastFrame = 0;
    raf = requestAnimationFrame(loop);
  };
  const pause = () => {
    running = false;
    cancelAnimationFrame(raf);
  };

  const onMove = (e: PointerEvent) => {
    pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.ty = -((e.clientY / window.innerHeight) * 2 - 1);
    pointer.lastMove = performance.now();
  };
  const onDown = (e: PointerEvent) => {
    const el = e.target instanceof Element ? e.target : null;
    if (!el?.closest(INTERACTIVE)) burstAt = performance.now();
  };
  const onResize = () => {
    resize();
    if (reduce) draw(performance.now());
  };
  const onVisibility = () => (document.hidden ? pause() : play());

  resize();
  window.addEventListener("resize", onResize);
  document.addEventListener("visibilitychange", onVisibility);
  if (!reduce) {
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
  }

  return {
    go(pathname) {
      const preset = presetFor(pathname, phone());
      const now = performance.now();
      if (!to) {
        to = cloud(preset.shape);
        from = to;
        upload(bufPosA, to.positions);
        upload(bufNorA, to.normals);
        upload(bufPosB, to.positions);
        upload(bufNorB, to.normals);
        anim.x = preset.x;
        anim.y = preset.y;
        anim.size = preset.size;
        morphStart = now - MORPH_SECONDS * 1000;
        split = preset.x * 2 - 1;
      } else if (preset.shape !== shape) {
        from = current(now);
        to = cloud(preset.shape);
        upload(bufPosA, from.positions);
        upload(bufNorA, from.normals);
        upload(bufPosB, to.positions);
        upload(bufNorB, to.normals);
        morphStart = now;
      }
      shape = preset.shape;
      target = preset;
      if (reduce) draw(now);
      else play();
    },
    stop() {
      pause();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
