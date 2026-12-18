/**
 * Map the capacity form to the API request and the API's field errors back to inputs.
 * Input mapping only: no hours are added up or compared here; the API does all maths.
 * Type-only imports, so `node --test` can run this file directly.
 */

import type { AssessmentRequest, CommitmentIn } from "./types";

export const EXISTING_ROWS = 6;
export const PROPOSAL_ID = "proposal";

export type RowValues = { description: string; hours: string };
export type CapacityFormValues = { week: string; existing: RowValues[]; proposal: RowValues };
export type CapacityFieldErrors = Record<string, string>;

const EMPTY_ROW: RowValues = { description: "", hours: "" };

export const EMPTY_CAPACITY_VALUES: CapacityFormValues = {
  week: "",
  existing: Array.from({ length: EXISTING_ROWS }, () => EMPTY_ROW),
  proposal: EMPTY_ROW,
};

export const existingField = (kind: "description" | "hours", row: number) => `existing_${kind}_${row}`;

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
}

export function capacityValuesFromFormData(formData: FormData): CapacityFormValues {
  return {
    week: text(formData, "week"),
    existing: Array.from({ length: EXISTING_ROWS }, (_, row) => ({
      description: text(formData, existingField("description", row)),
      hours: text(formData, existingField("hours", row)),
    })),
    proposal: {
      description: text(formData, "proposal_description"),
      hours: text(formData, "proposal_hours"),
    },
  };
}

/**
 * Blank means "no estimate"; a plain decimal (negative ones too) becomes a number;
 * anything else is sent as typed. Negatives are sent as numbers so the API can say what
 * is wrong with them ("Enter 0 or more.") rather than that they are not numbers.
 */
export function hoursValue(raw: string): number | string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  return /^-?(\d{1,3}(\.\d{1,6})?|\.\d{1,6})$/.test(trimmed) ? Number(trimmed) : trimmed;
}

const isBlank = (row: RowValues) => row.description.trim() === "" && row.hours.trim() === "";

export type MappedRequest = {
  body: AssessmentRequest;
  /** existing[i] in the request came from form row rowOfExisting[i]. */
  rowOfExisting: number[];
};

export function requestFromValues(values: CapacityFormValues, contextVersion: number): MappedRequest {
  const week = values.week.trim();
  const commitment = (id: string, row: RowValues): CommitmentIn => ({
    id,
    description: row.description,
    estimated_hours: hoursValue(row.hours),
    // The form plans one week, so every commitment belongs to it.
    week,
  });
  const rowOfExisting: number[] = [];
  const existing: CommitmentIn[] = [];
  values.existing.forEach((row, index) => {
    if (isBlank(row)) return;
    rowOfExisting.push(index);
    existing.push(commitment(`existing-${index + 1}`, row));
  });
  return {
    body: { context_version: contextVersion, week, existing, proposal: commitment(PROPOSAL_ID, values.proposal) },
    rowOfExisting,
  };
}

/** The form input an API field path belongs to, or null if it has none. */
export function inputFor(apiField: string, rowOfExisting: readonly number[]): string | null {
  const parts = apiField.split(".");
  if (parts[0] === "week") return "week";
  const leaf = parts[parts.length - 1];
  if (leaf === "week") return "week";
  const kind = leaf === "estimated_hours" ? "hours" : leaf === "description" || leaf === "id" ? "description" : null;
  if (kind === null) return null;
  if (parts[0] === "proposal" && parts.length === 2) return `proposal_${kind}`;
  if (parts[0] === "existing" && parts.length === 3) {
    const row = rowOfExisting[Number(parts[1])];
    return row === undefined ? null : existingField(kind, row);
  }
  return null;
}

export function placeFieldErrors(
  fields: readonly { field: string; message: string }[],
  rowOfExisting: readonly number[],
): { fieldErrors: CapacityFieldErrors; unplaced: string[] } {
  const fieldErrors: CapacityFieldErrors = {};
  const unplaced: string[] = [];
  for (const { field, message } of fields) {
    const input = inputFor(field, rowOfExisting);
    if (input === null) unplaced.push(message);
    else fieldErrors[input] ??= message;
  }
  return { fieldErrors, unplaced };
}
