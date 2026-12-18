"""Usage and latency metrics for AI runs, logged and never stored.

A *run* is one request that may make several model calls (an initiative review, a
Monday Sort, an estimate guess). The endpoint opens a run with ``metered_run``; the model
adapter reports each call with ``record_call``; the workflow reports retries and
revisions. When the run ends, one summary line is logged.

Only counts, token numbers, durations, model identifiers, outcome labels and short
details such as a verdict are recorded: never the key, prompts, founder text or model
output. Costs are not estimated: no pricing table is configured, so only tokens are
reported (ADR-026).

The active run lives in a ``ContextVar``. LangGraph copies the context into the threads
it runs nodes in, and the run object is shared by reference, so calls made inside the
graph are counted against the run the endpoint opened.
"""

import logging
import time
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import dataclass, field

AI_LOGGER = "derez_api.ai"


@dataclass(frozen=True, slots=True)
class CallRecord:
    role: str
    seconds: float
    ok: bool
    # What the provider says it ran, which can be a dated snapshot of the configured name.
    provider_model: str | None = None
    input_tokens: int | None = None
    output_tokens: int | None = None
    # The model id that was asked, which can be a backup of the configured one (ADR-038).
    model: str | None = None


@dataclass(slots=True)
class RunMetrics:
    kind: str
    model: str
    calls: list[CallRecord] = field(default_factory=list)
    role_retries: int = 0
    revisions: int = 0
    # Short, non-sensitive facts about the result, e.g. {"verdict": "DEFER"}.
    details: dict[str, str] = field(default_factory=dict)

    @property
    def failed_calls(self) -> int:
        return sum(1 for c in self.calls if not c.ok)

    @property
    def models_used(self) -> list[str]:
        """The models whose answers were used, in the order they first answered."""
        return list(dict.fromkeys(c.model for c in self.calls if c.ok and c.model))

    @property
    def provider_models(self) -> list[str]:
        return sorted({c.provider_model for c in self.calls if c.provider_model})

    def _tokens(self, pick: Callable[[CallRecord], int | None]) -> tuple[int, bool]:
        """The sum of every reported count (a failed call can still use tokens), and
        whether every successful call reported one."""
        total = sum(n for c in self.calls if (n := pick(c)) is not None)
        return total, all(pick(c) is not None for c in self.calls if c.ok)

    def summary(self, *, outcome: str, seconds: float) -> dict[str, object]:
        input_tokens, input_complete = self._tokens(lambda c: c.input_tokens)
        output_tokens, output_complete = self._tokens(lambda c: c.output_tokens)
        return {
            "kind": self.kind,
            "outcome": outcome,
            "model": self.model,
            "models_used": ",".join(self.models_used) or "none",
            "provider_models": ",".join(self.provider_models) or "none",
            "calls": len(self.calls),
            "failed_calls": self.failed_calls,
            "role_retries": self.role_retries,
            "revisions": self.revisions,
            "input_tokens": input_tokens,
            "output_tokens": output_tokens,
            # False when a call did not report usage: the totals are then lower bounds.
            "tokens_complete": input_complete and output_complete,
            "seconds": round(seconds, 1),
            **self.details,
        }


_current: ContextVar[RunMetrics | None] = ContextVar("ai_run_metrics", default=None)


def current_run() -> RunMetrics | None:
    return _current.get()


def record_call(record: CallRecord) -> None:
    """Count a model call against the active run, if any (direct calls are not metered)."""
    run = _current.get()
    if run is not None:
        run.calls.append(record)


def note_role_retry() -> None:
    run = _current.get()
    if run is not None:
        run.role_retries += 1


def note_revision() -> None:
    run = _current.get()
    if run is not None:
        run.revisions += 1


def answered_by(run: RunMetrics, configured: str) -> str:
    """The model or models whose answers a result is made of, for the founder to see:
    the configured one unless a backup stepped in (ADR-038)."""
    return ", ".join(run.models_used) or configured


def outcome_of(exc: BaseException) -> str:
    """A label for a failed run: the error's class name, never its message."""
    return f"error:{type(exc).__name__}"


@contextmanager
def metered_run(
    kind: str,
    model: str,
    *,
    clock: Callable[[], float] = time.monotonic,
    logger: logging.Logger | None = None,
) -> Iterator[RunMetrics]:
    """Collect the metrics of one AI run and log a summary line when it ends.

    The caller may set ``run.details`` before the block ends. A failure is logged with
    its error class and re-raised unchanged.
    """
    log = logger or logging.getLogger(AI_LOGGER)
    run = RunMetrics(kind=kind, model=model)
    token = _current.set(run)
    started = clock()
    outcome = "ok"
    try:
        yield run
    except BaseException as exc:
        outcome = outcome_of(exc)
        raise
    finally:
        _current.reset(token)
        summary = run.summary(outcome=outcome, seconds=clock() - started)
        log.info("ai run %s", " ".join(f"{key}={value}" for key, value in summary.items()))
