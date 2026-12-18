"""Unit tests for the capacity core: pure arithmetic, bounds and the assessment rules."""

from dataclasses import replace
from decimal import Decimal
from itertools import product
from uuid import uuid4

import pytest

from derez_api.domain.capacity import (
    Balance,
    Bound,
    Commitment,
    CommitmentStatus,
    Completeness,
    Figure,
    PlanningWeek,
    assess_capacity,
    calculate,
    format_hours,
    hours_from_minutes,
    minutes_from_hours,
)
from derez_api.domain.errors import (
    CommitmentValidationError,
    ContextNotConfirmedError,
    VersionConflictError,
)
from derez_api.domain.strategic_context import (
    ContextStatus,
    Stage,
    StrategicContext,
    StrategicContextDetails,
    confirm,
    new_draft,
)
from tests.conftest import FIXED_NOW

H = 60  # minutes per hour, to keep the tables readable
WEEK = PlanningWeek(2026, 49)


def exact(hours: float) -> Figure:
    return Figure(int(hours * H), Bound.EXACT)


# --- calculate(): the LaunchPad AI demo ----------------------------------------------


class TestLaunchPadScenario:
    """15 h a week; onboarding 4 h, interviews 5 h, beta signup 3 h; migration 10 h."""

    figures = calculate(15 * H, [4 * H, 5 * H, 3 * H], 10 * H)

    def test_existing_allocated_is_12_hours(self) -> None:
        assert self.figures.existing_allocated == exact(12)

    def test_remaining_is_3_hours(self) -> None:
        assert self.figures.remaining == exact(3)
        assert self.figures.existing_overage == exact(0)

    def test_proposed_total_is_22_hours(self) -> None:
        assert self.figures.proposal == exact(10)
        assert self.figures.proposed_total == exact(22)

    def test_shortfall_is_7_hours(self) -> None:
        assert self.figures.balance is Balance.SHORTFALL
        assert self.figures.balance_amount == exact(7)

    def test_7_hours_of_existing_work_must_be_displaced(self) -> None:
        assert self.figures.minimum_displacement == exact(7)
        assert self.figures.proposal_exceeds_capacity is False

    def test_everything_is_known(self) -> None:
        assert self.figures.completeness is Completeness.COMPLETE


# --- calculate(): boundaries ---------------------------------------------------------


class TestBoundaries:
    def test_exact_fit(self) -> None:
        f = calculate(15 * H, [5 * H, 5 * H], 5 * H)

        assert f.balance is Balance.EXACT_FIT
        assert f.balance_amount == exact(0)
        assert f.minimum_displacement == exact(0)

    def test_zero_work(self) -> None:
        f = calculate(15 * H, [], 0)

        assert f.existing_allocated == exact(0)
        assert f.remaining == exact(15)
        assert f.balance is Balance.SURPLUS
        assert f.balance_amount == exact(15)
        assert f.minimum_displacement == exact(0)

    def test_empty_existing_list_with_a_proposal(self) -> None:
        f = calculate(15 * H, [], 10 * H)

        assert f.remaining == exact(15)
        assert f.balance_amount == exact(5)
        assert f.balance is Balance.SURPLUS

    def test_zero_capacity(self) -> None:
        f = calculate(0, [], 1 * H)

        assert f.remaining == exact(0)
        assert f.balance is Balance.SHORTFALL
        assert f.balance_amount == exact(1)
        assert f.added_shortfall == exact(1)
        # Nothing exists to displace, and displacing could not help anyway.
        assert f.minimum_displacement is None
        assert f.unavoidable_shortfall == exact(1)
        assert f.proposal_exceeds_capacity is True

    def test_proposal_equal_to_capacity_with_nothing_else(self) -> None:
        f = calculate(15 * H, [], 15 * H)

        assert f.balance is Balance.EXACT_FIT
        assert f.proposal_exceeds_capacity is False

    def test_proposal_larger_than_capacity_cannot_be_fixed_by_displacement(self) -> None:
        f = calculate(15 * H, [5 * H], 20 * H)

        assert f.balance_amount == exact(10)
        assert f.added_shortfall == exact(10)
        # Displacing all 5 h of existing work would still leave 5 h missing, so no
        # displacement figure is offered; the unavoidable part is reported instead.
        assert f.minimum_displacement is None
        assert f.unavoidable_shortfall == exact(5)
        assert f.proposal_exceeds_capacity is True

    def test_proposal_alone_over_capacity_on_top_of_existing_overload(self) -> None:
        f = calculate(15 * H, [18 * H], 20 * H)

        assert f.existing_overage == exact(3)
        assert f.balance_amount == exact(23)
        assert f.added_shortfall == exact(20)  # the proposal's own hours, nothing more
        assert f.unavoidable_shortfall == exact(5)
        assert f.minimum_displacement is None

    def test_existing_overload_with_no_new_hours_adds_nothing(self) -> None:
        f = calculate(15 * H, [18 * H], 0)

        assert f.balance is Balance.SHORTFALL
        assert f.balance_amount == exact(3)
        assert f.added_shortfall == exact(0)
        assert f.minimum_displacement == exact(3)

    def test_exact_fit_after_existing_work_adds_nothing(self) -> None:
        f = calculate(15 * H, [12 * H], 3 * H)

        assert f.balance is Balance.EXACT_FIT
        assert f.added_shortfall == exact(0)
        assert f.minimum_displacement == exact(0)
        assert f.unavoidable_shortfall == exact(0)

    def test_existing_work_already_over_capacity_is_an_overage_not_negative(self) -> None:
        f = calculate(15 * H, [10 * H, 8 * H], 2 * H)

        assert f.remaining == exact(0)
        assert f.existing_overage == exact(3)
        assert f.proposed_total == exact(20)
        assert f.balance_amount == exact(5)
        # 3 h of the shortfall existed before the proposal; the proposal adds its 2 h.
        assert f.added_shortfall == exact(2)
        assert f.minimum_displacement == exact(5)
        assert f.unavoidable_shortfall == exact(0)

    def test_quarter_hours_add_up_exactly(self) -> None:
        f = calculate(15 * H, [90, 135], 45)  # 1.5 h + 2.25 h, proposal 0.75 h

        assert f.existing_allocated.minutes == 225
        assert hours_from_minutes(f.proposed_total.minutes if f.proposed_total else 0) == Decimal(
            "4.5"
        )

    @pytest.mark.parametrize(
        ("capacity", "existing", "proposal"),
        [(-1, [], 0), (60, [-15], 0), (60, [], -15)],
    )
    def test_negative_input_is_refused(
        self, capacity: int, existing: list[int | None], proposal: int
    ) -> None:
        with pytest.raises(ValueError, match="negative"):
            calculate(capacity, existing, proposal)


def test_invariants_hold_for_every_small_complete_scenario() -> None:
    """Exhaustive over 0-5 h capacity, up to two commitments and a 0-5 h proposal."""
    steps = range(0, 5 * H + 1, 15 * 4)  # whole hours keep the grid small
    for capacity, a, b, proposal in product(steps, steps, steps, steps):
        for existing in ([], [a], [a, b]):
            f = calculate(capacity, existing, proposal)
            allocated = sum(existing)
            total = allocated + proposal
            assert f.existing_allocated.minutes == allocated
            assert f.remaining.minutes == max(capacity - allocated, 0)
            assert f.existing_overage.minutes == max(allocated - capacity, 0)
            assert f.remaining.minutes * f.existing_overage.minutes == 0
            assert f.proposed_total is not None and f.proposed_total.minutes == total
            assert f.balance_amount is not None
            assert f.balance_amount.minutes == abs(total - capacity)
            expected = (
                Balance.SHORTFALL
                if total > capacity
                else Balance.EXACT_FIT
                if total == capacity
                else Balance.SURPLUS
            )
            assert f.balance is expected

            # The shortfall splits into what already existed and what the proposal adds.
            assert f.added_shortfall is not None
            added = f.added_shortfall.minutes
            assert 0 <= added <= proposal
            assert max(total - capacity, 0) == f.existing_overage.minutes + added

            # The part no displacement can remove depends only on the proposal.
            assert f.unavoidable_shortfall == Figure(max(proposal - capacity, 0), Bound.EXACT)
            assert f.proposal_exceeds_capacity is (proposal > capacity)

            if proposal <= capacity:
                # A displacement figure exists, is possible, works, and is the least.
                assert f.minimum_displacement is not None
                displaced = f.minimum_displacement.minutes
                assert 0 <= displaced <= allocated
                assert total - displaced <= capacity
                assert displaced == 0 or total - (displaced - 15) > capacity
            else:
                # Even displacing all existing work leaves the proposal over capacity.
                assert f.minimum_displacement is None
                assert total - allocated > capacity

            assert all(
                fig.bound is Bound.EXACT
                for fig in (f.existing_allocated, f.remaining, f.proposed_total, f.added_shortfall)
            )


# --- calculate(): missing estimates ---------------------------------------------------


class TestMissingEstimates:
    def test_unestimated_existing_work_turns_figures_into_bounds(self) -> None:
        f = calculate(15 * H, [4 * H, None], 10 * H)

        assert f.completeness is Completeness.PARTIAL
        assert f.existing_allocated == Figure(4 * H, Bound.AT_LEAST)
        assert f.remaining == Figure(11 * H, Bound.AT_MOST)
        assert f.proposed_total == Figure(14 * H, Bound.AT_LEAST)
        # The known work fits, but the unknown work might not: no verdict on fit.
        assert f.balance is Balance.UNDETERMINED
        assert f.balance_amount == Figure(1 * H, Bound.AT_MOST)
        assert f.added_shortfall == Figure(0, Bound.AT_LEAST)
        assert f.minimum_displacement == Figure(0, Bound.AT_LEAST)

    def test_known_work_filling_capacity_leaves_exactly_nothing_to_spare(self) -> None:
        # "At most 0 h" of a non-negative amount is exactly 0 h.
        f = calculate(15 * H, [5 * H, None], 10 * H)

        assert f.balance is Balance.UNDETERMINED
        assert f.balance_amount == Figure(0, Bound.EXACT)

    def test_added_shortfall_is_exact_once_it_equals_the_proposal(self) -> None:
        # Known work is already over capacity, so the proposal adds exactly its own hours,
        # whatever the unestimated work turns out to be.
        f = calculate(15 * H, [16 * H, None], 2 * H)

        assert f.existing_overage == Figure(1 * H, Bound.AT_LEAST)
        assert f.balance_amount == Figure(3 * H, Bound.AT_LEAST)
        assert f.added_shortfall == exact(2)

    def test_known_shortfall_stays_a_shortfall_with_a_lower_bound(self) -> None:
        f = calculate(15 * H, [10 * H, None], 10 * H)

        assert f.balance is Balance.SHORTFALL
        assert f.balance_amount == Figure(5 * H, Bound.AT_LEAST)
        assert f.added_shortfall == Figure(5 * H, Bound.AT_LEAST)
        assert f.minimum_displacement == Figure(5 * H, Bound.AT_LEAST)

    def test_known_overage_leaves_exactly_zero_remaining(self) -> None:
        f = calculate(15 * H, [16 * H, None], 0)

        assert f.remaining == Figure(0, Bound.EXACT)
        assert f.existing_overage == Figure(1 * H, Bound.AT_LEAST)

    def test_unestimated_proposal_means_insufficient_information(self) -> None:
        f = calculate(15 * H, [4 * H, 5 * H, 3 * H], None)

        assert f.completeness is Completeness.INSUFFICIENT
        assert f.existing_allocated == exact(12)
        assert f.remaining == exact(3)
        assert f.proposal is None
        assert f.proposed_total is None
        assert f.balance is None
        assert f.added_shortfall is None
        assert f.minimum_displacement is None
        assert f.unavoidable_shortfall is None
        assert f.proposal_exceeds_capacity is None


# --- Units and weeks ----------------------------------------------------------------


class TestUnits:
    @pytest.mark.parametrize(
        ("hours", "minutes"),
        [("0", 0), ("0.25", 15), ("1.5", 90), ("2.25", 135), ("10", 600), ("168", 10080)],
    )
    def test_quarter_hours_convert_exactly(self, hours: str, minutes: int) -> None:
        assert minutes_from_hours(Decimal(hours)) == minutes
        assert hours_from_minutes(minutes) == Decimal(hours)

    @pytest.mark.parametrize("hours", ["0.1", "0.125", "1.3", "2.2"])
    def test_finer_than_a_quarter_hour_is_refused(self, hours: str) -> None:
        with pytest.raises(ValueError, match=r"0\.25"):
            minutes_from_hours(Decimal(hours))

    @pytest.mark.parametrize(("minutes", "text"), [(0, "0 h"), (135, "2.25 h"), (720, "12 h")])
    def test_format_hours(self, minutes: int, text: str) -> None:
        assert format_hours(minutes) == text


class TestPlanningWeek:
    def test_round_trip(self) -> None:
        week = PlanningWeek.parse("2026-W49")

        assert week == PlanningWeek(2026, 49)
        assert str(week) == "2026-W49"
        assert week.monday.isoformat() == "2026-11-30"

    def test_week_53_exists_only_in_long_years(self) -> None:
        assert str(PlanningWeek.parse("2026-W53")) == "2026-W53"
        with pytest.raises(ValueError):
            PlanningWeek.parse("2025-W53")

    @pytest.mark.parametrize(
        "text",
        [
            "2026-W00",
            "2026-W54",
            "2026W49",
            "2026-W5",
            "26-W49",
            "2026-w49",
            "abcd-W49",
            " 2026-W49",
            "2026-W49\n",
            # Other scripts' numerals: str.isdigit() and int() accept them, we do not.
            "\u0662\u0660\u0662\u0666-W49",  # Arabic-Indic
            "\u06f2\u06f0\u06f2\u06f6-W49",  # Extended Arabic-Indic (Persian)
            "\uff12\uff10\uff12\uff16-W49",  # fullwidth
            "2026-W\u096a\u096f",  # Devanagari
            "2026-W\u00b2\u00b9",  # superscripts
        ],
    )
    def test_malformed_weeks_are_refused(self, text: str) -> None:
        with pytest.raises(ValueError):
            PlanningWeek.parse(text)


# --- assess_capacity(): rules around the arithmetic ----------------------------------


def commitment(
    cid: str,
    hours: float | None,
    *,
    status: CommitmentStatus = CommitmentStatus.COMMITTED,
    week: PlanningWeek = WEEK,
) -> Commitment:
    minutes = None if hours is None else int(hours * H)
    return Commitment(cid, f"Work item {cid}", minutes, week, status)


def confirmed_context(capacity_hours: int = 15) -> StrategicContext:
    details = StrategicContextDetails(
        company_name="LaunchPad AI",
        product_description="An onboarding assistant for B2B SaaS trials.",
        stage=Stage.PRE_SEED,
        team_size=2,
        primary_goal="20 beta users",
        goal_deadline=None,
        secondary_goals=(),
        weekly_capacity_hours=capacity_hours,
        constraints=(),
        goal_baseline="6 beta users",
        putting_off="Calling the trial users who dropped off; it feels awkward.",
        booked=("Investor call on Tuesday",),
        week_deadlines=("Demo for the pilot team on Friday",),
    )
    draft = new_draft(details, context_id=uuid4(), now=FIXED_NOW)
    return confirm(draft, expected_version=1, now=FIXED_NOW)


LAUNCHPAD_EXISTING = [
    commitment("onboarding", 4),
    commitment("user-interviews", 5),
    commitment("beta-signup", 3),
]
MIGRATION = commitment("backend-migration", 10, status=CommitmentStatus.PROPOSED)


class TestAssessCapacity:
    def test_launchpad_assessment_explains_the_working(self) -> None:
        context = confirmed_context()

        result = assess_capacity(
            context,
            expected_context_version=2,
            week=WEEK,
            existing=LAUNCHPAD_EXISTING,
            proposal=MIGRATION,
        )

        assert result.context_id == context.id
        assert result.context_version == 2
        assert result.figures.balance_amount == exact(7)
        text = " ".join(result.explanation)
        assert "Weekly capacity from the confirmed strategic context: 15 h." in text
        assert "Existing commitments take 12 h (4 h + 5 h + 3 h)." in text
        assert "Remaining before the proposal: 3 h." in text
        assert "bringing the total to 22 h" in text
        assert "shortfall of 7 h" in text
        assert "7 h of existing work would have to be displaced" in text
        assert "founder's decision" in text

    def test_no_verdict_and_nothing_modified(self) -> None:
        result = assess_capacity(
            confirmed_context(),
            expected_context_version=2,
            week=WEEK,
            existing=LAUNCHPAD_EXISTING,
            proposal=MIGRATION,
        )

        assert result.existing == tuple(LAUNCHPAD_EXISTING)
        assert result.proposal == MIGRATION
        assert any("DO / DEFER / DROP" in line for line in result.not_assessed)
        assert any("founder's own estimates" in line for line in result.assumptions)

    def test_draft_context_cannot_be_assessed(self) -> None:
        draft = replace(confirmed_context(), status=ContextStatus.DRAFT)

        with pytest.raises(ContextNotConfirmedError):
            assess_capacity(
                draft, expected_context_version=2, week=WEEK, existing=[], proposal=MIGRATION
            )

    def test_context_version_must_match(self) -> None:
        with pytest.raises(VersionConflictError):
            assess_capacity(
                confirmed_context(),
                expected_context_version=1,
                week=WEEK,
                existing=[],
                proposal=MIGRATION,
            )

    def test_duplicate_ids_are_refused_case_insensitively(self) -> None:
        existing = [commitment("onboarding", 4), commitment("Onboarding", 2)]
        proposal = commitment("ONBOARDING", 1, status=CommitmentStatus.PROPOSED)

        with pytest.raises(CommitmentValidationError) as caught:
            assess_capacity(
                confirmed_context(),
                expected_context_version=2,
                week=WEEK,
                existing=existing,
                proposal=proposal,
            )

        assert [p.field for p in caught.value.problems] == ["existing.1.id", "proposal.id"]

    def test_commitments_for_another_week_are_refused(self) -> None:
        other = PlanningWeek(2026, 50)
        existing = [commitment("onboarding", 4), commitment("interviews", 5, week=other)]
        proposal = commitment("migration", 10, status=CommitmentStatus.PROPOSED, week=other)

        with pytest.raises(CommitmentValidationError) as caught:
            assess_capacity(
                confirmed_context(),
                expected_context_version=2,
                week=WEEK,
                existing=existing,
                proposal=proposal,
            )

        assert [p.field for p in caught.value.problems] == ["existing.1.week", "proposal.week"]

    def test_unestimated_items_are_listed_and_explained(self) -> None:
        result = assess_capacity(
            confirmed_context(),
            expected_context_version=2,
            week=WEEK,
            existing=[commitment("onboarding", 4), commitment("support", None)],
            proposal=commitment("migration", None, status=CommitmentStatus.PROPOSED),
        )

        assert result.unestimated == ("support", "migration")
        assert result.figures.completeness is Completeness.INSUFFICIENT
        text = " ".join(result.explanation)
        assert "1 existing commitment(s) have no estimate" in text
        assert "cannot be calculated" in text

    def test_proposal_bigger_than_the_week_is_explained(self) -> None:
        result = assess_capacity(
            confirmed_context(),
            expected_context_version=2,
            week=WEEK,
            existing=[commitment("onboarding", 4)],
            proposal=commitment("rewrite", 20, status=CommitmentStatus.PROPOSED),
        )

        text = " ".join(result.explanation)
        assert "displacing existing work cannot make it fit" in text
        assert "even with all existing work displaced, 5 h would still be missing" in text
        assert "would have to be displaced" not in text


class TestExplanationWording:
    def test_unknown_existing_work_is_not_called_at_least_zero(self) -> None:
        result = assess_capacity(
            confirmed_context(),
            expected_context_version=2,
            week=WEEK,
            existing=[commitment("support", None)],
            proposal=commitment("rewrite", 2, status=CommitmentStatus.PROPOSED),
        )

        text = " ".join(result.explanation)
        assert "at least 0 h" not in text
        assert "at most 0 h" not in text
        assert "the time they take is not known" in text

    def test_existing_overload_is_explained_separately_from_the_proposal(self) -> None:
        result = assess_capacity(
            confirmed_context(),  # 15 h
            expected_context_version=2,
            week=WEEK,
            existing=[commitment("a", 10), commitment("b", 8)],
            proposal=commitment("c", 2, status=CommitmentStatus.PROPOSED),
        )

        text = " ".join(result.explanation)
        assert "already exceed capacity by 3 h" in text
        assert "3 h was already over before the proposal, and the proposal adds 2 h" in text
        assert "5 h of existing work would have to be displaced" in text
