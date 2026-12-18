import assert from "node:assert/strict";
import { test } from "node:test";

import { SlidingWindow, tooManyMessage, visitorKey } from "./rate-limit.ts";

test("allows the limit, then refuses until the oldest run leaves the window", () => {
  const w = new SlidingWindow(3, 1000);
  assert.deepEqual(w.take("a", 0), { ok: true });
  assert.deepEqual(w.take("a", 100), { ok: true });
  assert.deepEqual(w.take("a", 200), { ok: true });
  assert.deepEqual(w.take("a", 300), { ok: false, retryAfterMs: 700 });
  assert.deepEqual(w.take("a", 1000), { ok: true });
});

test("visitors are counted apart", () => {
  const w = new SlidingWindow(1, 1000);
  assert.equal(w.take("a", 0).ok, true);
  assert.equal(w.take("b", 0).ok, true);
  assert.equal(w.take("a", 10).ok, false);
});

test("a refused run is not counted", () => {
  const w = new SlidingWindow(1, 1000);
  w.take("a", 0);
  w.take("a", 500);
  w.take("a", 900);
  assert.equal(w.take("a", 1001).ok, true);
});

test("the visitor is the first forwarded address, else the real ip, else nobody", () => {
  assert.equal(visitorKey("203.0.113.7, 10.0.0.1", null), "203.0.113.7");
  assert.equal(visitorKey(null, " 198.51.100.2 "), "198.51.100.2");
  assert.equal(visitorKey("", null), null);
  assert.equal(visitorKey(null, null), null);
});

test("the message says when to try again and that hand sorting still works", () => {
  assert.match(tooManyMessage(90_000), /about 2 min/);
  assert.match(tooManyMessage(1), /about 1 min/);
  assert.match(tooManyMessage(1), /sort the week yourself/);
});
