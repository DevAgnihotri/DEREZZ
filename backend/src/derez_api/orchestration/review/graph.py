"""The initiative review as a LangGraph ``StateGraph``.

    START → prepare_context → analyst → strategist → skeptic → synthesize → verifier
          → validate ─┬─ passed ─────────────→ END
                      ├─ problems, 1st time ─→ revise → synthesize (with the problems)
                      └─ problems again ─────→ END (rejected: no recommendation)

``prepare_context`` runs the existing capacity engine; no model is involved. The Analyst
goes first because the Strategist and the Skeptic build on its reading of the facts.
``validate`` is plain Python (``domain/review_rules.py``) plus the Verifier's blocking
findings: the model's self-check alone is never treated as proof.

Each node reads the shared state and returns only the keys it adds. Nothing here can
change the strategic context, the commitments or a founder decision: the graph receives
copies and returns a proposal.
"""

import itertools
import json
import operator
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Annotated, Any, Literal, Protocol, TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel

from derez_api.core.ai_metrics import note_revision, note_role_retry
from derez_api.domain import review_rules
from derez_api.domain.capacity import (
    CapacityAssessment,
    Commitment,
    CommitmentStatus,
    Figure,
    PlanningWeek,
    assess_capacity,
    hours_from_minutes,
)
from derez_api.domain.strategic_context import StrategicContext
from derez_api.orchestration.llm import (
    ModelOutputError,
    ModelTimeoutError,
    OutputT,
    StructuredModel,
)
from derez_api.orchestration.review import prompts
from derez_api.orchestration.review.contracts import (
    AnalystFindings,
    RecommendationDraft,
    SkepticFindings,
    StrategistFindings,
    VerifierFindings,
)

# The id the initiative gets in the capacity engine.
INITIATIVE_ID = "proposed-initiative"
# One second chance for a rejected draft; a second rejection ends the review.
MAX_REVISIONS = 1
NODE_ORDER = (
    "prepare_context",
    "analyst",
    "strategist",
    "skeptic",
    "synthesize",
    "verifier",
    "validate",
)


@dataclass(frozen=True, slots=True)
class Initiative:
    title: str
    description: str
    why_now: str
    expected_benefit: str
    estimated_minutes: int | None
    evidence: str | None


@dataclass(frozen=True, slots=True)
class ReviewRequest:
    context: StrategicContext
    expected_version: int
    week: PlanningWeek
    existing: tuple[Commitment, ...]
    initiative: Initiative


class ReviewState(TypedDict, total=False):
    """Shared state. Each key is written by exactly one node (``trace`` accumulates)."""

    request: ReviewRequest
    assessment: CapacityAssessment
    analyst: AnalystFindings
    strategist: StrategistFindings
    skeptic: SkepticFindings
    draft: RecommendationDraft
    verification: VerifierFindings
    # Deterministic problems found by ``validate`` in the latest draft.
    problems: list[str]
    revisions: int
    trace: Annotated[list[str], operator.add]


@dataclass(frozen=True, slots=True)
class ReviewResult:
    model: str
    assessment: CapacityAssessment
    analyst: AnalystFindings
    strategist: StrategistFindings
    skeptic: SkepticFindings
    recommendation: RecommendationDraft
    verification: VerifierFindings
    revisions: int
    trace: tuple[str, ...]
    checks: tuple[str, ...]


class RecommendationRejectedError(ModelOutputError):
    """The draft still broke the rules after one revision; nothing is shown."""

    def __init__(self, problems: Sequence[str]) -> None:
        super().__init__("The recommendation failed validation after a revision.")
        self.problems = tuple(problems)


# --- The data document each role receives --------------------------------------------


def _figure(figure: Figure | None) -> dict[str, Any] | None:
    if figure is None:
        return None
    return {"hours": float(hours_from_minutes(figure.minutes)), "bound": figure.bound.value}


def _hours(minutes: int | None) -> float | None:
    return None if minutes is None else float(hours_from_minutes(minutes))


def base_data(request: ReviewRequest, assessment: CapacityAssessment) -> dict[str, Any]:
    d = request.context.details
    f = assessment.figures
    i = request.initiative
    return {
        "context": {
            "company_name": d.company_name,
            "product_description": d.product_description,
            "stage": d.stage.value,
            "team_size": d.team_size,
            "primary_goal": d.primary_goal,
            "goal_baseline": d.goal_baseline,
            "putting_off": d.putting_off,
            "booked_this_week": list(d.booked),
            "deadlines_this_week": list(d.week_deadlines),
            "goal_deadline": d.goal_deadline.isoformat() if d.goal_deadline else None,
            "secondary_goals": list(d.secondary_goals),
            "constraints": list(d.constraints),
        },
        "week": str(request.week),
        "existing_commitments": [
            {
                "id": c.id,
                "description": c.description,
                "estimated_hours": _hours(c.estimated_minutes),
            }
            for c in assessment.existing
        ],
        "initiative": {
            "title": i.title,
            "description": i.description,
            "why_now": i.why_now,
            "expected_benefit": i.expected_benefit,
            "estimated_hours": _hours(i.estimated_minutes),
            "evidence": i.evidence or "not provided",
        },
        "capacity": {
            "source": "deterministic capacity engine; these are the only valid hour figures",
            "figures": {
                "completeness": f.completeness.value,
                "capacity": _figure(f.capacity),
                "existing_allocated": _figure(f.existing_allocated),
                "remaining": _figure(f.remaining),
                "existing_overage": _figure(f.existing_overage),
                "proposal": _figure(f.proposal),
                "proposed_total": _figure(f.proposed_total),
                "balance": f.balance.value if f.balance else None,
                "balance_amount": _figure(f.balance_amount),
                "added_shortfall": _figure(f.added_shortfall),
                "minimum_displacement": _figure(f.minimum_displacement),
                "unavoidable_shortfall": _figure(f.unavoidable_shortfall),
                "proposal_exceeds_capacity": f.proposal_exceeds_capacity,
            },
            "explanation": list(assessment.explanation),
            "unestimated_ids": list(assessment.unestimated),
        },
    }


def founder_texts(request: ReviewRequest) -> list[str]:
    d = request.context.details
    i = request.initiative
    return [
        d.company_name,
        d.product_description,
        d.primary_goal,
        d.goal_baseline,
        d.putting_off,
        *d.booked,
        *d.week_deadlines,
        *d.secondary_goals,
        *d.constraints,
        *(c.description for c in request.existing),
        i.title,
        i.description,
        i.why_now,
        i.expected_benefit,
        i.evidence or "",
    ]


def _document(data: dict[str, Any]) -> str:
    return json.dumps(data, ensure_ascii=False, indent=1)


def findings_of(model: BaseModel) -> dict[str, Any]:
    return model.model_dump(mode="json")


def texts_in(model: BaseModel, *, skip: frozenset[str] = frozenset()) -> list[str]:
    """Every string in a role's output, for the deterministic text checks."""
    found: list[str] = []

    def walk(value: object) -> None:
        if isinstance(value, str):
            found.append(value)
        elif isinstance(value, dict):
            for key, item in value.items():
                if key not in skip:
                    walk(item)
        elif isinstance(value, list):
            for item in value:
                walk(item)

    walk(model.model_dump(mode="json"))
    return found


# --- The graph ------------------------------------------------------------------------


class Caller(Protocol):
    def __call__(
        self,
        role: str,
        instructions: str,
        data: dict[str, Any],
        output_type: type[OutputT],
        check: Callable[[OutputT], list[str]] | None = None,
    ) -> OutputT: ...


def make_caller(
    model: StructuredModel,
    *,
    call_timeout_seconds: float,
    deadline_seconds: float,
    clock: Callable[[], float] = time.monotonic,
) -> "Caller":
    """A ``call(role, instructions, data, output_type, check=None)`` bound to one run's
    deadline. Every call gets ``min(call timeout, time left)``; with a second or less
    left, the run stops with a timeout rather than starting a call it cannot finish."""
    started = clock()

    def budget() -> float:
        remaining = deadline_seconds - (clock() - started)
        if remaining <= 1:
            raise ModelTimeoutError("The review ran out of time.")
        return min(call_timeout_seconds, remaining)

    def call(
        role: str,
        instructions: str,
        data: dict[str, Any],
        output_type: type[OutputT],
        check: Callable[[OutputT], list[str]] | None = None,
    ) -> OutputT:
        """One model call; a deterministic check failure gets one retry with feedback."""
        result = model.generate(
            role=role,
            instructions=instructions,
            data=_document(data),
            output_type=output_type,
            timeout_seconds=budget(),
        )
        if check is None:
            return result
        problems = check(result)
        if not problems:
            return result
        note_role_retry()
        result = model.generate(
            role=role,
            instructions=instructions,
            data=_document({**data, "revision_feedback": problems}),
            output_type=output_type,
            timeout_seconds=budget(),
        )
        if check(result):
            raise ModelOutputError(f"The {role} answer failed validation twice.")
        return result

    return call


def check_sources(draft: RecommendationDraft, *, challenged: bool) -> list[str]:
    """Evidence may cite the founder's challenge only in a reconsideration."""
    if challenged or all(e.source != "founder_challenge" for e in draft.evidence):
        return []
    return ["Evidence cites a founder challenge, but there is none in this review."]


def build_review_graph(
    model: StructuredModel,
    *,
    call_timeout_seconds: float,
    deadline_seconds: float,
    clock: Callable[[], float] = time.monotonic,
) -> Any:  # The compiled graph's generic type is not useful outside this module.
    call = make_caller(
        model,
        call_timeout_seconds=call_timeout_seconds,
        deadline_seconds=deadline_seconds,
        clock=clock,
    )

    def prepare_context(state: ReviewState) -> ReviewState:
        request = state["request"]
        i = request.initiative
        proposal = Commitment(
            id=INITIATIVE_ID,
            description=i.title,
            estimated_minutes=i.estimated_minutes,
            week=request.week,
            status=CommitmentStatus.PROPOSED,
        )
        # The existing engine, exactly as the capacity endpoint uses it. It also enforces
        # a confirmed context at the expected version.
        assessment = assess_capacity(
            request.context,
            expected_context_version=request.expected_version,
            week=request.week,
            existing=request.existing,
            proposal=proposal,
        )
        return {"assessment": assessment, "revisions": 0, "trace": ["prepare_context"]}

    def _base(state: ReviewState) -> dict[str, Any]:
        return base_data(state["request"], state["assessment"])

    def _allowed(state: ReviewState, paused_ids: Sequence[str] = ()) -> frozenset[Decimal]:
        return review_rules.allowed_hour_figures(
            state["assessment"],
            paused_ids,
            quoted=review_rules.hour_figures_in(founder_texts(state["request"])),
        )

    def analyst(state: ReviewState) -> ReviewState:
        assessment = state["assessment"]
        allowed = _allowed(state)

        def check(out: AnalystFindings) -> list[str]:
            return review_rules.check_text(texts_in(out), allowed) + review_rules.check_ids(
                out.at_risk_commitment_ids,
                (c.id for c in assessment.existing),
                what="at_risk_commitment_ids",
            )

        findings = call("analyst", prompts.ANALYST, _base(state), AnalystFindings, check)
        return {"analyst": findings, "trace": ["analyst"]}

    def strategist(state: ReviewState) -> ReviewState:
        allowed = _allowed(state)
        data = {**_base(state), "analyst": findings_of(state["analyst"])}
        findings = call(
            "strategist",
            prompts.STRATEGIST,
            data,
            StrategistFindings,
            lambda out: review_rules.check_text(texts_in(out), allowed),
        )
        return {"strategist": findings, "trace": ["strategist"]}

    def skeptic(state: ReviewState) -> ReviewState:
        allowed = _allowed(state)
        data = {
            **_base(state),
            "analyst": findings_of(state["analyst"]),
            "strategist": findings_of(state["strategist"]),
        }
        findings = call(
            "skeptic",
            prompts.SKEPTIC,
            data,
            SkepticFindings,
            lambda out: review_rules.check_text(texts_in(out), allowed),
        )
        return {"skeptic": findings, "trace": ["skeptic"]}

    def _with_roles(state: ReviewState) -> dict[str, Any]:
        return {
            **_base(state),
            "analyst": findings_of(state["analyst"]),
            "strategist": findings_of(state["strategist"]),
            "skeptic": findings_of(state["skeptic"]),
        }

    def synthesize(state: ReviewState) -> ReviewState:
        data = _with_roles(state)
        if state.get("revisions", 0) > 0:
            data["revision_feedback"] = state.get("problems", [])
        draft = call("synthesize", prompts.SYNTHESIZE, data, RecommendationDraft)
        return {"draft": draft, "trace": ["synthesize"]}

    def verifier(state: ReviewState) -> ReviewState:
        data = {**_with_roles(state), "draft_recommendation": findings_of(state["draft"])}
        verification = call("verifier", prompts.VERIFIER, data, VerifierFindings)
        return {"verification": verification, "trace": ["verifier"]}

    def validate(state: ReviewState) -> ReviewState:
        assessment = state["assessment"]
        draft = state["draft"]
        verification = state["verification"]
        problems = review_rules.check_recommendation(
            assessment,
            verdict=draft.verdict,
            paused_ids=draft.paused_commitment_ids,
            uncertainty=draft.uncertainty.level,
        )
        allowed = _allowed(state, draft.paused_commitment_ids)
        problems += review_rules.check_text(
            texts_in(draft, skip=frozenset({"paused_commitment_ids"})), allowed
        )
        problems += check_sources(draft, challenged=False)
        problems += [f"Verifier: {f.detail}" for f in verification.blocking]
        if not verification.verdict_supported and not verification.blocking:
            problems.append(f"Verifier did not support the verdict: {verification.summary}")
        return {"problems": problems, "trace": ["validate"]}

    def revise(state: ReviewState) -> ReviewState:
        note_revision()
        return {"revisions": state.get("revisions", 0) + 1, "trace": ["revise"]}

    def after_validate(state: ReviewState) -> Literal["done", "revise"]:
        if state.get("problems") and state.get("revisions", 0) < MAX_REVISIONS:
            return "revise"
        return "done"

    graph = StateGraph(ReviewState)
    graph.add_node("prepare_context", prepare_context)
    graph.add_node("analyst", analyst)
    graph.add_node("strategist", strategist)
    graph.add_node("skeptic", skeptic)
    graph.add_node("synthesize", synthesize)
    graph.add_node("verifier", verifier)
    graph.add_node("validate", validate)
    graph.add_node("revise", revise)
    graph.add_edge(START, "prepare_context")
    for current, following in itertools.pairwise(NODE_ORDER):
        graph.add_edge(current, following)
    graph.add_conditional_edges("validate", after_validate, {"revise": "revise", "done": END})
    graph.add_edge("revise", "synthesize")
    return graph.compile()


def _checks(assessment: CapacityAssessment, draft: RecommendationDraft) -> tuple[str, ...]:
    """What the deterministic validation established, in words, for the founder."""
    checks = [
        "Every hour figure comes from the capacity engine or the founder's own words.",
        "No percentages, confidence scores or links.",
        "Every commitment named exists.",
    ]
    f = assessment.figures
    if draft.verdict == "DO" and draft.paused_commitment_ids:
        checks.append("The work proposed for pausing covers the shortfall.")
    elif draft.verdict == "DO":
        checks.append("DO fits within capacity.")
    if f.completeness.value != "complete":
        checks.append("Uncertainty is not low, because some estimates are missing.")
    return tuple(checks)


def run_review(
    request: ReviewRequest,
    model: StructuredModel,
    *,
    call_timeout_seconds: float,
    deadline_seconds: float,
    clock: Callable[[], float] = time.monotonic,
) -> ReviewResult:
    """Run the graph once. Raises a ``ModelError`` subclass or a domain error; never
    returns a recommendation that failed validation."""
    graph = build_review_graph(
        model,
        call_timeout_seconds=call_timeout_seconds,
        deadline_seconds=deadline_seconds,
        clock=clock,
    )
    state: ReviewState = graph.invoke({"request": request, "trace": []})
    if state.get("problems"):
        raise RecommendationRejectedError(state["problems"])
    return ReviewResult(
        model=model.name,
        assessment=state["assessment"],
        analyst=state["analyst"],
        strategist=state["strategist"],
        skeptic=state["skeptic"],
        recommendation=state["draft"],
        verification=state["verification"],
        revisions=state.get("revisions", 0),
        trace=tuple(state["trace"]),
        checks=_checks(state["assessment"], state["draft"]),
    )
