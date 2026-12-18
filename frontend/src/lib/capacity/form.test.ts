import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  EMPTY_CAPACITY_VALUES,
  capacityValuesFromFormData,
  hoursValue,
  inputFor,
  placeFieldErrors,
  requestFromValues,
  type CapacityFormValues,
} from "./form.ts";

function launchpadForm(): FormData {
  const form = new FormData();
  form.set("week", " 2026-W49 ");
  form.set("existing_description_0", "Onboarding flow");
  form.set("existing_hours_0", "4");
  form.set("existing_description_2", "User interviews"); // row 1 left blank on purpose
  form.set("existing_hours_2", "5");
  form.set("existing_description_3", "Beta signup page");
  form.set("existing_hours_3", "3");
  form.set("proposal_description", "Backend migration");
  form.set("proposal_hours", "10");
  return form;
}

describe("requestFromValues", () => {
  test("LaunchPad form becomes the API request, skipping blank rows", () => {
    const { body, rowOfExisting } = requestFromValues(capacityValuesFromFormData(launchpadForm()), 2);

    assert.equal(body.context_version, 2);
    assert.equal(body.week, "2026-W49");
    assert.deepEqual(
      body.existing.map((c) => [c.id, c.description, c.estimated_hours, c.week]),
      [
        ["existing-1", "Onboarding flow", 4, "2026-W49"],
        ["existing-3", "User interviews", 5, "2026-W49"],
        ["existing-4", "Beta signup page", 3, "2026-W49"],
      ],
    );
    assert.deepEqual(rowOfExisting, [0, 2, 3]);
    assert.deepEqual(body.proposal, {
      id: "proposal",
      description: "Backend migration",
      estimated_hours: 10,
      week: "2026-W49",
    });
  });

  test("an empty form sends no existing commitments and lets the API reject the rest", () => {
    const { body } = requestFromValues(EMPTY_CAPACITY_VALUES, 2);

    assert.deepEqual(body.existing, []);
    assert.deepEqual(body.proposal, { id: "proposal", description: "", estimated_hours: null, week: "" });
  });

  test("a row with hours but no description is still sent, so the API can flag it", () => {
    const values: CapacityFormValues = {
      ...EMPTY_CAPACITY_VALUES,
      existing: EMPTY_CAPACITY_VALUES.existing.map((row, i) => (i === 4 ? { description: "", hours: "2" } : row)),
    };

    const { body, rowOfExisting } = requestFromValues(values, 2);

    assert.equal(body.existing.length, 1);
    assert.deepEqual(rowOfExisting, [4]);
  });
});

describe("hoursValue", () => {
  test("blank means no estimate", () => {
    assert.equal(hoursValue(""), null);
    assert.equal(hoursValue("   "), null);
  });

  test("decimals become numbers unchanged; the API decides what is valid", () => {
    assert.equal(hoursValue("2.25"), 2.25);
    assert.equal(hoursValue(".5"), 0.5);
    assert.equal(hoursValue("0.1"), 0.1);
    // Negative numbers stay numbers, so the API's message is about the range.
    assert.equal(hoursValue("-1"), -1);
    assert.equal(hoursValue("-0.5"), -0.5);
  });

  test("anything else is forwarded as text for the API to reject", () => {
    assert.equal(hoursValue("four"), "four");
    assert.equal(hoursValue("--1"), "--1");
    assert.equal(hoursValue("1e3"), "1e3");
  });
});

describe("placing API errors on inputs", () => {
  const rows = [0, 2, 3];

  test("maps paths to the right row even when rows were skipped", () => {
    assert.equal(inputFor("existing.1.estimated_hours", rows), "existing_hours_2");
    assert.equal(inputFor("existing.2.description", rows), "existing_description_3");
    assert.equal(inputFor("proposal.estimated_hours", rows), "proposal_hours");
    assert.equal(inputFor("proposal.id", rows), "proposal_description");
    assert.equal(inputFor("existing.0.week", rows), "week");
    assert.equal(inputFor("week", rows), "week");
  });

  test("errors without an input are kept for the form-level message", () => {
    const { fieldErrors, unplaced } = placeFieldErrors(
      [
        { field: "existing", message: "Too many items." },
        { field: "proposal.estimated_hours", message: "Use quarter hours." },
        { field: "existing.9.description", message: "Out of range." },
      ],
      rows,
    );

    assert.deepEqual(fieldErrors, { proposal_hours: "Use quarter hours." });
    assert.deepEqual(unplaced, ["Too many items.", "Out of range."]);
  });
});
