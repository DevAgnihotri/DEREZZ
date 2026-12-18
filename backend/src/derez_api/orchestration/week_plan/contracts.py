"""What the model must return for the Monday Sort. Strict, like the review contracts:
every field required, no extra keys, limits enforced by Python validators.

The sort is a four-role team (ADR-029). Each role has its own shape: TRON (analyst)
reads the load, CLU (strategist) links each task to the goal, RINZLER (skeptic)
argues for doing less, the team answer places every task, and QUORRA (verifier)
audits it with the review's ``VerifierFindings``.
"""

from typing import Annotated, Literal

from pydantic import AfterValidator

from derez_api.orchestration.review.contracts import (
    Contract,
    Items,
    Short,
    Text,
    _at_most,
)

PileName = Literal["this_week", "later", "drop"]
Impact = Literal["direct", "indirect", "none"]
# What a task is for the founder: company work, their own life (health, sport, family),
# a promise to someone else, or too vague to tell from the words given.
TaskKind = Literal["company", "personal", "promise", "unclear"]

MAX_ITEMS = 20


class EstimateGuess(Contract):
    id: str
    # A range and the likeliest point in it, in hours. Checked in Python: quarter hours,
    # low <= likely <= high.
    low_hours: float
    likely_hours: float
    high_hours: float
    # What the guess assumes the task involves, without inventing facts about the company.
    basis: Short


class EstimateGuesses(Contract):
    guesses: Annotated[list[EstimateGuess], AfterValidator(_at_most(MAX_ITEMS))]


# --- The sort team -------------------------------------------------------------------


class TaskLoad(Contract):
    id: str
    note: Text


def _question(value: str) -> str:
    value = value.strip()
    if len(value) > 200:
        raise ValueError("must be at most 200 characters")
    return value


class TaskReading(Contract):
    """TRON's reading of one task, from the founder's words: what it most likely is
    ("gym" is a gym session), what kind of thing it is, and, when the words are too vague
    to judge ("go"), the one question that would settle it. Empty when it is clear."""

    id: str
    meaning: Short
    kind: TaskKind
    question: Annotated[str, AfterValidator(_question)]


class WeekAnalystFindings(Contract):
    """TRON: how heavy the week is, which tasks weigh the most, where it breaks."""

    headline: Short
    load_reading: Text
    # Where the week is most likely to break: booked time, deadlines, heavy or
    # under-estimated tasks.
    pressure_points: Items
    # Notes on the tasks that shape the load; light tasks may be left out.
    tasks: Annotated[list[TaskLoad], AfterValidator(_at_most(MAX_ITEMS))]
    # Exactly one reading per task, so every agent works from what the task is.
    readings: Annotated[list[TaskReading], AfterValidator(_at_most(MAX_ITEMS))]


class GoalLink(Contract):
    id: str
    impact: Impact
    why: Text


class WeekStrategistFindings(Contract):
    """CLU: the company's bottleneck, what the week is for, how each task moves it."""

    headline: Short
    # The one thing limiting the company's progress toward the goal right now.
    bottleneck: Short
    focus: Short
    # The chain from this week's work to the goal: what must happen, in what order.
    reasoning: Text
    # Exactly one link per task.
    links: Annotated[list[GoalLink], AfterValidator(_at_most(MAX_ITEMS))]


class CutCase(Contract):
    id: str
    case: Text
    # What it would cost if letting this task go turns out to be wrong.
    risk_if_wrong: Short


class WeekSkepticFindings(Contract):
    """RINZLER: the case for doing less, and where the others are wrong."""

    headline: Short
    hard_question: Short
    # Where RINZLER disagrees with TRON or CLU, and why.
    challenge: Text
    # The tasks with the strongest case to wait or go; may be empty.
    cuts: Annotated[list[CutCase], AfterValidator(_at_most(MAX_ITEMS))]


class Placement(Contract):
    id: str
    pile: PileName
    reason: Text


class WeekSortDraft(Contract):
    placements: Annotated[list[Placement], AfterValidator(_at_most(MAX_ITEMS))]
    # The shape of the week, for the founder.
    summary: Text
    # How the team reached the sort, step by step, in order.
    reasoning: Items
    # Permission to let go: what deferring or dropping protects. No guilt.
    letting_go: Short
    # Signals during the week that should change the plan.
    watch_for: Items
