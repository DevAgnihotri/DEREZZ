import { FIELD_NAMES, type DetailsInput, type FormValues } from "./types";

/**
 * Turn submitted form fields into the API request body. This is input mapping only
 * (text → list, digits → number); it applies no business rules. Anything that does
 * not parse is forwarded unchanged so the API rejects it with a field-level message.
 */

function text(formData: FormData, name: string): string {
  const value = formData.get(name);
  // A crafted request could send a file instead of text; treat it as empty.
  return typeof value === "string" ? value : "";
}

function lines(value: string): string[] {
  return value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function wholeNumberOrText(value: string): number | string {
  const trimmed = value.trim();
  return /^\d{1,6}$/.test(trimmed) ? Number(trimmed) : trimmed;
}

export function formValuesFromFormData(formData: FormData): FormValues {
  return Object.fromEntries(FIELD_NAMES.map((name) => [name, text(formData, name)])) as FormValues;
}

export function detailsFromFormValues(values: FormValues): DetailsInput {
  const deadline = values.goal_deadline.trim();
  return {
    company_name: values.company_name,
    product_description: values.product_description,
    stage: values.stage,
    team_size: wholeNumberOrText(values.team_size),
    primary_goal: values.primary_goal,
    goal_baseline: values.goal_baseline,
    putting_off: values.putting_off,
    goal_deadline: deadline === "" ? null : deadline,
    secondary_goals: lines(values.secondary_goals),
    weekly_capacity_hours: wholeNumberOrText(values.weekly_capacity_hours),
    constraints: lines(values.constraints),
    booked: lines(values.booked),
    week_deadlines: lines(values.week_deadlines),
  };
}
