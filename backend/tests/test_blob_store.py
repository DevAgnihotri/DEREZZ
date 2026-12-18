"""Durable storage on Vercel Blob (ADR-036), against an in-memory fake of the Blob store.

The property that matters on a serverless host: two API instances that share one store
behave as one API. A setup made on one instance is confirmed on another, a stale edit is
still refused, and a review's challenge and decision survive the hop.
"""

from collections.abc import Iterator
from typing import Any
from uuid import uuid4

import pytest

from derez_api.core.config import Settings
from derez_api.domain.errors import (
    ContextNotFoundError,
    StorageUnavailableError,
    VersionConflictError,
)
from derez_api.domain.strategic_context import StrategicContext
from derez_api.infrastructure import blob_store
from derez_api.infrastructure.blob_store import (
    BlobReviewStore,
    BlobStrategicContextRepository,
    VercelBlobClient,
)
from derez_api.main import create_app
from tests.conftest import FixedClock, launchpad_details
from tests.review_fakes import FakeModel
from tests.support import ApiClient as TestClient
from tests.test_capacity_api import BASE, confirmed_context
from tests.test_review_api import review
from tests.test_review_session import CHALLENGE, challenge, decide


class FakeBlobs:
    """A Blob store in a dict: create-only writes, like the real store without overwrite."""

    def __init__(self) -> None:
        self.objects: dict[str, bytes] = {}
        self.down = False

    def _check(self) -> None:
        if self.down:
            raise StorageUnavailableError

    def names(self, prefix: str) -> list[str]:
        self._check()
        return [name for name in self.objects if name.startswith(prefix)]

    def read(self, pathname: str) -> bytes:
        self._check()
        return self.objects[pathname]

    def create(self, pathname: str, body: bytes) -> bool:
        self._check()
        if pathname in self.objects:
            return False
        self.objects[pathname] = body
        return True


@pytest.fixture
def blobs() -> FakeBlobs:
    return FakeBlobs()


def instance(blobs: FakeBlobs, model: FakeModel | None = None) -> TestClient:
    """One API instance over the shared store, as a serverless host would start it."""
    return TestClient(
        create_app(
            Settings(env="test"),
            strategic_contexts=BlobStrategicContextRepository(blobs),
            reviews=BlobReviewStore(blobs),
            clock=FixedClock(),
            reasoning_model=model,
        )
    )


@pytest.fixture
def pair(blobs: FakeBlobs) -> Iterator[tuple[TestClient, TestClient]]:
    model = FakeModel()
    with instance(blobs, model) as first, instance(blobs, model) as second:
        yield first, second


class TestContextsAcrossInstances:
    def test_a_setup_made_on_one_instance_is_confirmed_on_another(
        self, pair: tuple[TestClient, TestClient]
    ) -> None:
        first, second = pair
        created = first.post(BASE, json=launchpad_details()).json()

        confirmed = second.post(
            f"{BASE}/{created['id']}/confirmation", json={"version": 1, "confirmed": True}
        )

        assert confirmed.status_code == 200, confirmed.text
        assert confirmed.json()["status"] == "confirmed"
        assert first.get(f"{BASE}/{created['id']}").json()["version"] == 2

    def test_a_stale_edit_is_refused_whichever_instance_gets_it(
        self, pair: tuple[TestClient, TestClient]
    ) -> None:
        first, second = pair
        created = first.post(BASE, json=launchpad_details()).json()
        edited = first.put(
            f"{BASE}/{created['id']}",
            json={"version": 1, "details": launchpad_details(team_size=3)},
        )
        assert edited.status_code == 200, edited.text

        stale = second.put(
            f"{BASE}/{created['id']}",
            json={"version": 1, "details": launchpad_details(team_size=4)},
        )

        assert stale.status_code == 409
        assert stale.json()["error"]["code"] == "version_conflict"

    def test_an_unknown_setup_is_not_found(self, pair: tuple[TestClient, TestClient]) -> None:
        first, _ = pair
        assert first.get(f"{BASE}/{uuid4()}").status_code == 404


class TestReviewsAcrossInstances:
    def test_review_challenge_and_decision_survive_the_hop(
        self, pair: tuple[TestClient, TestClient]
    ) -> None:
        first, second = pair
        context = confirmed_context(first)
        made = review(first, context)
        assert made.status_code == 200, made.text
        rid = made.json()["review_id"]

        challenged = challenge(second, context, rid)
        assert challenged.status_code == 200, challenged.text
        assert challenged.json()["challenges_left"] == 1

        decided = decide(first, context, rid, verdict="DEFER")
        assert decided.status_code == 200, decided.text
        again = decide(second, context, rid, verdict="DROP", reason="Changed my mind.")
        assert again.status_code == 409
        assert again.json()["error"]["code"] == "decision_recorded"

    def test_a_review_is_only_reachable_under_its_own_context(
        self, pair: tuple[TestClient, TestClient]
    ) -> None:
        first, second = pair
        context = confirmed_context(first)
        rid = review(first, context).json()["review_id"]
        other = confirmed_context(second)

        response = challenge(second, other, rid, CHALLENGE)

        assert response.status_code == 404


class TestCompareAndSet:
    def test_losing_the_race_to_write_a_version_is_a_conflict(self, blobs: FakeBlobs) -> None:
        repo = BlobStrategicContextRepository(blobs)
        with instance(blobs) as client:
            created = client.post(BASE, json=launchpad_details()).json()
        stored = repo.get(uuid_of(created))
        assert stored is not None
        # Another request writes version 2 after we read version 1, before we write.
        winner = bump(stored)
        loser = bump(stored)
        repo.replace(winner, expected_version=1)

        with pytest.raises(VersionConflictError):
            repo.replace(loser, expected_version=1)

    def test_replacing_a_missing_context_says_so(self, blobs: FakeBlobs) -> None:
        repo = BlobStrategicContextRepository(blobs)
        with instance(blobs) as client:
            created = client.post(BASE, json=launchpad_details()).json()
        stored = repo.get(uuid_of(created))
        assert stored is not None
        blobs.objects.clear()

        with pytest.raises(ContextNotFoundError):
            repo.replace(bump(stored), expected_version=1)

    def test_versions_are_never_overwritten(self, blobs: FakeBlobs) -> None:
        with instance(blobs) as client:
            created = client.post(BASE, json=launchpad_details()).json()
            client.post(
                f"{BASE}/{created['id']}/confirmation", json={"version": 1, "confirmed": True}
            )
        names = sorted(blobs.objects)
        assert names == [
            f"contexts/{created['id']}/000000001.json",
            f"contexts/{created['id']}/000000002.json",
        ]


class TestStoreOutage:
    def test_an_unreachable_store_is_a_plain_503(self, blobs: FakeBlobs) -> None:
        with instance(blobs) as client:
            created = client.post(BASE, json=launchpad_details()).json()
            blobs.down = True

            response = client.get(f"{BASE}/{created['id']}")

        assert response.status_code == 503
        error = response.json()["error"]
        assert error["code"] == "storage_unavailable"
        assert "nothing was changed" in error["message"]


class TestSettings:
    def test_blob_storage_is_chosen_by_environment(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("API_STORAGE", "blob")
        app = create_app(Settings(env="test"), reasoning_model=None)
        services = app.services
        assert isinstance(services.strategic_contexts, BlobStrategicContextRepository)
        assert isinstance(services.reviews, BlobReviewStore)

    def test_memory_is_the_default(self) -> None:
        app = create_app(Settings(env="test"), reasoning_model=None)
        assert not isinstance(app.services.strategic_contexts, BlobStrategicContextRepository)


class TestVercelClient:
    """The SDK adapter's own decisions, with the SDK's functions replaced."""

    def test_an_existing_object_makes_create_return_false(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from vercel.blob import sync

        def refuse(*_: Any, **__: Any) -> None:
            raise sync.BlobError("This blob already exists")

        monkeypatch.setattr(sync, "put_blob", refuse)
        monkeypatch.setattr(sync, "head_blob", lambda *_: object())

        assert VercelBlobClient().create("contexts/x/000000001.json", b"{}") is False

    def test_a_failed_write_of_a_new_object_is_an_outage(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from vercel.blob import sync

        def refuse(*_: Any, **__: Any) -> None:
            raise sync.BlobError("Service unavailable")

        def missing(*_: Any, **__: Any) -> None:
            raise sync.BlobNotFoundError()

        monkeypatch.setattr(sync, "put_blob", refuse)
        monkeypatch.setattr(sync, "head_blob", missing)

        with pytest.raises(StorageUnavailableError):
            VercelBlobClient().create("contexts/x/000000001.json", b"{}")

    def test_writes_are_private_json_and_never_overwrite(
        self, monkeypatch: pytest.MonkeyPatch
    ) -> None:
        from vercel.blob import sync

        seen: dict[str, Any] = {}

        def record(pathname: str, body: bytes, **options: Any) -> None:
            seen.update(options, pathname=pathname)

        monkeypatch.setattr(sync, "put_blob", record)

        assert VercelBlobClient().create("contexts/x/000000001.json", b"{}") is True
        assert seen["access"] == "private"
        assert seen["allow_overwrite"] is False
        assert seen["content_type"] == "application/json"


def uuid_of(created: dict[str, Any]) -> Any:
    from uuid import UUID

    return UUID(created["id"])


def bump(context: StrategicContext) -> StrategicContext:
    from dataclasses import replace

    return replace(context, version=context.version + 1)


def test_the_module_keeps_sdk_imports_lazy() -> None:
    # Local runs and tests never need Blob credentials: the SDK is touched only on use.
    assert "sync" not in vars(blob_store)
