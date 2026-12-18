/**
 * Shapes exchanged with the API's strategic-context endpoints. The API is the source
 * of truth for every rule (limits, required fields, deadlines); these types only
 * describe the wire format.
 */

export const STAGES = ["idea", "pre_seed", "seed", "series_a_plus"] as const;
export type Stage = (typeof STAGES)[number];

export const STAGE_LABELS: Record<Stage, string> = {
  idea: "Idea",
  pre_seed: "Pre-seed",
  seed: "Seed",
  series_a_plus: "Series A or later",
};

/** What each stage means, for founders who don't know the funding terms. */
export const STAGE_HINTS: Record<Stage, string> = {
  idea: "Nothing built yet",
  pre_seed: "Building, little or no funding",
  seed: "Some funding, first customers",
  series_a_plus: "Growing with a team",
};

export type StrategicContextDetails = {
  company_name: string;
  product_description: string;
  stage: Stage;
  team_size: number;
  primary_goal: string;
  goal_baseline: string;
  putting_off: string;
  goal_deadline: string | null;
  secondary_goals: string[];
  weekly_capacity_hours: number;
  constraints: string[];
  booked: string[];
  week_deadlines: string[];
};

export type StrategicContext = {
  id: string;
  status: "draft" | "confirmed";
  version: number;
  details: StrategicContextDetails;
  created_at: string;
  updated_at: string;
  confirmed_at: string | null;
};

/**
 * What the form submits. Values the founder typed are passed through as typed when
 * they are not obviously numbers, so the API (not the browser) decides what is valid.
 */
export type DetailsInput = {
  company_name: string;
  product_description: string;
  stage: string;
  team_size: number | string;
  primary_goal: string;
  goal_baseline: string;
  putting_off: string;
  goal_deadline: string | null;
  secondary_goals: string[];
  weekly_capacity_hours: number | string;
  constraints: string[];
  booked: string[];
  week_deadlines: string[];
};

export const FIELD_NAMES = [
  "company_name",
  "product_description",
  "stage",
  "team_size",
  "primary_goal",
  "goal_baseline",
  "goal_deadline",
  "weekly_capacity_hours",
  "booked",
  "week_deadlines",
  "putting_off",
  "constraints",
  "secondary_goals",
] as const;
export type FieldName = (typeof FIELD_NAMES)[number];

/** Raw form text, used to refill the form after a failed submission. */
export type FormValues = Record<FieldName, string>;
export type FieldErrors = Partial<Record<FieldName, string>>;

export const EMPTY_FORM_VALUES: FormValues = {
  company_name: "",
  product_description: "",
  stage: "",
  team_size: "",
  primary_goal: "",
  goal_baseline: "",
  goal_deadline: "",
  putting_off: "",
  secondary_goals: "",
  weekly_capacity_hours: "",
  constraints: "",
  booked: "",
  week_deadlines: "",
};

export function formValuesFromDetails(details: StrategicContextDetails): FormValues {
  return {
    company_name: details.company_name,
    product_description: details.product_description,
    stage: details.stage,
    team_size: String(details.team_size),
    primary_goal: details.primary_goal,
    goal_baseline: details.goal_baseline,
    goal_deadline: details.goal_deadline ?? "",
    putting_off: details.putting_off,
    secondary_goals: details.secondary_goals.join("\n"),
    weekly_capacity_hours: String(details.weekly_capacity_hours),
    constraints: details.constraints.join("\n"),
    booked: details.booked.join("\n"),
    week_deadlines: details.week_deadlines.join("\n"),
  };
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isContextId(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}
