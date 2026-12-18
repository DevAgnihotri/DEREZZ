"""Commitments and weekly capacity: the deterministic core behind every later review.

Everything here is a pure function of its inputs. It computes facts about hours (what is
allocated, what is left, what a proposal would need) and says how certain each figure
is. It does not judge whether a commitment is worth doing: no DO / DEFER / DROP verdict
is produced, and no commitment is ever changed or removed. Those are the founder's calls.

Units: effort is held as whole **minutes of founder time in one ISO week**. Founders
enter hours in quarter-hour steps; 15-minute multiples keep every sum exact (no floating
point) and convert back to hours that binary floats represent exactly (k / 4).
"""

import re
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from enum import StrEnum
from uuid import UUID

from derez_api.domain.errors import (
    CommitmentValidationError,
    ContextNotConfirmedError,
    FieldProblem,
    VersionConflictError,
)
from derez_api.domain.strategic_context import ContextStatus, StrategicContext

MINUTES_PER_HOUR = 60
# Estimates are entered in quarter hours: finer precision would be false precision.
EFFORT_STEP_MINUTES = 15
EFFORT_STEP_HOURS = Decimal("0.25")
# A commitment cannot need more founder time than a week has.
MAX_COMMITMENT_HOURS = 168
MAX_EXISTING_COMMITMENTS = 25
MAX_COMMITMENT_ID_LENGTH = 40
MAX_COMMITMENT_DESCRIPTION_LENGTH = 200
# [0-9], not \d: \d matches any Unicode decimal digit even in a str pattern.
_ISO_WEEK = re.compile(r"(?P<year>[0-9]{4})-W(?P<week>[0-9]{2})")


class CommitmentStatus(StrEnum):
    """Existing work already taken on, versus the new thing being considered."""

    COMMITTED = "committed"
    PROPOSED = "proposed"


class Bound(StrEnum):
    """How a figure relates to the true value when some estimates are missing."""

    EXACT = "exact"
    AT_LEAST = "at_least"
    AT_MOST = "at_most"


class Balance(StrEnum):
    SURPLUS = "surplus"
    EXACT_FIT = "exact_fit"
    SHORTFALL = "shortfall"
    # Some existing work has no estimate, and the known part fits: it may or may not.
    UNDETERMINED = "undetermined"


class Completeness(StrEnum):
    COMPLETE = "complete"
    # Some existing commitments have no estimate: figures are bounds, not exact values.
    PARTIAL = "partial"
    # The proposal has no estimate: its effect on capacity cannot be calculated.
    INSUFFICIENT = "insufficient"


@dataclass(frozen=True, slots=True, order=True)
class PlanningWeek:
    """An ISO 8601 week, the planning period for commitments and capacity."""

    year: int
    week: int

    def __post_init__(self) -> None:
        # Raises ValueError for weeks that do not exist (e.g. week 53 of most years).
        date.fromisocalendar(self.year, self.week, 1)

    @classmethod
    def parse(cls, text: str) -> "PlanningWeek":
        """Parse ``YYYY-Www`` (for example ``2026-W49``); raise ``ValueError`` otherwise.

        Only ASCII digits count. ``str.isdigit`` and ``int`` also accept other scripts'
        numerals (``"٢٠٢٦"`` parses as 2026), which would let lookalike text through.
        """
        match = _ISO_WEEK.fullmatch(text)
        if match is None:
            raise ValueError("expected YYYY-Www")
        return cls(int(match["year"]), int(match["week"]))

    @property
    def monday(self) -> date:
        return date.fromisocalendar(self.year, self.week, 1)

    def __str__(self) -> str:
        return f"{self.year:04d}-W{self.week:02d}"


@dataclass(frozen=True, slots=True)
class Commitment:
    """A piece of work and the founder's estimate of the time it needs in one week.

    ``estimated_minutes`` is ``None`` when the founder has no estimate yet. That is
    recorded as missing information, never replaced with a guess.
    """

    id: str
    description: str
    estimated_minutes: int | None
    week: PlanningWeek
    status: CommitmentStatus


@dataclass(frozen=True, slots=True)
class Figure:
    minutes: int
    bound: Bound


@dataclass(frozen=True, slots=True)
class CapacityFigures:
    """The arithmetic, with how certain each number is. All values are non-negative."""

    capacity: Figure
    existing_allocated: Figure
    # Free time before the proposal. Never negative: an excess shows up as overage.
    remaining: Figure
    existing_overage: Figure
    proposal: Figure | None
    proposed_total: Figure | None
    balance: Balance | None
    # Size of the surplus or shortfall (0 for an exact fit). A shortfall always equals
    # existing_overage + added_shortfall.
    balance_amount: Figure | None
    # How much the proposal itself adds to the time over capacity. Existing overload is
    # reported separately (existing_overage) and never attributed to the proposal.
    added_shortfall: Figure | None
    # Least existing work that would have to be displaced, reduced or rescheduled for the
    # total to fit. ``None`` when no amount of displacement can make it fit.
    minimum_displacement: Figure | None
    # The part of the proposal that exceeds the whole week's capacity on its own: it
    # remains even if all existing work is displaced. Exact; 0 when the proposal fits.
    unavoidable_shortfall: Figure | None
    proposal_exceeds_capacity: bool | None
    completeness: Completeness


@dataclass(frozen=True, slots=True)
class CapacityAssessment:
    context_id: UUID
    context_version: int
    week: PlanningWeek
    existing: tuple[Commitment, ...]
    proposal: Commitment
    figures: CapacityFigures
    unestimated: tuple[str, ...]
    explanation: tuple[str, ...]
    assumptions: tuple[str, ...]
    not_assessed: tuple[str, ...]


def minutes_from_hours(hours: Decimal) -> int:
    """Convert an hours estimate to minutes; it must be a whole number of quarter hours."""
    minutes = hours * MINUTES_PER_HOUR
    if minutes != minutes.to_integral_value() or int(minutes) % EFFORT_STEP_MINUTES:
        raise ValueError("hours must be a multiple of 0.25")
    return int(minutes)


def hours_from_minutes(minutes: int) -> Decimal:
    """Exact hours for display and the API (15-minute steps give at most two decimals)."""
    return Decimal(minutes) / MINUTES_PER_HOUR


def format_hours(minutes: int) -> str:
    value = hours_from_minutes(minutes).normalize()
    return f"{value:f} h"


# --- The arithmetic -----------------------------------------------------------------


def calculate(
    capacity_minutes: int,
    existing_minutes: Sequence[int | None],
    proposal_minutes: int | None,
) -> CapacityFigures:
    """Compute capacity figures. ``None`` means "no estimate".

    Missing existing estimates can only add hours, so the known sum is a lower bound on
    the allocation; every figure carries the matching bound instead of pretending to be
    exact. A missing proposal estimate leaves its effect uncalculated.
    """
    if capacity_minutes < 0 or (proposal_minutes is not None and proposal_minutes < 0):
        raise ValueError("minutes must not be negative")
    if any(m is not None and m < 0 for m in existing_minutes):
        raise ValueError("minutes must not be negative")

    known = sum(m for m in existing_minutes if m is not None)
    partial = any(m is None for m in existing_minutes)

    def figure(value: int, unknown_work_raises_it: bool) -> Figure:
        if not partial:
            return Figure(value, Bound.EXACT)
        if unknown_work_raises_it:
            return Figure(value, Bound.AT_LEAST)
        # Unknown work can only lower this value; 0 cannot go lower, so it is exact.
        return Figure(value, Bound.AT_MOST if value > 0 else Bound.EXACT)

    capacity = Figure(capacity_minutes, Bound.EXACT)
    allocated = figure(known, unknown_work_raises_it=True)
    remaining = figure(max(capacity_minutes - known, 0), unknown_work_raises_it=False)
    overage = figure(max(known - capacity_minutes, 0), unknown_work_raises_it=True)

    if proposal_minutes is None:
        return CapacityFigures(
            capacity=capacity,
            existing_allocated=allocated,
            remaining=remaining,
            existing_overage=overage,
            proposal=None,
            proposed_total=None,
            balance=None,
            balance_amount=None,
            added_shortfall=None,
            minimum_displacement=None,
            unavoidable_shortfall=None,
            proposal_exceeds_capacity=None,
            completeness=Completeness.INSUFFICIENT,
        )

    total = known + proposal_minutes
    shortfall = max(total - capacity_minutes, 0)
    surplus = max(capacity_minutes - total, 0)
    already_over = max(known - capacity_minutes, 0)
    # shortfall = already_over + added, with 0 <= added <= proposal_minutes.
    added = shortfall - already_over
    unavoidable = max(proposal_minutes - capacity_minutes, 0)

    balance: Balance
    amount: Figure
    if shortfall > 0:
        # Unknown work can only deepen a shortfall that the known work already causes.
        balance, amount = Balance.SHORTFALL, figure(shortfall, unknown_work_raises_it=True)
    elif partial:
        # "At most 0 h" of a non-negative amount is exactly 0 h: say so.
        balance, amount = (
            Balance.UNDETERMINED,
            Figure(surplus, Bound.AT_MOST if surplus > 0 else Bound.EXACT),
        )
    elif surplus > 0:
        balance, amount = Balance.SURPLUS, Figure(surplus, Bound.EXACT)
    else:
        balance, amount = Balance.EXACT_FIT, Figure(0, Bound.EXACT)

    # Unknown work can only raise the added shortfall, but never beyond the proposal's own
    # hours: once it reaches them, it is exact.
    added_figure = (
        Figure(added, Bound.EXACT)
        if added == proposal_minutes
        else figure(added, unknown_work_raises_it=True)
    )
    # Only existing work can be displaced. When the proposal fits within capacity on its
    # own, displacing ``shortfall`` of existing work (never more than exists) makes the
    # total fit. When it does not, no displacement is enough: report that instead of a
    # figure that would suggest otherwise.
    displacement = None if unavoidable > 0 else figure(shortfall, unknown_work_raises_it=True)

    return CapacityFigures(
        capacity=capacity,
        existing_allocated=allocated,
        remaining=remaining,
        existing_overage=overage,
        proposal=Figure(proposal_minutes, Bound.EXACT),
        proposed_total=figure(total, unknown_work_raises_it=True),
        balance=balance,
        balance_amount=amount,
        added_shortfall=added_figure,
        minimum_displacement=displacement,
        unavoidable_shortfall=Figure(unavoidable, Bound.EXACT),
        proposal_exceeds_capacity=unavoidable > 0,
        completeness=Completeness.PARTIAL if partial else Completeness.COMPLETE,
    )


# --- Explanation --------------------------------------------------------------------

_BOUND_WORDS = {Bound.EXACT: "", Bound.AT_LEAST: "at least ", Bound.AT_MOST: "at most "}


def _say(value: Figure) -> str:
    """Words for a figure. "At least 0 h" says nothing, so it is phrased as unknown."""
    if value.bound is Bound.AT_LEAST and value.minutes == 0:
        return "an unknown amount (0 h from the estimates given)"
    return f"{_BOUND_WORDS[value.bound]}{format_hours(value.minutes)}"


def _explain(
    figures: CapacityFigures, existing: Sequence[Commitment], proposal: Commitment
) -> tuple[str, ...]:
    """Plain sentences that show the working, generated from the figures above."""
    lines = [f"Weekly capacity from the confirmed strategic context: {_say(figures.capacity)}."]

    estimated = [c for c in existing if c.estimated_minutes is not None]
    unestimated = len(existing) - len(estimated)
    if not existing:
        lines.append("No existing commitments were entered, so nothing is allocated yet.")
    elif not estimated:
        lines.append(
            "None of the existing commitments has an estimate, so the time they take is not known."
        )
    else:
        parts = " + ".join(format_hours(c.estimated_minutes or 0) for c in estimated)
        working = f" ({parts})" if len(estimated) > 1 else ""
        lines.append(f"Existing commitments take {_say(figures.existing_allocated)}{working}.")
    if unestimated:
        lines.append(
            f"{unestimated} existing commitment(s) have no estimate, so the figures below "
            "are bounds rather than exact values."
        )

    overage = figures.existing_overage
    if overage.minutes > 0:
        lines.append(
            f"Before the proposal, existing commitments already exceed capacity by "
            f"{_say(overage)}; no time remains."
        )
    else:
        lines.append(f"Remaining before the proposal: {_say(figures.remaining)}.")

    if figures.proposal is None or figures.proposed_total is None:
        lines.append(
            f'The proposal "{proposal.description}" has no estimate, so its effect on '
            "capacity cannot be calculated. Add an estimate to see it."
        )
        return tuple(lines)

    lines.append(
        f'The proposal "{proposal.description}" needs {_say(figures.proposal)}, '
        f"bringing the total to {_say(figures.proposed_total)}."
    )
    amount = figures.balance_amount
    added = figures.added_shortfall
    if figures.balance is Balance.SHORTFALL and amount is not None and added is not None:
        if overage.minutes > 0:
            lines.append(
                f"That is a shortfall of {_say(amount)} against capacity: {_say(overage)} "
                f"was already over before the proposal, and the proposal adds {_say(added)}."
            )
        else:
            lines.append(
                f"That is a shortfall of {_say(amount)} against capacity, all of it added "
                "by the proposal."
            )
        unavoidable = figures.unavoidable_shortfall
        if figures.minimum_displacement is not None:
            lines.append(
                f"For everything to fit, {_say(figures.minimum_displacement)} of existing "
                "work would have to be displaced, reduced or rescheduled. Which work, if "
                "any, is the founder's decision."
            )
        elif unavoidable is not None:
            lines.append(
                f"The proposal alone needs {_say(unavoidable)} more than the whole week's "
                f"capacity, so displacing existing work cannot make it fit: even with all "
                f"existing work displaced, {_say(unavoidable)} would still be missing."
            )
    elif figures.balance is Balance.EXACT_FIT:
        lines.append("That uses exactly the full capacity, with nothing to spare.")
    elif figures.balance is Balance.SURPLUS and amount is not None:
        lines.append(f"That fits, with {_say(amount)} to spare.")
    elif figures.balance is Balance.UNDETERMINED and amount is not None:
        spare = f"with {_say(amount)} to spare" if amount.minutes > 0 else "with nothing to spare"
        lines.append(
            f"The estimated work fits {spare}, but the unestimated commitments could "
            "push it over; whether the proposal fits is not known."
        )
    return tuple(lines)


_ASSUMPTIONS = (
    "Hours are the founder's own estimates; they have not been checked against time "
    "actually spent.",
    "Capacity is the founder's weekly hours from the confirmed strategic context; other "
    "team members' time is not included.",
    "Every commitment is assumed to need its estimated hours within the assessed week.",
)

_NOT_ASSESSED = (
    "Whether the proposal advances the current goal.",
    "Which existing commitments, if any, should be displaced.",
    "A DO / DEFER / DROP recommendation: capacity alone does not decide strategy, and "
    "the founder makes the final decision.",
)


# --- Assessment ---------------------------------------------------------------------


def _validate(week: PlanningWeek, existing: Sequence[Commitment], proposal: Commitment) -> None:
    problems: list[FieldProblem] = []
    seen: set[str] = set()
    entries = [(f"existing.{i}", c) for i, c in enumerate(existing)]
    entries.append(("proposal", proposal))
    for path, commitment in entries:
        key = commitment.id.casefold()
        if key in seen:
            problems.append(FieldProblem(f"{path}.id", "Each commitment needs a unique id."))
        seen.add(key)
        if commitment.week != week:
            problems.append(
                FieldProblem(
                    f"{path}.week",
                    "This commitment is planned for a different week than the one being assessed.",
                )
            )
    if problems:
        raise CommitmentValidationError(tuple(problems))


def assess_capacity(
    context: StrategicContext,
    *,
    expected_context_version: int,
    week: PlanningWeek,
    existing: Sequence[Commitment],
    proposal: Commitment,
) -> CapacityAssessment:
    """Assess a proposal against a confirmed strategic context's weekly capacity.

    Only confirmed context counts as the founder's stated reality. The version the caller
    reviewed must match, so the result always names the exact context it was based on.
    Nothing is stored or modified.
    """
    if context.status is not ContextStatus.CONFIRMED:
        raise ContextNotConfirmedError(context.id)
    if context.version != expected_context_version:
        raise VersionConflictError(expected=expected_context_version, current=context.version)
    _validate(week, existing, proposal)

    existing = tuple(existing)
    figures = calculate(
        context.details.weekly_capacity_hours * MINUTES_PER_HOUR,
        [c.estimated_minutes for c in existing],
        proposal.estimated_minutes,
    )
    unestimated = tuple(c.id for c in (*existing, proposal) if c.estimated_minutes is None)
    return CapacityAssessment(
        context_id=context.id,
        context_version=context.version,
        week=week,
        existing=existing,
        proposal=proposal,
        figures=figures,
        unestimated=unestimated,
        explanation=_explain(figures, existing, proposal),
        assumptions=_ASSUMPTIONS,
        not_assessed=_NOT_ASSESSED,
    )
