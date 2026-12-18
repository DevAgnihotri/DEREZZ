"""Request and response contracts for capacity assessments.

Hours cross the boundary as JSON numbers in quarter-hour steps and are converted to whole
minutes for the domain. Responses convert back: 15-minute multiples are k / 4 hours,
which binary floating point represents exactly, so no rounding can creep in.
"""

from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, PlainValidator, WithJsonSchema
from pydantic_core import PydanticCustomError

from derez_api.domain import capacity as domain
from derez_api.domain.capacity import (
    Balance,
    Bound,
    CommitmentStatus,
    Completeness,
    PlanningWeek,
)
from derez_api.schemas.strategic_context import Version


def _numbers_only(value: object) -> object:
    # Pydantic accepts numeric strings for Decimal even in strict mode; an estimate must
    # be a JSON number, as every other number in this API is.
    if isinstance(value, bool) or not isinstance(value, int | float | Decimal):
        raise PydanticCustomError("hours_type", "Enter the hours as a number, e.g. 2.5.")
    return value


def _to_week(value: object) -> PlanningWeek:
    try:
        if not isinstance(value, str):
            raise ValueError("not a string")
        return PlanningWeek.parse(value)
    except ValueError:
        raise PydanticCustomError(
            "week_invalid", "Enter an ISO week as YYYY-Www, for example 2026-W49."
        ) from None


EstimatedHours = Annotated[
    Decimal,
    BeforeValidator(_numbers_only),
    Field(ge=0, le=domain.MAX_COMMITMENT_HOURS, multiple_of=domain.EFFORT_STEP_HOURS),
]
# Parsed straight into the domain type; documented as a string in the OpenAPI schema.
Week = Annotated[
    PlanningWeek,
    PlainValidator(_to_week),
    WithJsonSchema(
        {"type": "string", "pattern": r"^[0-9]{4}-W[0-9]{2}$", "examples": ["2026-W49"]}
    ),
]
CommitmentId = Annotated[
    str,
    Field(
        min_length=1,
        max_length=domain.MAX_COMMITMENT_ID_LENGTH,
        pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]*$",
    ),
]
Description = Annotated[
    str,
    Field(min_length=1, max_length=domain.MAX_COMMITMENT_DESCRIPTION_LENGTH),
]


class CommitmentIn(BaseModel):
    """A commitment as the founder describes it. ``estimated_hours: null`` means unknown."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    id: CommitmentId
    description: Description
    estimated_hours: EstimatedHours | None
    week: Week

    def to_domain(self, status: CommitmentStatus) -> domain.Commitment:
        hours = self.estimated_hours
        return domain.Commitment(
            id=self.id,
            description=self.description,
            estimated_minutes=None if hours is None else domain.minutes_from_hours(hours),
            week=self.week,
            status=status,
        )


class CapacityAssessmentRequest(BaseModel):
    """A what-if: existing commitments plus one proposal, for one week. Nothing is stored."""

    model_config = ConfigDict(extra="forbid")

    context_version: Version
    week: Week
    existing: Annotated[list[CommitmentIn], Field(max_length=domain.MAX_EXISTING_COMMITMENTS)] = []
    proposal: CommitmentIn


class FigureOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    hours: float
    bound: Bound

    @classmethod
    def from_domain(cls, figure: domain.Figure) -> "FigureOut":
        return cls(hours=float(domain.hours_from_minutes(figure.minutes)), bound=figure.bound)


def _figure(figure: domain.Figure | None) -> FigureOut | None:
    return None if figure is None else FigureOut.from_domain(figure)


class CommitmentOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: str
    description: str
    estimated_hours: float | None
    week: str
    status: CommitmentStatus

    @classmethod
    def from_domain(cls, commitment: domain.Commitment) -> "CommitmentOut":
        minutes = commitment.estimated_minutes
        return cls(
            id=commitment.id,
            description=commitment.description,
            estimated_hours=None if minutes is None else float(domain.hours_from_minutes(minutes)),
            week=str(commitment.week),
            status=commitment.status,
        )


class CapacityFiguresOut(BaseModel):
    """Deterministic facts. Each figure says whether it is exact or a bound."""

    model_config = ConfigDict(frozen=True)

    unit: Literal["hours_per_week"] = "hours_per_week"
    completeness: Completeness
    capacity: FigureOut
    existing_allocated: FigureOut
    remaining: FigureOut
    existing_overage: FigureOut
    proposal: FigureOut | None
    proposed_total: FigureOut | None
    balance: Balance | None
    # A shortfall's balance_amount is existing_overage + added_shortfall.
    balance_amount: FigureOut | None
    # Hours over capacity that the proposal itself adds; existing overload is excluded.
    added_shortfall: FigureOut | None
    # Existing work to displace for the total to fit; null when displacement cannot help.
    minimum_displacement: FigureOut | None
    # Hours by which the proposal alone exceeds the whole week; remains after displacement.
    unavoidable_shortfall: FigureOut | None
    proposal_exceeds_capacity: bool | None


class ContextRef(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    version: int


class CapacityAssessmentOut(BaseModel):
    """Facts about capacity, never a verdict. ``recommendation`` is always ``null``."""

    model_config = ConfigDict(frozen=True)

    context: ContextRef
    week: str
    existing: list[CommitmentOut]
    proposal: CommitmentOut
    figures: CapacityFiguresOut
    unestimated: list[str]
    explanation: list[str]
    assumptions: list[str]
    not_assessed: list[str]
    # Deliberately empty: verdicts arrive with founder approval in Milestone 3 (ADR-004).
    recommendation: None = None

    @classmethod
    def from_domain(cls, assessment: domain.CapacityAssessment) -> "CapacityAssessmentOut":
        f = assessment.figures
        return cls(
            context=ContextRef(id=assessment.context_id, version=assessment.context_version),
            week=str(assessment.week),
            existing=[CommitmentOut.from_domain(c) for c in assessment.existing],
            proposal=CommitmentOut.from_domain(assessment.proposal),
            figures=CapacityFiguresOut(
                completeness=f.completeness,
                capacity=FigureOut.from_domain(f.capacity),
                existing_allocated=FigureOut.from_domain(f.existing_allocated),
                remaining=FigureOut.from_domain(f.remaining),
                existing_overage=FigureOut.from_domain(f.existing_overage),
                proposal=_figure(f.proposal),
                proposed_total=_figure(f.proposed_total),
                balance=f.balance,
                balance_amount=_figure(f.balance_amount),
                added_shortfall=_figure(f.added_shortfall),
                minimum_displacement=_figure(f.minimum_displacement),
                unavoidable_shortfall=_figure(f.unavoidable_shortfall),
                proposal_exceeds_capacity=f.proposal_exceeds_capacity,
            ),
            unestimated=list(assessment.unestimated),
            explanation=list(assessment.explanation),
            assumptions=list(assessment.assumptions),
            not_assessed=list(assessment.not_assessed),
        )
