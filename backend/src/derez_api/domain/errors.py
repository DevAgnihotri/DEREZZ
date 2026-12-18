"""Domain errors. The API layer maps each one to an HTTP status and error code."""

from dataclasses import dataclass
from uuid import UUID


class DomainError(Exception):
    """Base class for expected, recoverable rule violations."""


def short_id(context_id: UUID) -> str:
    """The first eight characters of an id, for messages that may reach logs.

    Until accounts exist, a draft's full id is the only key to it, so exception messages
    carry this prefix (enough to correlate with the redacted access log) and keep the full
    id on the exception's ``context_id`` attribute for code that needs it.
    """
    return f"{str(context_id)[:8]}-[redacted]"


@dataclass(frozen=True, slots=True)
class FieldProblem:
    """One invalid input field, addressed by its name in the strategic context details."""

    field: str
    message: str


class RuleViolationError(DomainError):
    """Input is well-formed but breaks business rules; each problem names its field."""

    def __init__(self, message: str, problems: tuple[FieldProblem, ...]) -> None:
        super().__init__(message)
        self.problems = problems


class ContextValidationError(RuleViolationError):
    """Strategic context input breaks a business rule (for example a past deadline)."""

    def __init__(self, problems: tuple[FieldProblem, ...]) -> None:
        super().__init__("Strategic context breaks one or more rules.", problems)


class CommitmentValidationError(RuleViolationError):
    """A capacity scenario breaks a rule (duplicate ids, commitments for another week)."""

    def __init__(self, problems: tuple[FieldProblem, ...]) -> None:
        super().__init__("Capacity scenario breaks one or more rules.", problems)


class ContextNotFoundError(DomainError):
    def __init__(self, context_id: UUID) -> None:
        super().__init__(f"Strategic context {short_id(context_id)} does not exist.")
        self.context_id = context_id


class VersionConflictError(DomainError):
    """The caller acted on a version that is no longer current."""

    def __init__(self, expected: int, current: int) -> None:
        super().__init__(f"Expected version {expected}, but the current version is {current}.")
        self.expected = expected
        self.current = current


class AlreadyConfirmedError(DomainError):
    """Confirmed context is final; it cannot be edited or confirmed again."""

    def __init__(self, context_id: UUID) -> None:
        super().__init__(f"Strategic context {short_id(context_id)} is already confirmed.")
        self.context_id = context_id


class ContextNotConfirmedError(DomainError):
    """Reviews may only use context the founder has explicitly confirmed."""

    def __init__(self, context_id: UUID) -> None:
        super().__init__(f"Strategic context {short_id(context_id)} is not confirmed yet.")
        self.context_id = context_id


# --- Review sessions (Milestones 3.2 and 3.3) ------------------------------------------


class ReviewNotFoundError(DomainError):
    """No review with this id for this context (never made, or lost on an API restart)."""

    def __init__(self, review_id: UUID) -> None:
        super().__init__(f"Review {short_id(review_id)} does not exist.")
        self.review_id = review_id


class ChallengeLimitError(DomainError):
    """The review has had as many challenges as it allows; the founder decides now."""

    def __init__(self, limit: int) -> None:
        super().__init__(f"This review allows at most {limit} challenges.")
        self.limit = limit


class ReviewBusyError(DomainError):
    """A challenge of this review is already running."""


class DecisionRecordedError(DomainError):
    """The founder's decision is final for this review; it cannot be challenged or redone."""


class StorageUnavailableError(Exception):
    """The durable store could not be reached or answered inconsistently.

    Not a ``DomainError``: no rule was broken, and the founder's request was not applied.
    """
