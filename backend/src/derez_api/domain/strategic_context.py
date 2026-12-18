"""Strategic context: the founder's picture of the company, goal and weekly capacity.

Later reviews may only reason from *confirmed* context, so this module owns the rules
for turning founder input into a draft, revising that draft, and confirming it. Only
an explicit confirmation of the exact version the founder reviewed makes it final.
"""

from dataclasses import dataclass, replace
from datetime import UTC, date, datetime, timedelta
from enum import StrEnum
from uuid import UUID

from derez_api.domain.errors import (
    AlreadyConfirmedError,
    ContextValidationError,
    FieldProblem,
    VersionConflictError,
)

# Input limits are business rules; the API schemas import them so there is one source.
MAX_COMPANY_NAME_LENGTH = 100
MAX_PRODUCT_DESCRIPTION_LENGTH = 500
MAX_GOAL_LENGTH = 200
# Answers about the goal: where the founder stands, why it matters now, what blocks it.
MAX_GOAL_NOTE_LENGTH = 300
MAX_LIST_ITEM_LENGTH = 200
MAX_SECONDARY_GOALS = 3
MAX_CONSTRAINTS = 5
# What already takes the founder's week (meetings, a job, promises) and this week's hard
# deadlines: enough lines to describe a real week, few enough to stay a summary.
MAX_BOOKED = 8
MAX_WEEK_DEADLINES = 5
MIN_TEAM_SIZE = 1
MAX_TEAM_SIZE = 1000
# Hours the founder can put into the company in a typical week. Whole hours keep the
# later capacity maths exact; above 100 h a week the number is not a plan.
MIN_WEEKLY_CAPACITY_HOURS = 1
MAX_WEEKLY_CAPACITY_HOURS = 100
# A goal more than five years out is not a "current" goal.
MAX_GOAL_HORIZON = timedelta(days=5 * 366)
# goal_deadline is a calendar date with no time zone, and the API does not know the
# founder's. Civil time spans UTC-12:00 to UTC+14:00 (26 hours), so at any instant two
# or three calendar dates are "today" somewhere. A deadline counts as past only if it is past
# in every time zone, and the horizon is measured from the latest local date.
EARLIEST_UTC_OFFSET = timedelta(hours=-12)
LATEST_UTC_OFFSET = timedelta(hours=14)


class Stage(StrEnum):
    IDEA = "idea"
    PRE_SEED = "pre_seed"
    SEED = "seed"
    SERIES_A_PLUS = "series_a_plus"


class ContextStatus(StrEnum):
    DRAFT = "draft"
    CONFIRMED = "confirmed"


@dataclass(frozen=True, slots=True)
class StrategicContextDetails:
    """What the founder told us. Field limits are enforced at the API boundary."""

    company_name: str
    product_description: str
    stage: Stage
    team_size: int
    primary_goal: str
    goal_deadline: date | None
    secondary_goals: tuple[str, ...]
    weekly_capacity_hours: int
    constraints: tuple[str, ...]
    # Where the founder stands on the goal today, in their words ("6 paying walkers").
    goal_baseline: str
    # What the founder keeps putting off, and why: the work the week most needs to face.
    putting_off: str
    # What already takes this week's time outside focused work: meetings, a job, classes,
    # promises to people. Context for the agents; the hours are in weekly_capacity_hours.
    booked: tuple[str, ...] = ()
    # Hard deadlines that land this week, in the founder's words.
    week_deadlines: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class StrategicContext:
    id: UUID
    status: ContextStatus
    version: int
    details: StrategicContextDetails
    created_at: datetime
    updated_at: datetime
    confirmed_at: datetime | None


def _unique(items: tuple[str, ...], *, exclude: str = "") -> tuple[str, ...]:
    """Drop repeats (case-insensitive), keeping the founder's order and first spelling."""
    seen = {exclude.casefold()} if exclude else set()
    kept: list[str] = []
    for item in items:
        key = item.casefold()
        if key not in seen:
            seen.add(key)
            kept.append(item)
    return tuple(kept)


def local_dates(now: datetime) -> tuple[date, date]:
    """The earliest and latest calendar dates in use anywhere on Earth at ``now``."""
    if now.tzinfo is None:
        raise ValueError("now must be timezone-aware")
    utc_now = now.astimezone(UTC)
    return (utc_now + EARLIEST_UTC_OFFSET).date(), (utc_now + LATEST_UTC_OFFSET).date()


def normalise_details(
    details: StrategicContextDetails, *, now: datetime
) -> StrategicContextDetails:
    """Apply cross-field and date rules, returning the details the draft will hold.

    Duplicates are removed rather than rejected because the founder reviews the draft
    before confirming it, so the change is visible. A deadline outside the allowed
    window is rejected because guessing a replacement would put words in their mouth.
    The window is time-zone tolerant (see ``EARLIEST_UTC_OFFSET``), so a founder's own
    "today" is never rejected as past, wherever they are.
    """
    problems: list[FieldProblem] = []
    deadline = details.goal_deadline
    if deadline is not None:
        earliest_today, latest_today = local_dates(now)
        if deadline < earliest_today:
            problems.append(FieldProblem("goal_deadline", "The deadline is in the past."))
        elif deadline > latest_today + MAX_GOAL_HORIZON:
            problems.append(
                FieldProblem("goal_deadline", "The deadline must be within five years.")
            )
    if problems:
        raise ContextValidationError(tuple(problems))

    return replace(
        details,
        secondary_goals=_unique(details.secondary_goals, exclude=details.primary_goal),
        constraints=_unique(details.constraints),
        booked=_unique(details.booked),
        week_deadlines=_unique(details.week_deadlines),
    )


def new_draft(
    details: StrategicContextDetails, *, context_id: UUID, now: datetime
) -> StrategicContext:
    return StrategicContext(
        id=context_id,
        status=ContextStatus.DRAFT,
        version=1,
        details=normalise_details(details, now=now),
        created_at=now,
        updated_at=now,
        confirmed_at=None,
    )


def _require_current_draft(context: StrategicContext, expected_version: int) -> None:
    if context.status is ContextStatus.CONFIRMED:
        raise AlreadyConfirmedError(context.id)
    if context.version != expected_version:
        raise VersionConflictError(expected=expected_version, current=context.version)


def revise_draft(
    context: StrategicContext,
    details: StrategicContextDetails,
    *,
    expected_version: int,
    now: datetime,
) -> StrategicContext:
    """Replace the draft's details. Only the version the founder was looking at may change."""
    _require_current_draft(context, expected_version)
    return replace(
        context,
        version=context.version + 1,
        details=normalise_details(details, now=now),
        updated_at=now,
    )


def confirm(context: StrategicContext, *, expected_version: int, now: datetime) -> StrategicContext:
    """Record the founder's explicit confirmation of exactly the version they reviewed."""
    _require_current_draft(context, expected_version)
    return replace(
        context,
        status=ContextStatus.CONFIRMED,
        version=context.version + 1,
        updated_at=now,
        confirmed_at=now,
    )
