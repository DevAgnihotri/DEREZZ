"""The Monday Sort's AI steps, checked by plain Python.

- ``guess_estimates``: hours for tasks the founder has not estimated, as labelled ranges.
  One model call (ADR-026). They are suggestions: the arithmetic only ever uses hours the
  founder sends back.
- ``sort_week``: a This week / Later / Drop proposal made by the four-role team as a
  LangGraph ``StateGraph`` (ADR-029):

      START → prepare → analyst → strategist → skeptic → sorter → verifier
            → validate ─┬─ passed ─────────────→ END
                        ├─ problems, 1st time ─→ revise → sorter (with the problems)
                        └─ problems again ─────→ END (rejected: no proposal)

  ``prepare`` and ``validate`` are code: the capacity engine totals the piles, and Python
  checks that every task is placed once, that This week fits the founder's hours, and that
  no hour figure, date or percentage was invented. The verifier's blocking findings count
  as problems too. Nothing is stored.
"""

import itertools
import json
import logging
import operator
import re
import time
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any, Literal, TypedDict

from langgraph.graph import END, START, StateGraph
from pydantic import BaseModel, ValidationError

from derez_api.core.ai_metrics import note_revision, note_role_retry
from derez_api.domain import review_rules
from derez_api.domain.capacity import Figure, hours_from_minutes
from derez_api.domain.strategic_context import StrategicContext
from derez_api.domain.week_plan import (
    Pile,
    PlanItem,
    WeekPlanAssessment,
    assess_week_plan,
    with_piles,
)
from derez_api.orchestration.llm import (
    ModelOutputError,
    ModelTimeoutError,
    OutputT,
    StructuredModel,
)
from derez_api.orchestration.review.contracts import VerifierFindings
from derez_api.orchestration.week_plan import prompts
from derez_api.orchestration.week_plan.contracts import (
    EstimateGuess,
    EstimateGuesses,
    WeekAnalystFindings,
    WeekSkepticFindings,
    WeekSortDraft,
    WeekStrategistFindings,
)

STEP = Decimal("0.25")
MIN_GUESS = Decimal("0.25")
MAX_GUESS = Decimal("40")


class WeekPlanRejectedError(ModelOutputError):
    """The answer still broke the rules after one retry; nothing is shown."""

    def __init__(self, what: str, problems: Sequence[str]) -> None:
        super().__init__(f"The {what} failed validation after a retry.")
        self.problems = tuple(problems)


@dataclass(frozen=True, slots=True)
class GuessResult:
    model: str
    guesses: tuple[EstimateGuess, ...]


@dataclass(frozen=True, slots=True)
class SortResult:
    model: str
    draft: WeekSortDraft
    # The founder's tasks with the proposed piles, totalled by the capacity engine.
    assessment: WeekPlanAssessment
    analyst: WeekAnalystFindings
    strategist: WeekStrategistFindings
    skeptic: WeekSkepticFindings
    verification: VerifierFindings
    revisions: int
    trace: tuple[str, ...]
    checks: tuple[str, ...]

    @property
    def retried(self) -> bool:
        return self.revisions > 0


# --- Data sent to the model ----------------------------------------------------------


def _hours(minutes: int | None) -> float | None:
    return None if minutes is None else float(hours_from_minutes(minutes))


def _context(context: StrategicContext) -> dict[str, Any]:
    d = context.details
    return {
        "company_name": d.company_name,
        "product_description": d.product_description,
        "stage": d.stage.value,
        "team_size": d.team_size,
        "primary_goal": d.primary_goal,
        "goal_baseline": d.goal_baseline,
        "putting_off": d.putting_off,
        "booked_this_week": list(d.booked),
        "deadlines_this_week": list(d.week_deadlines),
        "goal_deadline": d.goal_deadline.isoformat() if d.goal_deadline else None,
        "secondary_goals": list(d.secondary_goals),
        "constraints": list(d.constraints),
    }


def _tasks(items: Sequence[PlanItem]) -> list[dict[str, Any]]:
    """Each task as the founder gave it: their title, their hours, their note on what it
    is or why it matters, and whether they marked it must-do this week."""
    return [
        {
            "id": i.id,
            "title": i.title,
            "estimated_hours": _hours(i.estimated_minutes),
            "founder_note": i.note or None,
            "must_do_this_week": i.must,
        }
        for i in items
    ]


def _founder_texts(context: StrategicContext, items: Sequence[PlanItem]) -> list[str]:
    d = context.details
    deadline = [d.goal_deadline.isoformat()] if d.goal_deadline else []
    return [
        d.company_name,
        d.product_description,
        d.primary_goal,
        d.goal_baseline,
        d.putting_off,
        *d.booked,
        *d.week_deadlines,
        *d.secondary_goals,
        *d.constraints,
        *deadline,
        *(i.title for i in items),
        *(i.note for i in items if i.note),
    ]


def _figure_hours(figure: Figure) -> Decimal:
    return hours_from_minutes(figure.minutes).normalize()


# --- One checked call ----------------------------------------------------------------


@dataclass(frozen=True, slots=True)
class StepLimits:
    """Time limits for one step (a guess or a sort), the validation retry included."""

    call_timeout_seconds: float
    deadline_seconds: float
    # Attempts the model client makes per call (1 + its own retries).
    model_attempts: int = 1


def _budget(limits: StepLimits, clock: Callable[[], float]) -> Callable[[], float]:
    """Seconds allowed for the next model call. Each attempt the client may make gets an
    equal share of what is left, so one step never outlasts its deadline."""
    started = clock()

    def budget() -> float:
        remaining = limits.deadline_seconds - (clock() - started)
        if remaining <= 1:
            raise ModelTimeoutError("The AI took too long, so it was stopped.")
        return min(limits.call_timeout_seconds, remaining / max(limits.model_attempts, 1))

    return budget


def _checked_call(
    model: StructuredModel,
    *,
    role: str,
    what: str,
    instructions: str,
    data: dict[str, Any],
    output_type: type[OutputT],
    check: Callable[[OutputT], list[str]] | None,
    budget: Callable[[], float],
    keep: Callable[[str], bool] | None = None,
) -> tuple[OutputT, bool]:
    """Call once; on rule problems, retry once with them as feedback, if time is left.
    Returns the answer and whether it took a retry. ``budget`` is shared by every call
    in one step, so the step as a whole keeps to its deadline.

    ``keep`` says whether one sentence passes the text rules. With it, a second failure
    is repaired by removing the sentences that break a rule, if what is left still
    passes every check and the contract; otherwise the answer is rejected as before."""

    def ask(payload: dict[str, Any]) -> OutputT:
        return model.generate(
            role=role,
            instructions=instructions,
            data=json.dumps(payload, ensure_ascii=False, indent=1),
            output_type=output_type,
            timeout_seconds=budget(),
        )

    answer = ask(data)
    if check is None:
        return answer, False
    problems = check(answer)
    if not problems:
        return answer, False
    note_role_retry()
    answer = ask({**data, "revision_feedback": problems})
    problems = check(answer)
    if problems and keep is not None:
        trimmed = _without_failing_sentences(answer, output_type, keep)
        if trimmed is not None and not check(trimmed):
            # Counts only: the log never holds model or founder text.
            _log.info("ai trimmed role=%s problems=%d", role, len(problems))
            return trimmed, True
    if problems:
        raise WeekPlanRejectedError(what, problems)
    return answer, True


_log = logging.getLogger("derez_api.ai")
_SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


def _trimmed(value: Any, keep: Callable[[str], bool]) -> Any:
    """``value`` without the sentences ``keep`` refuses; None when nothing is left.

    A text left empty is None; a list drops such items; an object with a text left empty
    is dropped whole, so a cut never stays without its case."""
    if isinstance(value, str):
        if keep(value):
            return value
        text = " ".join(s for s in _SENTENCE_END.split(value.strip()) if keep(s))
        return text or None
    if isinstance(value, list):
        return [v for v in (_trimmed(item, keep) for item in value) if v is not None]
    if isinstance(value, dict):
        fields = {k: _trimmed(v, keep) for k, v in value.items()}
        return None if any(v is None for v in fields.values()) else fields
    return value


def _without_failing_sentences(
    answer: OutputT, output_type: type[OutputT], keep: Callable[[str], bool]
) -> OutputT | None:
    trimmed = _trimmed(answer.model_dump(), keep)
    if trimmed is None:
        return None
    try:
        return output_type.model_validate(trimmed)
    except ValidationError:
        return None


def _ids_problems(
    given: Sequence[str], expected: Sequence[str], what: str, *, all_required: bool = True
) -> list[str]:
    wanted = {i.casefold() for i in expected}
    seen = [i.casefold() for i in given]
    problems = []
    unknown = sorted({i for i in given if i.casefold() not in wanted})
    missing = sorted({i for i in expected if i.casefold() not in seen})
    if unknown:
        problems.append(f"{what} names task ids that were not asked for: {', '.join(unknown)}.")
    if missing and all_required:
        problems.append(f"{what} leaves out task ids: {', '.join(missing)}.")
    if len(set(seen)) != len(seen):
        problems.append(f"{what} lists a task more than once.")
    return problems


# --- Time guesses --------------------------------------------------------------------


def _decimal(value: float) -> Decimal | None:
    try:
        return Decimal(str(value)).normalize()
    except InvalidOperation:  # pragma: no cover - floats always convert
        return None


def _guess_problems(guess: EstimateGuess, quoted: frozenset[Decimal]) -> list[str]:
    values = [_decimal(v) for v in (guess.low_hours, guess.likely_hours, guess.high_hours)]
    if any(v is None for v in values):  # pragma: no cover - see _decimal
        return [f"{guess.id}: hours must be numbers."]
    low, likely, high = (v for v in values if v is not None)
    problems = []
    if any(v % STEP for v in (low, likely, high)):
        problems.append(f"{guess.id}: use quarter hours (multiples of 0.25).")
    if not (MIN_GUESS <= low <= likely <= high <= MAX_GUESS):
        problems.append(
            f"{guess.id}: need {MIN_GUESS} <= low_hours <= likely_hours <= high_hours <= "
            f"{MAX_GUESS}."
        )
    problems += [
        f"{guess.id}: {p}"
        for p in review_rules.check_text([guess.basis], frozenset({low, likely, high}) | quoted)
    ]
    return problems


def guess_estimates(
    context: StrategicContext,
    *,
    expected_context_version: int,
    items: Sequence[PlanItem],
    model: StructuredModel,
    limits: StepLimits,
    clock: Callable[[], float] = time.monotonic,
) -> GuessResult:
    """Suggest hours for every task without a founder estimate. Changes nothing."""
    assessment = assess_week_plan(
        context, expected_context_version=expected_context_version, items=items
    )
    missing = list(assessment.unestimated)
    if not missing:
        return GuessResult(model=model.name, guesses=())
    founder = _founder_texts(context, items)
    quoted = review_rules.hour_figures_in(founder)

    def check(out: EstimateGuesses) -> list[str]:
        problems = _ids_problems([g.id for g in out.guesses], missing, "guesses")
        for guess in out.guesses:
            problems += _guess_problems(guess, quoted)
        problems += review_rules.check_dates([g.basis for g in out.guesses], founder)
        return problems

    data = {
        "context": _context(context),
        "capacity_hours": context.details.weekly_capacity_hours,
        "tasks": _tasks(items),
        "guess_for": missing,
    }
    answer, _ = _checked_call(
        model,
        role="estimator",
        what="time guesses",
        instructions=prompts.ESTIMATOR,
        data=data,
        output_type=EstimateGuesses,
        check=check,
        budget=_budget(limits, clock),
    )
    order = {i.casefold(): n for n, i in enumerate(missing)}
    guesses = tuple(sorted(answer.guesses, key=lambda g: order[g.id.casefold()]))
    return GuessResult(model=model.name, guesses=guesses)


# --- The sort: a four-role team --------------------------------------------------

# One second chance for a rejected sort; a second rejection ends the run.
MAX_REVISIONS = 1
SORT_NODE_ORDER = (
    "prepare",
    "analyst",
    "strategist",
    "skeptic",
    "sorter",
    "verifier",
    "validate",
)


class SortState(TypedDict, total=False):
    """Shared state. Each key is written by exactly one node (``trace`` accumulates)."""

    before: WeekPlanAssessment
    analyst: WeekAnalystFindings
    strategist: WeekStrategistFindings
    skeptic: WeekSkepticFindings
    draft: WeekSortDraft
    proposed: WeekPlanAssessment
    verification: VerifierFindings
    problems: list[str]
    revisions: int
    trace: Annotated[list[str], operator.add]


def _texts(draft: WeekSortDraft) -> list[str]:
    return [
        draft.summary,
        draft.letting_go,
        *draft.reasoning,
        *draft.watch_for,
        *(p.reason for p in draft.placements),
    ]


def _strings(*values: Iterable[str]) -> list[str]:
    return [text for group in values for text in group]


def _allowed(
    assessment: WeekPlanAssessment, items: Sequence[PlanItem], quoted: frozenset[Decimal]
) -> frozenset[Decimal]:
    """The only hour figures any role may write: the engine's totals, the founder's own
    estimates, and figures the founder wrote themselves."""
    f = assessment.figures
    figures = (f.capacity, f.all_work, f.all_over, f.this_week, f.this_week_free, f.later)
    return (
        frozenset(
            {
                *(_figure_hours(x) for x in (*figures, f.drop)),
                *(
                    hours_from_minutes(i.estimated_minutes).normalize()
                    for i in items
                    if i.estimated_minutes is not None
                ),
            }
        )
        | quoted
    )


def _findings(model: BaseModel) -> dict[str, Any]:
    result: dict[str, Any] = model.model_dump(mode="json")
    return result


def build_sort_graph(
    context: StrategicContext,
    *,
    expected_context_version: int,
    items: Sequence[PlanItem],
    model: StructuredModel,
    budget: Callable[[], float],
) -> Any:  # The compiled graph's generic type is not useful outside this module.
    ids = [i.id for i in items]
    founder = _founder_texts(context, items)
    quoted = review_rules.hour_figures_in(founder)
    # What is booked and due this week, with the founder's weekdays: the schedule check
    # compares "before" and "after" claims against it.
    schedule = [*context.details.booked, *context.details.week_deadlines]
    must = {i.id.casefold() for i in items if i.must}

    def call(
        role: str,
        instructions: str,
        data: dict[str, Any],
        output_type: type[OutputT],
        check: Callable[[OutputT], list[str]] | None = None,
        keep: Callable[[str], bool] | None = None,
    ) -> OutputT:
        answer, _ = _checked_call(
            model,
            role=role,
            what=f"{role} answer",
            instructions=instructions,
            data=data,
            output_type=output_type,
            check=check,
            budget=budget,
            keep=keep,
        )
        return answer

    def passes(allowed: frozenset[Decimal]) -> Callable[[str], bool]:
        """One sentence keeps to the figure, date and schedule rules."""
        return lambda sentence: not text_problems([sentence], allowed)

    def text_problems(texts: list[str], allowed: frozenset[Decimal]) -> list[str]:
        return (
            review_rules.check_text(texts, allowed)
            + review_rules.check_dates(texts, founder)
            + review_rules.check_schedule(texts, schedule)
        )

    def assess_draft(draft: WeekSortDraft) -> WeekPlanAssessment | None:
        """The engine's totals for the draft's piles, or None if its ids are wrong."""
        if _ids_problems([p.id for p in draft.placements], ids, "placements"):
            return None
        piles = {p.id.casefold(): Pile(p.pile) for p in draft.placements}
        return assess_week_plan(
            context,
            expected_context_version=expected_context_version,
            items=with_piles(items, piles),
        )

    def base(state: SortState) -> dict[str, Any]:
        f = state["before"].figures
        return {
            "context": _context(context),
            "capacity_hours": context.details.weekly_capacity_hours,
            "tasks": _tasks(items),
            "totals_from_code": {
                "all_tasks_hours": float(hours_from_minutes(f.all_work.minutes)),
                "hours_over_capacity_if_all_kept": float(hours_from_minutes(f.all_over.minutes)),
            },
        }

    def roles(state: SortState) -> dict[str, Any]:
        return {
            **base(state),
            "analyst": _findings(state["analyst"]),
            "strategist": _findings(state["strategist"]),
            "skeptic": _findings(state["skeptic"]),
        }

    def prepare(state: SortState) -> SortState:
        before = assess_week_plan(
            context,
            expected_context_version=expected_context_version,
            items=items,
            require_estimates=True,
        )
        return {"before": before, "revisions": 0, "trace": ["prepare"]}

    def analyst(state: SortState) -> SortState:
        allowed = _allowed(state["before"], items, quoted)

        def check(out: WeekAnalystFindings) -> list[str]:
            given = [t.id for t in out.tasks]
            texts = _strings(
                [out.headline, out.load_reading],
                out.pressure_points,
                (t.note for t in out.tasks),
                (r.meaning for r in out.readings),
                (r.question for r in out.readings if r.question),
            )
            return (
                _ids_problems(given, ids, "tasks", all_required=False)
                + _ids_problems([r.id for r in out.readings], ids, "readings")
                + text_problems(texts, allowed)
            )

        found = call(
            "analyst", prompts.ANALYST, base(state), WeekAnalystFindings, check, passes(allowed)
        )
        return {"analyst": found, "trace": ["analyst"]}

    def strategist(state: SortState) -> SortState:
        allowed = _allowed(state["before"], items, quoted)

        def check(out: WeekStrategistFindings) -> list[str]:
            given = [link.id for link in out.links]
            texts = _strings(
                [out.headline, out.bottleneck, out.focus, out.reasoning],
                (link.why for link in out.links),
            )
            return _ids_problems(given, ids, "links") + text_problems(texts, allowed)

        data = {**base(state), "analyst": _findings(state["analyst"])}
        found = call(
            "strategist", prompts.STRATEGIST, data, WeekStrategistFindings, check, passes(allowed)
        )
        return {"strategist": found, "trace": ["strategist"]}

    def skeptic(state: SortState) -> SortState:
        allowed = _allowed(state["before"], items, quoted)

        def check(out: WeekSkepticFindings) -> list[str]:
            given = [c.id for c in out.cuts]
            texts = _strings(
                [out.headline, out.hard_question, out.challenge],
                (c.case for c in out.cuts),
                (c.risk_if_wrong for c in out.cuts),
            )
            return _ids_problems(given, ids, "cuts", all_required=False) + text_problems(
                texts, allowed
            )

        data = {
            **base(state),
            "analyst": _findings(state["analyst"]),
            "strategist": _findings(state["strategist"]),
        }
        found = call("skeptic", prompts.SKEPTIC, data, WeekSkepticFindings, check, passes(allowed))
        return {"skeptic": found, "trace": ["skeptic"]}

    def sorter(state: SortState) -> SortState:
        data = roles(state)
        if state.get("revisions", 0) > 0:
            data["revision_feedback"] = state.get("problems", [])
        draft = call("sorter", prompts.SORTER, data, WeekSortDraft)
        order = {i.casefold(): n for n, i in enumerate(ids)}
        draft = draft.model_copy(
            update={
                "placements": sorted(
                    draft.placements, key=lambda p: order.get(p.id.casefold(), len(order))
                )
            }
        )
        return {"draft": draft, "trace": ["sorter"]}

    def verifier(state: SortState) -> SortState:
        data = {**roles(state), "draft_sort": _findings(state["draft"])}
        # The summary is shown to the founder in QUORRA's voice, so it is held to the
        # same figure, date and schedule rules. Findings may quote a claim to object to
        # it, so they are not.
        allowed = _allowed(assess_draft(state["draft"]) or state["before"], items, quoted)

        def check(out: VerifierFindings) -> list[str]:
            return text_problems([out.summary], allowed)

        verification = call("verifier", prompts.VERIFIER, data, VerifierFindings, check)
        return {"verification": verification, "trace": ["verifier"]}

    def validate(state: SortState) -> SortState:
        draft = state["draft"]
        verification = state["verification"]
        problems = _ids_problems([p.id for p in draft.placements], ids, "placements")
        update: SortState = {"trace": ["validate"]}
        proposed = assess_draft(draft)
        if proposed is not None:
            update["proposed"] = proposed
            f = proposed.figures
            moved = [
                p.id for p in draft.placements if p.pile != "this_week" and p.id.casefold() in must
            ]
            if moved:
                problems.append(
                    f"The founder marked {', '.join(sorted(moved))} must-do this week; keep "
                    "them in this_week and make room elsewhere."
                )
            if f.this_week_over.minutes > 0:
                problems.append(
                    f"This week plans {_figure_hours(f.this_week)} h, more than the "
                    f"{_figure_hours(f.capacity)} h available. Move tasks to later or drop "
                    "until it fits."
                )
            problems += text_problems(_texts(draft), _allowed(proposed, items, quoted))
        problems += [f"Verifier: {f.detail}" for f in verification.blocking]
        if not verification.verdict_supported and not verification.blocking:
            problems.append(f"Verifier did not support the sort: {verification.summary}")
        update["problems"] = problems
        return update

    def revise(state: SortState) -> SortState:
        note_revision()
        return {"revisions": state.get("revisions", 0) + 1, "trace": ["revise"]}

    def after_validate(state: SortState) -> Literal["done", "revise"]:
        if state.get("problems") and state.get("revisions", 0) < MAX_REVISIONS:
            return "revise"
        return "done"

    graph = StateGraph(SortState)
    for name, node in (
        ("prepare", prepare),
        ("analyst", analyst),
        ("strategist", strategist),
        ("skeptic", skeptic),
        ("sorter", sorter),
        ("verifier", verifier),
        ("validate", validate),
        ("revise", revise),
    ):
        graph.add_node(name, node)
    graph.add_edge(START, "prepare")
    for current, following in itertools.pairwise(SORT_NODE_ORDER):
        graph.add_edge(current, following)
    graph.add_conditional_edges("validate", after_validate, {"revise": "revise", "done": END})
    graph.add_edge("revise", "sorter")
    return graph.compile()


def sort_week(
    context: StrategicContext,
    *,
    expected_context_version: int,
    items: Sequence[PlanItem],
    model: StructuredModel,
    limits: StepLimits,
    clock: Callable[[], float] = time.monotonic,
) -> SortResult:
    """Propose This week / Later / Drop for every task. Every task needs a founder-confirmed
    estimate first; the founder's own piles, if any, are ignored by the proposal and kept
    by the caller. Raises a ``ModelError`` subclass or a domain error; never returns a
    sort that failed validation."""
    graph = build_sort_graph(
        context,
        expected_context_version=expected_context_version,
        items=items,
        model=model,
        budget=_budget(limits, clock),
    )
    state: SortState = graph.invoke({"trace": []})
    if state.get("problems"):
        raise WeekPlanRejectedError("week sort", state["problems"])
    return SortResult(
        model=model.name,
        draft=state["draft"],
        assessment=state["proposed"],
        analyst=state["analyst"],
        strategist=state["strategist"],
        skeptic=state["skeptic"],
        verification=state["verification"],
        revisions=state.get("revisions", 0),
        trace=tuple(state["trace"]),
        checks=(
            "Every task is placed exactly once.",
            "This week fits in your hours, checked by code, not by the AI.",
            "Every hour figure comes from your own estimates or the code's totals.",
            "No invented dates, percentages or links.",
            "The verifier found nothing blocking.",
        ),
    )
