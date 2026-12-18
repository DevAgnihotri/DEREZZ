"""Request and response contracts for strategic context intake and confirmation."""

from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StringConstraints
from pydantic_core import PydanticCustomError

from derez_api.domain import strategic_context as domain
from derez_api.domain.strategic_context import ContextStatus, Stage


def _text(max_length: int) -> StringConstraints:
    return StringConstraints(strip_whitespace=True, min_length=1, max_length=max_length)


CompanyName = Annotated[str, _text(domain.MAX_COMPANY_NAME_LENGTH)]
ProductDescription = Annotated[str, _text(domain.MAX_PRODUCT_DESCRIPTION_LENGTH)]
Goal = Annotated[str, _text(domain.MAX_GOAL_LENGTH)]
GoalNote = Annotated[str, _text(domain.MAX_GOAL_NOTE_LENGTH)]
ListItem = Annotated[str, _text(domain.MAX_LIST_ITEM_LENGTH)]
# strict: a JSON string or float must not be silently coerced into a whole number.
TeamSize = Annotated[int, Field(strict=True, ge=domain.MIN_TEAM_SIZE, le=domain.MAX_TEAM_SIZE)]
WeeklyHours = Annotated[
    int,
    Field(
        strict=True,
        ge=domain.MIN_WEEKLY_CAPACITY_HOURS,
        le=domain.MAX_WEEKLY_CAPACITY_HOURS,
    ),
]
Version = Annotated[int, Field(strict=True, ge=1)]


def _require_json_true(value: object) -> object:
    # Literal[True] alone accepts 1 and 1.0 (they compare equal to True), and Pydantic
    # 2.14 cannot apply strict=True to a Literal, so check the identity first.
    if value is not True:
        raise PydanticCustomError(
            "confirmation_not_true", "Confirmation must be the JSON value true."
        )
    return value


# Only the JSON boolean ``true`` counts as a founder's confirmation.
ConfirmedTrue = Annotated[Literal[True], BeforeValidator(_require_json_true)]


class StrategicContextDetailsIn(BaseModel):
    """What the founder submits. Unknown fields are rejected, not ignored."""

    model_config = ConfigDict(extra="forbid")

    company_name: CompanyName
    product_description: ProductDescription
    stage: Stage
    team_size: TeamSize
    primary_goal: Goal
    goal_baseline: GoalNote
    putting_off: GoalNote
    goal_deadline: date | None = None
    secondary_goals: Annotated[list[ListItem], Field(max_length=domain.MAX_SECONDARY_GOALS)] = []
    weekly_capacity_hours: WeeklyHours
    constraints: Annotated[list[ListItem], Field(max_length=domain.MAX_CONSTRAINTS)] = []
    booked: Annotated[list[ListItem], Field(max_length=domain.MAX_BOOKED)] = []
    week_deadlines: Annotated[list[ListItem], Field(max_length=domain.MAX_WEEK_DEADLINES)] = []

    def to_domain(self) -> domain.StrategicContextDetails:
        return domain.StrategicContextDetails(
            company_name=self.company_name,
            product_description=self.product_description,
            stage=self.stage,
            team_size=self.team_size,
            primary_goal=self.primary_goal,
            goal_deadline=self.goal_deadline,
            secondary_goals=tuple(self.secondary_goals),
            weekly_capacity_hours=self.weekly_capacity_hours,
            constraints=tuple(self.constraints),
            goal_baseline=self.goal_baseline,
            putting_off=self.putting_off,
            booked=tuple(self.booked),
            week_deadlines=tuple(self.week_deadlines),
        )


class StrategicContextUpdate(BaseModel):
    """A revision of a draft, tied to the version the founder was editing."""

    model_config = ConfigDict(extra="forbid")

    version: Version
    details: StrategicContextDetailsIn


class ConfirmationRequest(BaseModel):
    """Explicit founder confirmation. ``confirmed`` must be the JSON boolean ``true``."""

    model_config = ConfigDict(extra="forbid")

    version: Version
    confirmed: ConfirmedTrue


class StrategicContextDetailsOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    company_name: str
    product_description: str
    stage: Stage
    team_size: int
    primary_goal: str
    goal_baseline: str
    putting_off: str
    goal_deadline: date | None
    secondary_goals: list[str]
    weekly_capacity_hours: int
    constraints: list[str]
    booked: list[str]
    week_deadlines: list[str]


class StrategicContextOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    id: UUID
    status: ContextStatus
    version: int
    details: StrategicContextDetailsOut
    created_at: datetime
    updated_at: datetime
    confirmed_at: datetime | None

    @classmethod
    def from_domain(cls, context: domain.StrategicContext) -> "StrategicContextOut":
        d = context.details
        return cls(
            id=context.id,
            status=context.status,
            version=context.version,
            details=StrategicContextDetailsOut(
                company_name=d.company_name,
                product_description=d.product_description,
                stage=d.stage,
                team_size=d.team_size,
                primary_goal=d.primary_goal,
                goal_baseline=d.goal_baseline,
                putting_off=d.putting_off,
                goal_deadline=d.goal_deadline,
                secondary_goals=list(d.secondary_goals),
                weekly_capacity_hours=d.weekly_capacity_hours,
                constraints=list(d.constraints),
                booked=list(d.booked),
                week_deadlines=list(d.week_deadlines),
            ),
            created_at=context.created_at,
            updated_at=context.updated_at,
            confirmed_at=context.confirmed_at,
        )
