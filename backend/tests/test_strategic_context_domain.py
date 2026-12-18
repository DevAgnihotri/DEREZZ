"""Unit tests for the strategic context rules: pure functions, no HTTP."""

from dataclasses import replace
from datetime import date, datetime, timedelta, timezone
from uuid import uuid4

import pytest

from derez_api.domain.errors import (
    AlreadyConfirmedError,
    ContextNotFoundError,
    ContextValidationError,
    VersionConflictError,
)
from derez_api.domain.strategic_context import (
    MAX_GOAL_HORIZON,
    ContextStatus,
    Stage,
    StrategicContext,
    StrategicContextDetails,
    confirm,
    local_dates,
    new_draft,
    normalise_details,
    revise_draft,
)
from tests.conftest import FIXED_NOW

TODAY = FIXED_NOW.date()  # 2026-12-03; at 09:00 UTC it is 2026-12-02 in UTC-12.


def details(**overrides: object) -> StrategicContextDetails:
    base = StrategicContextDetails(
        company_name="LaunchPad AI",
        product_description="An onboarding assistant for B2B SaaS trials.",
        stage=Stage.PRE_SEED,
        team_size=2,
        primary_goal="20 beta users",
        goal_deadline=date(2027, 3, 31),
        secondary_goals=("Publish a public changelog",),
        weekly_capacity_hours=15,
        constraints=("No paid acquisition before the beta",),
        goal_baseline="6 beta users",
        putting_off="Calling the trial users who dropped off; it feels awkward.",
        booked=("Investor call on Tuesday",),
        week_deadlines=("Demo for the pilot team on Friday",),
    )
    return replace(base, **overrides)  # type: ignore[arg-type]


def draft() -> StrategicContext:
    return new_draft(details(), context_id=uuid4(), now=FIXED_NOW)


class TestNormaliseDetails:
    def test_removes_case_insensitive_duplicates_keeping_first_spelling(self) -> None:
        result = normalise_details(
            details(constraints=("No hires", "no HIRES", "Bootstrapped", "No hires")),
            now=FIXED_NOW,
        )

        assert result.constraints == ("No hires", "Bootstrapped")

    def test_drops_secondary_goal_that_repeats_the_primary_goal(self) -> None:
        result = normalise_details(
            details(secondary_goals=("20 Beta Users", "Ship onboarding v2")), now=FIXED_NOW
        )

        assert result.secondary_goals == ("Ship onboarding v2",)

    def test_keeps_valid_details_unchanged(self) -> None:
        original = details()

        assert normalise_details(original, now=FIXED_NOW) == original

    def test_accepts_no_deadline(self) -> None:
        assert normalise_details(details(goal_deadline=None), now=FIXED_NOW).goal_deadline is None

    def test_accepts_deadline_today(self) -> None:
        result = normalise_details(details(goal_deadline=TODAY), now=FIXED_NOW)

        assert result.goal_deadline == TODAY

    def test_rejects_deadline_in_the_past_everywhere(self) -> None:
        with pytest.raises(ContextValidationError) as caught:
            normalise_details(details(goal_deadline=TODAY - timedelta(days=2)), now=FIXED_NOW)

        assert [p.field for p in caught.value.problems] == ["goal_deadline"]
        assert caught.value.problems[0].message == "The deadline is in the past."

    def test_accepts_deadline_at_the_horizon(self) -> None:
        # At 09:00 UTC the latest local date (UTC+14) is still 2026-12-03.
        edge = TODAY + MAX_GOAL_HORIZON

        assert normalise_details(details(goal_deadline=edge), now=FIXED_NOW).goal_deadline == edge

    def test_rejects_deadline_beyond_the_horizon(self) -> None:
        too_far = TODAY + MAX_GOAL_HORIZON + timedelta(days=1)

        with pytest.raises(ContextValidationError):
            normalise_details(details(goal_deadline=too_far), now=FIXED_NOW)


def at(iso: str) -> datetime:
    return datetime.fromisoformat(iso)


class TestDeadlineTimeZones:
    """goal_deadline has no time zone, so "today" must hold for founders everywhere."""

    @pytest.mark.parametrize(
        ("now", "deadline", "accepted"),
        [
            # 18:00 on 2 Dec in California (UTC-8): the founder's today is 2 Dec.
            (at("2026-12-03T02:00:00+00:00"), date(2026, 12, 2), True),
            # 23:59 on 2 Dec at UTC-12, the last place where it is still 2 Dec.
            (at("2026-12-03T11:59:59+00:00"), date(2026, 12, 2), True),
            # One second later it is 3 Dec everywhere, so 2 Dec is past.
            (at("2026-12-03T12:00:00+00:00"), date(2026, 12, 2), False),
            # 00:00 on 4 Dec in Kiribati (UTC+14) while UTC is still 3 Dec.
            (at("2026-12-03T10:00:00+00:00"), date(2026, 12, 4), True),
            # The same instant expressed in another offset gives the same answer.
            (at("2026-12-02T18:00:00-08:00"), date(2026, 12, 2), True),
        ],
    )
    def test_founder_local_today_is_never_past(
        self, now: datetime, deadline: date, accepted: bool
    ) -> None:
        if accepted:
            result = normalise_details(details(goal_deadline=deadline), now=now)
            assert result.goal_deadline == deadline
        else:
            with pytest.raises(ContextValidationError):
                normalise_details(details(goal_deadline=deadline), now=now)

    def test_horizon_is_measured_from_the_latest_local_date(self) -> None:
        now = at("2026-12-03T10:00:00+00:00")  # already 4 Dec at UTC+14
        edge = date(2026, 12, 4) + MAX_GOAL_HORIZON

        assert normalise_details(details(goal_deadline=edge), now=now).goal_deadline == edge
        with pytest.raises(ContextValidationError):
            normalise_details(details(goal_deadline=edge + timedelta(days=1)), now=now)

    def test_local_dates_span_utc_minus_12_to_plus_14(self) -> None:
        assert local_dates(at("2026-12-03T11:00:00+00:00")) == (
            date(2026, 12, 2),
            date(2026, 12, 4),
        )
        assert local_dates(datetime(2026, 12, 3, 12, tzinfo=timezone(timedelta(hours=5)))) == (
            date(2026, 12, 2),
            date(2026, 12, 3),
        )

    def test_requires_a_timezone_aware_clock(self) -> None:
        with pytest.raises(ValueError, match="timezone-aware"):
            normalise_details(details(), now=datetime(2026, 12, 3, 9))


class TestDraftLifecycle:
    def test_new_draft_starts_unconfirmed_at_version_one(self) -> None:
        created = draft()

        assert created.status is ContextStatus.DRAFT
        assert created.version == 1
        assert created.confirmed_at is None
        assert created.created_at == created.updated_at == FIXED_NOW

    def test_new_draft_normalises_details(self) -> None:
        created = new_draft(details(constraints=("A", "a")), context_id=uuid4(), now=FIXED_NOW)

        assert created.details.constraints == ("A",)

    def test_revision_bumps_version_and_timestamp(self) -> None:
        later = FIXED_NOW + timedelta(minutes=5)

        revised = revise_draft(
            draft(), details(weekly_capacity_hours=12), expected_version=1, now=later
        )

        assert revised.version == 2
        assert revised.details.weekly_capacity_hours == 12
        assert revised.updated_at == later
        assert revised.created_at == FIXED_NOW
        assert revised.status is ContextStatus.DRAFT

    def test_revision_of_stale_version_is_rejected(self) -> None:
        with pytest.raises(VersionConflictError) as caught:
            revise_draft(draft(), details(), expected_version=7, now=FIXED_NOW)

        assert (caught.value.expected, caught.value.current) == (7, 1)

    def test_confirmation_records_status_time_and_new_version(self) -> None:
        later = FIXED_NOW + timedelta(minutes=10)

        confirmed = confirm(draft(), expected_version=1, now=later)

        assert confirmed.status is ContextStatus.CONFIRMED
        assert confirmed.confirmed_at == later
        assert confirmed.version == 2

    def test_confirmation_of_stale_version_is_rejected(self) -> None:
        with pytest.raises(VersionConflictError):
            confirm(draft(), expected_version=2, now=FIXED_NOW)

    def test_confirmed_context_cannot_be_revised(self) -> None:
        confirmed = confirm(draft(), expected_version=1, now=FIXED_NOW)

        with pytest.raises(AlreadyConfirmedError):
            revise_draft(confirmed, details(), expected_version=2, now=FIXED_NOW)

    def test_confirmed_context_cannot_be_confirmed_again(self) -> None:
        confirmed = confirm(draft(), expected_version=1, now=FIXED_NOW)

        with pytest.raises(AlreadyConfirmedError):
            confirm(confirmed, expected_version=2, now=FIXED_NOW)

    def test_revision_applies_date_rules(self) -> None:
        with pytest.raises(ContextValidationError):
            revise_draft(
                draft(),
                details(goal_deadline=TODAY - timedelta(days=30)),
                expected_version=1,
                now=FIXED_NOW,
            )


class TestErrorMessagesKeepIdsPrivate:
    """A full draft id is the only key to a draft, so it must not appear in messages."""

    def test_not_found_message_carries_only_an_id_prefix(self) -> None:
        context_id = uuid4()

        error = ContextNotFoundError(context_id)

        assert str(context_id) not in str(error)
        assert f"{str(context_id)[:8]}-[redacted]" in str(error)
        assert error.context_id == context_id

    def test_already_confirmed_message_carries_only_an_id_prefix(self) -> None:
        confirmed = confirm(draft(), expected_version=1, now=FIXED_NOW)

        with pytest.raises(AlreadyConfirmedError) as caught:
            revise_draft(confirmed, details(), expected_version=2, now=FIXED_NOW)

        assert str(confirmed.id) not in str(caught.value)
        assert str(confirmed.id)[:8] in str(caught.value)
        assert caught.value.context_id == confirmed.id
