"""Storage port for strategic context. Implementations live in ``infrastructure/``."""

from typing import Protocol
from uuid import UUID

from derez_api.domain.strategic_context import StrategicContext


class StrategicContextRepository(Protocol):
    def get(self, context_id: UUID) -> StrategicContext | None:
        """Return the context, or ``None`` if it does not exist."""
        ...

    def add(self, context: StrategicContext) -> None:
        """Store a new context."""
        ...

    def replace(self, context: StrategicContext, *, expected_version: int) -> None:
        """Atomically swap in a new version (compare-and-set).

        Raises ``ContextNotFoundError`` if the context is gone and
        ``VersionConflictError`` if the stored version is not ``expected_version``, so
        two concurrent edits cannot silently overwrite each other.
        """
        ...
