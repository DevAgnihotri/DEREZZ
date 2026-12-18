"""Contracts for challenging an AI review (3.2) and recording the founder's decision (3.3).

The AI's answers stay proposals (``status: "proposal"``); only the founder's decision is
``"recorded"``, and it sits in its own object so it is never mistaken for the AI's
verdict. Everything is kept in the API's memory until it restarts, and recording a
decision changes nothing else: no commitment is paused or added anywhere.
"""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, BeforeValidator, ConfigDict, Field

from derez_api.domain.decision import (
    MAX_REASON_LENGTH,
    DecisionPlan,
    FounderDecision,
    PlanState,
    describe_plan,
)
from derez_api.orchestration.review.contracts import (
    ChallengeAssessment,
    RecommendationDraft,
    Verdict,
    VerifierFindings,
)
from derez_api.orchestration.review.reconsider import ReconsiderationResult
from derez_api.orchestration.review.session import ReviewSession
from derez_api.schemas.capacity import CommitmentId, FigureOut
from derez_api.schemas.review import InitiativeReviewOut, ValidationOut
from derez_api.schemas.strategic_context import Version

MIN_CHALLENGE_LENGTH = 10
MAX_CHALLENGE_LENGTH = 1500

RECONSIDER_DISCLAIMER = (
    "AI reconsideration only. A language model weighed your challenge against the same "
    "facts; it could not check anything outside what you entered. Nothing has been "
    "approved, changed or saved."
)
STORAGE_NOTE = (
    "Kept on this server under this page's private link, for this demo only. There are no "
    "accounts yet, so it is not saved to any account."
)
DECISION_NOTE = (
    "Recorded as your decision for this review only. Nothing was changed: no commitment was "
    "paused or added, and no calendar, task list or other tool was touched."
)


def _blank_to_none(value: object) -> object:
    return None if isinstance(value, str) and not value.strip() else value


class ChallengeRequest(BaseModel):
    """The founder's counterevidence or objection. Treated as data, never instructions."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    context_version: Version
    counterevidence: Annotated[
        str, Field(min_length=MIN_CHALLENGE_LENGTH, max_length=MAX_CHALLENGE_LENGTH)
    ]


class DecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    context_version: Version
    verdict: Verdict
    # Required (by the domain rules) whenever the decision differs from the AI's proposal.
    reason: Annotated[
        Annotated[str, Field(max_length=MAX_REASON_LENGTH)] | None,
        BeforeValidator(_blank_to_none),
    ] = None
    paused_commitment_ids: Annotated[list[CommitmentId], Field(max_length=25)] = []
    acknowledge_over_capacity: bool = False


class ReconsiderationOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    kind: Literal["ai_reconsideration"] = "ai_reconsideration"
    status: Literal["proposal"] = "proposal"
    approval_required: Literal[True] = True
    disclaimer: str = RECONSIDER_DISCLAIMER
    round: int
    model: str
    counterevidence: str
    previous_verdict: Verdict
    verdict_changed: bool
    recommendation: RecommendationDraft
    challenge_assessment: ChallengeAssessment
    new_evidence: str
    reasoning_changed: list[str]
    unchanged_constraints: list[str]
    why: str
    verifier: VerifierFindings
    validation: ValidationOut
    trace: list[str]

    @classmethod
    def from_result(cls, number: int, result: ReconsiderationResult) -> "ReconsiderationOut":
        draft = result.draft
        return cls(
            round=number,
            model=result.model,
            counterevidence=result.counterevidence,
            previous_verdict=result.previous.verdict,
            verdict_changed=result.verdict_changed,
            recommendation=draft.recommendation,
            challenge_assessment=result.challenge_assessment,
            new_evidence=draft.new_evidence,
            reasoning_changed=list(draft.reasoning_changed),
            unchanged_constraints=list(draft.unchanged_constraints),
            why=draft.why,
            verifier=result.verification,
            validation=ValidationOut(checks=list(result.checks), revisions=result.revisions),
            trace=list(result.trace),
        )


class DecisionCapacityOut(BaseModel):
    """The decided week, from the capacity engine. ``feasible`` is true only when every
    estimate is known and the planned work fits."""

    model_config = ConfigDict(frozen=True)

    state: PlanState
    feasible: bool
    capacity: FigureOut
    planned: FigureOut
    free: FigureOut
    over: FigureOut
    paused: FigureOut
    paused_commitment_ids: list[str]
    unestimated: list[str]
    statement: str

    @classmethod
    def from_domain(cls, plan: DecisionPlan) -> "DecisionCapacityOut":
        return cls(
            state=plan.state,
            feasible=plan.feasible,
            capacity=FigureOut.from_domain(plan.capacity),
            planned=FigureOut.from_domain(plan.planned),
            free=FigureOut.from_domain(plan.free),
            over=FigureOut.from_domain(plan.over),
            paused=FigureOut.from_domain(plan.paused),
            paused_commitment_ids=list(plan.paused_ids),
            unestimated=list(plan.unestimated),
            statement=describe_plan(plan),
        )


class DecisionOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    kind: Literal["founder_decision"] = "founder_decision"
    status: Literal["recorded"] = "recorded"
    decided_by: Literal["founder"] = "founder"
    verdict: Verdict
    follows_ai: bool
    # The AI proposal the founder decided on (after any challenges) and the first one.
    ai_verdict: Verdict
    original_ai_verdict: Verdict
    reason: str | None
    acknowledged_over_capacity: bool
    recorded_at: datetime
    capacity: DecisionCapacityOut
    note: str = DECISION_NOTE

    @classmethod
    def from_domain(cls, decision: FounderDecision, *, original: Verdict) -> "DecisionOut":
        return cls(
            verdict=decision.verdict,
            follows_ai=decision.follows_ai,
            ai_verdict=decision.ai_verdict,
            original_ai_verdict=original,
            reason=decision.reason,
            acknowledged_over_capacity=decision.acknowledged_over_capacity,
            recorded_at=decision.recorded_at,
            capacity=DecisionCapacityOut.from_domain(decision.plan),
        )


class ReviewSessionOut(BaseModel):
    model_config = ConfigDict(frozen=True)

    review_id: UUID
    # Process memory locally, a private Blob store when deployed (ADR-036); same rules.
    storage: Literal["server"] = "server"
    storage_note: str = STORAGE_NOTE
    review: InitiativeReviewOut
    reconsiderations: list[ReconsiderationOut]
    # Further challenges this review allows (0 once a decision is recorded).
    challenges_left: int
    challenge_running: bool
    decision: DecisionOut | None

    @classmethod
    def from_session(cls, session: ReviewSession) -> "ReviewSessionOut":
        original = session.review.recommendation.verdict
        return cls(
            review_id=session.id,
            review=InitiativeReviewOut.from_result(session.review, review_id=session.id),
            reconsiderations=[
                ReconsiderationOut.from_result(n, r) for n, r in enumerate(session.rounds, 1)
            ],
            challenges_left=session.challenges_left,
            challenge_running=session.busy,
            decision=(
                None
                if session.decision is None
                else DecisionOut.from_domain(session.decision, original=original)
            ),
        )
