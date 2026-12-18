"""A review session: one AI review, its challenges and the founder's decision.

The session keeps the original request and the AI's answers on the server, so a
challenge is reconsidered against what the AI actually said rather than whatever a
client sends back. Limits are policy, here: a review gets at most ``MAX_CHALLENGES``
successful challenges and ``MAX_CHALLENGE_ATTEMPTS`` tries in all, one at a time, and
none once the founder has decided. That bounds cost and rules out challenge loops.
"""

from dataclasses import dataclass, replace
from typing import Protocol
from uuid import UUID

from derez_api.domain.decision import FounderDecision
from derez_api.orchestration.review.contracts import RecommendationDraft
from derez_api.orchestration.review.graph import ReviewRequest, ReviewResult
from derez_api.orchestration.review.reconsider import (
    EarlierChallenge,
    ReconsiderationResult,
)

MAX_CHALLENGES = 2
# Failed tries (timeouts, rejected answers) count too, so retrying cannot run forever.
MAX_CHALLENGE_ATTEMPTS = 4


@dataclass(frozen=True, slots=True)
class ReviewSession:
    id: UUID
    request: ReviewRequest
    review: ReviewResult
    rounds: tuple[ReconsiderationResult, ...] = ()
    attempts: int = 0
    busy: bool = False
    decision: FounderDecision | None = None

    @property
    def context_id(self) -> UUID:
        return self.request.context.id

    @property
    def current(self) -> RecommendationDraft:
        """The AI's latest proposal: the last reconsideration, else the original."""
        return self.rounds[-1].recommendation if self.rounds else self.review.recommendation

    @property
    def earlier(self) -> tuple[EarlierChallenge, ...]:
        return tuple(
            EarlierChallenge(r.counterevidence, r.recommendation.verdict) for r in self.rounds
        )

    @property
    def challenges_left(self) -> int:
        if self.decision is not None:
            return 0
        return max(
            0, min(MAX_CHALLENGES - len(self.rounds), MAX_CHALLENGE_ATTEMPTS - self.attempts)
        )

    def started_challenge(self) -> "ReviewSession":
        return replace(self, busy=True, attempts=self.attempts + 1)

    def finished_challenge(self, result: ReconsiderationResult | None) -> "ReviewSession":
        rounds = self.rounds if result is None else (*self.rounds, result)
        return replace(self, busy=False, rounds=rounds)


class ReviewStore(Protocol):
    """Where review sessions live. In memory today; lost when the API restarts."""

    def add(self, session: ReviewSession) -> None: ...

    def get(self, context_id: UUID, review_id: UUID) -> ReviewSession: ...

    def begin_challenge(self, context_id: UUID, review_id: UUID) -> ReviewSession: ...

    def finish_challenge(
        self, context_id: UUID, review_id: UUID, result: ReconsiderationResult | None
    ) -> ReviewSession: ...

    def record_decision(
        self, context_id: UUID, review_id: UUID, decide: "Decide"
    ) -> ReviewSession: ...


class Decide(Protocol):
    """Builds the decision from the session as stored; may raise a validation error."""

    def __call__(self, session: ReviewSession) -> FounderDecision: ...
