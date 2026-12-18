"""Regressions for the six problems the live Gemini Monday Sort showed on 6 December.

Fake model only: no provider is called. The context is the test founder's own week, whose
schedule matches the live run: a part-time job on Thursday and Friday and a demo on Friday.
"""

from collections.abc import Iterator
from decimal import Decimal
from typing import Any

import pytest

from derez_api.domain import review_rules
from derez_api.orchestration.agents import AGENTS, structure
from derez_api.orchestration.review import prompts as review_prompts
from derez_api.orchestration.review.contracts import VerifierFinding, VerifierFindings
from derez_api.orchestration.week_plan import prompts as week_prompts
from derez_api.orchestration.week_plan.contracts import (
    CutCase,
    WeekAnalystFindings,
    WeekSkepticFindings,
    WeekSortDraft,
)
from tests.review_fakes import FakeModel, week_analyst, week_skeptic, week_verifier
from tests.support import ApiClient as TestClient
from tests.test_capacity_api import BASE, confirmed_context
from tests.test_review_api import app_client

# 15 h of capacity and 24 h of work; the good sort keeps 12 h this week.
MONDAY = [
    {"id": "calls", "title": "Call 5 walkers who left", "estimated_hours": 4, "pile": None},
    {"id": "signup-bug", "title": "Fix the signup bug", "estimated_hours": 3, "pile": None},
    {"id": "onboarding", "title": "Redo onboarding", "estimated_hours": 5, "pile": None},
    {"id": "backend", "title": "Rebuild the backend", "estimated_hours": 8, "pile": None},
    {"id": "logo", "title": "Redesign the logo", "estimated_hours": 4, "pile": None},
]
SCHEDULE = ["Investor call on Tuesday", "Part-time job Thursday and Friday"]
DEADLINES = ["Demo for the pilot team on Friday"]
# RINZLER's sentence from the live run: the job is on Thursday AND Friday.
LIVE_RINZLER = (
    "A demo for the pilot team on Friday creates a hard deadline right before the "
    "part-time work days."
)


def flat(text: str) -> str:
    return " ".join(text.split()).casefold()


def good_sort(**overrides: Any) -> WeekSortDraft:
    from tests.test_week_plan import good_sort as base

    return base().model_copy(update=overrides)


@pytest.fixture
def ai() -> Iterator[tuple[TestClient, FakeModel]]:
    model = FakeModel({WeekSortDraft: [good_sort()]})
    with app_client(model) as client:
        yield client, model


def sort(client: TestClient) -> Any:
    context = confirmed_context(client)
    body = {"context_version": context["version"], "items": MONDAY}
    return client.post(f"{BASE}/{context['id']}/week-plans/sort", json=body)


def calls(model: FakeModel, role: str) -> list[dict[str, Any]]:
    return [c.data for c in model.calls if c.role == role]


WEEK_AGENTS = {
    "RINZLER": week_prompts.ANALYST,
    "QUORRA": week_prompts.STRATEGIST,
    "TRON": week_prompts.SKEPTIC,
    "CLU": week_prompts.VERIFIER,
}
IDEA_AGENTS = {
    "RINZLER": review_prompts.ANALYST,
    "QUORRA": review_prompts.STRATEGIST,
    "TRON": review_prompts.SKEPTIC,
    "CLU": review_prompts.VERIFIER,
}


# --- 1. TRON invented customer feedback ("zero of them mentioned the logo") -------


@pytest.mark.parametrize("prompt", [*WEEK_AGENTS.values(), week_prompts.SORTER])
def test_no_agent_may_say_what_customers_said_without_the_data(prompt: str) -> None:
    assert "never say what customers, users or anyone else said" in flat(prompt)


@pytest.mark.parametrize("prompt", IDEA_AGENTS.values())
def test_the_idea_check_has_the_same_rule(prompt: str) -> None:
    assert "never say what customers, users or anyone else said" in flat(prompt)


def test_RINZLER_is_told_so_in_its_own_rules() -> None:
    assert "never claim what customers said, thought or did" in flat(structure("RINZLER"))


# --- 2. TRON assumed "the current system supports the pilot demo" ----------------


def test_inferences_must_be_worded_as_inferences() -> None:
    ground = flat(week_prompts.ANALYST)
    for kind in ("founder facts:", "code facts:", "inferences:", "unknowns:"):
        assert kind in ground
    assert "whether a product, system or plan works or will hold up is an inference" in ground
    assert "word it as an inference" in flat(review_prompts.ANALYST)


# --- 3. RINZLER put the Friday demo "before" a Thursday-and-Friday job ----------------


def test_the_live_schedule_contradiction_is_caught() -> None:
    problems = review_rules.check_schedule([LIVE_RINZLER], [*SCHEDULE, *DEADLINES])
    assert len(problems) == 1
    assert "Demo for the pilot team on Friday" in problems[0]
    assert "Part-time job Thursday and Friday" in problems[0]


@pytest.mark.parametrize(
    "sentence",
    [
        "Fix the signup bug before the demo on Friday.",  # names only one commitment
        "Prepare after the investor call and before the demo for the pilot team.",
        "The demo on Friday lands after the part-time job starts on Thursday.",
        "The demo and the part-time job both fall on Friday.",  # no order claimed
    ],
)
def test_correct_orderings_are_not_flagged(sentence: str) -> None:
    assert review_rules.check_schedule([sentence], [*SCHEDULE, *DEADLINES]) == []


def test_day_ranges_and_after_are_understood() -> None:
    schedule = ["Client work Monday to Wednesday", "Board call on Tuesday"]
    wrong = "The board call comes after the client work."
    assert review_rules.check_schedule([wrong], schedule)
    # Two things on the same single day: their order within the day is unknown.
    same_day = ["Investor call on Tuesday", "Dentist on Tuesday"]
    assert review_rules.check_schedule(["The investor call is before the dentist."], same_day) == []


def test_a_contradiction_sends_RINZLER_back_once(ai: tuple[TestClient, FakeModel]) -> None:
    client, model = ai

    def contradicting(data: dict[str, Any]) -> WeekAnalystFindings:
        return week_analyst(data).model_copy(update={"pressure_points": [LIVE_RINZLER]})

    model.replies[WeekAnalystFindings] = [contradicting, week_analyst]

    res = sort(client)

    assert res.status_code == 200, res.text
    first, second = calls(model, "analyst")
    assert "revision_feedback" not in first
    assert any("impossible" in p for p in second["revision_feedback"])
    assert LIVE_RINZLER not in res.json()["team"]["analyst"]["pressure_points"]


# --- 4. CLU did not check the other agents' claims -------------------------------


def test_CLU_audits_every_agents_findings() -> None:
    rules = flat(week_prompts.VERIFIER)
    assert "material claims in every agent's findings (`analyst`, `strategist`, `skeptic`)" in rules
    assert "anything about what customers said, thought or did appears in the data" in rules
    assert "the order of two commitments, match the days given" in rules


def test_CLU_sees_the_findings_and_its_warning_reaches_the_founder(
    ai: tuple[TestClient, FakeModel],
) -> None:
    client, model = ai
    warning = VerifierFinding(
        concern="fabrication",
        severity="warning",
        detail="TRON says no walker mentioned the logo; the data has no such feedback.",
    )
    model.replies[VerifierFindings] = [week_verifier(findings=[warning])]

    res = sort(client)

    assert res.status_code == 200, res.text
    (data,) = calls(model, "verifier")
    assert {"analyst", "strategist", "skeptic", "draft_sort"} <= set(data)
    # A warning about an agent's claim is shown, and does not throw the sort away.
    assert res.json()["team"]["verifier"]["findings"][0]["detail"] == warning.detail
    assert res.json()["revisions"] == 0


# --- 5. Hour figures written as words --------------------------------------------------


@pytest.mark.parametrize(
    ("text", "value"),
    [
        ("This plan uses eleven hours.", "11"),
        ("An eight-hour rebuild.", "8"),
        ("About two and a half hours of calls.", "2.5"),
        ("Twenty-four hours of work.", "24"),
        ("Fifteen capacity hours.", "15"),
    ],
)
def test_hour_figures_in_words_are_checked(text: str, value: str) -> None:
    problems = review_rules.check_text([text], frozenset())
    assert f"{value} h (written" in problems[0]
    # The same figure is fine when the code produced it.
    assert review_rules.check_text([text], frozenset({Decimal(value)})) == []


def test_founders_word_figures_may_be_quoted_back() -> None:
    assert Decimal(5) in review_rules.hour_figures_in(["About five hours of client work."])


def test_a_valid_total_in_words_is_not_prohibited(ai: tuple[TestClient, FakeModel]) -> None:
    client, model = ai
    model.replies[WeekSortDraft] = [good_sort(summary="This week uses twelve hours of 15.")]

    res = sort(client)

    assert res.status_code == 200, res.text
    assert res.json()["revisions"] == 0


def test_an_invented_total_in_words_is_sent_back(ai: tuple[TestClient, FakeModel]) -> None:
    client, model = ai
    wrong = good_sort(summary="This week uses eleven hours and leaves room to breathe.")
    model.replies[WeekSortDraft] = [wrong, good_sort()]

    res = sort(client)

    assert res.status_code == 200, res.text
    feedback = calls(model, "sorter")[1]["revision_feedback"]
    assert any('11 h (written "eleven hours")' in p for p in feedback)


def test_CLUs_summary_is_held_to_the_same_rules(ai: tuple[TestClient, FakeModel]) -> None:
    client, model = ai
    wrong = week_verifier(summary="The sort keeps ten hours this week, which fits.")
    model.replies[VerifierFindings] = [wrong, week_verifier()]

    res = sort(client)

    assert res.status_code == 200, res.text
    _, second = calls(model, "verifier")
    assert any('10 h (written "ten hours")' in p for p in second["revision_feedback"])


# --- 6. Weak trade-offs and a Skeptic arguing with a straw man --------------------------


def test_keeping_a_weakly_justified_task_needs_a_real_trade_off() -> None:
    sorter = flat(week_prompts.SORTER)
    assert "needs a reason that answers that case" in sorter
    assert '"supports the goal" is not a reason' in sorter


def test_RINZLER_must_challenge_what_was_actually_written() -> None:
    rules = flat(structure("RINZLER"))
    assert "name the agent and the claim you dispute" in rules
    assert "never attribute a view to another agent that it did not write" in rules
    assert "look hardest at work being kept on a weak justification" in rules


@pytest.mark.parametrize("agent", AGENTS)
def test_reasons_are_grounded_not_padded_to_a_sentence_count(agent: Any) -> None:
    assert "two or three sentences" not in structure(agent)
    assert "never pad" in flat(week_prompts.ANALYST)


# --- 7. One agent repeating a broken sentence must not sink the whole sort --------------
# Live, 7 December: TRON failed a text check twice and the founder got no sort.

INVENTED = "Cutting the logo and the backend frees eleven hours."


def stubborn_skeptic(data: dict[str, Any]) -> WeekSkepticFindings:
    good = week_skeptic(data)
    return good.model_copy(
        update={
            "challenge": f"{good.challenge} {INVENTED} The demo is the real deadline.",
            "cuts": [
                *good.cuts,
                CutCase(id="backend", case=INVENTED, risk_if_wrong="A dated logo for a week."),
            ],
        }
    )


def test_a_repeated_bad_sentence_is_removed_and_the_rest_kept(
    ai: tuple[TestClient, FakeModel],
) -> None:
    client, model = ai
    model.replies[WeekSkepticFindings] = [stubborn_skeptic, stubborn_skeptic]

    res = sort(client)

    assert res.status_code == 200, res.text
    skeptic = res.json()["team"]["skeptic"]
    assert "eleven" not in skeptic["challenge"]
    assert skeptic["challenge"].endswith("The demo is the real deadline.")
    # The cut whose whole case was the invented total is dropped, not left empty.
    assert [c["id"] for c in skeptic["cuts"]] == ["logo"]
    assert len(calls(model, "skeptic")) == 2


def test_nothing_is_kept_when_a_required_line_is_all_broken(
    ai: tuple[TestClient, FakeModel],
) -> None:
    client, model = ai

    def broken(data: dict[str, Any]) -> WeekSkepticFindings:
        return week_skeptic(data).model_copy(update={"headline": INVENTED})

    model.replies[WeekSkepticFindings] = [broken, broken]

    res = sort(client)

    assert res.status_code == 502
    assert res.json()["error"]["code"] == "ai_output_invalid"


# --- 8. CLU flagged "QUORRA" as a wrong name for `strategist` ------------------


@pytest.mark.parametrize("prompt", [*WEEK_AGENTS.values(), week_prompts.SORTER])
def test_every_agent_knows_the_house_names_are_the_data_keys(prompt: str) -> None:
    text = flat(prompt)
    for house, key in (
        ("tron", "analyst"),
        ("clu", "strategist"),
        ("rinzler", "skeptic"),
        ("quorra", "verifier"),
    ):
        assert f"{house} is `{key}`" in text
    assert "a house name and its key are the same agent" in text
