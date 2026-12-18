import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  classifyFetchError,
  failureMessage,
  isOutcomeUnknown,
  redactIds,
  type Failure,
  type Operation,
} from "./outcomes.ts";

const WRITES: Operation[] = ["create", "save", "confirm"];
const UNCERTAIN: Failure[] = ["timeout", "interrupted", "server_error", "unreadable"];

function withCode(code: string): Error {
  return Object.assign(new Error(code), { code });
}

function fetchFailed(cause: unknown): TypeError {
  return new TypeError("fetch failed", { cause });
}

describe("classifyFetchError", () => {
  test("a timeout is a timeout", () => {
    assert.equal(classifyFetchError(new DOMException("timed out", "TimeoutError")), "timeout");
  });

  test("a refused connection or unknown host means the request was never sent", () => {
    assert.equal(classifyFetchError(fetchFailed(withCode("ECONNREFUSED"))), "unreachable");
    assert.equal(classifyFetchError(fetchFailed(withCode("ENOTFOUND"))), "unreachable");
    assert.equal(
      classifyFetchError(fetchFailed(new AggregateError([withCode("ECONNREFUSED"), withCode("ECONNREFUSED")]))),
      "unreachable",
    );
  });

  test("a reset or unknown failure may have happened after sending", () => {
    assert.equal(classifyFetchError(fetchFailed(withCode("ECONNRESET"))), "interrupted");
    assert.equal(
      classifyFetchError(fetchFailed(new AggregateError([withCode("ECONNREFUSED"), withCode("ECONNRESET")]))),
      "interrupted",
    );
    assert.equal(classifyFetchError(new Error("boom")), "interrupted");
    assert.equal(classifyFetchError("not an error"), "interrupted");
  });
});

describe("timeouts and other uncertain write failures", () => {
  for (const operation of WRITES) {
    for (const failure of UNCERTAIN) {
      test(`${operation} + ${failure}: outcome unknown, never claims "not saved"`, () => {
        assert.equal(isOutcomeUnknown(operation, failure), true);
        const message = failureMessage(operation, failure);
        assert.match(message, /can't tell whether/);
        assert.doesNotMatch(message, /\bnot (saved|created|recorded)\b|have not been saved/);
      });
    }
  }

  test("save and confirm point the founder to a check; create says resubmitting is safe", () => {
    assert.match(failureMessage("save", "timeout"), /Check the saved draft/);
    assert.match(failureMessage("confirm", "timeout"), /Check the saved draft/);
    assert.match(failureMessage("create", "timeout"), /submit again/);
  });
});

describe("failures that prove nothing changed", () => {
  test("an unreachable API means the write did not happen", () => {
    assert.equal(isOutcomeUnknown("save", "unreachable"), false);
    assert.match(failureMessage("create", "unreachable"), /draft was not created/);
    assert.match(failureMessage("save", "unreachable"), /changes were not saved/);
    assert.match(failureMessage("confirm", "unreachable"), /confirmation was not recorded/);
  });

  test("a rejected request is not uncertain", () => {
    assert.equal(isOutcomeUnknown("confirm", "rejected"), false);
  });
});

describe("loading a draft", () => {
  test("load failures talk about loading, never saving", () => {
    for (const failure of ["unreachable", "timeout", "interrupted", "server_error", "unreadable", "rejected"] as const) {
      assert.equal(isOutcomeUnknown("load", failure), false);
      const message = failureMessage("load", failure);
      assert.match(message, /could not be loaded/);
      assert.doesNotMatch(message, /sav(e|ing)\b/i);
      // Also used for confirmed contexts (the capacity page): never call them drafts.
      assert.doesNotMatch(message, /draft/i);
    }
  });
});

describe("capacity check (read-only)", () => {
  test("never reports an unknown outcome, and says nothing was changed", () => {
    for (const failure of ["unreachable", "timeout", "interrupted", "server_error", "unreadable", "rejected"] as const) {
      assert.equal(isOutcomeUnknown("assess", failure), false);
      const message = failureMessage("assess", failure);
      assert.match(message, /capacity check could not run/);
      assert.match(message, /nothing was changed/);
      assert.doesNotMatch(message, /can't tell/);
      assert.doesNotMatch(message, /draft/i);
    }
  });
});

describe("AI review (read-only)", () => {
  test("never reports an unknown outcome, and says nothing was changed", () => {
    for (const failure of ["unreachable", "timeout", "interrupted", "server_error", "unreadable", "rejected"] as const) {
      assert.equal(isOutcomeUnknown("review", failure), false);
      const message = failureMessage("review", failure);
      assert.match(message, /AI review could not finish/);
      assert.match(message, /nothing was changed/);
      assert.doesNotMatch(message, /can't tell/);
    }
  });
});

describe("redactIds", () => {
  test("keeps only an 8-character prefix of a draft id", () => {
    const id = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f";
    const redacted = redactIds(`/strategic-contexts/${id}/confirmation`);
    assert.equal(redacted, "/strategic-contexts/3f2a9c1e-[redacted]/confirmation");
    assert.ok(!redacted.includes(id));
  });

  test("leaves paths without ids alone", () => {
    assert.equal(redactIds("/strategic-contexts"), "/strategic-contexts");
  });
});
