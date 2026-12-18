"""Process-local strategic context storage for Milestone 2.

Not durable: everything is lost when the API process restarts, and each server worker
has its own copy. PostgreSQL replaces this in Milestone 4 behind the same interface.
"""

from collections import OrderedDict
from threading import Lock
from uuid import UUID

from derez_api.domain.errors import ContextNotFoundError, VersionConflictError
from derez_api.domain.strategic_context import StrategicContext

# Bounds memory use: without auth, anyone who can reach the API can create drafts.
DEFAULT_MAX_CONTEXTS = 1000


class InMemoryStrategicContextRepository:
    def __init__(self, max_contexts: int = DEFAULT_MAX_CONTEXTS) -> None:
        if max_contexts < 1:
            raise ValueError("max_contexts must be at least 1")
        self._max_contexts = max_contexts
        self._items: OrderedDict[UUID, StrategicContext] = OrderedDict()
        # Gunicorn threads may call views concurrently, so access must be serialised.
        self._lock = Lock()

    def get(self, context_id: UUID) -> StrategicContext | None:
        with self._lock:
            return self._items.get(context_id)

    def add(self, context: StrategicContext) -> None:
        with self._lock:
            self._items[context.id] = context
            while len(self._items) > self._max_contexts:
                # Evict the least recently created or changed context.
                self._items.popitem(last=False)

    def replace(self, context: StrategicContext, *, expected_version: int) -> None:
        with self._lock:
            current = self._items.get(context.id)
            if current is None:
                raise ContextNotFoundError(context.id)
            if current.version != expected_version:
                raise VersionConflictError(expected=expected_version, current=current.version)
            self._items[context.id] = context
            self._items.move_to_end(context.id)
