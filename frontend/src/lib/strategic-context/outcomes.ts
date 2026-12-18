/**
 * What a failed API call means for the founder, and how to say it truthfully.
 *
 * The key distinction: some failures prove the request never reached the API (nothing
 * changed), while a timeout, a dropped connection or a server error after a write leaves
 * the outcome unknown. Telling the founder "not saved" in the second case could be false,
 * so they are asked to check instead. Nothing here retries automatically.
 *
 * Pure functions with no imports, so they run under `node --test` without a bundler.
 */

/**
 * "assess" is a read-only capacity calculation and "review" an AI review or challenge:
 * they change nothing the founder owns (a review is kept in memory only so it can be
 * challenged). "decide" records the founder's decision on a review, so it is a write.
 */
export type Operation = "create" | "load" | "save" | "confirm" | "assess" | "review" | "plan" | "decide";

export type Failure =
  /** The connection was refused or the host did not resolve: the request was never sent. */
  | "unreachable"
  /** No answer within the client timeout. The API may still have applied the write. */
  | "timeout"
  /** The connection failed in some other way, possibly after the request was sent. */
  | "interrupted"
  /** The API answered with a 5xx status. */
  | "server_error"
  /** A success status, but a body we could not read. */
  | "unreadable"
  /** Any other unexpected status (4xx other than 404/409/422): the API refused it. */
  | "rejected";

// Error codes that mean the request never left this machine.
const NOT_SENT_CODES = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN"]);

function errorCode(value: unknown): string | null {
  if (typeof value !== "object" || value === null || !("code" in value)) return null;
  return typeof value.code === "string" ? value.code : null;
}

function neverSent(cause: unknown): boolean {
  if (NOT_SENT_CODES.has(errorCode(cause) ?? "")) return true;
  // Node tries each resolved address and reports an AggregateError if all are refused.
  if (cause instanceof AggregateError) {
    return cause.errors.length > 0 && cause.errors.every((e) => NOT_SENT_CODES.has(errorCode(e) ?? ""));
  }
  return false;
}

/** Classify an exception thrown by `fetch` (before any response arrived). */
export function classifyFetchError(error: unknown): Failure {
  if (error instanceof Error && error.name === "TimeoutError") return "timeout";
  if (error instanceof Error && neverSent(error.cause)) return "unreachable";
  return "interrupted";
}

/** Failures after which a write may or may not have been applied. */
export function isOutcomeUnknown(operation: Operation, failure: Failure): boolean {
  if (operation === "load" || operation === "assess" || operation === "review" || operation === "plan") return false;
  return failure === "timeout" || failure === "interrupted" || failure === "server_error" || failure === "unreadable";
}

const CAUSE: Record<Failure, string> = {
  unreachable: "the service that stores strategic contexts is not reachable right now",
  timeout: "the service that stores strategic contexts did not answer in time",
  interrupted: "the connection to the service that stores strategic contexts was interrupted",
  server_error: "the service that stores strategic contexts reported an error",
  unreadable: "the service's answer could not be read",
  rejected: "the service did not accept the request",
};

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function failureMessage(operation: Operation, failure: Failure): string {
  const cause = CAUSE[failure];

  if (operation === "load") {
    return `${sentence(cause)}, so this strategic context could not be loaded. Loading never changes it. Reload the page to try again.`;
  }
  if (operation === "assess") {
    return `${sentence(cause)}, so the capacity check could not run. The check stores nothing, so nothing was changed. Try again in a moment.`;
  }
  if (operation === "plan") {
    return `${sentence(cause)}, so the AI could not finish this step of your Monday Sort. It stores nothing, so nothing was changed. Try again in a moment.`;
  }
  if (operation === "review") {
    return `${sentence(cause)}, so the AI review could not finish. It changes nothing you entered, so nothing was changed. Try again in a moment.`;
  }

  if (isOutcomeUnknown(operation, failure)) {
    switch (operation) {
      case "create":
        // There is no id yet, so there is nothing to check. A second submission at worst
        // leaves an earlier, unused draft that nothing links to.
        return `We can't tell whether your draft was created: ${cause}. Your answers are still in the form, so you can submit again. If the first attempt did go through, it only left an unused draft behind.`;
      case "save":
        return `We can't tell whether your changes were saved: ${cause}. They are still in the form. Check the saved draft before saving again. If they were saved, a second save is refused rather than applied twice.`;
      case "confirm":
        return `We can't tell whether your confirmation was recorded: ${cause}. Check the saved draft to see whether it is confirmed before trying again.`;
      case "decide":
        return `We can't tell whether your decision was recorded: ${cause}. Reload the page to see. If it was, recording it again is refused rather than applied twice.`;
    }
  }

  switch (operation) {
    case "create":
      return `${sentence(cause)}, so your draft was not created. Your answers are still in the form. Try again in a moment.`;
    case "save":
      return `${sentence(cause)}, so your changes were not saved. They are still in the form. Try again in a moment.`;
    case "confirm":
      return `${sentence(cause)}, so your confirmation was not recorded. Try again in a moment.`;
    case "decide":
      return `${sentence(cause)}, so your decision was not recorded. Try again in a moment.`;
  }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/** Draft ids are the only key to a draft, so log lines carry a short prefix only. */
export function redactIds(text: string): string {
  return text.replace(UUID, (id) => `${id.slice(0, 8)}-[redacted]`);
}
