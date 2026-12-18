"""The Monday Sort: deterministic totals, AI time guesses and the AI sort (fake model only)."""

from collections.abc import Iterator
from dataclasses import replace
from typing import Any

import pytest

from derez_api.core.ai_metrics import AI_LOGGER
from derez_api.domain.capacity import Bound
from derez_api.domain.errors import (
    CommitmentValidationError,
    ContextNotConfirmedError,
    VersionConflictError,
)
from derez_api.domain.strategic_context import ContextStatus
from derez_api.domain.week_plan import Pile, PlanItem, assess_week_plan
from derez_api.orchestration.llm import ModelTimeoutError
from derez_api.orchestration.review.contracts import VerifierFinding, VerifierFindings
from derez_api.orchestration.week_plan.contracts import (
    EstimateGuess,
    EstimateGuesses,
    GoalLink,
    Placement,
    WeekSortDraft,
    WeekStrategistFindings,
)
from derez_api.orchestration.week_plan.sort import StepLimits, guess_estimates, sort_week
from tests.review_fakes import FakeModel, Reply, week_verifier
from tests.support import ApiClient as TestClient
from tests.test_capacity_api import BASE, confirmed_context
from tests.test_capacity_domain import confirmed_context as domain_context
from tests.test_review_api import app_client

H = 60  # minutes per hour


def plan_item(cid: str, hours: float | None, pile: Pile | None = None) -> PlanItem:
    return PlanItem(cid, cid.replace("-", " "), None if hours is None else int(hours * H), pile)


def item(cid: str, hours: float | None, pile: str | None = None) -> dict[str, Any]:
    return {
        "id": cid,
        "title": cid.replace("-", " ").capitalize(),
        "estimated_hours": hours,
        "pile": pile,
    }


# A 15 h week with 24 h of work, as in the home page's example.
MONDAY = [
    item("calls", 4),
    item("signup-bug", 3),
    item("onboarding", 5),
    item("backend", 8),
    item("logo", 4),
]


def good_sort() -> WeekSortDraft:
    return WeekSortDraft(
        placements=[
            Placement(
                id="calls", pile="this_week", reason="Talking to users is the shortest path."
            ),
            Placement(id="signup-bug", pile="this_week", reason="People must be able to sign up."),
            Placement(id="onboarding", pile="this_week", reason="New users need to get started."),
            Placement(id="backend", pile="later", reason="Worth it once the first users arrive."),
            Placement(id="logo", pile="drop", reason="It will not bring beta users now."),
        ],
        summary="Three tasks fit this week; the rest can wait or go.",
        reasoning=[
            "The bottleneck is users dropping off before setup.",
            "Calls and the signup bug attack it directly.",
            "The backend can wait until the first users arrive.",
        ],
        letting_go="Letting the logo go keeps the week on getting users in.",
        watch_for=["If the calls show a different problem, move onboarding later."],
    )


def guess(
    cid: str, low: float = 2, likely: float = 3, high: float = 5, basis: str = "A small fix."
) -> EstimateGuess:
    return EstimateGuess(id=cid, low_hours=low, likely_hours=likely, high_hours=high, basis=basis)


@pytest.fixture
def week_ai() -> Iterator[tuple[TestClient, FakeModel]]:
    model = FakeModel({WeekSortDraft: [good_sort()]})
    with app_client(model) as client:
        yield client, model


def post(
    client: TestClient,
    context: dict[str, Any],
    step: str,
    items: list[dict[str, Any]],
    **extra: Any,
) -> Any:
    body = {"context_version": context["version"], "items": items, **extra}
    return client.post(f"{BASE}/{context['id']}/week-plans/{step}", json=body)


def use(model: FakeModel, output_type: type, replies: list[Reply]) -> None:
    model.replies[output_type] = replies


class TestTotals:
    def test_everything_unsorted_shows_the_overload(self) -> None:
        a = assess_week_plan(
            domain_context(),
            expected_context_version=2,
            items=[plan_item("a", 10), plan_item("b", 9)],
        )
        f = a.figures
        assert (f.all_work.minutes, f.all_over.minutes) == (19 * H, 4 * H)
        assert f.unsorted.minutes == 19 * H
        assert f.this_week.minutes == 0
        assert f.fits is True  # an empty This week fits
        assert a.unsorted == ("a", "b")

    def test_piles_are_totalled_and_this_week_checked_against_capacity(self) -> None:
        items = [
            plan_item("a", 10, Pile.THIS_WEEK),
            plan_item("b", 4, Pile.THIS_WEEK),
            plan_item("c", 6, Pile.LATER),
            plan_item("d", 2, Pile.DROP),
        ]
        f = assess_week_plan(domain_context(), expected_context_version=2, items=items).figures
        assert (f.this_week.minutes, f.this_week_free.minutes, f.this_week_over.minutes) == (
            14 * H,
            H,
            0,
        )
        assert (f.later.minutes, f.drop.minutes, f.unsorted.minutes) == (6 * H, 2 * H, 0)
        assert f.fits is True

    def test_an_overloaded_this_week_does_not_fit(self) -> None:
        items = [plan_item("a", 10, Pile.THIS_WEEK), plan_item("b", 8, Pile.THIS_WEEK)]
        f = assess_week_plan(domain_context(), expected_context_version=2, items=items).figures
        assert f.this_week_over.minutes == 3 * H
        assert f.fits is False

    def test_an_unknown_estimate_makes_totals_bounds_not_zeros(self) -> None:
        items = [plan_item("a", 10, Pile.THIS_WEEK), plan_item("b", None, Pile.THIS_WEEK)]
        a = assess_week_plan(domain_context(), expected_context_version=2, items=items)
        assert a.figures.this_week.bound is Bound.AT_LEAST
        assert a.figures.this_week_free.bound is Bound.AT_MOST
        assert a.figures.fits is None
        assert a.unestimated == ("b",)

    def test_a_founder_correction_changes_the_totals(self) -> None:
        before = [plan_item("a", 10, Pile.THIS_WEEK), plan_item("b", 8, Pile.THIS_WEEK)]
        after = [before[0], replace(before[1], estimated_minutes=4 * H)]
        assert (
            assess_week_plan(
                domain_context(), expected_context_version=2, items=before
            ).figures.fits
            is False
        )
        assert (
            assess_week_plan(domain_context(), expected_context_version=2, items=after).figures.fits
            is True
        )

    def test_duplicate_ids_and_required_estimates_are_field_errors(self) -> None:
        with pytest.raises(CommitmentValidationError) as dup:
            assess_week_plan(
                domain_context(),
                expected_context_version=2,
                items=[plan_item("a", 1), plan_item("A", 2)],
            )
        assert dup.value.problems[0].field == "items.1.id"
        with pytest.raises(CommitmentValidationError) as missing:
            assess_week_plan(
                domain_context(),
                expected_context_version=2,
                items=[plan_item("a", None)],
                require_estimates=True,
            )
        assert missing.value.problems[0].field == "items.0.estimated_hours"

    def test_only_a_confirmed_context_at_its_version_counts(self) -> None:
        context = domain_context()
        with pytest.raises(VersionConflictError):
            assess_week_plan(context, expected_context_version=1, items=[plan_item("a", 1)])
        with pytest.raises(ContextNotConfirmedError):
            assess_week_plan(
                replace(context, status=ContextStatus.DRAFT),
                expected_context_version=2,
                items=[plan_item("a", 1)],
            )


class TestAssessmentEndpoint:
    def test_returns_engine_totals_for_the_founders_piles(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        context = confirmed_context(client)
        items = [item("calls", 4, "this_week"), item("backend", 8, "later"), item("logo", None)]

        res = post(client, context, "assessment", items)

        assert res.status_code == 200, res.text
        body = res.json()
        f = body["figures"]
        assert f["capacity"]["hours"] == 15
        assert f["this_week"] == {"hours": 4, "bound": "exact"}
        assert f["later"]["hours"] == 8
        assert f["unsorted"] == {"hours": 0, "bound": "at_least"}
        assert f["fits"] is True
        assert body["unestimated"] == ["logo"]
        assert body["unsorted"] == ["logo"]
        assert model.calls == []

    @pytest.mark.parametrize(
        ("items", "field"),
        [
            ([item("a", 1.3)], "items.0.estimated_hours"),
            ([item("a", -1)], "items.0.estimated_hours"),
            ([{**item("a", 1), "pile": "someday"}], "items.0.pile"),
            ([{**item("a", 1), "title": ""}], "items.0.title"),
            ([], "items"),
            ([item(f"t{n}", 1) for n in range(21)], "items"),
            ([item("a", 1), item("a", 2)], "items.1.id"),
        ],
    )
    def test_invalid_input_is_a_422_naming_the_field(
        self, week_ai: tuple[TestClient, FakeModel], items: list[dict[str, Any]], field: str
    ) -> None:
        client, _ = week_ai
        res = post(client, confirmed_context(client), "assessment", items)
        assert res.status_code == 422
        assert field in [f["field"] for f in res.json()["error"]["fields"]]

    def test_context_errors(self, week_ai: tuple[TestClient, FakeModel]) -> None:
        client, _ = week_ai
        context = confirmed_context(client)
        assert post(client, {**context, "version": 1}, "assessment", MONDAY).status_code == 409
        missing = {"id": "00000000-0000-0000-0000-000000000000", "version": 2}
        assert post(client, missing, "assessment", MONDAY).status_code == 404


class TestEstimateGuesses:
    def test_guesses_only_the_missing_estimates_and_labels_them(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        use(model, EstimateGuesses, [EstimateGuesses(guesses=[guess("logo", 1, 2, 4)])])
        context = confirmed_context(client)

        res = post(client, context, "estimate-guesses", [item("calls", 4), item("logo", None)])

        assert res.status_code == 200, res.text
        body = res.json()
        assert body["kind"] == "ai_estimate_guess"
        assert body["status"] == "suggestion"
        assert body["confirmation_required"] is True
        assert body["guesses"] == [
            {
                "id": "logo",
                "low_hours": 1,
                "likely_hours": 2,
                "high_hours": 4,
                "basis": "A small fix.",
            }
        ]
        assert model.data_for("estimator")["guess_for"] == ["logo"]

    def test_no_missing_estimates_means_no_model_call(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        res = post(client, confirmed_context(client), "estimate-guesses", [item("calls", 4)])
        assert res.status_code == 200
        assert res.json()["guesses"] == []
        assert model.calls == []

    @pytest.mark.parametrize(
        "bad",
        [
            EstimateGuesses(guesses=[guess("logo", 5, 3, 4)]),  # low above likely
            EstimateGuesses(guesses=[guess("logo", 1, 2.1, 4)]),  # not a quarter hour
            EstimateGuesses(guesses=[guess("logo"), guess("calls")]),  # an id not asked for
            EstimateGuesses(guesses=[]),  # leaves one out
            EstimateGuesses(guesses=[guess("logo", basis="Like the 12 h redesign last time.")]),
            EstimateGuesses(guesses=[guess("logo", basis="Due by Wednesday.")]),
        ],
    )
    def test_a_bad_guess_is_retried_once_with_feedback(
        self, week_ai: tuple[TestClient, FakeModel], bad: EstimateGuesses
    ) -> None:
        client, model = week_ai
        use(model, EstimateGuesses, [bad, EstimateGuesses(guesses=[guess("logo")])])

        res = post(
            client,
            confirmed_context(client),
            "estimate-guesses",
            [item("calls", 4), item("logo", None)],
        )

        assert res.status_code == 200, res.text
        calls = [c for c in model.calls if c.role == "estimator"]
        assert len(calls) == 2
        assert calls[1].data["revision_feedback"]

    def test_a_second_bad_guess_is_an_error_not_a_guess(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        use(model, EstimateGuesses, [EstimateGuesses(guesses=[guess("logo", 5, 3, 4)])])
        res = post(client, confirmed_context(client), "estimate-guesses", [item("logo", None)])
        assert res.status_code == 502
        assert res.json()["error"]["code"] == "ai_output_invalid"

    def test_without_a_model_it_is_not_configured(self) -> None:
        with app_client(None) as client:
            res = post(client, confirmed_context(client), "estimate-guesses", [item("logo", None)])
        assert res.status_code == 503


class TestSort:
    def test_proposes_piles_with_reasons_and_engine_totals(
        self, week_ai: tuple[TestClient, FakeModel], caplog: pytest.LogCaptureFixture
    ) -> None:
        client, model = week_ai
        context = confirmed_context(client)

        with caplog.at_level("INFO", logger=AI_LOGGER):
            res = post(client, context, "sort", MONDAY)

        assert res.status_code == 200, res.text
        body = res.json()
        assert body["kind"] == "ai_week_sort"
        assert body["status"] == "proposal"
        assert body["approval_required"] is True
        assert [p["pile"] for p in body["placements"]] == ["this_week"] * 3 + ["later", "drop"]
        f = body["assessment"]["figures"]
        assert f["this_week"]["hours"] == 12
        assert f["this_week_free"]["hours"] == 3
        assert f["later"]["hours"] == 8
        assert f["drop"]["hours"] == 4
        assert f["all_over"]["hours"] == 9
        assert f["fits"] is True
        # The four roles run in order, each building on the last; code validates.
        assert model.roles == ["analyst", "strategist", "skeptic", "sorter", "verifier"]
        assert body["trace"] == [
            "prepare",
            "analyst",
            "strategist",
            "skeptic",
            "sorter",
            "verifier",
            "validate",
        ]
        assert body["revisions"] == 0
        assert body["retried"] is False
        assert body["letting_go"].startswith("Letting the logo go")
        assert body["reasoning"][0] == "The bottleneck is users dropping off before setup."
        assert body["watch_for"] == [
            "If the calls show a different problem, move onboarding later."
        ]
        team = body["team"]
        assert team["analyst"]["headline"]
        assert team["analyst"]["pressure_points"]
        assert team["strategist"]["bottleneck"].startswith("New users drop off")
        assert team["skeptic"]["challenge"]
        assert team["skeptic"]["cuts"][0]["risk_if_wrong"]
        assert [link["id"] for link in team["strategist"]["links"]] == [i["id"] for i in MONDAY]
        assert team["skeptic"]["cuts"][0]["id"] == "logo"
        assert team["verifier"]["verdict_supported"] is True
        data = model.data_for("sorter")
        assert data["totals_from_code"] == {
            "all_tasks_hours": 24.0,
            "hours_over_capacity_if_all_kept": 9.0,
        }
        assert set(data) >= {"analyst", "strategist", "skeptic"}
        assert "skeptic" not in model.data_for("strategist")
        assert model.data_for("verifier")["draft_sort"]["summary"].startswith("Three tasks")
        assert "Signup bug" not in caplog.text  # founder text stays out of the logs
        assert "kind=week_sort" in caplog.text

    def test_the_founders_own_piles_and_hours_are_not_changed(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, _ = week_ai
        context = confirmed_context(client)
        mine = [{**i, "pile": "this_week"} for i in MONDAY]
        before = post(client, context, "assessment", mine).json()

        post(client, context, "sort", mine)

        assert post(client, context, "assessment", mine).json() == before

    def test_unknown_estimates_must_be_confirmed_before_any_model_call(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        res = post(client, confirmed_context(client), "sort", [*MONDAY, item("pricing", None)])
        assert res.status_code == 422
        assert [f["field"] for f in res.json()["error"]["fields"]] == ["items.5.estimated_hours"]
        assert model.calls == []

    def test_a_this_week_that_overflows_is_sent_back(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        overloaded = good_sort().model_copy(
            update={
                "placements": [
                    p.model_copy(update={"pile": "this_week"}) for p in good_sort().placements
                ]
            }
        )
        use(model, WeekSortDraft, [overloaded, good_sort()])

        res = post(client, confirmed_context(client), "sort", MONDAY)

        assert res.status_code == 200
        feedback = [c for c in model.calls if c.role == "sorter"][1].data["revision_feedback"]
        assert any("more than the 15 h available" in p for p in feedback)
        assert res.json()["retried"] is True
        assert res.json()["revisions"] == 1
        assert res.json()["trace"][-4:] == ["revise", "sorter", "verifier", "validate"]

    @pytest.mark.parametrize(
        "reason",
        ["It saves 6 hours a week.", "Finish it by Monday.", "Most users drop off here (40%)."],
    )
    def test_invented_hours_dates_or_percentages_are_sent_back(
        self, week_ai: tuple[TestClient, FakeModel], reason: str
    ) -> None:
        client, model = week_ai
        bad = good_sort().model_copy(
            update={
                "placements": [
                    good_sort().placements[0].model_copy(update={"reason": reason}),
                    *good_sort().placements[1:],
                ]
            }
        )
        use(model, WeekSortDraft, [bad, bad])

        res = post(client, confirmed_context(client), "sort", MONDAY)

        assert res.status_code == 502
        assert res.json()["error"]["code"] == "ai_output_invalid"
        assert model.roles.count("sorter") == 2

    def test_quoting_a_founder_estimate_is_allowed(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        ok = good_sort().model_copy(
            update={"summary": "The 8 h backend rebuild waits; 12 h of work fits with 3 h free."}
        )
        use(model, WeekSortDraft, [ok])
        assert post(client, confirmed_context(client), "sort", MONDAY).status_code == 200

    def test_a_missing_or_repeated_task_is_sent_back(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        short = good_sort().model_copy(update={"placements": good_sort().placements[:4]})
        use(model, WeekSortDraft, [short, good_sort()])
        res = post(client, confirmed_context(client), "sort", MONDAY)
        assert res.status_code == 200
        second = [c for c in model.calls if c.role == "sorter"][1]
        assert "leaves out task ids: logo" in second.data["revision_feedback"][0]

    def test_the_verifiers_blocking_finding_sends_the_sort_back_once(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        blocking = week_verifier(
            verdict_supported=False,
            findings=[
                VerifierFinding(
                    concern="fabrication", severity="blocking", detail="A reason invents a user."
                )
            ],
        )
        use(model, VerifierFindings, [blocking, week_verifier()])

        res = post(client, confirmed_context(client), "sort", MONDAY)

        assert res.status_code == 200
        second = [c for c in model.calls if c.role == "sorter"][1]
        assert second.data["revision_feedback"] == ["Verifier: A reason invents a user."]

    def test_a_sort_the_verifier_never_supports_is_not_shown(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        use(model, VerifierFindings, [week_verifier(verdict_supported=False)])

        res = post(client, confirmed_context(client), "sort", MONDAY)

        assert res.status_code == 502
        assert model.roles.count("verifier") == 2

    def test_a_strategist_that_skips_a_task_is_asked_again(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        partial = WeekStrategistFindings(
            headline="Users first.",
            bottleneck="Users drop off before setup.",
            focus="Get users in.",
            reasoning="Users first, then everything else.",
            links=[GoalLink(id="calls", impact="direct", why="Talking to users moves it.")],
        )
        use(model, WeekStrategistFindings, [partial, model.replies[WeekStrategistFindings][0]])

        res = post(client, confirmed_context(client), "sort", MONDAY)

        assert res.status_code == 200
        feedback = [c for c in model.calls if c.role == "strategist"][1].data["revision_feedback"]
        assert any("leaves out task ids" in p for p in feedback)

    def test_every_role_gets_the_founders_week_answers(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        post(client, confirmed_context(client), "sort", MONDAY)
        for role in ("analyst", "strategist", "skeptic", "sorter", "verifier"):
            context = model.data_for(role)["context"]
            assert context["goal_baseline"] == "6 beta users"
            assert context["putting_off"].startswith("Calling the trial users")
            assert context["booked_this_week"] == [
                "Investor call on Tuesday",
                "Part-time job Thursday and Friday",
            ]
            assert context["deadlines_this_week"] == ["Demo for the pilot team on Friday"]


class TestTimeLimits:
    """A step (guess or sort) never outlasts its deadline, retries included, so the
    API's own "took too long" answer reaches the page before the web stops waiting."""

    LIMITS = StepLimits(call_timeout_seconds=40, deadline_seconds=80, model_attempts=2)

    class Clock:
        def __init__(self) -> None:
            self.now = 1000.0

        def __call__(self) -> float:
            return self.now

    def test_each_call_gets_the_call_timeout_while_time_is_plentiful(self) -> None:
        model = FakeModel({EstimateGuesses: [EstimateGuesses(guesses=[guess("logo")])]})
        guess_estimates(
            domain_context(),
            expected_context_version=2,
            items=[plan_item("logo", None)],
            model=model,
            limits=self.LIMITS,
            clock=self.Clock(),
        )
        assert [c.timeout_seconds for c in model.calls] == [40]

    def test_the_retry_shares_what_is_left_among_the_clients_attempts(self) -> None:
        clock = self.Clock()

        def slow_bad_sort(_: dict[str, Any]) -> WeekSortDraft:
            clock.now += 50  # a slow answer that also breaks a rule
            return WeekSortDraft(
                placements=[Placement(id="a", pile="this_week", reason="Do it.")],
                summary="Missing a task.",
                reasoning=["One step."],
                letting_go="Nothing to let go.",
                watch_for=[],
            )

        fixed = WeekSortDraft(
            placements=[
                Placement(id="calls", pile="this_week", reason="Do it."),
                Placement(id="logo", pile="drop", reason="Not now."),
            ],
            summary="One task this week.",
            reasoning=["Calls first, the logo can go."],
            letting_go="The logo can go.",
            watch_for=[],
        )
        model = FakeModel({WeekSortDraft: [slow_bad_sort, fixed]})
        result = sort_week(
            domain_context(),
            expected_context_version=2,
            items=[plan_item("calls", 4), plan_item("logo", 4)],
            model=model,
            limits=self.LIMITS,
            clock=clock,
        )
        assert result.retried is True
        # The three roles and the first sort each get the call timeout. After the slow
        # sort, 30 s are left: every later call gets half, for the client's 2 attempts.
        assert [c.role for c in model.calls] == [
            "analyst",
            "strategist",
            "skeptic",
            "sorter",
            "verifier",
            "sorter",
            "verifier",
        ]
        assert [c.timeout_seconds for c in model.calls] == [40, 40, 40, 40, 15, 15, 15]

    def test_no_retry_starts_once_the_deadline_is_spent(self) -> None:
        clock = self.Clock()

        def too_slow(_: dict[str, Any]) -> EstimateGuesses:
            clock.now += 79.5
            return EstimateGuesses(guesses=[guess("logo", 5, 3, 4)])  # needs a retry

        model = FakeModel({EstimateGuesses: [too_slow]})
        with pytest.raises(ModelTimeoutError):
            guess_estimates(
                domain_context(),
                expected_context_version=2,
                items=[plan_item("logo", None)],
                model=model,
                limits=self.LIMITS,
                clock=clock,
            )
        assert len(model.calls) == 1

    def test_the_endpoint_uses_the_step_limits_and_answers_504_on_timeout(
        self, week_ai: tuple[TestClient, FakeModel]
    ) -> None:
        client, model = week_ai
        use(model, EstimateGuesses, [ModelTimeoutError("The estimator call timed out.")])
        res = post(client, confirmed_context(client), "estimate-guesses", [item("logo", None)])
        assert res.status_code == 504
        assert res.json()["error"]["code"] == "ai_timeout"
        # Default limits: 80 s per step shared by the client's 4 attempts, so 20 s a call.
        assert [c.timeout_seconds for c in model.calls] == [pytest.approx(20, abs=0.5)]
