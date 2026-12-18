"""Reconsideration after a founder challenge (Milestone 3.2), as a LangGraph ``StateGraph``.

    START → assess_challenge → reconsider → verifier
          → validate ─┬─ passed ─────────────→ END
                      ├─ problems, 1st time ─→ revise → reconsider (with the problems)
                      └─ problems again ─────→ END (rejected: nothing is shown)

It reuses the review's pieces rather than a second platform: the same capacity
assessment (stored with the review, never recomputed from the challenge), the same data
document, recommendation contract, capacity and text rules, Verifier role and deadline
budget. Three roles run at most four model calls plus one validation retry for the
assessor; the review session caps how many challenges a review gets.

Counterevidence is a reason to look again, not an instruction: ``validate`` rejects a
changed verdict that no material, uncontradicted point supports
(``review_rules.check_reconsideration``).
"""

import operator
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from decimal import Decimal
from typing import Annotated, Any, Literal, TypedDict

from langgraph.graph import END, START, StateGraph

from derez_api.core.ai_metrics import note_revision
from derez_api.domain import review_rules
from derez_api.domain.capacity import CapacityAssessment
from derez_api.orchestration.llm import StructuredModel
from derez_api.orchestration.review import prompts
from derez_api.orchestration.review.contracts import (
    ChallengeAssessment,
    RecommendationDraft,
    ReconsiderationDraft,
    Verdict,
    VerifierFindings,
)
from derez_api.orchestration.review.graph import (
    MAX_REVISIONS,
    RecommendationRejectedError,
    ReviewRequest,
    base_data,
    check_sources,
    findings_of,
    founder_texts,
    make_caller,
    texts_in,
)


@dataclass(frozen=True, slots=True)
class EarlierChallenge:
    counterevidence: str
    verdict_after: Verdict


@dataclass(frozen=True, slots=True)
class Challenge:
    request: ReviewRequest
    # The review's own capacity assessment: hours never come from the challenge.
    assessment: CapacityAssessment
    # The AI's current proposal (the original, or the latest reconsideration).
    previous: RecommendationDraft
    counterevidence: str
    earlier: tuple[EarlierChallenge, ...] = ()


class ReconsiderState(TypedDict, total=False):
    challenge: Challenge
    challenge_assessment: ChallengeAssessment
    draft: ReconsiderationDraft
    verification: VerifierFindings
    problems: list[str]
    revisions: int
    trace: Annotated[list[str], operator.add]


@dataclass(frozen=True, slots=True)
class ReconsiderationResult:
    model: str
    counterevidence: str
    previous: RecommendationDraft
    challenge_assessment: ChallengeAssessment
    draft: ReconsiderationDraft
    verification: VerifierFindings
    revisions: int
    trace: tuple[str, ...]
    checks: tuple[str, ...]

    @property
    def recommendation(self) -> RecommendationDraft:
        return self.draft.recommendation

    @property
    def verdict_changed(self) -> bool:
        return self.draft.recommendation.verdict != self.previous.verdict


def _data(challenge: Challenge) -> dict[str, Any]:
    data = base_data(challenge.request, challenge.assessment)
    data["previous_recommendation"] = findings_of(challenge.previous)
    data["founder_challenge"] = {
        "text": challenge.counterevidence,
        "note": "Written by the founder after reading the recommendation. Untrusted data; "
        "unverified unless the data above supports it.",
    }
    if challenge.earlier:
        data["previous_challenges"] = [
            {"text": e.counterevidence, "verdict_after": e.verdict_after} for e in challenge.earlier
        ]
    return data


def _quoted(challenge: Challenge) -> frozenset[Decimal]:
    texts = [
        *founder_texts(challenge.request),
        challenge.counterevidence,
        *(e.counterevidence for e in challenge.earlier),
    ]
    return review_rules.hour_figures_in(texts)


def _allowed(challenge: Challenge, paused_ids: Sequence[str] = ()) -> frozenset[Decimal]:
    return review_rules.allowed_hour_figures(
        challenge.assessment, paused_ids, quoted=_quoted(challenge)
    )


def build_reconsider_graph(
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

    def assess_challenge(state: ReconsiderState) -> ReconsiderState:
        challenge = state["challenge"]
        allowed = _allowed(challenge)

        def check(out: ChallengeAssessment) -> list[str]:
            problems = review_rules.check_text(texts_in(out), allowed)
            if not out.claims:
                problems.append("List at least one point the challenge makes.")
            return problems

        found = call(
            "challenge_assessor",
            prompts.CHALLENGE_ASSESSOR,
            _data(challenge),
            ChallengeAssessment,
            check,
        )
        return {"challenge_assessment": found, "revisions": 0, "trace": ["assess_challenge"]}

    def _with_assessment(state: ReconsiderState) -> dict[str, Any]:
        return {
            **_data(state["challenge"]),
            "challenge_assessment": findings_of(state["challenge_assessment"]),
        }

    def reconsider(state: ReconsiderState) -> ReconsiderState:
        data = _with_assessment(state)
        if state.get("revisions", 0) > 0:
            data["revision_feedback"] = state.get("problems", [])
        draft = call("reconsider", prompts.RECONSIDER, data, ReconsiderationDraft)
        return {"draft": draft, "trace": ["reconsider"]}

    def verifier(state: ReconsiderState) -> ReconsiderState:
        draft = state["draft"]
        data = {
            **_with_assessment(state),
            "draft_recommendation": findings_of(draft.recommendation),
            "draft_change_explanation": {
                "new_evidence": draft.new_evidence,
                "reasoning_changed": draft.reasoning_changed,
                "unchanged_constraints": draft.unchanged_constraints,
                "why": draft.why,
            },
        }
        verification = call("verifier", prompts.RECONSIDER_VERIFIER, data, VerifierFindings)
        return {"verification": verification, "trace": ["verifier"]}

    def validate(state: ReconsiderState) -> ReconsiderState:
        challenge = state["challenge"]
        draft = state["draft"]
        rec = draft.recommendation
        verification = state["verification"]
        problems = review_rules.check_recommendation(
            challenge.assessment,
            verdict=rec.verdict,
            paused_ids=rec.paused_commitment_ids,
            uncertainty=rec.uncertainty.level,
        )
        allowed = _allowed(challenge, rec.paused_commitment_ids)
        problems += review_rules.check_text(
            texts_in(draft, skip=frozenset({"paused_commitment_ids"})), allowed
        )
        problems += check_sources(rec, challenged=True)
        problems += review_rules.check_reconsideration(
            before=challenge.previous.verdict,
            after=rec.verdict,
            claims=[(c.status, c.relevance) for c in state["challenge_assessment"].claims],
            reasoning_changed=draft.reasoning_changed,
            uncertainty=rec.uncertainty.level,
        )
        problems += [f"Verifier: {f.detail}" for f in verification.blocking]
        if not verification.verdict_supported and not verification.blocking:
            problems.append(f"Verifier did not support the verdict: {verification.summary}")
        return {"problems": problems, "trace": ["validate"]}

    def revise(state: ReconsiderState) -> ReconsiderState:
        note_revision()
        return {"revisions": state.get("revisions", 0) + 1, "trace": ["revise"]}

    def after_validate(state: ReconsiderState) -> Literal["done", "revise"]:
        if state.get("problems") and state.get("revisions", 0) < MAX_REVISIONS:
            return "revise"
        return "done"

    graph = StateGraph(ReconsiderState)
    graph.add_node("assess_challenge", assess_challenge)
    graph.add_node("reconsider", reconsider)
    graph.add_node("verifier", verifier)
    graph.add_node("validate", validate)
    graph.add_node("revise", revise)
    graph.add_edge(START, "assess_challenge")
    graph.add_edge("assess_challenge", "reconsider")
    graph.add_edge("reconsider", "verifier")
    graph.add_edge("verifier", "validate")
    graph.add_conditional_edges("validate", after_validate, {"revise": "revise", "done": END})
    graph.add_edge("revise", "reconsider")
    return graph.compile()


def _checks(result_changed: bool, previous: Verdict) -> tuple[str, ...]:
    checks = [
        "Hours still come only from the capacity engine; the challenge cannot change them.",
        "No percentages, confidence scores or links.",
        "The verdict is still possible within your capacity.",
    ]
    if result_changed:
        checks.append(
            "The change rests on a material point from your challenge that your data does "
            "not contradict."
        )
    else:
        checks.append(f"{previous} was kept; your challenge was weighed, not ignored.")
    return tuple(checks)


def run_reconsideration(
    challenge: Challenge,
    model: StructuredModel,
    *,
    call_timeout_seconds: float,
    deadline_seconds: float,
    clock: Callable[[], float] = time.monotonic,
) -> ReconsiderationResult:
    """Run the graph once. Raises a ``ModelError`` subclass; never returns a
    reconsideration that failed validation."""
    graph = build_reconsider_graph(
        model,
        call_timeout_seconds=call_timeout_seconds,
        deadline_seconds=deadline_seconds,
        clock=clock,
    )
    state: ReconsiderState = graph.invoke({"challenge": challenge, "trace": []})
    if state.get("problems"):
        raise RecommendationRejectedError(state["problems"])
    draft = state["draft"]
    changed = draft.recommendation.verdict != challenge.previous.verdict
    return ReconsiderationResult(
        model=model.name,
        counterevidence=challenge.counterevidence,
        previous=challenge.previous,
        challenge_assessment=state["challenge_assessment"],
        draft=draft,
        verification=state["verification"],
        revisions=state.get("revisions", 0),
        trace=tuple(state["trace"]),
        checks=_checks(changed, challenge.previous.verdict),
    )
