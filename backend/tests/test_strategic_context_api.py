"""HTTP tests for founder intake: create, read, revise and confirm strategic context."""

from datetime import timedelta
from typing import Any
from uuid import uuid4

import pytest

from derez_api.api.errors import MAX_FIELD_ERRORS, UNRECOGNISED_FIELD
from tests.conftest import FIXED_NOW, FixedClock, launchpad_details
from tests.support import ApiClient as TestClient

BASE = "/strategic-contexts"


def create(client: TestClient, **overrides: Any) -> dict[str, Any]:
    response = client.post(BASE, json=launchpad_details(**overrides))
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


def field_errors(response: Any) -> dict[str, str]:
    error = response.json()["error"]
    return {item["field"]: item["message"] for item in error["fields"]}


class TestCreateDraft:
    def test_creates_structured_unconfirmed_draft(self, client: TestClient) -> None:
        body = create(client)

        assert body["status"] == "draft"
        assert body["version"] == 1
        assert body["confirmed_at"] is None
        assert body["created_at"] == body["updated_at"] == "2026-12-03T09:00:00Z"
        assert body["details"] == {
            "company_name": "LaunchPad AI",
            "product_description": "An onboarding assistant for B2B SaaS trials.",
            "stage": "pre_seed",
            "team_size": 2,
            "primary_goal": "20 beta users",
            "goal_baseline": "6 beta users",
            "putting_off": "Calling the trial users who dropped off; it feels awkward.",
            "booked": ["Investor call on Tuesday", "Part-time job Thursday and Friday"],
            "week_deadlines": ["Demo for the pilot team on Friday"],
            "goal_deadline": "2027-03-31",
            "secondary_goals": ["Publish a public changelog"],
            "weekly_capacity_hours": 15,
            "constraints": ["No paid acquisition before the beta"],
        }

    def test_trims_whitespace_and_removes_duplicate_items(self, client: TestClient) -> None:
        body = create(
            client,
            company_name="  LaunchPad AI  ",
            constraints=["Bootstrapped", " bootstrapped ", "No hires"],
        )

        assert body["details"]["company_name"] == "LaunchPad AI"
        assert body["details"]["constraints"] == ["Bootstrapped", "No hires"]

    def test_optional_fields_can_be_omitted(self, client: TestClient) -> None:
        minimal = launchpad_details()
        for key in ("goal_deadline", "secondary_goals", "constraints"):
            del minimal[key]

        response = client.post(BASE, json=minimal)

        assert response.status_code == 201
        details = response.json()["details"]
        assert details["goal_deadline"] is None
        assert details["secondary_goals"] == []
        assert details["constraints"] == []

    def test_each_draft_gets_its_own_id(self, client: TestClient) -> None:
        assert create(client)["id"] != create(client)["id"]


class TestInvalidInput:
    def test_missing_required_fields_are_listed(self, client: TestClient) -> None:
        response = client.post(BASE, json={})

        assert response.status_code == 422
        assert response.json()["error"]["code"] == "validation_error"
        assert set(field_errors(response)) == {
            "company_name",
            "product_description",
            "stage",
            "team_size",
            "primary_goal",
            "goal_baseline",
            "putting_off",
            "weekly_capacity_hours",
        }
        assert field_errors(response)["company_name"] == "This field is required."

    @pytest.mark.parametrize(
        ("field", "value"),
        [
            ("company_name", "   "),
            ("company_name", "x" * 101),
            ("product_description", "x" * 501),
            ("primary_goal", ""),
            ("goal_baseline", "  "),
            ("putting_off", "x" * 301),
            ("putting_off", " "),
            ("booked", ["x" * 201]),
            ("booked", ["call"] * 9),
            ("week_deadlines", ["demo"] * 6),
            ("stage", "unicorn"),
            ("team_size", 0),
            ("team_size", 1001),
            ("weekly_capacity_hours", 0),
            ("weekly_capacity_hours", 101),
            ("weekly_capacity_hours", 7.5),
            ("weekly_capacity_hours", "15"),
            ("weekly_capacity_hours", True),
            ("goal_deadline", "31/03/2027"),
            ("secondary_goals", ["a", "b", "c", "d"]),
            ("constraints", ["1", "2", "3", "4", "5", "6"]),
            ("constraints", ["fine", "  "]),
        ],
    )
    def test_rejects_invalid_value(self, client: TestClient, field: str, value: Any) -> None:
        response = client.post(BASE, json=launchpad_details(**{field: value}))

        assert response.status_code == 422
        assert any(name.split(".")[0] == field for name in field_errors(response))

    def test_capacity_boundaries_are_accepted(self, client: TestClient) -> None:
        assert create(client, weekly_capacity_hours=1)["details"]["weekly_capacity_hours"] == 1
        assert create(client, weekly_capacity_hours=100)["details"]["weekly_capacity_hours"] == 100

    def test_rejects_unknown_fields(self, client: TestClient) -> None:
        response = client.post(BASE, json=launchpad_details(is_admin=True))

        assert response.status_code == 422
        assert field_errors(response) == {"is_admin": "This field is not allowed."}

    def test_rejects_past_deadline_using_domain_rule(self, client: TestClient) -> None:
        response = client.post(BASE, json=launchpad_details(goal_deadline="2026-12-01"))

        assert response.status_code == 422
        assert field_errors(response) == {"goal_deadline": "The deadline is in the past."}

    def test_accepts_a_date_that_is_still_today_west_of_utc(self, client: TestClient) -> None:
        # The fixed clock is 09:00 UTC on 3 Dec, which is 2 Dec in UTC-12 (and 01:00
        # on 3 Dec in California). A founder there entering "today" must not be refused.
        assert create(client, goal_deadline="2026-12-02")["details"]["goal_deadline"] == (
            "2026-12-02"
        )

    def test_rejects_malformed_json(self, client: TestClient) -> None:
        response = client.post(
            BASE, content=b"{not json", headers={"content-type": "application/json"}
        )

        assert response.status_code == 422
        assert response.json()["error"]["code"] == "validation_error"

    def test_error_response_does_not_echo_submitted_values(self, client: TestClient) -> None:
        secret_looking = "SENSITIVE-FOUNDER-NOTE-" + "x" * 600

        response = client.post(BASE, json=launchpad_details(product_description=secret_looking))

        assert response.status_code == 422
        assert "SENSITIVE-FOUNDER-NOTE" not in response.text

    @pytest.mark.parametrize(
        "key",
        [
            "We are secretly pivoting to fintech",  # free text used as a key
            "k" * 5000,  # far longer than any field name
            "name\nwith-newline",
        ],
    )
    def test_unknown_keys_that_are_not_field_names_are_not_echoed(
        self, client: TestClient, key: str
    ) -> None:
        response = client.post(BASE, json=launchpad_details(**{key: "x"}))

        assert response.status_code == 422
        assert field_errors(response) == {UNRECOGNISED_FIELD: "This field is not allowed."}
        assert key not in response.text
        assert len(response.content) < 300

    def test_unknown_nested_key_is_reported_under_its_parent(self, client: TestClient) -> None:
        created = create(client)
        details = launchpad_details(**{"Our runway is 4 months": True})

        response = client.put(f"{BASE}/{created['id']}", json={"version": 1, "details": details})

        assert field_errors(response) == {UNRECOGNISED_FIELD: "This field is not allowed."}
        assert "runway" not in response.text

    def test_number_of_reported_problems_is_bounded(self, client: TestClient) -> None:
        body = launchpad_details(**{f"extra_{n}": n for n in range(5000)})

        response = client.post(BASE, json=body)

        assert response.status_code == 422
        assert len(response.json()["error"]["fields"]) == MAX_FIELD_ERRORS
        assert len(response.content) < 2000


class TestReadDraft:
    def test_returns_stored_draft(self, client: TestClient) -> None:
        created = create(client)

        response = client.get(f"{BASE}/{created['id']}")

        assert response.status_code == 200
        assert response.json() == created

    def test_unknown_id_is_404_with_envelope(self, client: TestClient) -> None:
        context_id = str(uuid4())
        response = client.get(f"{BASE}/{context_id}")

        assert response.status_code == 404
        assert response.json()["error"]["code"] == "not_found"
        assert context_id[:8] not in response.text

    def test_malformed_id_is_rejected(self, client: TestClient) -> None:
        response = client.get(f"{BASE}/not-a-uuid")

        assert response.status_code == 422
        assert field_errors(response) == {"path.context_id": "This is not a valid id."}


class TestReviseDraft:
    def test_revision_replaces_details_and_bumps_version(
        self, client: TestClient, clock: FixedClock
    ) -> None:
        created = create(client)
        clock.advance(timedelta(minutes=3))

        response = client.put(
            f"{BASE}/{created['id']}",
            json={"version": 1, "details": launchpad_details(weekly_capacity_hours=12)},
        )

        assert response.status_code == 200
        body = response.json()
        assert body["version"] == 2
        assert body["status"] == "draft"
        assert body["details"]["weekly_capacity_hours"] == 12
        assert body["updated_at"] == "2026-12-03T09:03:00Z"
        assert body["created_at"] == "2026-12-03T09:00:00Z"
        assert client.get(f"{BASE}/{created['id']}").json() == body

    def test_stale_version_is_a_conflict_and_changes_nothing(self, client: TestClient) -> None:
        created = create(client)
        client.put(f"{BASE}/{created['id']}", json={"version": 1, "details": launchpad_details()})

        response = client.put(
            f"{BASE}/{created['id']}",
            json={"version": 1, "details": launchpad_details(team_size=40)},
        )

        assert response.status_code == 409
        assert response.json()["error"]["code"] == "version_conflict"
        assert client.get(f"{BASE}/{created['id']}").json()["details"]["team_size"] == 2

    def test_invalid_revision_reports_fields_without_details_prefix(
        self, client: TestClient
    ) -> None:
        created = create(client)

        response = client.put(
            f"{BASE}/{created['id']}",
            json={"version": 1, "details": launchpad_details(weekly_capacity_hours=0)},
        )

        assert response.status_code == 422
        assert set(field_errors(response)) == {"weekly_capacity_hours"}

    def test_revision_requires_version(self, client: TestClient) -> None:
        created = create(client)

        response = client.put(f"{BASE}/{created['id']}", json={"details": launchpad_details()})

        assert response.status_code == 422
        assert "version" in field_errors(response)

    def test_unknown_id_is_404(self, client: TestClient) -> None:
        response = client.put(
            f"{BASE}/{uuid4()}", json={"version": 1, "details": launchpad_details()}
        )

        assert response.status_code == 404


class TestConfirmation:
    def confirm(self, client: TestClient, context_id: str, **body: Any) -> Any:
        return client.post(f"{BASE}/{context_id}/confirmation", json=body)

    def test_explicit_confirmation_finalises_reviewed_version(
        self, client: TestClient, clock: FixedClock
    ) -> None:
        created = create(client)
        clock.advance(timedelta(minutes=10))

        response = self.confirm(client, created["id"], version=1, confirmed=True)

        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "confirmed"
        assert body["version"] == 2
        assert body["confirmed_at"] == "2026-12-03T09:10:00Z"
        assert body["details"] == created["details"]

    @pytest.mark.parametrize(
        "raw_body",
        [
            '{"version": 1}',
            '{"version": 1, "confirmed": false}',
            '{"version": 1, "confirmed": null}',
            '{"version": 1, "confirmed": 1}',
            '{"version": 1, "confirmed": 1.0}',
            '{"version": 1, "confirmed": "true"}',
            '{"version": 1, "confirmed": "yes"}',
            '{"version": 1, "confirmed": [true]}',
        ],
    )
    def test_confirmation_must_be_the_json_boolean_true(
        self, client: TestClient, raw_body: str
    ) -> None:
        created = create(client)

        # Raw JSON, so the test controls exactly which JSON type is sent.
        response = client.post(
            f"{BASE}/{created['id']}/confirmation",
            content=raw_body.encode(),
            headers={"content-type": "application/json"},
        )

        assert response.status_code == 422
        assert "confirmed" in field_errors(response)
        assert client.get(f"{BASE}/{created['id']}").json()["status"] == "draft"

    def test_non_boolean_confirmation_gets_a_clear_message(self, client: TestClient) -> None:
        created = create(client)

        response = self.confirm(client, created["id"], version=1, confirmed=1)

        assert field_errors(response) == {"confirmed": "Confirmation must be the JSON value true."}

    @pytest.mark.parametrize("extra", [{"status": "confirmed"}, {"confirmed_at": "2026-12-03"}])
    def test_confirmation_rejects_extra_fields(
        self, client: TestClient, extra: dict[str, Any]
    ) -> None:
        created = create(client)

        response = self.confirm(client, created["id"], version=1, confirmed=True, **extra)

        assert response.status_code == 422
        assert set(field_errors(response)) == set(extra)
        assert client.get(f"{BASE}/{created['id']}").json()["status"] == "draft"

    def test_extra_status_field_cannot_confirm_a_draft_via_update(self, client: TestClient) -> None:
        created = create(client)

        response = client.put(
            f"{BASE}/{created['id']}",
            json={"version": 1, "status": "confirmed", "details": launchpad_details()},
        )

        assert response.status_code == 422
        assert client.get(f"{BASE}/{created['id']}").json()["status"] == "draft"

    def test_confirming_a_stale_version_is_a_conflict(self, client: TestClient) -> None:
        created = create(client)
        client.put(f"{BASE}/{created['id']}", json={"version": 1, "details": launchpad_details()})

        response = self.confirm(client, created["id"], version=1, confirmed=True)

        assert response.status_code == 409
        assert response.json()["error"]["code"] == "version_conflict"
        assert client.get(f"{BASE}/{created['id']}").json()["status"] == "draft"

    def test_confirmed_context_cannot_be_edited(self, client: TestClient) -> None:
        created = create(client)
        self.confirm(client, created["id"], version=1, confirmed=True)

        response = client.put(
            f"{BASE}/{created['id']}", json={"version": 2, "details": launchpad_details()}
        )

        assert response.status_code == 409
        assert response.json()["error"]["code"] == "already_confirmed"

    def test_confirmed_context_cannot_be_confirmed_twice(self, client: TestClient) -> None:
        created = create(client)
        self.confirm(client, created["id"], version=1, confirmed=True)

        response = self.confirm(client, created["id"], version=2, confirmed=True)

        assert response.status_code == 409
        assert response.json()["error"]["code"] == "already_confirmed"

    def test_unknown_id_is_404(self, client: TestClient) -> None:
        assert self.confirm(client, str(uuid4()), version=1, confirmed=True).status_code == 404


def test_launchpad_demo_end_to_end(client: TestClient, clock: FixedClock) -> None:
    """Intake → edit capacity → confirm, as the founder would in the web app."""
    created = create(client, weekly_capacity_hours=20)
    clock.advance(timedelta(minutes=2))
    revised = client.put(
        f"{BASE}/{created['id']}",
        json={"version": created["version"], "details": launchpad_details()},
    ).json()
    clock.advance(timedelta(minutes=1))

    confirmed = client.post(
        f"{BASE}/{created['id']}/confirmation",
        json={"version": revised["version"], "confirmed": True},
    ).json()

    assert confirmed["status"] == "confirmed"
    assert confirmed["details"]["weekly_capacity_hours"] == 15
    assert confirmed["confirmed_at"] == (FIXED_NOW + timedelta(minutes=3)).strftime(
        "%Y-%m-%dT%H:%M:%SZ"
    )
