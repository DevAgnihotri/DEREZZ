/**
 * Words for the capacity result. Display only: every number comes from the API, and
 * nothing here adds, subtracts or compares hours (ADR-003). Choosing which API figure to
 * show, and how to phrase its bound, is presentation.
 * Type-only imports, so `node --test` can run this file directly.
 */

import type { Balance, CapacityAssessment, Figure } from "./types";

const BOUND_PREFIX: Record<Figure["bound"], string> = { exact: "", at_least: "at least ", at_most: "at most " };

/** "At least 0 h" says nothing useful: the API gives 0 with unknown work still to add. */
export function figureText(figure: Figure | null): string {
  if (figure === null) return "Cannot be calculated";
  if (figure.bound === "at_least" && figure.hours === 0) return "Unknown (0 h estimated)";
  return `${BOUND_PREFIX[figure.bound]}${figure.hours} h`;
}

const BALANCE_LABEL: Record<Balance, string> = {
  surplus: "Spare after the proposal",
  exact_fit: "Exact fit",
  shortfall: "Total over capacity",
  undetermined: "Fit cannot be determined yet",
};

export type ResultRow = { label: string; value: string };

export function resultRows(assessment: CapacityAssessment): ResultRow[] {
  const f = assessment.figures;
  const rows: ResultRow[] = [
    { label: "Weekly capacity", value: figureText(f.capacity) },
    { label: "Existing commitments", value: figureText(f.existing_allocated) },
    { label: "Remaining before the proposal", value: figureText(f.remaining) },
  ];
  // Shown whenever existing work is, or may be, over capacity before the proposal.
  if (f.existing_overage.hours > 0 || f.existing_overage.bound !== "exact") {
    rows.push({ label: "Already over capacity before the proposal", value: figureText(f.existing_overage) });
  }
  rows.push(
    { label: "Proposed commitment", value: figureText(f.proposal) },
    { label: "Total with the proposal", value: figureText(f.proposed_total) },
  );
  if (f.balance !== null) {
    rows.push({
      label: BALANCE_LABEL[f.balance],
      value: f.balance === "undetermined" ? "Needs the missing estimates" : figureText(f.balance_amount),
    });
  }
  if (f.balance === "shortfall" || f.balance === "undetermined") {
    rows.push({ label: "Over capacity added by the proposal", value: figureText(f.added_shortfall) });
  }
  if (f.unavoidable_shortfall !== null && f.unavoidable_shortfall.hours > 0) {
    rows.push(
      { label: "Proposal alone exceeds the whole week by", value: figureText(f.unavoidable_shortfall) },
      { label: "Existing work to displace for it to fit", value: "None would be enough" },
    );
  } else if (f.minimum_displacement !== null) {
    rows.push({ label: "Existing work to displace for it to fit", value: figureText(f.minimum_displacement) });
  }
  return rows;
}

/** Short text for the polite live region after each completed check. */
export function resultAnnouncement(assessment: CapacityAssessment): string {
  const f = assessment.figures;
  const summary =
    f.balance === null
      ? "The proposal has no estimate, so its effect cannot be calculated."
      : `${BALANCE_LABEL[f.balance]}: ${
          f.balance === "undetermined" ? "needs the missing estimates" : figureText(f.balance_amount)
        }.`;
  return `Capacity facts updated for week ${assessment.week}. ${summary}`;
}

export const STALE_ANNOUNCEMENT =
  "Inputs changed. The capacity facts below describe the previous inputs until you check again.";

export const DESCRIPTION_LABEL = "What is the work?";
export const HOURS_LABEL = "Hours this week";

/**
 * Labels for one commitment's inputs. The visible text is the same on every row; the
 * accessible name adds the row in front of it, so each name is unique and still contains
 * the visible words (WCAG 2.5.3, label in name).
 */
export function commitmentLabels(row: number | "proposal"): { group: string; description: string; hours: string } {
  const group = row === "proposal" ? "Proposed commitment" : `Existing commitment ${row + 1}`;
  return { group, description: `${group}: ${DESCRIPTION_LABEL}`, hours: `${group}: ${HOURS_LABEL}` };
}
