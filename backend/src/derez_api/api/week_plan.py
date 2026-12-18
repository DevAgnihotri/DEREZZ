"""The Monday Sort: assessment, estimate guesses, and an AI pile proposal."""

import json
import time
from collections.abc import Iterator
from dataclasses import replace
from uuid import UUID

from django.http import HttpRequest, StreamingHttpResponse

from derez_api.api.dependencies import Services
from derez_api.api.http import parse_json, parse_uuid, selected_ai_model, services
from derez_api.core.ai_metrics import answered_by, metered_run
from derez_api.domain import week_plan as domain
from derez_api.domain.errors import ContextNotFoundError
from derez_api.domain.strategic_context import StrategicContext
from derez_api.orchestration.llm import StructuredModel
from derez_api.orchestration.week_plan.sort import (
    SortResult,
    StepLimits,
    _budget,
    build_sort_graph,
    guess_estimates,
    sort_week,
)
from derez_api.schemas.week_plan import (
    EstimateGuessesOut,
    WeekPlanAssessmentOut,
    WeekPlanRequest,
    WeekSortOut,
)


def _context(app_services: Services, context_id: UUID) -> StrategicContext:
    context = app_services.strategic_contexts.get(context_id)
    if context is None:
        raise ContextNotFoundError(context_id)
    return context


def _step_limits(app_services: Services) -> StepLimits:
    limits = app_services.review_limits
    return StepLimits(
        call_timeout_seconds=limits.call_timeout_seconds,
        deadline_seconds=limits.plan_deadline_seconds,
        model_attempts=limits.model_attempts,
    )


def _sort_limits(app_services: Services) -> StepLimits:
    limits = app_services.review_limits
    return StepLimits(
        call_timeout_seconds=limits.call_timeout_seconds,
        deadline_seconds=limits.deadline_seconds,
        model_attempts=limits.model_attempts,
    )


def _ready_model(
    request: HttpRequest,
    app_services: Services,
    context: StrategicContext,
    version: int,
) -> StructuredModel:
    domain.check_context(context, version)
    return selected_ai_model(request, app_services)


def assess_week_plan(request: HttpRequest, context_id: str) -> WeekPlanAssessmentOut:
    """Calculate totals for founder-owned tasks and piles without AI or storage."""
    app_services = services(request)
    body = parse_json(request, WeekPlanRequest)
    assessment = domain.assess_week_plan(
        _context(app_services, parse_uuid(context_id, "context_id")),
        expected_context_version=body.context_version,
        items=body.domain_items(),
    )
    return WeekPlanAssessmentOut.from_domain(assessment)


def guess_week_estimates(request: HttpRequest, context_id: str) -> EstimateGuessesOut:
    """Return labelled AI time guesses only for tasks missing estimates."""
    app_services = services(request)
    body = parse_json(request, WeekPlanRequest)
    context = _context(app_services, parse_uuid(context_id, "context_id"))
    model = _ready_model(request, app_services, context, body.context_version)
    items = body.domain_items()
    with metered_run("estimate_guess", model.name) as run:
        result = guess_estimates(
            context,
            expected_context_version=body.context_version,
            items=items,
            model=model,
            limits=_step_limits(app_services),
        )
        run.details["guesses"] = str(len(result.guesses))
    result = replace(result, model=answered_by(run, result.model))
    return EstimateGuessesOut.from_result(context.id, context.version, result)


def sort_week_plan(request: HttpRequest, context_id: str) -> WeekSortOut:
    """Return an AI pile proposal without changing the founder's own piles."""
    app_services = services(request)
    body = parse_json(request, WeekPlanRequest)
    context = _context(app_services, parse_uuid(context_id, "context_id"))
    model = _ready_model(request, app_services, context, body.context_version)
    items = body.domain_items()
    domain.assess_week_plan(
        context,
        expected_context_version=body.context_version,
        items=items,
        require_estimates=True,
    )
    domain.check_must_fit(context, items)
    with metered_run("week_sort", model.name) as run:
        result = sort_week(
            context,
            expected_context_version=body.context_version,
            items=items,
            model=model,
            limits=_sort_limits(app_services),
        )
        figures = result.assessment.figures
        run.details["tasks"] = str(len(items))
        run.details["fits"] = str(figures.fits)
    result = replace(result, model=answered_by(run, result.model))
    return WeekSortOut.from_result(result)


_NODE_META: dict[str, tuple[str, str, str | None]] = {
    "prepare": ("Capacity Engine", "Checked your hours and must-do pins.", "TRON · Analyst"),
    "analyst": ("TRON · Analyst", "Read each task's effort and dependencies.", "CLU · Strategist"),
    "strategist": ("CLU · Strategist", "Scored how each task moves your main goal.", "RINZLER · Skeptic"),
    "skeptic": ("RINZLER · Skeptic", "Argued the case against low-leverage work.", "Week Sorter"),
    "sorter": ("Week Sorter", "Sorted tasks into This week, Later, and Drop.", "QUORRA · Verifier"),
    "verifier": ("QUORRA · Verifier", "Checked claims against your numbers.", "Code Validator"),
    "validate": ("Code Validator", "Verified hours, pins, and rules.", None),
    "revise": ("Revision", "Sent validation issues back for one retry.", "Week Sorter"),
}


def sort_week_plan_stream(request: HttpRequest, context_id: str) -> StreamingHttpResponse:
    """Stream each LangGraph agent step, its output summary, and handoff to the next agent."""

    def _sse(payload: dict[str, object]) -> bytes:
        return f"data: {json.dumps(payload)}\n\n".encode("utf-8")

    def generate() -> Iterator[bytes]:
        try:
            app_services = services(request)
            body = parse_json(request, WeekPlanRequest)
            context = _context(app_services, parse_uuid(context_id, "context_id"))
            model = _ready_model(request, app_services, context, body.context_version)
            items = body.domain_items()
            domain.assess_week_plan(
                context,
                expected_context_version=body.context_version,
                items=items,
                require_estimates=True,
            )
            domain.check_must_fit(context, items)

            limits = _sort_limits(app_services)
            graph = build_sort_graph(
                context,
                expected_context_version=body.context_version,
                items=items,
                model=model,
                budget=_budget(limits, time.monotonic),
            )

            yield _sse({
                "type": "step",
                "node": "prepare",
                "label": "Capacity Engine",
                "status": "running",
                "output": f"Starting Monday Sort with {len(items)} tasks...",
                "handoff": None,
            })

            merged: dict[str, object] = {"trace": []}
            for update in graph.stream({"trace": []}, stream_mode="updates"):
                for node_name, node_out in update.items():
                    if isinstance(node_out, dict):
                        if "trace" in node_out and isinstance(node_out["trace"], list):
                            prev_trace = list(merged.get("trace", []))  # type: ignore[arg-type]
                            merged["trace"] = [*prev_trace, *node_out["trace"]]
                            rest = {k: v for k, v in node_out.items() if k != "trace"}
                            merged.update(rest)
                        else:
                            merged.update(node_out)

                    label, default_out, next_agent = _NODE_META.get(
                        node_name, (node_name, "Completed step.", None)
                    )
                    output_text = default_out
                    status = "done"

                    if node_name == "analyst" and "analyst" in merged:
                        a = merged["analyst"]
                        n_read = len(getattr(a, "readings", ()))
                        output_text = f"Read {n_read} tasks. {getattr(a, 'summary', default_out)}"
                    elif node_name == "strategist" and "strategist" in merged:
                        st = merged["strategist"]
                        n_links = len(getattr(st, "links", ()))
                        output_text = f"Linked {n_links} tasks to goal. {getattr(st, 'summary', default_out)}"
                    elif node_name == "skeptic" and "skeptic" in merged:
                        sk = merged["skeptic"]
                        concerns = getattr(sk, "concerns", ())
                        first_concern = f" Top pushback: {concerns[0]}" if concerns else ""
                        output_text = f"{getattr(sk, 'summary', default_out)}{first_concern}"
                    elif node_name == "sorter" and "draft" in merged:
                        dr = merged["draft"]
                        tw = len(getattr(dr, "this_week", ()))
                        lt = len(getattr(dr, "later", ()))
                        dp = len(getattr(dr, "drop", ()))
                        output_text = f"Proposed {tw} This week, {lt} Later, {dp} Drop."
                    elif node_name == "verifier" and "verification" in merged:
                        v = merged["verification"]
                        blocking = getattr(v, "blocking_issues", ())
                        if blocking:
                            status = "failed"
                            output_text = "; ".join(str(x) for x in blocking)
                        else:
                            output_text = getattr(v, "summary", default_out)
                    elif node_name == "validate":
                        probs = merged.get("problems")
                        if isinstance(probs, (list, tuple)) and probs:
                            status = "failed"
                            output_text = "; ".join(str(p) for p in probs)
                            next_agent = "Week Sorter (retry)" if merged.get("revisions", 0) == 0 else None

                    handoff_text = f"Handed off to {next_agent}" if next_agent else "Pipeline complete"
                    yield _sse({
                        "type": "step",
                        "node": node_name,
                        "label": label,
                        "status": status,
                        "output": output_text,
                        "handoff": handoff_text,
                    })

                    if next_agent and status == "done":
                        next_node = {
                            "TRON · Analyst": "analyst",
                            "CLU · Strategist": "strategist",
                            "RINZLER · Skeptic": "skeptic",
                            "Week Sorter": "sorter",
                            "QUORRA · Verifier": "verifier",
                            "Code Validator": "validate",
                        }.get(next_agent)
                        if next_node:
                            yield _sse({
                                "type": "step",
                                "node": next_node,
                                "label": next_agent,
                                "status": "running",
                                "output": "Working...",
                                "handoff": None,
                            })

            probs = merged.get("problems")
            if isinstance(probs, (list, tuple)) and probs:
                yield _sse({
                    "type": "error",
                    "message": f"Week sort failed validation: {'; '.join(str(p) for p in probs)}",
                })
                return

            result = SortResult(
                model=model.name,
                draft=merged["draft"],  # type: ignore[arg-type]
                assessment=merged["proposed"],  # type: ignore[arg-type]
                analyst=merged["analyst"],  # type: ignore[arg-type]
                strategist=merged["strategist"],  # type: ignore[arg-type]
                skeptic=merged["skeptic"],  # type: ignore[arg-type]
                verification=merged["verification"],  # type: ignore[arg-type]
                revisions=int(merged.get("revisions", 0)),  # type: ignore[call-overload]
                trace=tuple(merged.get("trace", [])),  # type: ignore[arg-type]
                checks=(
                    "Every task is placed exactly once.",
                    "This week fits in your hours, checked by code, not by the AI.",
                    "Every hour figure comes from your own estimates or the code's totals.",
                    "No invented dates, percentages or links.",
                    "The verifier found nothing blocking.",
                ),
            )
            out = WeekSortOut.from_result(result)
            yield _sse({"type": "result", "data": out.model_dump(mode="json")})
        except Exception as exc:
            problems = getattr(exc, "problems", ())
            detail = f"{exc} Reasons: {'; '.join(str(p) for p in problems)}" if problems else str(exc)
            yield _sse({
                "type": "step",
                "node": "pipeline_error",
                "label": "Pipeline Stopped",
                "status": "failed",
                "output": detail,
                "handoff": "Try switching this role's model in AI Team (top bar) or simplifying task notes.",
            })
            yield _sse({"type": "error", "message": detail})

    resp = StreamingHttpResponse(generate(), content_type="text/event-stream")
    resp["Cache-Control"] = "no-cache"
    return resp
