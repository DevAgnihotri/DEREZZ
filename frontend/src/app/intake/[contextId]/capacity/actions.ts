import { assessCapacity } from "@/lib/strategic-context/api-client";
import {
  capacityValuesFromFormData,
  placeFieldErrors,
  requestFromValues,
  type CapacityFieldErrors,
  type CapacityFormValues,
} from "@/lib/capacity/form";
import type { CapacityAssessment } from "@/lib/capacity/types";
import { isContextId } from "@/lib/strategic-context/types";

/**
 * Capacity check. A public POST endpoint like every Server Action, so its bound id and
 * version are re-validated. It only asks the API to calculate: nothing is stored or
 * changed, and the founder's input is always handed back so the form keeps it.
 */

export type CapacityState = {
  values: CapacityFormValues | null;
  fieldErrors: CapacityFieldErrors;
  message: string | null;
  assessment: CapacityAssessment | null;
  /** Counts completed checks, so the form can tell a repeated identical result apart. */
  run: number;
};

function isVersion(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 1;
}

export async function assessCapacityAction(
  contextId: string,
  contextVersion: number,
  previous: CapacityState,
  formData: FormData,
): Promise<CapacityState> {
  const values = capacityValuesFromFormData(formData);
  const previousRun = Number.isSafeInteger(previous?.run) ? previous.run : 0;
  const run = previousRun + 1;
  if (!isContextId(contextId) || !isVersion(contextVersion)) {
    return {
      values,
      fieldErrors: {},
      message: "This request was not valid. Reload the page and try again.",
      assessment: null,
      run,
    };
  }

  const { body, rowOfExisting } = requestFromValues(values, contextVersion);
  const result = await assessCapacity(contextId, body);
  if (result.ok) return { values, fieldErrors: {}, message: null, assessment: result.data, run };

  if (result.kind === "validation") {
    const { fieldErrors, unplaced } = placeFieldErrors(result.fields, rowOfExisting);
    const message = [result.message, ...unplaced].join(" ");
    return { values, fieldErrors, message, assessment: null, run };
  }

  let message = result.message;
  if (result.kind === "not_found") {
    message =
      "This setup can't be found. The link may be wrong, or the server was reset.";
  } else if (result.code === "context_not_confirmed") {
    message = "Confirm this strategic context before checking commitments against it.";
  } else if (result.code === "version_conflict") {
    message = "The strategic context changed since this page loaded. Reload the page and check again.";
  }
  return { values, fieldErrors: {}, message, assessment: null, run };
}
