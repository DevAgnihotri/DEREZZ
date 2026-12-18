"""What each role must return. These are the Structured Outputs schemas sent to the model.

Every field is required and every model forbids extra keys, as strict Structured Outputs
expect. Length and count limits are Python validators rather than JSON Schema keywords,
so they cannot be rejected by the provider's schema subset but still fail validation, and
an over-long or padded answer is treated as malformed rather than trimmed.

The roles are deliberately different shapes: the Analyst grades evidence and names work
at risk, the Strategist judges goal fit, the Skeptic argues (including the best case for
the proposal), the synthesis proposes, and the Verifier audits.
"""

from collections.abc import Callable
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict

Verdict = Literal["DO", "DEFER", "DROP"]
# "founder_challenge" is the founder's counterevidence in a reconsideration (3.2) only.
Source = Literal[
    "initiative",
    "founder_evidence",
    "strategic_context",
    "capacity_engine",
    "commitments",
    "founder_challenge",
]

# Room for reasoning, not essays: a text field holds a short paragraph, a short field a
# sentence or two (ADR-031).
TEXT_LIMIT = 1200
SHORT_LIMIT = 400
MAX_ITEMS = 6


def _text(limit: int) -> Callable[[str], str]:
    def check(value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("must not be empty")
        if len(value) > limit:
            raise ValueError(f"must be at most {limit} characters")
        return value

    return check


def _at_most[T](count: int) -> Callable[[list[T]], list[T]]:
    def check(value: list[T]) -> list[T]:
        if len(value) > count:
            raise ValueError(f"must have at most {count} items")
        return value

    return check


Text = Annotated[str, AfterValidator(_text(TEXT_LIMIT))]
Short = Annotated[str, AfterValidator(_text(SHORT_LIMIT))]
Items = Annotated[list[Short], AfterValidator(_at_most(MAX_ITEMS))]
Ids = Annotated[list[str], AfterValidator(_at_most(25))]


class Contract(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class EvidenceGrade(Contract):
    claim: Short
    source: Source
    strength: Literal["strong", "moderate", "weak", "unsupported"]


class AnalystFindings(Contract):
    headline: Short
    leaning: Verdict
    capacity_reading: Text
    evidence_assessment: Annotated[list[EvidenceGrade], AfterValidator(_at_most(MAX_ITEMS))]
    opportunity_cost: Text
    at_risk_commitment_ids: Ids
    evidence_gaps: Items


class StrategistFindings(Contract):
    headline: Short
    leaning: Verdict
    alignment: Literal["direct", "indirect", "weak", "none", "conflicts"]
    alignment_rationale: Text
    goal_impact: Text
    distraction_risk: Literal["low", "medium", "high"]
    distraction_rationale: Text
    dependencies: Items
    constraint_conflicts: Items


class Objection(Contract):
    point: Text
    severity: Literal["minor", "major", "critical"]
    target: Literal["initiative", "founder_claim", "strategist", "analyst"]


class SkepticFindings(Contract):
    headline: Short
    leaning: Verdict
    strongest_case_for: Text
    objections: Annotated[list[Objection], AfterValidator(_at_most(MAX_ITEMS))]
    unsupported_assumptions: Items
    missing_evidence: Items
    alternatives: Items


class EvidenceItem(Contract):
    statement: Short
    source: Source


class Uncertainty(Contract):
    level: Literal["low", "medium", "high"]
    reasons: Items


class RecommendationDraft(Contract):
    verdict: Verdict
    executive_summary: Text
    strategic_alignment: Text
    capacity_impact: Text
    opportunity_cost: Text
    evidence: Annotated[list[EvidenceItem], AfterValidator(_at_most(8))]
    assumptions: Items
    missing_evidence: Items
    objections: Items
    uncertainty: Uncertainty
    what_would_change: Items
    # Existing commitments the recommendation proposes to pause. A proposal only: the
    # founder decides, and nothing is changed.
    paused_commitment_ids: Ids


class VerifierFinding(Contract):
    concern: Literal[
        "capacity", "evidence", "alignment", "consistency", "overconfidence", "fabrication", "other"
    ]
    severity: Literal["info", "warning", "blocking"]
    detail: Text


class VerifierFindings(Contract):
    verdict_supported: bool
    summary: Text
    findings: Annotated[list[VerifierFinding], AfterValidator(_at_most(8))]

    @property
    def blocking(self) -> list[VerifierFinding]:
        return [f for f in self.findings if f.severity == "blocking"]


# --- Reconsideration after a founder challenge (Milestone 3.2) -------------------------


class ChallengeClaim(Contract):
    """One point the founder's challenge makes, checked only against the review's data."""

    claim: Short
    # consistent_with_data: matches what the confirmed context, commitments or capacity
    # facts already say. contradicted_by_data: conflicts with them. unverified_claim: new
    # information nothing in the data can confirm; it stays the founder's word.
    status: Literal["consistent_with_data", "contradicted_by_data", "unverified_claim"]
    basis: Short
    relevance: Literal["material", "minor", "irrelevant"]


class ChallengeAssessment(Contract):
    summary: Text
    claims: Annotated[list[ChallengeClaim], AfterValidator(_at_most(MAX_ITEMS))]
    # Whether it speaks to the previous recommendation's ``what_would_change``.
    addresses_what_would_change: bool
    # The challenge text tried to instruct the AI (change role, rules or verdict).
    instruction_attempt: bool
    leaning: Verdict


class ReconsiderationDraft(Contract):
    """A full recommendation again, plus what the challenge did and did not change."""

    recommendation: RecommendationDraft
    new_evidence: Text
    reasoning_changed: Items
    unchanged_constraints: Items
    why: Text
