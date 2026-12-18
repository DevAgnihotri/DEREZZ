"""The founder's final decision on an AI-reviewed initiative (Milestone 3.3).

Pure rules, no I/O. The AI's verdict is a proposal; this module checks the founder's own
choice and works out its effect on the week with the existing capacity arithmetic
(``capacity.calculate``), so the hours shown with a decision come from the same engine as
the review. Nothing here changes a commitment: pausing work is recorded as the founder's
plan, not carried out.
"""

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import datetime
from enum import StrEnum
from typing import Literal

from derez_api.domain.capacity import (
    Balance,
    Bound,
    CapacityAssessment,
    Figure,
    calculate,
    format_hours,
)
from derez_api.domain.errors import FieldProblem, RuleViolationError

Verdict = Literal["DO", "DEFER", "DROP"]

MAX_REASON_LENGTH = 1000
MIN_REASON_LENGTH = 3


class PlanState(StrEnum):
    # Every estimate is known and the planned work fits the week.
    FITS = "fits"
    # The known work alone is more than the week holds.
    OVER = "over"
    # Some estimate is missing, so whether it fits cannot be known.
    UNKNOWN = "unknown"


@dataclass(frozen=True, slots=True)
class DecisionPlan:
    """The week as the founder decided it: existing work kept, plus the initiative if DO.

    Every figure comes from ``capacity.calculate``; bounds say when missing estimates
    make a figure a lower or upper limit rather than an exact value.
    """

    verdict: Verdict
    paused_ids: tuple[str, ...]
    paused: Figure
    capacity: Figure
    planned: Figure
    free: Figure
    over: Figure
    state: PlanState
    unestimated: tuple[str, ...]

    @property
    def feasible(self) -> bool:
        return self.state is PlanState.FITS


@dataclass(frozen=True, slots=True)
class FounderDecision:
    """What the founder chose. Recorded as theirs, separate from any AI proposal."""

    verdict: Verdict
    follows_ai: bool
    ai_verdict: Verdict
    reason: str | None
    plan: DecisionPlan
    acknowledged_over_capacity: bool
    recorded_at: datetime


class DecisionValidationError(RuleViolationError):
    def __init__(self, problems: tuple[FieldProblem, ...]) -> None:
        super().__init__("The decision breaks one or more rules.", problems)


def _same_ids(a: Sequence[str], b: Sequence[str]) -> bool:
    return {i.casefold() for i in a} == {i.casefold() for i in b}


def follows_ai(
    verdict: Verdict,
    paused_ids: Sequence[str],
    *,
    ai_verdict: Verdict,
    ai_paused_ids: Sequence[str],
) -> bool:
    """True when the founder takes the AI's proposal as it stands (same verdict and, for
    DO, the same work paused). Anything else is an override."""
    return verdict == ai_verdict and _same_ids(paused_ids, ai_paused_ids)


def plan_decision(
    assessment: CapacityAssessment, *, verdict: Verdict, paused_ids: Sequence[str]
) -> DecisionPlan:
    """The decided week's capacity, computed by the engine's own arithmetic."""
    wanted = {i.casefold() for i in paused_ids}
    kept = [c for c in assessment.existing if c.id.casefold() not in wanted]
    paused = [c for c in assessment.existing if c.id.casefold() in wanted]
    initiative = assessment.proposal.estimated_minutes if verdict == "DO" else 0
    f = calculate(
        assessment.figures.capacity.minutes, [c.estimated_minutes for c in kept], initiative
    )

    unestimated = tuple(c.id for c in kept if c.estimated_minutes is None)
    if f.proposed_total is None or f.balance is None or f.balance_amount is None:
        # DO with no estimate for the initiative: only the kept work can be counted.
        unestimated = (*unestimated, assessment.proposal.id)
        planned = Figure(f.existing_allocated.minutes, Bound.AT_LEAST)
        over, free = f.existing_overage, f.remaining
    else:
        planned = f.proposed_total
        shortfall = f.balance is Balance.SHORTFALL
        over = f.balance_amount if shortfall else Figure(0, Bound.EXACT)
        free = Figure(0, Bound.EXACT) if shortfall else f.balance_amount

    if over.minutes > 0:
        state = PlanState.OVER
    elif not unestimated:
        state = PlanState.FITS
    else:
        state = PlanState.UNKNOWN
    return DecisionPlan(
        verdict=verdict,
        paused_ids=tuple(c.id for c in paused),
        paused=Figure(sum(c.estimated_minutes or 0 for c in paused), Bound.EXACT),
        capacity=f.capacity,
        planned=planned,
        free=free,
        over=over,
        state=state,
        unestimated=unestimated,
    )


_BOUND = {Bound.EXACT: "", Bound.AT_LEAST: "at least ", Bound.AT_MOST: "at most "}


def _say(figure: Figure) -> str:
    return f"{_BOUND[figure.bound]}{format_hours(figure.minutes)}"


def describe_plan(plan: DecisionPlan) -> str:
    """One plain sentence about the decided week, worded by code rather than the model."""
    planned = f"{_say(plan.planned)} planned of {_say(plan.capacity)}"
    if plan.state is PlanState.OVER:
        return (
            f"Over capacity: {planned}, {_say(plan.over)} too much. This week is not "
            "feasible as decided."
        )
    if plan.state is PlanState.UNKNOWN:
        return (
            f"Cannot be confirmed: {planned}, but some work has no estimate "
            f"({', '.join(plan.unestimated)}). Treat the week as not yet feasible."
        )
    if plan.free.minutes == 0:
        return f"Fits exactly: {planned}, nothing to spare."
    return f"Fits: {planned}, {_say(plan.free)} free."


def check_decision(
    assessment: CapacityAssessment,
    *,
    verdict: Verdict,
    paused_ids: Sequence[str],
    reason: str | None,
    acknowledge_over_capacity: bool,
    ai_verdict: Verdict,
    ai_paused_ids: Sequence[str],
) -> DecisionPlan:
    """Validate the founder's decision and return its plan; raise on a broken rule.

    - Paused work must be existing commitments, and only a DO pauses anything.
    - An override (anything but the AI's proposal as it stands) needs a reason.
    - A DO that the engine cannot show fits needs an explicit acknowledgement. It is still
      recorded, and never presented as a feasible week.
    """
    problems: list[FieldProblem] = []
    known = {c.id.casefold() for c in assessment.existing}
    unknown = sorted({i for i in paused_ids if i.casefold() not in known})
    if unknown:
        problems.append(
            FieldProblem("paused_commitment_ids", "Choose only work from this review's list.")
        )
    if len({i.casefold() for i in paused_ids}) != len(paused_ids):
        problems.append(FieldProblem("paused_commitment_ids", "Each item may be paused once."))
    if verdict != "DO" and paused_ids:
        problems.append(
            FieldProblem("paused_commitment_ids", "Only a decision to do it pauses other work.")
        )

    overriding = not follows_ai(
        verdict, paused_ids, ai_verdict=ai_verdict, ai_paused_ids=ai_paused_ids
    )
    text = (reason or "").strip()
    if overriding and len(text) < MIN_REASON_LENGTH:
        problems.append(FieldProblem("reason", "Say why you are deciding differently from the AI."))
    if problems:
        raise DecisionValidationError(tuple(problems))

    plan = plan_decision(assessment, verdict=verdict, paused_ids=paused_ids)
    if verdict == "DO" and not plan.feasible and not acknowledge_over_capacity:
        raise DecisionValidationError(
            (
                FieldProblem(
                    "acknowledge_over_capacity",
                    "This plan does not fit your week, or cannot be shown to. Confirm you "
                    "want to record it anyway.",
                ),
            )
        )
    return plan
