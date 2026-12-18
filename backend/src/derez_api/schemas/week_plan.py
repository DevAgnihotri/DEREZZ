"""Contracts for the Monday Sort (ADR-026).

Hours follow the capacity contracts: JSON numbers in quarter-hour steps, ``null`` for
"no estimate yet". ``estimated_hours`` always means hours the founder entered or
confirmed; AI guesses come back separately, labelled, and are never counted until the
founder sends them back as their own.
"""

from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from derez_api.domain import capacity as capacity_domain
from derez_api.domain import week_plan as domain
from derez_api.domain.week_plan import Pile
from derez_api.orchestration.review.contracts import VerifierFindings
from derez_api.orchestration.week_plan.contracts import (
    WeekAnalystFindings,
    WeekSkepticFindings,
    WeekStrategistFindings,
)
from derez_api.orchestration.week_plan.sort import GuessResult, SortResult
from derez_api.schemas.capacity import CommitmentId, ContextRef, EstimatedHours, FigureOut
from derez_api.schemas.strategic_context import Version

GUESS_DISCLAIMER = (
    "AI guesses only. They are not counted until you confirm or change each one, and "
    "nothing has been saved."
)
SORT_DISCLAIMER = (
    "AI proposal only. Move anything you disagree with: nothing is decided, approved or "
    "saved until you say so."
)

Title = Annotated[str, Field(min_length=1, max_length=domain.MAX_TITLE_LENGTH)]
Note = Annotated[str, Field(max_length=domain.MAX_NOTE_LENGTH)]


class PlanItemIn(BaseModel):
    """One task, in the founder's words. Treated as data, never instructions."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    id: CommitmentId
    title: Title
    estimated_hours: EstimatedHours | None
    pile: Pile | None = None
    # What the task is or why it matters, in the founder's words. Optional.
    note: Note = ""
    # The founder says it has to happen this week.
    must: bool = False

    def to_domain(self) -> domain.PlanItem:
        hours = self.estimated_hours
        return domain.PlanItem(
            id=self.id,
            title=self.title,
            estimated_minutes=None if hours is None else capacity_domain.minutes_from_hours(hours),
            pile=self.pile,
            note=self.note,
            must=self.must,
        )


Items = Annotated[list[PlanItemIn], Field(min_length=1, max_length=domain.MAX_PLAN_ITEMS)]


class WeekPlanRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    context_version: Version
    items: Items

    def domain_items(self) -> list[domain.PlanItem]:
        return [i.to_domain() for i in self.items]


class PlanItemOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    title: str
    estimated_hours: float | None
    pile: Pile | None
    note: str
    must: bool

    @classmethod
    def from_domain(cls, item: domain.PlanItem) -> "PlanItemOut":
        minutes = item.estimated_minutes
        return cls(
            id=item.id,
            title=item.title,
            estimated_hours=None
            if minutes is None
            else float(capacity_domain.hours_from_minutes(minutes)),
            pile=item.pile,
            note=item.note,
            must=item.must,
        )


class WeekPlanFiguresOut(BaseModel):
    """Deterministic totals. Each figure says whether it is exact or a bound."""

    model_config = ConfigDict(frozen=True)

    unit: Literal["hours_per_week"] = "hours_per_week"
    capacity: FigureOut
    all_work: FigureOut
    all_over: FigureOut
    this_week: FigureOut
    this_week_free: FigureOut
    this_week_over: FigureOut
    later: FigureOut
    drop: FigureOut
    unsorted: FigureOut
    fits: bool | None


class WeekPlanAssessmentOut(BaseModel):
    """Facts about the founder's piles, never a recommendation."""

    model_config = ConfigDict(frozen=True)

    context: ContextRef
    items: list[PlanItemOut]
    figures: WeekPlanFiguresOut
    unestimated: list[str]
    unsorted: list[str]

    @classmethod
    def from_domain(cls, a: domain.WeekPlanAssessment) -> "WeekPlanAssessmentOut":
        f = a.figures
        out = FigureOut.from_domain
        return cls(
            context=ContextRef(id=a.context_id, version=a.context_version),
            items=[PlanItemOut.from_domain(i) for i in a.items],
            figures=WeekPlanFiguresOut(
                capacity=out(f.capacity),
                all_work=out(f.all_work),
                all_over=out(f.all_over),
                this_week=out(f.this_week),
                this_week_free=out(f.this_week_free),
                this_week_over=out(f.this_week_over),
                later=out(f.later),
                drop=out(f.drop),
                unsorted=out(f.unsorted),
                fits=f.fits,
            ),
            unestimated=list(a.unestimated),
            unsorted=list(a.unsorted),
        )


class EstimateGuessOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    low_hours: float
    likely_hours: float
    high_hours: float
    basis: str


class EstimateGuessesOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    kind: Literal["ai_estimate_guess"] = "ai_estimate_guess"
    status: Literal["suggestion"] = "suggestion"
    confirmation_required: Literal[True] = True
    model: str
    context: ContextRef
    guesses: list[EstimateGuessOut]
    disclaimer: str = GUESS_DISCLAIMER

    @classmethod
    def from_result(cls, context_id: UUID, version: int, r: GuessResult) -> "EstimateGuessesOut":
        return cls(
            model=r.model,
            context=ContextRef(id=context_id, version=version),
            guesses=[EstimateGuessOut(**g.model_dump()) for g in r.guesses],
        )


class PlacementOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    pile: Pile
    reason: str


class WeekSortTeamOut(BaseModel):
    """What each AI role found, in the order they ran (ADR-029)."""

    model_config = ConfigDict(frozen=True)

    analyst: WeekAnalystFindings
    strategist: WeekStrategistFindings
    skeptic: WeekSkepticFindings
    verifier: VerifierFindings


class WeekSortOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    kind: Literal["ai_week_sort"] = "ai_week_sort"
    status: Literal["proposal"] = "proposal"
    approval_required: Literal[True] = True
    model: str
    placements: list[PlacementOut]
    summary: str
    # How the team reached the sort, step by step.
    reasoning: list[str]
    letting_go: str
    # Signals during the week that should change the plan.
    watch_for: list[str]
    team: WeekSortTeamOut
    # Node names in the order they ran, revisions included.
    trace: list[str]
    revisions: int
    # The founder's tasks with the proposed piles, totalled by the capacity engine.
    assessment: WeekPlanAssessmentOut
    checks: list[str]
    retried: bool
    disclaimer: str = SORT_DISCLAIMER

    @classmethod
    def from_result(cls, r: SortResult) -> "WeekSortOut":
        return cls(
            model=r.model,
            placements=[
                PlacementOut(id=p.id, pile=Pile(p.pile), reason=p.reason)
                for p in r.draft.placements
            ],
            summary=r.draft.summary,
            reasoning=list(r.draft.reasoning),
            letting_go=r.draft.letting_go,
            watch_for=list(r.draft.watch_for),
            team=WeekSortTeamOut(
                analyst=r.analyst,
                strategist=r.strategist,
                skeptic=r.skeptic,
                verifier=r.verification,
            ),
            trace=list(r.trace),
            revisions=r.revisions,
            assessment=WeekPlanAssessmentOut.from_domain(r.assessment),
            checks=list(r.checks),
            retried=r.retried,
        )
