import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { COMMITMENTS, EXAMPLE_COUNTEREVIDENCE, HOURS, PAUSED_IDS, SAMPLE_INITIATIVE } from "./scenario.ts";
import {
  challenge,
  editedFields,
  outcomeFor,
  recognisesSignupBlocker,
  recommendationFor,
  relationOf,
  validateInitiative,
} from "./simulate.ts";

describe("scenario constants", () => {
  // Guards the fixed demo against drifting from the figures the capacity API returns
  // for these inputs (e2e/capacity.spec.ts). The prototype itself never adds hours up.
  test("match the LaunchPad AI capacity check", () => {
    assert.equal(COMMITMENTS.reduce((sum, c) => sum + c.hours, 0), HOURS.committed);
    assert.equal(HOURS.capacity - HOURS.committed, HOURS.remaining);
    assert.equal(HOURS.committed + HOURS.proposal, HOURS.plannedWithProposal);
    assert.equal(HOURS.plannedWithProposal - HOURS.capacity, HOURS.shortfall);
    const paused = COMMITMENTS.filter((c) => PAUSED_IDS.includes(c.id)).reduce((sum, c) => sum + c.hours, 0);
    assert.equal(paused, HOURS.displacement);
    assert.equal(HOURS.plannedWithProposal - paused, HOURS.plannedAfterPause);
    assert.equal(HOURS.committed - paused, HOURS.keptAfterPause);
  });
});

describe("initiative form", () => {
  const empty = { title: "", description: "", whyNow: "", benefit: "", effort: "", evidence: "" };

  test("requires every field except evidence", () => {
    assert.deepEqual(Object.keys(validateInitiative(empty)), ["title", "description", "whyNow", "benefit", "effort"]);
    assert.deepEqual(validateInitiative(SAMPLE_INITIATIVE), {});
  });

  test("accepts plausible hour estimates only", () => {
    for (const effort of ["0.25", "10", "80", "2.5"]) {
      assert.equal(validateInitiative({ ...SAMPLE_INITIATIVE, effort }).effort, undefined, effort);
    }
    for (const effort of ["0", "0.1", "81", "ten", "-3", "1e2"]) {
      assert.ok(validateInitiative({ ...SAMPLE_INITIATIVE, effort }).effort, effort);
    }
  });

  test("names the fields that differ from the sample the script was written for", () => {
    assert.deepEqual(editedFields(SAMPLE_INITIATIVE), []);
    assert.deepEqual(editedFields({ ...SAMPLE_INITIATIVE, title: "New API", effort: "6" }), ["title", "effort"]);
  });
});

describe("scripted re-evaluation", () => {
  test("recognises counterevidence that the backend blocks signups", () => {
    for (const text of [
      EXAMPLE_COUNTEREVIDENCE,
      "The current backend blocks beta signups",
      "People can't sign up, registration fails",
      "signup page crashes on submit",
    ]) {
      assert.equal(recognisesSignupBlocker(text), true, text);
    }
  });

  test("anything else leaves the recommendation unchanged", () => {
    for (const text of ["We raised a seed round", "Signups are going well", "The backend is slow sometimes", ""]) {
      assert.equal(recognisesSignupBlocker(text), false, text);
    }
    assert.equal(recommendationFor(challenge("Investors asked about it")).verdict, "DEFER");
    assert.equal(recommendationFor(null).verdict, "DEFER");
    assert.equal(recommendationFor(challenge(EXAMPLE_COUNTEREVIDENCE)).verdict, "DO");
  });
});

describe("founder decision", () => {
  test("is the founder's own: accepted or overridden against the sample", () => {
    assert.equal(relationOf("DEFER", "DEFER"), "accepted");
    assert.equal(relationOf("DEFER", "DO"), "overridden");
  });

  test("capacity outcome follows the choice and the scenario", () => {
    const initial = recommendationFor(null);
    const revised = recommendationFor(challenge(EXAMPLE_COUNTEREVIDENCE));
    assert.equal(outcomeFor("DEFER", initial).capacity.state, "unchanged");
    assert.equal(outcomeFor("DROP", revised).capacity.state, "unchanged");
    assert.equal(outcomeFor("DO", initial).capacity.state, "over");
    assert.equal(outcomeFor("DO", revised).capacity.state, "fits");
  });
});
