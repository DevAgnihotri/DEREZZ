/**
 * The prototype's scripted "AI": deterministic choices between fixed sample outputs.
 * Nothing here calls a model, scores text or computes hours. It picks which prepared
 * content to show.
 */

import {
  INITIAL_RECOMMENDATION,
  REVISED_RECOMMENDATION,
  SAMPLE_INITIATIVE,
  type InitiativeValues,
  type Recommendation,
  type Verdict,
} from "./scenario.ts";

export type InitiativeField = keyof InitiativeValues;
export type InitiativeErrors = Partial<Record<InitiativeField, string>>;

/** Form order, so focus can move to the first field with a problem. */
export const FIELD_ORDER: readonly InitiativeField[] = ["title", "description", "whyNow", "benefit", "effort", "evidence"];

const REQUIRED: Partial<Record<InitiativeField, string>> = {
  title: "Give the initiative a short name.",
  description: "Describe what the work involves.",
  whyNow: "Say why this needs doing now.",
  benefit: "Say what it should achieve.",
  effort: "Estimate the hours it needs this week.",
};

/** Input checks only: required fields, a title length and a plausible hour estimate. */
export function validateInitiative(values: InitiativeValues): InitiativeErrors {
  const errors: InitiativeErrors = {};
  for (const field of FIELD_ORDER) {
    const message = REQUIRED[field];
    if (message && !values[field].trim()) errors[field] = message;
  }
  if (!errors.title && values.title.trim().length > 80) errors.title = "Keep the name under 80 characters.";
  const effort = values.effort.trim();
  if (!errors.effort) {
    const hours = Number(effort);
    if (!/^\d+(\.\d+)?$/.test(effort) || hours < 0.25 || hours > 80) {
      errors.effort = "Enter hours as a number from 0.25 to 80.";
    }
  }
  return errors;
}

/**
 * Fields that differ from the sample initiative. The scripted review only knows the
 * sample, so the review screen names these instead of pretending to analyse them.
 */
export function editedFields(values: InitiativeValues): InitiativeField[] {
  return FIELD_ORDER.filter((field) => values[field].trim() !== SAMPLE_INITIATIVE[field].trim());
}

/**
 * The one scripted counterevidence case: the backend blocks beta signups. It needs a
 * mention of signing up and of something going wrong; anything else leaves the verdict.
 */
const SIGNUP = /\b(sign[\s-]?ups?|sign(ing|s)?[\s-]?up|register|registration|onboard\w*|log[\s-]?in|join)\b/i;
const BLOCKED =
  /\b(block\w*|fail\w*|break\w*|broken|can['’]?t|cannot|unable|errors?|down|time[sd]?[\s-]?out|timing out|crash\w*|los(e|es|ing|t)|stuck|never)\b/i;

export function recognisesSignupBlocker(text: string): boolean {
  return SIGNUP.test(text) && BLOCKED.test(text);
}

export type ChallengeResult = { text: string; outcome: "revised" | "unchanged" };

export function challenge(text: string): ChallengeResult {
  return { text: text.trim(), outcome: recognisesSignupBlocker(text) ? "revised" : "unchanged" };
}

export function recommendationFor(result: ChallengeResult | null): Recommendation {
  return result?.outcome === "revised" ? REVISED_RECOMMENDATION : INITIAL_RECOMMENDATION;
}

export type DecisionRelation = "accepted" | "overridden";

export function relationOf(recommended: Verdict, chosen: Verdict): DecisionRelation {
  return recommended === chosen ? "accepted" : "overridden";
}

export type Outcome = {
  capacity: { headline: string; detail: string; state: "unchanged" | "fits" | "over" };
  nextSteps: readonly string[];
};

/** What the founder's choice means for the fixed week, and a suggested next step. */
export function outcomeFor(chosen: Verdict, recommendation: Recommendation): Outcome {
  const signupsBlocked = recommendation.id === "revised";
  if (chosen === "DO" && signupsBlocked) {
    return {
      capacity: {
        state: "fits",
        headline: "15 h of 15 h planned",
        detail: "The onboarding flow (4 h) and the beta signup page (3 h) pause this week to make room for the 10 h migration.",
      },
      nextSteps: [
        "Confirm the failure: try one signup yourself and read the registration errors.",
        "Tell your co-founder the onboarding flow and signup page are paused this week.",
        "Re-run the review if the migration overruns its 10 h.",
      ],
    };
  }
  if (chosen === "DO") {
    return {
      capacity: {
        state: "over",
        headline: "22 h planned against 15 h: 7 h over",
        detail: "To stay within the week, 7 h of existing beta work must pause. Otherwise the week is overcommitted.",
      },
      nextSteps: [
        "Choose which 7 h of existing work to pause before starting.",
        "Write down why the migration beats beta recruitment this week.",
        "Revisit at the end of the week: did the beta work suffer?",
      ],
    };
  }
  const unchanged = {
    state: "unchanged" as const,
    headline: "12 h of 15 h planned, 3 h free",
    detail: "The current commitments stay as they are. The migration's 10 h are not added.",
  };
  if (signupsBlocked) {
    return {
      capacity: unchanged,
      nextSteps: [
        "Signups are still blocked, by your report. Look for a fix that fits in the 3 h free.",
        chosen === "DROP"
          ? "Record why the migration is off the plan, and what would bring it back."
          : "Set a date to revisit the migration if the smaller fix does not hold.",
      ],
    };
  }
  return {
    capacity: unchanged,
    nextSteps:
      chosen === "DROP"
        ? [
            "Remove the migration from the plan.",
            "Note what would bring it back: blocked signups, or a hard deadline from your provider.",
          ]
        : [
            "Revisit after reaching 20 beta users, or sooner if the backend starts blocking signups.",
            "Keep this week's 12 h on the onboarding flow, user interviews and the signup page.",
          ],
  };
}
