"""Tests for the in-memory strategic context store."""

from dataclasses import replace
from datetime import date
from uuid import uuid4

import pytest

from derez_api.domain.errors import ContextNotFoundError, VersionConflictError
from derez_api.domain.strategic_context import (
    Stage,
    StrategicContext,
    StrategicContextDetails,
    new_draft,
)
from derez_api.infrastructure.memory_repository import InMemoryStrategicContextRepository
from tests.conftest import FIXED_NOW

DETAILS = StrategicContextDetails(
    company_name="LaunchPad AI",
    product_description="An onboarding assistant.",
    stage=Stage.IDEA,
    team_size=1,
    primary_goal="20 beta users",
    goal_deadline=date(2027, 3, 31),
    secondary_goals=(),
    weekly_capacity_hours=15,
    constraints=(),
    goal_baseline="6 beta users",
    putting_off="Calling the trial users who dropped off; it feels awkward.",
    booked=("Investor call on Tuesday",),
    week_deadlines=("Demo for the pilot team on Friday",),
)


def a_draft() -> StrategicContext:
    return new_draft(DETAILS, context_id=uuid4(), now=FIXED_NOW)


def test_get_returns_what_was_added() -> None:
    repo = InMemoryStrategicContextRepository()
    context = a_draft()

    repo.add(context)

    assert repo.get(context.id) == context


def test_get_unknown_id_returns_none() -> None:
    assert InMemoryStrategicContextRepository().get(uuid4()) is None


def test_replace_with_matching_version_succeeds() -> None:
    repo = InMemoryStrategicContextRepository()
    context = a_draft()
    repo.add(context)
    newer = replace(context, version=2)

    repo.replace(newer, expected_version=1)

    assert repo.get(context.id) == newer


def test_replace_with_stale_version_is_rejected_and_keeps_stored_value() -> None:
    repo = InMemoryStrategicContextRepository()
    context = a_draft()
    repo.add(context)
    repo.replace(replace(context, version=2), expected_version=1)

    with pytest.raises(VersionConflictError):
        repo.replace(replace(context, version=3), expected_version=1)

    stored = repo.get(context.id)
    assert stored is not None
    assert stored.version == 2


def test_replace_missing_context_raises_not_found() -> None:
    with pytest.raises(ContextNotFoundError):
        InMemoryStrategicContextRepository().replace(a_draft(), expected_version=1)


def test_oldest_context_is_evicted_beyond_capacity() -> None:
    repo = InMemoryStrategicContextRepository(max_contexts=2)
    first, second, third = a_draft(), a_draft(), a_draft()

    for context in (first, second, third):
        repo.add(context)

    assert repo.get(first.id) is None
    assert repo.get(second.id) == second
    assert repo.get(third.id) == third


def test_recently_changed_context_survives_eviction() -> None:
    repo = InMemoryStrategicContextRepository(max_contexts=2)
    first, second, third = a_draft(), a_draft(), a_draft()
    repo.add(first)
    repo.add(second)
    repo.replace(replace(first, version=2), expected_version=1)

    repo.add(third)

    assert repo.get(first.id) is not None
    assert repo.get(second.id) is None


def test_capacity_must_be_positive() -> None:
    with pytest.raises(ValueError, match="at least 1"):
        InMemoryStrategicContextRepository(max_contexts=0)
