"""The founder's own words drive the Monday Sort, not hours (ADR-035).

Each task can carry a note in the founder's words and a must-do pin. Every agent receives
both, RINZLER reads what each task is, code keeps pinned tasks in This week, and the
prompts weigh the founder's words before hours or goal fit. Fake model only.
"""

from collections.abc import Iterator
from typing import Any

import pytest

from derez_api.orchestration.agents import structure
from derez_api.orchestration.week_plan import prompts
from derez_api.orchestration.week_plan.contracts import (
    Placement,
    TaskReading,
    WeekAnalystFindings,
    WeekSortDraft,
)
from tests.review_fakes import FakeModel, week_analyst
from tests.support import ApiClient as TestClient
from tests.test_capacity_api import BASE, confirmed_context
from tests.test_review_api import app_client

# A founder's real-looking week: company work, the gym, a promise and a vague one.
WEEK: list[dict[str, Any]] = [
    {"id": "agent-code", "title": "Learn agent code", "estimated_hours": 5},
    {"id": "calls", "title": "Call walkers who left", "estimated_hours": 4},
    {
        "id": "julie",
        "title": "Julie's task",
        "estimated_hours": 3,
        "note": "Her launch is Friday and I promised to help",
        "must": True,
    },
    {"id": "gym", "title": "Gym", "estimated_hours": 2},
    {"id": "go", "title": "Go", "estimated_hours": 1},
]


def draft(piles: dict[str, str]) -> WeekSortDraft:
    return WeekSortDraft(
        placements=[
            Placement(id=t["id"], pile=piles.get(t["id"], "this_week"), reason="From the notes.")
            for t in WEEK
        ],
        summary="The promise and the calls come first; the course can wait.",
        reasoning=["The promise to Julie is fixed.", "The calls attack the goal."],
        letting_go="Learning can wait a week; the promise cannot.",
        watch_for=["If Julie's launch moves, the calls get more room."],
    )


GOOD = draft({"agent-code": "later"})


@pytest.fixture
def ai() -> Iterator[tuple[TestClient, FakeModel]]:
    model = FakeModel({WeekSortDraft: [GOOD]})
    with app_client(model) as client:
        yield client, model


def post(client: TestClient, step: str, items: list[dict[str, Any]]) -> Any:
    context = confirmed_context(client)
    body = {"context_version": context["version"], "items": items}
    return client.post(f"{BASE}/{context['id']}/week-plans/{step}", json=body)


def calls(model: FakeModel, role: str) -> list[dict[str, Any]]:
    return [c.data for c in model.calls if c.role == role]


# --- The founder's words travel with each task ------------------------------------------


def test_notes_and_pins_are_accepted_and_echoed(ai: tuple[TestClient, FakeModel]) -> None:
    client, _ = ai
    res = post(client, "assessment", WEEK)
    assert res.status_code == 200, res.text
    julie = next(i for i in res.json()["items"] if i["id"] == "julie")
    assert julie["note"] == "Her launch is Friday and I promised to help"
    assert julie["must"] is True
    gym = next(i for i in res.json()["items"] if i["id"] == "gym")
    assert (gym["note"], gym["must"]) == ("", False)


def test_a_note_is_one_line_not_an_essay(ai: tuple[TestClient, FakeModel]) -> None:
    client, _ = ai
    res = post(client, "assessment", [{**WEEK[0], "note": "x" * 201}])
    assert res.status_code == 422


def test_every_agent_receives_the_founders_words(ai: tuple[TestClient, FakeModel]) -> None:
    client, model = ai
    assert post(client, "sort", WEEK).status_code == 200
    for role in ("analyst", "strategist", "skeptic", "sorter", "verifier"):
        (data,) = calls(model, role)
        julie = next(t for t in data["tasks"] if t["id"] == "julie")
        assert julie["founder_note"] == "Her launch is Friday and I promised to help"
        assert julie["must_do_this_week"] is True
        gym = next(t for t in data["tasks"] if t["id"] == "gym")
        assert (gym["founder_note"], gym["must_do_this_week"]) == (None, False)


# --- Must-do pins are kept by code --------------------------------------------------


def test_a_pinned_task_moved_out_of_the_week_is_sent_back(
    ai: tuple[TestClient, FakeModel],
) -> None:
    client, model = ai
    model.replies[WeekSortDraft] = [draft({"agent-code": "later", "julie": "later"}), GOOD]

    res = post(client, "sort", WEEK)

    assert res.status_code == 200, res.text
    feedback = calls(model, "sorter")[1]["revision_feedback"]
    assert any("must-do this week" in p and "julie" in p for p in feedback)
    piles = {p["id"]: p["pile"] for p in res.json()["placements"]}
    assert piles["julie"] == "this_week"


def test_pins_that_cannot_fit_are_refused_before_any_model_call(
    ai: tuple[TestClient, FakeModel],
) -> None:
    client, model = ai
    # The test founder has 15 h; these pins need 16 h.
    pinned = [{**t, "estimated_hours": 8, "must": True} for t in WEEK[:2]]

    res = post(client, "sort", pinned)

    assert res.status_code == 422
    (field,) = res.json()["error"]["fields"]
    assert field["field"] == "items"
    assert "must-do tasks alone need 16 h" in field["message"]
    assert model.calls == []


# --- RINZLER reads every task ------------------------------------------------------


def readings(data: dict[str, Any]) -> WeekAnalystFindings:
    kinds = {"gym": "personal", "julie": "promise", "go": "unclear"}
    return week_analyst(data).model_copy(
        update={
            "readings": [
                TaskReading(
                    id=t["id"],
                    meaning=f"Most likely: {t['title'].lower()}.",
                    kind=kinds.get(t["id"], "company"),
                    question="Go where, and does it have to be this week?"
                    if t["id"] == "go"
                    else "",
                )
                for t in data["tasks"]
            ]
        }
    )


def test_readings_reach_the_team_and_the_founder(ai: tuple[TestClient, FakeModel]) -> None:
    client, model = ai
    model.replies[WeekAnalystFindings] = [readings]

    res = post(client, "sort", WEEK)

    assert res.status_code == 200, res.text
    found = {r["id"]: r for r in res.json()["team"]["analyst"]["readings"]}
    assert found["gym"]["kind"] == "personal"
    assert found["go"]["question"] == "Go where, and does it have to be this week?"
    # Every later agent works from them.
    assert calls(model, "strategist")[0]["analyst"]["readings"]


def test_a_task_left_unread_sends_RINZLER_back(ai: tuple[TestClient, FakeModel]) -> None:
    client, model = ai

    def partial(data: dict[str, Any]) -> WeekAnalystFindings:
        full = readings(data)
        return full.model_copy(update={"readings": full.readings[:-1]})

    model.replies[WeekAnalystFindings] = [partial, readings]

    assert post(client, "sort", WEEK).status_code == 200
    second = calls(model, "analyst")[1]
    assert any("readings leaves out task ids: go" in p for p in second["revision_feedback"])


# --- The prompts weigh the founder's words before hours ------------------------------


def flat(text: str) -> str:
    return " ".join(text.split()).casefold()


@pytest.mark.parametrize(
    "prompt",
    [prompts.ANALYST, prompts.STRATEGIST, prompts.SKEPTIC, prompts.SORTER, prompts.VERIFIER],
)
def test_hours_decide_what_fits_never_what_matters(prompt: str) -> None:
    text = flat(prompt)
    assert "hours decide what fits; they never decide what matters" in text
    assert "a big task is not an important task" in text
    assert "the founder's own words come first" in text
    assert '"gym" is most likely a gym session' in text
    assert "when a title is too vague to judge" in text
    assert "never drop one only because it does not move the goal" in text


def test_the_team_answer_keeps_pins_people_and_unclear_tasks() -> None:
    text = flat(prompts.SORTER)
    assert "tasks with `must_do_this_week` go in `this_week`, always" in text
    assert "never drop a personal task (health, sport, family) or a promise" in text
    assert 'never drop a task tron read as "unclear"' in text
    assert "uses something the founder told you" in text


def test_each_agent_has_its_part() -> None:
    assert "read every task first, the way the founder meant it" in flat(structure("TRON"))
    assert "never call them a distraction" in flat(structure("CLU"))
    assert "never argue to cut a task the founder marked `must_do_this_week`" in flat(
        structure("RINZLER")
    )
    assert "check that the founder's answers were used" in flat(structure("QUORRA"))
