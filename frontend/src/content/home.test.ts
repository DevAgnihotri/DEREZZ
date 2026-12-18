import assert from "node:assert/strict";
import { test } from "node:test";

import { homeBox, homeWeekTotal, mondayExample } from "./home.ts";

const all = mondayExample.tasks.map((t) => t.id);

test("the home box adds up only the tasks dropped in", () => {
  assert.equal(homeWeekTotal([]), 0);
  assert.equal(homeWeekTotal(["calls", "signup"]), 7);
  assert.equal(homeWeekTotal(all), 24);
});

test("the home box says when the week is empty, fits or is over", () => {
  assert.equal(homeBox([], false).status.tone, "neutral");
  assert.deepEqual(homeBox(["calls"], false).status, { text: "4 of 15 h · fits", tone: "fit" });
  assert.equal(homeBox(["calls"], false).text, "Room for 11 more hours.");
  assert.deepEqual(homeBox(all, false).status, { text: "24 of 15 h · 9 h over", tone: "over" });
  assert.equal(homeBox(all, false).text, "9 hours over. Something has to go.");
});

test("sorting keeps this week's tasks and names what waits and what goes", () => {
  const sorted = homeBox(all, true);
  assert.deepEqual(sorted.status, { text: "12 of 15 h · it fits", tone: "fit" });
  assert.equal(sorted.text, "It fits. Later: Rebuild the backend. Dropped: Redesign the logo.");
  assert.equal(homeBox(["logo"], true).status.text, "0 of 15 h · it fits");
});
