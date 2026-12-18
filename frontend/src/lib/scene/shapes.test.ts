import assert from "node:assert/strict";
import { test } from "node:test";

import { presetFor, sampleShape, seeded, SHAPES } from "./shapes.ts";

const N = 4000;

test("every form has exactly the requested number of finite points and unit normals", () => {
  for (const name of SHAPES) {
    const { positions, normals } = sampleShape(name, N);
    assert.equal(positions.length, N * 3, name);
    assert.equal(normals.length, N * 3, name);
    for (let i = 0; i < N; i++) {
      const p = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
      assert.ok(p.every(Number.isFinite), `${name} point ${i}`);
      const len = Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]);
      assert.ok(Math.abs(len - 1) < 1e-4, `${name} normal ${i} has length ${len}`);
    }
  }
});

test("every form fits the scene's frame (radius under 1.5)", () => {
  for (const name of SHAPES) {
    const { positions } = sampleShape(name, N);
    let max = 0;
    for (let i = 0; i < N; i++) {
      max = Math.max(max, Math.hypot(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]));
    }
    assert.ok(max < 1.5, `${name} reaches ${max}`);
    assert.ok(max > 0.8, `${name} is too small: ${max}`);
  }
});

test("a form is the same on every visit", () => {
  assert.deepEqual(sampleShape("torus", 50).positions, sampleShape("torus", 50).positions);
  assert.notDeepEqual(sampleShape("torus", 50).positions, sampleShape("sphere", 50).positions);
});

test("the seeded generator stays in [0, 1)", () => {
  const rand = seeded(3);
  for (let i = 0; i < 1000; i++) {
    const v = rand();
    assert.ok(v >= 0 && v < 1);
  }
});

test("each page gets its form; text-heavy pages keep it dim at the edge", () => {
  assert.equal(presetFor("/", false).shape, "stack");
  assert.equal(presetFor("/", false).mode, "hero");
  assert.equal(presetFor("/how-it-works", false).shape, "rings");
  assert.equal(presetFor("/week/abc", false).shape, "stack");
  assert.equal(presetFor("/intake", false).shape, "cube");
  assert.equal(presetFor("/intake/abc/capacity", false).shape, "stack");
  assert.equal(presetFor("/review/abc", false).shape, "octa");
  assert.equal(presetFor("/demo/review", false).shape, "torus");
  for (const path of ["/intake", "/intake/abc", "/review/abc", "/demo"]) {
    const preset = presetFor(path, false);
    assert.equal(preset.mode, "ambient", path);
    assert.ok(preset.opacity <= 0.4, path);
    assert.ok(preset.x >= 0.9 && preset.y >= 0.8, path);
  }
  assert.equal(presetFor("/", true).x, 0.5);
});
