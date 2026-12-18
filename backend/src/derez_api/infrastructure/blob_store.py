"""Durable storage on Vercel Blob for hosts that run more than one copy of the API.

On a serverless host each request may reach a different instance, so process memory
cannot hold a founder's setup between two clicks (ADR-036). Records are stored in a
private Blob store as **append-only versions**: every change writes a new object at
``<kind>/<id>/<sequence>.json`` and never overwrites one. That gives two guarantees a
plain overwrite would not:

- **No stale reads.** An object is never changed after it is written, so no cache can
  serve an old copy of it; the newest version is found by listing the record's prefix.
- **Compare-and-set.** Creating ``<sequence + 1>`` fails if another request created it
  first, so two concurrent edits cannot both win (the same rule the in-memory stores keep
  with a lock).

Records are serialised with Pydantic's ``TypeAdapter`` over the domain dataclasses, so the
domain stays free of storage code. The store is private: nothing here is served to the
browser, and only the API can read it.
"""

import logging
from collections.abc import Callable
from dataclasses import replace
from typing import Protocol, TypeVar
from uuid import UUID

from pydantic import TypeAdapter

from derez_api.domain.errors import (
    ChallengeLimitError,
    ContextNotFoundError,
    DecisionRecordedError,
    ReviewBusyError,
    ReviewNotFoundError,
    StorageUnavailableError,
    VersionConflictError,
)
from derez_api.domain.strategic_context import StrategicContext
from derez_api.orchestration.review.reconsider import ReconsiderationResult
from derez_api.orchestration.review.session import MAX_CHALLENGES, Decide, ReviewSession

_log = logging.getLogger(__name__)

T = TypeVar("T")

# Zero-padded so versions sort as text too; a record never has a billion versions.
_SEQUENCE_DIGITS = 9


class BlobClient(Protocol):
    """The three Blob operations the stores need. Fakeable in tests."""

    def names(self, prefix: str) -> list[str]:
        """Pathnames under ``prefix`` (any order)."""
        ...

    def read(self, pathname: str) -> bytes:
        """The object's bytes. Raises ``KeyError`` if it does not exist."""
        ...

    def create(self, pathname: str, body: bytes) -> bool:
        """Write a new object. Returns False, writing nothing, if it already exists."""
        ...


class VercelBlobClient:
    """``BlobClient`` over the Vercel Blob SDK, private access.

    Credentials come from the environment the host injects when a Blob store is connected
    to the project (an OIDC token and store id, or ``BLOB_READ_WRITE_TOKEN``); they are
    never read, logged or passed around by this code.
    """

    def names(self, prefix: str) -> list[str]:
        from vercel.blob import sync

        try:
            return [item.pathname for item in sync.query_blobs(prefix=prefix, page_size=1000)]
        except sync.BlobError as exc:
            raise StorageUnavailableError from exc

    def read(self, pathname: str) -> bytes:
        from vercel.blob import sync

        try:
            return sync.get_blob(pathname, access="private").body
        except sync.BlobNotFoundError as exc:
            raise KeyError(pathname) from exc
        except sync.BlobError as exc:
            raise StorageUnavailableError from exc

    def create(self, pathname: str, body: bytes) -> bool:
        from vercel.blob import sync

        try:
            sync.put_blob(
                pathname,
                body,
                access="private",
                content_type="application/json",
                allow_overwrite=False,
            )
        except sync.BlobError as exc:
            # The SDK reports "already exists" as a generic error; ask the store whether
            # the object is there now before calling it a conflict.
            try:
                sync.head_blob(pathname)
            except sync.BlobNotFoundError:
                raise StorageUnavailableError from exc
            except sync.BlobError as head_exc:
                raise StorageUnavailableError from head_exc
            return False
        return True


def _path(kind: str, record_id: UUID, sequence: int) -> str:
    return f"{kind}/{record_id}/{sequence:0{_SEQUENCE_DIGITS}d}.json"


def _sequence(pathname: str) -> int | None:
    stem = pathname.rsplit("/", 1)[-1].removesuffix(".json")
    return int(stem) if stem.isdigit() else None


class _Versions[T]:
    """Append-only versions of one kind of record."""

    def __init__(self, client: BlobClient, kind: str, adapter: TypeAdapter[T]) -> None:
        self._client = client
        self._kind = kind
        self._adapter = adapter

    def latest(self, record_id: UUID) -> tuple[int, T] | None:
        found = [
            seq
            for name in self._client.names(f"{self._kind}/{record_id}/")
            if (seq := _sequence(name)) is not None
        ]
        if not found:
            return None
        newest = max(found)
        try:
            raw = self._client.read(_path(self._kind, record_id, newest))
        except KeyError:
            # Listed a moment ago, so the store is inconsistent: report it, do not guess.
            raise StorageUnavailableError from None
        return newest, self._adapter.validate_json(raw)

    def create(self, record_id: UUID, sequence: int, value: T) -> bool:
        body = self._adapter.dump_json(value)
        created = self._client.create(_path(self._kind, record_id, sequence), body)
        if not created:
            _log.info("storage conflict kind=%s sequence=%d", self._kind, sequence)
        return created


class BlobStrategicContextRepository:
    """``StrategicContextRepository`` on Blob. A context's version is its sequence."""

    def __init__(self, client: BlobClient) -> None:
        self._versions = _Versions(client, "contexts", TypeAdapter(StrategicContext))

    def get(self, context_id: UUID) -> StrategicContext | None:
        found = self._versions.latest(context_id)
        return None if found is None else found[1]

    def add(self, context: StrategicContext) -> None:
        if not self._versions.create(context.id, context.version, context):
            # A new context has a fresh random id, so this means a duplicate request.
            raise VersionConflictError(expected=context.version - 1, current=context.version)

    def replace(self, context: StrategicContext, *, expected_version: int) -> None:
        found = self._versions.latest(context.id)
        if found is None:
            raise ContextNotFoundError(context.id)
        stored_version, _ = found
        if stored_version != expected_version:
            raise VersionConflictError(expected=expected_version, current=stored_version)
        if not self._versions.create(context.id, context.version, context):
            # Another request wrote this version between our read and our write.
            raise VersionConflictError(expected=expected_version, current=context.version)


class BlobReviewStore:
    """``ReviewStore`` on Blob, with the in-memory store's rules.

    Each change reads the newest version, applies the same checks, and writes the next
    sequence; losing that write to another request means the review changed meanwhile,
    which is reported as busy (the founder can simply try again).
    """

    def __init__(self, client: BlobClient) -> None:
        self._versions = _Versions(client, "reviews", TypeAdapter(ReviewSession))

    def _find(self, context_id: UUID, review_id: UUID) -> tuple[int, ReviewSession]:
        found = self._versions.latest(review_id)
        # A review is only reachable under the context it was made for.
        if found is None or found[1].context_id != context_id:
            raise ReviewNotFoundError(review_id)
        return found

    def _advance(
        self,
        context_id: UUID,
        review_id: UUID,
        change: Callable[[ReviewSession], ReviewSession],
    ) -> ReviewSession:
        sequence, session = self._find(context_id, review_id)
        changed = change(session)
        if not self._versions.create(review_id, sequence + 1, changed):
            raise ReviewBusyError("This review changed a moment ago. Try again.")
        return changed

    def add(self, session: ReviewSession) -> None:
        if not self._versions.create(session.id, 1, session):
            raise ReviewBusyError("This review already exists.")

    def get(self, context_id: UUID, review_id: UUID) -> ReviewSession:
        return self._find(context_id, review_id)[1]

    def begin_challenge(self, context_id: UUID, review_id: UUID) -> ReviewSession:
        def start(session: ReviewSession) -> ReviewSession:
            if session.decision is not None:
                raise DecisionRecordedError("A decision is already recorded for this review.")
            if session.busy:
                raise ReviewBusyError("A challenge of this review is already running.")
            if session.challenges_left == 0:
                raise ChallengeLimitError(MAX_CHALLENGES)
            return session.started_challenge()

        return self._advance(context_id, review_id, start)

    def finish_challenge(
        self, context_id: UUID, review_id: UUID, result: ReconsiderationResult | None
    ) -> ReviewSession:
        return self._advance(
            context_id, review_id, lambda session: session.finished_challenge(result)
        )

    def record_decision(self, context_id: UUID, review_id: UUID, decide: Decide) -> ReviewSession:
        def decided(session: ReviewSession) -> ReviewSession:
            if session.decision is not None:
                raise DecisionRecordedError("A decision is already recorded for this review.")
            if session.busy:
                raise ReviewBusyError("A challenge of this review is still running.")
            return replace(session, decision=decide(session))

        return self._advance(context_id, review_id, decided)
