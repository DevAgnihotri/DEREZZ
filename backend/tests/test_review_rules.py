"""Deterministic checks on AI recommendations (domain/review_rules.py)."""

from collections.abc import Sequence
from decimal import Decimal

from derez_api.domain.capacity import (
    CapacityAssessment,
    Commitment,
    CommitmentStatus,
    assess_capacity,
)
from derez_api.domain.review_rules import (
    allowed_hour_figures,
    check_ids,
    check_recommendation,
    check_text,
    hour_figures_in,
)
from tests.test_capacity_domain import (
    LAUNCHPAD_EXISTING,
    WEEK,
    commitment,
    confirmed_context,
)


def launchpad(
    proposal_hours: float | None = 10, existing: Sequence[Commitment] | None = None
) -> CapacityAssessment:
    proposal = commitment("backend-migration", proposal_hours, status=CommitmentStatus.PROPOSED)
    return assess_capacity(
        confirmed_context(),
        expected_context_version=2,
        week=WEEK,
        existing=LAUNCHPAD_EXISTING if existing is None else existing,
        proposal=proposal,
    )


def test_allowed_figures_are_the_engines() -> None:
    allowed = allowed_hour_figures(launchpad())

    for value in ("15", "12", "3", "10", "22", "7", "4", "5", "0"):
        assert Decimal(value) in allowed
    assert Decimal("8") not in allowed


def test_pausing_adds_python_computed_figures() -> None:
    assessment = launchpad()

    allowed = allowed_hour_figures(assessment, ["user-interviews", "beta-signup"])

    # Paused 8 h: existing work falls to 4 h, the plan to 14 h.
    assert {Decimal("8"), Decimal("4"), Decimal("14")} <= allowed


def test_check_text_flags_invented_hours_percentages_and_links() -> None:
    allowed = allowed_hour_figures(launchpad())

    assert check_text(["It plans 22 h, a 7-hour shortfall of 15 hours."], allowed) == []
    problems = check_text(
        ["It needs 8 h.", "We are 90% sure.", "See https://example.com."], allowed
    )

    assert any("8 h" in p for p in problems)
    assert any("percentage" in p for p in problems)
    assert any("link" in p for p in problems)


def test_other_numbers_are_not_hour_figures() -> None:
    allowed = allowed_hour_figures(launchpad())

    assert check_text(["Reach 20 beta users in 30 days with 2 people."], allowed) == []


def test_founder_quoted_hours_are_allowed_only_when_quoted() -> None:
    quoted = hour_figures_in(["Each onboarding call takes 1.5 hours."])
    allowed = allowed_hour_figures(launchpad(), quoted=quoted)

    assert check_text(["Calls take 1.5 h each."], allowed) == []
    assert check_text(["Calls take 2.5 h each."], allowed) != []


def test_check_ids() -> None:
    known = ["onboarding", "user-interviews"]

    assert check_ids(["onboarding"], known, what="x") == []
    assert "do not exist: ghost" in check_ids(["ghost"], known, what="x")[0]
    assert "more than once" in check_ids(["onboarding", "Onboarding"], known, what="x")[0]


class TestCheckRecommendation:
    def test_do_with_a_shortfall_must_pause_enough(self) -> None:
        assessment = launchpad()  # 7 h short

        too_little = check_recommendation(
            assessment, verdict="DO", paused_ids=["beta-signup"], uncertainty="medium"
        )
        enough = check_recommendation(
            assessment,
            verdict="DO",
            paused_ids=["user-interviews", "beta-signup"],
            uncertainty="medium",
        )

        assert any("pause at least 7 h" in p for p in too_little)
        assert enough == []

    def test_do_is_impossible_when_the_proposal_alone_exceeds_capacity(self) -> None:
        assessment = launchpad(proposal_hours=20)

        problems = check_recommendation(
            assessment,
            verdict="DO",
            paused_ids=["onboarding", "user-interviews", "beta-signup"],
            uncertainty="medium",
        )

        assert any("DO is not possible" in p for p in problems)

    def test_only_do_may_pause_work(self) -> None:
        problems = check_recommendation(
            launchpad(), verdict="DEFER", paused_ids=["onboarding"], uncertainty="medium"
        )

        assert problems == ["Only a DO recommendation may propose pausing existing work."]

    def test_a_do_that_fits_needs_no_pause(self) -> None:
        assessment = launchpad(proposal_hours=3)

        assert (
            check_recommendation(assessment, verdict="DO", paused_ids=[], uncertainty="low") == []
        )

    def test_missing_estimates_rule_out_low_uncertainty(self) -> None:
        assessment = launchpad(proposal_hours=None)

        problems = check_recommendation(
            assessment, verdict="DEFER", paused_ids=[], uncertainty="low"
        )

        assert any("Uncertainty cannot be low" in p for p in problems)

    def test_unknown_paused_id(self) -> None:
        problems = check_recommendation(
            launchpad(), verdict="DO", paused_ids=["ghost"], uncertainty="medium"
        )

        assert any("do not exist" in p for p in problems)
