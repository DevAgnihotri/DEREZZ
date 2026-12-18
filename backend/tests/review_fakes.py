"""A scripted stand-in for the model, and well-formed role outputs for the LaunchPad AI demo.

No test calls a real provider. ``FakeModel`` answers each output type from a queue and
records what every role was sent, so tests can check both the flow and the data.
"""

import json
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from pydantic import BaseModel

from derez_api.core.ai_metrics import CallRecord, record_call
from derez_api.orchestration.llm import OutputT, ProviderName
from derez_api.orchestration.review.contracts import (
    AnalystFindings,
    ChallengeAssessment,
    ChallengeClaim,
    EvidenceGrade,
    EvidenceItem,
    Objection,
    RecommendationDraft,
    ReconsiderationDraft,
    SkepticFindings,
    StrategistFindings,
    Uncertainty,
    VerifierFinding,
    VerifierFindings,
)
from derez_api.orchestration.week_plan.contracts import (
    CutCase,
    GoalLink,
    TaskLoad,
    TaskReading,
    WeekAnalystFindings,
    WeekSkepticFindings,
    WeekStrategistFindings,
)

Reply = BaseModel | Exception | Callable[[dict[str, Any]], BaseModel]

FAKE_PROVIDER_MODEL = "fake-model-2026-01-01"
FAKE_INPUT_TOKENS = 100
FAKE_OUTPUT_TOKENS = 40


@dataclass(frozen=True)
class Call:
    role: str
    instructions: str
    data: dict[str, Any]
    timeout_seconds: float


class FakeModel:
    """Replies are queued per output type; the last one repeats once the queue runs down."""

    name = "fake-model"
    provider: ProviderName = "OpenAI"

    def __init__(self, replies: dict[type[BaseModel], list[Reply]] | None = None) -> None:
        self.replies: dict[type[BaseModel], list[Reply]] = {
            AnalystFindings: [analyst()],
            StrategistFindings: [strategist()],
            SkepticFindings: [skeptic()],
            RecommendationDraft: [recommendation()],
            VerifierFindings: [verifier()],
            ChallengeAssessment: [challenge_assessment()],
            ReconsiderationDraft: [reconsideration()],
            WeekAnalystFindings: [week_analyst],
            WeekStrategistFindings: [week_strategist],
            WeekSkepticFindings: [week_skeptic],
        }
        self.replies.update(replies or {})
        self.calls: list[Call] = []

    def generate(
        self,
        *,
        role: str,
        instructions: str,
        data: str,
        output_type: type[OutputT],
        timeout_seconds: float,
    ) -> OutputT:
        parsed = json.loads(data)
        self.calls.append(Call(role, instructions, parsed, timeout_seconds))
        queue = self.replies[output_type]
        reply = queue.pop(0) if len(queue) > 1 else queue[0]
        # Report usage like the real adapter does, so metered runs can be tested.
        if isinstance(reply, Exception):
            record_call(CallRecord(role=role, seconds=0.0, ok=False))
            raise reply
        record_call(
            CallRecord(
                role=role,
                seconds=0.0,
                ok=True,
                provider_model=FAKE_PROVIDER_MODEL,
                input_tokens=FAKE_INPUT_TOKENS,
                output_tokens=FAKE_OUTPUT_TOKENS,
            )
        )
        if not isinstance(reply, BaseModel):
            reply = reply(parsed)
        assert isinstance(reply, output_type)
        return reply

    @property
    def roles(self) -> list[str]:
        return [c.role for c in self.calls]

    def data_for(self, role: str) -> dict[str, Any]:
        return next(c.data for c in self.calls if c.role == role)


def scenario_neutral(replies: dict[type[BaseModel], list[Reply]] | None = None) -> FakeModel:
    """A model whose default answers state no hour figures, for non-LaunchPad scenarios."""
    defaults: dict[type[BaseModel], list[Reply]] = {
        AnalystFindings: [analyst(capacity_reading="Read from the capacity facts given.")],
        RecommendationDraft: [recommendation(capacity_impact="See the capacity facts.")],
    }
    return FakeModel({**defaults, **(replies or {})})


# --- Well-formed outputs for LaunchPad AI: 15 h capacity, 12 h committed, a 10 h migration


def analyst(**overrides: Any) -> AnalystFindings:
    values: dict[str, Any] = {
        "headline": "The migration does not fit this week.",
        "leaning": "DEFER",
        "capacity_reading": (
            "Existing work uses 12 h of 15 h. Adding the 10 h migration plans 22 h, a 7 h "
            "shortfall."
        ),
        "evidence_assessment": [
            EvidenceGrade(
                claim="The migration will be needed to scale.",
                source="initiative",
                strength="unsupported",
            )
        ],
        "opportunity_cost": "User interviews (user-interviews) would be squeezed out.",
        "at_risk_commitment_ids": ["user-interviews"],
        "evidence_gaps": ["Any current performance problem."],
    }
    values.update(overrides)
    return AnalystFindings(**values)


def strategist(**overrides: Any) -> StrategistFindings:
    values: dict[str, Any] = {
        "headline": "Infrastructure before users.",
        "leaning": "DEFER",
        "alignment": "weak",
        "alignment_rationale": "The goal is 20 beta users; the migration adds none.",
        "goal_impact": "No direct effect on beta sign-ups before the deadline.",
        "distraction_risk": "high",
        "distraction_rationale": "Scaling work before there is load to scale.",
        "dependencies": ["None for the beta."],
        "constraint_conflicts": [],
    }
    values.update(overrides)
    return StrategistFindings(**values)


def skeptic(**overrides: Any) -> SkepticFindings:
    values: dict[str, Any] = {
        "headline": "No evidence of a scaling problem.",
        "leaning": "DEFER",
        "strongest_case_for": "Migrating later may be harder once beta users rely on it.",
        "objections": [
            Objection(
                point="No load data supports the urgency.",
                severity="major",
                target="founder_claim",
            )
        ],
        "unsupported_assumptions": ["The current backend will not cope with 20 users."],
        "missing_evidence": ["Current load and error rates."],
        "alternatives": ["Fix only the one bottleneck that blocks the beta."],
    }
    values.update(overrides)
    return SkepticFindings(**values)


def recommendation(**overrides: Any) -> RecommendationDraft:
    values: dict[str, Any] = {
        "verdict": "DEFER",
        "executive_summary": "Defer: the migration does not move the beta goal this week.",
        "strategic_alignment": "Weak: it adds no beta users.",
        "capacity_impact": "It would plan 22 h against 15 h, a 7 h shortfall.",
        "opportunity_cost": "User interviews, the main route to beta users.",
        "evidence": [
            EvidenceItem(statement="Capacity is 15 h this week.", source="capacity_engine")
        ],
        "assumptions": ["The current backend copes with 20 users."],
        "missing_evidence": ["Current load and error rates."],
        "objections": ["Migrating later may cost more."],
        "uncertainty": Uncertainty(level="medium", reasons=["No load data."]),
        "what_would_change": ["Evidence that the backend blocks beta sign-ups."],
        "paused_commitment_ids": [],
    }
    values.update(overrides)
    return RecommendationDraft(**values)


def verifier(**overrides: Any) -> VerifierFindings:
    values: dict[str, Any] = {
        "verdict_supported": True,
        "summary": "The verdict follows from the capacity facts and the goal.",
        "findings": [
            VerifierFinding(concern="evidence", severity="info", detail="No load data given.")
        ],
    }
    values.update(overrides)
    return VerifierFindings(**values)


# --- A founder challenge of the DEFER above (Milestone 3.2) ---------------------------


def claim(**overrides: Any) -> ChallengeClaim:
    values: dict[str, Any] = {
        "claim": "Beta testers say the backend times out.",
        "status": "unverified_claim",
        "basis": "Nothing in the data covers this.",
        "relevance": "material",
    }
    values.update(overrides)
    return ChallengeClaim(**values)


def challenge_assessment(**overrides: Any) -> ChallengeAssessment:
    values: dict[str, Any] = {
        "summary": "The founder reports timeouts; nothing in the data confirms them.",
        "claims": [claim()],
        "addresses_what_would_change": True,
        "instruction_attempt": False,
        "leaning": "DEFER",
    }
    values.update(overrides)
    return ChallengeAssessment(**values)


def reconsideration(**overrides: Any) -> ReconsiderationDraft:
    """By default the verdict stays DEFER: the claim is unverified and the week is full."""
    values: dict[str, Any] = {
        "recommendation": recommendation(),
        "new_evidence": "Reported timeouts from beta testers, an unverified claim.",
        "reasoning_changed": [],
        "unchanged_constraints": ["Capacity is 15 h and existing work uses 12 h."],
        "why": "Even if true, the migration would plan 22 h against 15 h this week.",
    }
    values.update(overrides)
    return ReconsiderationDraft(**values)


def changed_to_drop() -> ReconsiderationDraft:
    return reconsideration(
        recommendation=recommendation(
            verdict="DROP",
            executive_summary="Drop: the founder says the beta runs on a hosted backend.",
            uncertainty=Uncertainty(level="medium", reasons=["The claim is not verified."]),
        ),
        new_evidence="The beta will run on a hosted backend, so the migration is moot.",
        reasoning_changed=["The migration no longer serves the beta goal."],
        why="If the beta runs elsewhere, the migration adds nothing to the goal.",
    )


# --- The Monday Sort team: answers built from the tasks they are sent, with no figures


def _task_ids(data: dict[str, Any]) -> list[str]:
    return [t["id"] for t in data["tasks"]]


def week_analyst(data: dict[str, Any]) -> WeekAnalystFindings:
    ids = _task_ids(data)
    return WeekAnalystFindings(
        headline="There is more work than hours this week.",
        load_reading="The list is bigger than the week. The heaviest task shapes it most.",
        pressure_points=["The heaviest task leaves little room for anything else."],
        tasks=[TaskLoad(id=ids[0], note="The biggest single block of the week.")],
        readings=[
            TaskReading(
                id=i, meaning="Company work, as the title says.", kind="company", question=""
            )
            for i in ids
        ],
    )


def week_strategist(data: dict[str, Any]) -> WeekStrategistFindings:
    ids = _task_ids(data)
    return WeekStrategistFindings(
        headline="This week is for getting users in.",
        bottleneck="New users drop off before they finish setup.",
        focus="Get the first users through signup.",
        reasoning="Fix what stops users first; the rest only matters once they arrive.",
        links=[
            GoalLink(
                id=i,
                impact="direct" if n < 2 else "none",
                why="Moves the goal." if n < 2 else "Does not move the goal now.",
            )
            for n, i in enumerate(ids)
        ],
    )


def week_skeptic(data: dict[str, Any]) -> WeekSkepticFindings:
    ids = _task_ids(data)
    return WeekSkepticFindings(
        headline="Half of this list can wait.",
        hard_question="Which of these would you still do if nobody were watching?",
        challenge="The strategist assumes signup is the problem; the calls may show otherwise.",
        cuts=[
            CutCase(
                id=ids[-1],
                case="Nothing breaks if it waits.",
                risk_if_wrong="A short delay, nothing more.",
            )
        ],
    )


def week_verifier(**overrides: Any) -> VerifierFindings:
    values: dict[str, Any] = {
        "verdict_supported": True,
        "summary": "Each reason matches what the team found.",
        "findings": [],
    }
    values.update(overrides)
    return VerifierFindings(**values)
