"""HTTP tests for POST /strategic-contexts/{id}/capacity-assessments."""

from typing import Any
from uuid import uuid4

import pytest

from tests.conftest import launchpad_details
from tests.support import ApiClient as TestClient

BASE = "/strategic-contexts"
WEEK = "2026-W49"


def item(
    cid: str, hours: Any, *, description: str | None = None, week: str = WEEK
) -> dict[str, Any]:
    return {
        "id": cid,
        "description": description or cid.replace("-", " ").capitalize(),
        "estimated_hours": hours,
        "week": week,
    }


LAUNCHPAD_EXISTING = [
    item("onboarding", 4, description="Onboarding flow"),
    item("user-interviews", 5, description="User interviews"),
    item("beta-signup", 3, description="Beta signup page"),
]
MIGRATION = item("backend-migration", 10, description="Backend migration")


def confirmed_context(client: TestClient, **overrides: Any) -> dict[str, Any]:
    created = client.post(BASE, json=launchpad_details(**overrides)).json()
    confirmed = client.post(
        f"{BASE}/{created['id']}/confirmation", json={"version": 1, "confirmed": True}
    )
    assert confirmed.status_code == 200, confirmed.text
    body: dict[str, Any] = confirmed.json()
    return body


def assess(client: TestClient, context: dict[str, Any], **overrides: Any) -> Any:
    body: dict[str, Any] = {
        "context_version": context["version"],
        "week": WEEK,
        "existing": LAUNCHPAD_EXISTING,
        "proposal": MIGRATION,
    }
    body.update(overrides)
    return client.post(f"{BASE}/{context['id']}/capacity-assessments", json=body)


def fields(response: Any) -> dict[str, str]:
    return {f["field"]: f["message"] for f in response.json()["error"]["fields"]}


def hours(figure: dict[str, Any] | None) -> tuple[float, str] | None:
    return None if figure is None else (figure["hours"], figure["bound"])


class TestLaunchPadScenario:
    def test_capacity_facts(self, client: TestClient) -> None:
        context = confirmed_context(client)  # weekly_capacity_hours = 15

        response = assess(client, context)

        assert response.status_code == 200, response.text
        figures = response.json()["figures"]
        assert figures["unit"] == "hours_per_week"
        assert figures["completeness"] == "complete"
        assert hours(figures["capacity"]) == (15, "exact")
        assert hours(figures["existing_allocated"]) == (12, "exact")
        assert hours(figures["remaining"]) == (3, "exact")
        assert hours(figures["existing_overage"]) == (0, "exact")
        assert hours(figures["proposal"]) == (10, "exact")
        assert hours(figures["proposed_total"]) == (22, "exact")
        assert figures["balance"] == "shortfall"
        assert hours(figures["balance_amount"]) == (7, "exact")
        assert hours(figures["added_shortfall"]) == (7, "exact")
        assert hours(figures["minimum_displacement"]) == (7, "exact")
        assert hours(figures["unavoidable_shortfall"]) == (0, "exact")
        assert figures["proposal_exceeds_capacity"] is False

    def test_result_is_traceable_and_carries_no_verdict(self, client: TestClient) -> None:
        context = confirmed_context(client)

        body = assess(client, context).json()

        assert body["context"] == {"id": context["id"], "version": 2}
        assert body["week"] == WEEK
        assert body["recommendation"] is None
        assert [c["status"] for c in body["existing"]] == ["committed"] * 3
        assert body["proposal"]["status"] == "proposed"
        assert body["proposal"]["estimated_hours"] == 10
        assert body["unestimated"] == []
        assert any("DO / DEFER / DROP" in line for line in body["not_assessed"])
        assert "shortfall of 7 h" in " ".join(body["explanation"])

    def test_assessment_stores_and_changes_nothing(self, client: TestClient) -> None:
        context = confirmed_context(client)

        first = assess(client, context).json()
        second = assess(client, context).json()

        assert first == second
        assert client.get(f"{BASE}/{context['id']}").json() == context


class TestScenarios:
    def test_exact_fit(self, client: TestClient) -> None:
        context = confirmed_context(client)

        figures = assess(client, context, proposal=item("small", 3)).json()["figures"]

        assert figures["balance"] == "exact_fit"
        assert hours(figures["balance_amount"]) == (0, "exact")
        assert hours(figures["added_shortfall"]) == (0, "exact")
        assert hours(figures["minimum_displacement"]) == (0, "exact")
        assert hours(figures["unavoidable_shortfall"]) == (0, "exact")

    def test_zero_work(self, client: TestClient) -> None:
        context = confirmed_context(client)

        figures = assess(client, context, existing=[], proposal=item("idea", 0)).json()["figures"]

        assert hours(figures["existing_allocated"]) == (0, "exact")
        assert figures["balance"] == "surplus"
        assert hours(figures["balance_amount"]) == (15, "exact")

    def test_proposal_alone_over_capacity_is_not_fixable_by_displacement(
        self, client: TestClient
    ) -> None:
        context = confirmed_context(client)  # 15 h; existing work 12 h

        body = assess(client, context, proposal=item("rewrite", 20)).json()
        figures = body["figures"]

        assert hours(figures["balance_amount"]) == (17, "exact")
        assert hours(figures["added_shortfall"]) == (17, "exact")
        # No displacement figure: displacing all 12 h would still leave 5 h missing.
        assert figures["minimum_displacement"] is None
        assert hours(figures["unavoidable_shortfall"]) == (5, "exact")
        assert figures["proposal_exceeds_capacity"] is True
        text = " ".join(body["explanation"])
        assert "cannot make it fit" in text
        assert "would have to be displaced" not in text

    def test_proposal_equal_to_capacity_fits_only_by_displacing_everything(
        self, client: TestClient
    ) -> None:
        context = confirmed_context(client)

        figures = assess(client, context, proposal=item("all-in", 15)).json()["figures"]

        assert hours(figures["minimum_displacement"]) == (12, "exact")
        assert hours(figures["unavoidable_shortfall"]) == (0, "exact")
        assert figures["proposal_exceeds_capacity"] is False

    def test_existing_overload_is_not_attributed_to_the_proposal(self, client: TestClient) -> None:
        context = confirmed_context(client)  # 15 h
        existing = [item("a", 10), item("b", 8)]  # 18 h: already 3 h over

        body = assess(client, context, existing=existing, proposal=item("c", 1)).json()
        figures = body["figures"]

        assert hours(figures["remaining"]) == (0, "exact")
        assert hours(figures["existing_overage"]) == (3, "exact")
        assert hours(figures["balance_amount"]) == (4, "exact")
        assert hours(figures["added_shortfall"]) == (1, "exact")
        # Fitting means clearing the existing 3 h overload plus the proposal's 1 h.
        assert hours(figures["minimum_displacement"]) == (4, "exact")
        assert "3 h was already over before the proposal, and the proposal adds 1 h" in (
            " ".join(body["explanation"])
        )

    def test_quarter_hours_are_exact(self, client: TestClient) -> None:
        context = confirmed_context(client)
        existing = [item("a", 1.5), item("b", 2.25)]

        figures = assess(client, context, existing=existing, proposal=item("c", 0.75)).json()[
            "figures"
        ]

        assert hours(figures["existing_allocated"]) == (3.75, "exact")
        assert hours(figures["proposed_total"]) == (4.5, "exact")
        assert hours(figures["balance_amount"]) == (10.5, "exact")

    def test_unknown_proposal_estimate_is_insufficient_information(
        self, client: TestClient
    ) -> None:
        context = confirmed_context(client)

        body = assess(client, context, proposal=item("migration", None)).json()

        assert body["figures"]["completeness"] == "insufficient"
        assert body["figures"]["proposed_total"] is None
        assert body["figures"]["balance"] is None
        assert hours(body["figures"]["remaining"]) == (3, "exact")
        assert body["unestimated"] == ["migration"]
        assert "cannot be calculated" in " ".join(body["explanation"])

    def test_unknown_existing_estimate_gives_bounds(self, client: TestClient) -> None:
        context = confirmed_context(client)
        existing = [item("onboarding", 4), item("support", None)]

        figures = assess(client, context, existing=existing).json()["figures"]

        assert figures["completeness"] == "partial"
        assert hours(figures["existing_allocated"]) == (4, "at_least")
        assert hours(figures["remaining"]) == (11, "at_most")
        assert figures["balance"] == "undetermined"

    def test_no_explanation_says_at_least_or_at_most_zero(self, client: TestClient) -> None:
        context = confirmed_context(client)  # 15 h
        existing = [item("known", 5), item("unknown", None)]

        body = assess(client, context, existing=existing, proposal=item("p", 10)).json()

        assert body["figures"]["balance"] == "undetermined"
        assert hours(body["figures"]["balance_amount"]) == (0, "exact")
        text = " ".join(body["explanation"])
        assert "at least 0 h" not in text
        assert "at most 0 h" not in text
        assert "nothing to spare" in text


class TestContextRules:
    def test_draft_context_is_refused(self, client: TestClient) -> None:
        draft = client.post(BASE, json=launchpad_details()).json()

        response = assess(client, draft)

        assert response.status_code == 409
        assert response.json()["error"]["code"] == "context_not_confirmed"

    def test_context_version_must_match(self, client: TestClient) -> None:
        context = confirmed_context(client)

        response = assess(client, {**context, "version": 1})

        assert response.status_code == 409
        assert response.json()["error"]["code"] == "version_conflict"

    def test_unknown_context_is_404(self, client: TestClient) -> None:
        response = assess(client, {"id": str(uuid4()), "version": 2})

        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"

    def test_capacity_comes_from_the_confirmed_context(self, client: TestClient) -> None:
        context = confirmed_context(client, weekly_capacity_hours=40)

        figures = assess(client, context).json()["figures"]

        assert hours(figures["capacity"]) == (40, "exact")
        assert figures["balance"] == "surplus"
        assert hours(figures["balance_amount"]) == (18, "exact")


class TestInvalidInput:
    @pytest.mark.parametrize(
        ("hours_value", "message"),
        [
            (0.1, "Use quarter hours, for example 1.5 or 2.25."),
            (2.2, "Use quarter hours, for example 1.5 or 2.25."),
            (-1, "Enter 0 or more."),
            (168.25, "Enter 168 or less."),
            ("4", "Enter the hours as a number, e.g. 2.5."),
            (True, "Enter the hours as a number, e.g. 2.5."),
            ([4], "Enter the hours as a number, e.g. 2.5."),
        ],
    )
    def test_invalid_hours(self, client: TestClient, hours_value: Any, message: str | None) -> None:
        context = confirmed_context(client)

        response = assess(client, context, proposal=item("x", hours_value))

        assert response.status_code == 422
        problems = fields(response)
        assert "proposal.estimated_hours" in problems
        if message:
            assert problems["proposal.estimated_hours"] == message

    @pytest.mark.parametrize(
        "week",
        [
            "2026-W54",
            "2025-W53",
            "2026-49",
            "2026-w49",
            202649,
            "",
            # Numerals from other scripts that str.isdigit() and int() would accept.
            "\u0662\u0660\u0662\u0666-W49",  # Arabic-Indic 2026
            "\uff12\uff10\uff12\uff16-W49",  # fullwidth 2026
            "2026-W\u096a\u096f",  # Devanagari 49
        ],
    )
    def test_invalid_week(self, client: TestClient, week: Any) -> None:
        context = confirmed_context(client)

        response = assess(client, context, week=week)

        assert response.status_code == 422
        assert fields(response) == {"week": "Enter an ISO week as YYYY-Www, for example 2026-W49."}

    @pytest.mark.parametrize(
        ("commitment", "field"),
        [
            ({"id": "", "description": "x", "estimated_hours": 1, "week": WEEK}, "proposal.id"),
            (
                {"id": "has space", "description": "x", "estimated_hours": 1, "week": WEEK},
                "proposal.id",
            ),
            (
                {"id": "x" * 41, "description": "x", "estimated_hours": 1, "week": WEEK},
                "proposal.id",
            ),
            (
                {"id": "x", "description": "   ", "estimated_hours": 1, "week": WEEK},
                "proposal.description",
            ),
            (
                {"id": "x", "description": "d" * 201, "estimated_hours": 1, "week": WEEK},
                "proposal.description",
            ),
            ({"id": "x", "description": "x", "week": WEEK}, "proposal.estimated_hours"),
            ({"id": "x", "description": "x", "estimated_hours": 1}, "proposal.week"),
            (
                {
                    "id": "x",
                    "description": "x",
                    "estimated_hours": 1,
                    "week": WEEK,
                    "status": "committed",
                },
                "proposal.status",
            ),
        ],
    )
    def test_invalid_commitment(
        self, client: TestClient, commitment: dict[str, Any], field: str
    ) -> None:
        context = confirmed_context(client)

        response = assess(client, context, proposal=commitment)

        assert response.status_code == 422
        assert field in fields(response)

    def test_too_many_existing_commitments(self, client: TestClient) -> None:
        context = confirmed_context(client)

        response = assess(client, context, existing=[item(f"c{n}", 0.25) for n in range(26)])

        assert response.status_code == 422
        assert "existing" in fields(response)

    def test_missing_context_version(self, client: TestClient) -> None:
        context = confirmed_context(client)
        body = {"week": WEEK, "existing": [], "proposal": MIGRATION}

        response = client.post(f"{BASE}/{context['id']}/capacity-assessments", json=body)

        assert response.status_code == 422
        assert "context_version" in fields(response)

    def test_duplicate_ids(self, client: TestClient) -> None:
        context = confirmed_context(client)
        existing = [item("onboarding", 4), item("Onboarding", 2)]

        response = assess(client, context, existing=existing, proposal=item("onboarding", 1))

        assert response.status_code == 422
        assert fields(response) == {
            "existing.1.id": "Each commitment needs a unique id.",
            "proposal.id": "Each commitment needs a unique id.",
        }

    def test_planning_week_mismatch(self, client: TestClient) -> None:
        context = confirmed_context(client)
        existing = [item("onboarding", 4), item("interviews", 5, week="2026-W50")]

        response = assess(client, context, existing=existing)

        assert response.status_code == 422
        assert set(fields(response)) == {"existing.1.week"}

    def test_errors_do_not_echo_descriptions(self, client: TestClient) -> None:
        context = confirmed_context(client)
        private_note = "CONFIDENTIAL acquisition talks with Acme"

        response = assess(client, context, proposal=item("x", 0.1, description=private_note))

        assert response.status_code == 422
        assert "CONFIDENTIAL" not in response.text


class TestReadableLimits:
    """Limit messages name the schema's limit in plain words, never the submitted value."""

    def test_description_too_long(self, client: TestClient) -> None:
        context = confirmed_context(client)

        response = assess(client, context, proposal=item("x", 1, description="d" * 201))

        assert fields(response) == {"proposal.description": "Use at most 200 characters."}

    def test_too_many_existing_commitments(self, client: TestClient) -> None:
        context = confirmed_context(client)
        existing = [item(f"c{i}", 0.25) for i in range(26)]

        response = assess(client, context, existing=existing)

        assert fields(response) == {"existing": "Enter at most 25 items."}

    def test_context_version_below_one(self, client: TestClient) -> None:
        context = confirmed_context(client)

        response = assess(client, {**context, "version": 0})

        assert fields(response) == {"context_version": "Enter 1 or more."}


def test_version_conflict_message_does_not_call_a_confirmed_context_a_draft(
    client: TestClient,
) -> None:
    context = confirmed_context(client)

    response = assess(client, {**context, "version": 1})

    assert "draft" not in response.json()["error"]["message"].lower()
