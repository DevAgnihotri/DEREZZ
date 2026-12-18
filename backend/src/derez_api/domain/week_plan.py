"""The Monday Sort's arithmetic: one week's tasks in three piles against capacity.

Pure and deterministic. Every total comes from the capacity engine's ``calculate``, so
missing estimates are bounds ("at least"), never guessed zeros. A task with no pile yet
is *unsorted*. Nothing is stored; the founder's placements are inputs, never changed.
"""

from collections.abc import Sequence
from dataclasses import dataclass, replace
from enum import StrEnum
from uuid import UUID

from derez_api.domain.capacity import (
    MAX_COMMITMENT_DESCRIPTION_LENGTH,
    MINUTES_PER_HOUR,
    Bound,
    Figure,
    calculate,
)
from derez_api.domain.errors import (
    CommitmentValidationError,
    ContextNotConfirmedError,
    FieldProblem,
    VersionConflictError,
)
from derez_api.domain.strategic_context import ContextStatus, StrategicContext

MAX_PLAN_ITEMS = 20
MAX_TITLE_LENGTH = MAX_COMMITMENT_DESCRIPTION_LENGTH
# A line in the founder's words: what the task is, or why it matters to them.
MAX_NOTE_LENGTH = 200


class Pile(StrEnum):
    THIS_WEEK = "this_week"
    LATER = "later"
    DROP = "drop"


@dataclass(frozen=True, slots=True)
class PlanItem:
    id: str
    title: str
    # Founder-confirmed hours, in minutes. An AI guess never arrives here unconfirmed.
    estimated_minutes: int | None
    pile: Pile | None
    # The founder's own words on what the task is or why it matters ("Julie's launch, I
    # promised her"). The agents weigh it before hours or goal fit.
    note: str = ""
    # The founder says this has to happen this week. The sort must keep it in This week;
    # code checks that, not the model.
    must: bool = False


@dataclass(frozen=True, slots=True)
class WeekPlanFigures:
    capacity: Figure
    # Everything on the list, before sorting.
    all_work: Figure
    all_over: Figure
    # The This week pile against capacity.
    this_week: Figure
    this_week_free: Figure
    this_week_over: Figure
    later: Figure
    drop: Figure
    unsorted: Figure
    # True or False when known; None while an estimate in This week is missing and the
    # known hours fit, so the answer depends on the unknown work.
    fits: bool | None


@dataclass(frozen=True, slots=True)
class WeekPlanAssessment:
    context_id: UUID
    context_version: int
    items: tuple[PlanItem, ...]
    figures: WeekPlanFigures
    unestimated: tuple[str, ...]
    unsorted: tuple[str, ...]


def _minutes(items: Sequence[PlanItem]) -> list[int | None]:
    return [i.estimated_minutes for i in items]


def _pile_total(items: Sequence[PlanItem]) -> Figure:
    # A capacity of zero turns "allocated" into a plain (bounded) sum.
    return calculate(0, _minutes(items), None).existing_allocated


def week_plan_figures(capacity_minutes: int, items: Sequence[PlanItem]) -> WeekPlanFigures:
    everything = calculate(capacity_minutes, _minutes(items), None)
    this_week_items = [i for i in items if i.pile is Pile.THIS_WEEK]
    this_week = calculate(capacity_minutes, _minutes(this_week_items), None)
    over = this_week.existing_overage
    if over.minutes > 0:
        fits: bool | None = False
    elif over.bound is Bound.EXACT:
        fits = True
    else:
        fits = None
    return WeekPlanFigures(
        capacity=everything.capacity,
        all_work=everything.existing_allocated,
        all_over=everything.existing_overage,
        this_week=this_week.existing_allocated,
        this_week_free=this_week.remaining,
        this_week_over=over,
        later=_pile_total([i for i in items if i.pile is Pile.LATER]),
        drop=_pile_total([i for i in items if i.pile is Pile.DROP]),
        unsorted=_pile_total([i for i in items if i.pile is None]),
        fits=fits,
    )


def _validate(items: Sequence[PlanItem], *, require_estimates: bool) -> None:
    problems: list[FieldProblem] = []
    seen: set[str] = set()
    for index, item in enumerate(items):
        key = item.id.casefold()
        if key in seen:
            problems.append(FieldProblem(f"items.{index}.id", "Each task needs a unique id."))
        seen.add(key)
        if require_estimates and item.estimated_minutes is None:
            problems.append(
                FieldProblem(
                    f"items.{index}.estimated_hours",
                    "Confirm or enter the hours for this task before sorting.",
                )
            )
    if problems:
        raise CommitmentValidationError(tuple(problems))


def check_context(context: StrategicContext, expected_version: int) -> None:
    """Only a confirmed context at the version the founder reviewed counts."""
    if context.status is not ContextStatus.CONFIRMED:
        raise ContextNotConfirmedError(context.id)
    if context.version != expected_version:
        raise VersionConflictError(expected=expected_version, current=context.version)


def assess_week_plan(
    context: StrategicContext,
    *,
    expected_context_version: int,
    items: Sequence[PlanItem],
    require_estimates: bool = False,
) -> WeekPlanAssessment:
    """Totals for a list of tasks and their piles. Stores and changes nothing."""
    check_context(context, expected_context_version)
    _validate(items, require_estimates=require_estimates)
    items = tuple(items)
    return WeekPlanAssessment(
        context_id=context.id,
        context_version=context.version,
        items=items,
        figures=week_plan_figures(context.details.weekly_capacity_hours * MINUTES_PER_HOUR, items),
        unestimated=tuple(i.id for i in items if i.estimated_minutes is None),
        unsorted=tuple(i.id for i in items if i.pile is None),
    )


def with_piles(items: Sequence[PlanItem], piles: dict[str, Pile]) -> tuple[PlanItem, ...]:
    """The same tasks with proposed piles; the founder's hours and words are untouched."""
    return tuple(replace(i, pile=piles.get(i.id.casefold(), i.pile)) for i in items)


def check_must_fit(context: StrategicContext, items: Sequence[PlanItem]) -> None:
    """Must-do tasks have to fit the week on their own, or no sort can keep them all.

    Said before any model call, in the founder's terms, so they can unpin one or change an
    estimate instead of waiting for a sort that cannot succeed.
    """
    must = [i for i in items if i.must and i.estimated_minutes is not None]
    needed = sum(i.estimated_minutes or 0 for i in must)
    capacity = context.details.weekly_capacity_hours * MINUTES_PER_HOUR
    if needed > capacity:
        hours = needed / MINUTES_PER_HOUR
        raise CommitmentValidationError(
            (
                FieldProblem(
                    "items",
                    f"Your must-do tasks alone need {hours:g} h, more than the "
                    f"{context.details.weekly_capacity_hours} h you have this week. Unpin one "
                    "or change an estimate, then sort again.",
                ),
            )
        )
