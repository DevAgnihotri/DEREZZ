"""Process-local review sessions (Milestones 3.2 and 3.3).

Not durable, by design for now: sessions, challenges and decisions are lost when the API
restarts, and each server worker has its own copy. The UI says so. Bounded like the
context repository, because without accounts anyone who can reach the API can create
reviews (each of which also costs a model run, which bounds the rate in practice).
"""

from collections import OrderedDict
from dataclasses import replace
from threading import Lock
from uuid import UUID

from derez_api.domain.errors import (
    ChallengeLimitError,
    DecisionRecordedError,
    ReviewBusyError,
    ReviewNotFoundError,
)
from derez_api.orchestration.review.reconsider import ReconsiderationResult
from derez_api.orchestration.review.session import MAX_CHALLENGES, Decide, ReviewSession

DEFAULT_MAX_REVIEWS = 500


class InMemoryReviewStore:
    def __init__(self, max_reviews: int = DEFAULT_MAX_REVIEWS) -> None:
        if max_reviews < 1:
            raise ValueError("max_reviews must be at least 1")
        self._max = max_reviews
        self._items: OrderedDict[UUID, ReviewSession] = OrderedDict()
        # Gunicorn threads may call views concurrently, so access must be serialised.
        self._lock = Lock()

    def _find(self, context_id: UUID, review_id: UUID) -> ReviewSession:
        session = self._items.get(review_id)
        # A review is only reachable under the context it was made for.
        if session is None or session.context_id != context_id:
            raise ReviewNotFoundError(review_id)
        return session

    def _put(self, session: ReviewSession) -> None:
        self._items[session.id] = session
        self._items.move_to_end(session.id)
        while len(self._items) > self._max:
            self._items.popitem(last=False)

    def add(self, session: ReviewSession) -> None:
        with self._lock:
            self._put(session)

    def get(self, context_id: UUID, review_id: UUID) -> ReviewSession:
        with self._lock:
            return self._find(context_id, review_id)

    def begin_challenge(self, context_id: UUID, review_id: UUID) -> ReviewSession:
        """Reserve the review for one challenge, or say why it cannot have another."""
        with self._lock:
            session = self._find(context_id, review_id)
            if session.decision is not None:
                raise DecisionRecordedError("A decision is already recorded for this review.")
            if session.busy:
                raise ReviewBusyError("A challenge of this review is already running.")
            if session.challenges_left == 0:
                raise ChallengeLimitError(MAX_CHALLENGES)
            started = session.started_challenge()
            self._put(started)
            return started

    def finish_challenge(
        self, context_id: UUID, review_id: UUID, result: ReconsiderationResult | None
    ) -> ReviewSession:
        with self._lock:
            finished = self._find(context_id, review_id).finished_challenge(result)
            self._put(finished)
            return finished

    def record_decision(self, context_id: UUID, review_id: UUID, decide: Decide) -> ReviewSession:
        """Record the founder's decision once. ``decide`` validates against the session as
        stored at this moment, so a challenge finishing meanwhile cannot slip past it."""
        with self._lock:
            session = self._find(context_id, review_id)
            if session.decision is not None:
                raise DecisionRecordedError("A decision is already recorded for this review.")
            if session.busy:
                raise ReviewBusyError("A challenge of this review is still running.")
            decided = replace(session, decision=decide(session))
            self._put(decided)
            return decided
