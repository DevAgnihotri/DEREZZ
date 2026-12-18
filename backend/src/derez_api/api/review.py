"""AI initiative review, reconsideration, and the founder's final decision."""

import json
from collections.abc import Callable, Iterator
from dataclasses import replace
from datetime import datetime
from uuid import UUID, uuid4

from django.http import HttpRequest, StreamingHttpResponse

from derez_api.api.dependencies import Services
from derez_api.api.http import parse_json, parse_uuid, selected_ai_model, services
from derez_api.core.ai_metrics import answered_by, metered_run
from derez_api.domain.capacity import CommitmentStatus
from derez_api.domain.decision import FounderDecision, check_decision, follows_ai
from derez_api.domain.errors import (
    ContextNotConfirmedError,
    ContextNotFoundError,
    VersionConflictError,
)
from derez_api.domain.strategic_context import ContextStatus, StrategicContext
from derez_api.orchestration.review.graph import (
    ReviewRequest,
    ReviewResult,
    _checks,
    build_review_graph,
    run_review,
)
from derez_api.orchestration.review.reconsider import Challenge, run_reconsideration
from derez_api.orchestration.review.session import ReviewSession
from derez_api.schemas.review import InitiativeReviewOut, InitiativeReviewRequest
from derez_api.schemas.review_session import (
    ChallengeRequest,
    DecisionRequest,
    ReviewSessionOut,
)


def review_initiative(request: HttpRequest, context_id: str) -> InitiativeReviewOut:
    """Review one proposed initiative and keep the proposal for challenge and decision."""
    app_services = services(request)
    context_uuid = parse_uuid(context_id, "context_id")
    body = parse_json(request, InitiativeReviewRequest)
    context = _confirmed_context(app_services, context_uuid, body.context_version)
    model = selected_ai_model(request, app_services)
    review_request = ReviewRequest(
        context=context,
        expected_version=body.context_version,
        week=body.week,
        existing=tuple(c.to_domain(CommitmentStatus.COMMITTED) for c in body.existing),
        initiative=body.initiative.to_domain(),
    )
    with metered_run("initiative_review", model.name) as run:
        result = run_review(
            review_request,
            model,
            call_timeout_seconds=app_services.review_limits.call_timeout_seconds,
            deadline_seconds=app_services.review_limits.deadline_seconds,
        )
        run.details["verdict"] = result.recommendation.verdict
    result = replace(result, model=answered_by(run, result.model))
    review_id = uuid4()
    app_services.reviews.add(ReviewSession(id=review_id, request=review_request, review=result))
    return InitiativeReviewOut.from_result(result, review_id=review_id)


_REVIEW_NODE_META: dict[str, tuple[str, str, str | None]] = {
    "prepare_context": ("Capacity Engine", "Checked your week hours and existing commitments.", "TRON · Analyst"),
    "analyst": ("TRON · Analyst", "Read your idea and checked effort & dependencies.", "CLU · Strategist"),
    "strategist": ("CLU · Strategist", "Evaluated how strongly this moves your main goal.", "RINZLER · Skeptic"),
    "skeptic": ("RINZLER · Skeptic", "Built the strongest case against committing right now.", "Team Answer · Synthesizer"),
    "synthesize": ("Team Answer · Synthesizer", "Combined all 4 views into DO, DEFER, or DROP.", "QUORRA · Verifier"),
    "verifier": ("QUORRA · Verifier", "Checked claims against your numbers and rules.", "Code Validator"),
    "validate": ("Code Validator", "Verified rules, numbers, and verdict consistency.", None),
    "revise": ("Revision", "Sent validation problems back for one retry.", "Team Answer · Synthesizer"),
}


def review_initiative_stream(request: HttpRequest, context_id: str) -> StreamingHttpResponse:
    """Stream each LangGraph agent step for the AI second opinion review."""

    def _sse(payload: dict[str, object]) -> bytes:
        return f"data: {json.dumps(payload)}\n\n".encode("utf-8")

    def generate() -> Iterator[bytes]:
        try:
            app_services = services(request)
            context_uuid = parse_uuid(context_id, "context_id")
            body = parse_json(request, InitiativeReviewRequest)
            context = _confirmed_context(app_services, context_uuid, body.context_version)
            model = selected_ai_model(request, app_services)
            review_request = ReviewRequest(
                context=context,
                expected_version=body.context_version,
                week=body.week,
                existing=tuple(c.to_domain(CommitmentStatus.COMMITTED) for c in body.existing),
                initiative=body.initiative.to_domain(),
            )

            graph = build_review_graph(
                model,
                call_timeout_seconds=app_services.review_limits.call_timeout_seconds,
                deadline_seconds=app_services.review_limits.deadline_seconds,
            )

            yield _sse({
                "type": "step",
                "node": "prepare_context",
                "label": "Capacity Engine",
                "status": "running",
                "output": f"Checking '{body.initiative.title}' against your week...",
                "handoff": None,
            })

            merged: dict[str, object] = {"request": review_request, "trace": []}
            for update in graph.stream({"request": review_request, "trace": []}, stream_mode="updates"):
                for node_name, node_out in update.items():
                    if isinstance(node_out, dict):
                        if "trace" in node_out and isinstance(node_out["trace"], list):
                            prev_trace = list(merged.get("trace", []))  # type: ignore[arg-type]
                            merged["trace"] = [*prev_trace, *node_out["trace"]]
                            rest = {k: v for k, v in node_out.items() if k != "trace"}
                            merged.update(rest)
                        else:
                            merged.update(node_out)

                    label, default_out, next_agent = _REVIEW_NODE_META.get(
                        node_name, (node_name, "Completed step.", None)
                    )
                    output_text = default_out
                    status = "done"

                    if node_name == "analyst" and "analyst" in merged:
                        output_text = getattr(merged["analyst"], "summary", default_out)
                    elif node_name == "strategist" and "strategist" in merged:
                        output_text = getattr(merged["strategist"], "summary", default_out)
                    elif node_name == "skeptic" and "skeptic" in merged:
                        sk = merged["skeptic"]
                        concerns = getattr(sk, "concerns", ())
                        extra = f" Top pushback: {concerns[0]}" if concerns else ""
                        output_text = f"{getattr(sk, 'summary', default_out)}{extra}"
                    elif node_name == "synthesize" and "draft" in merged:
                        dr = merged["draft"]
                        output_text = f"Proposed {getattr(dr, 'verdict', 'verdict')}: {getattr(dr, 'headline', default_out)}"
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
                            next_agent = "Team Answer · Synthesizer" if merged.get("revisions", 0) == 0 else None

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
                            "Team Answer · Synthesizer": "synthesize",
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
                    "message": f"Review failed validation: {'; '.join(str(p) for p in probs)}",
                })
                return

            result = ReviewResult(
                model=model.name,
                assessment=merged["assessment"],  # type: ignore[arg-type]
                analyst=merged["analyst"],  # type: ignore[arg-type]
                strategist=merged["strategist"],  # type: ignore[arg-type]
                skeptic=merged["skeptic"],  # type: ignore[arg-type]
                recommendation=merged["draft"],  # type: ignore[arg-type]
                verification=merged["verification"],  # type: ignore[arg-type]
                revisions=int(merged.get("revisions", 0)),  # type: ignore[call-overload]
                trace=tuple(merged.get("trace", [])),  # type: ignore[arg-type]
                checks=_checks(merged["assessment"], merged["draft"]),  # type: ignore[arg-type]
            )
            review_id = uuid4()
            app_services.reviews.add(ReviewSession(id=review_id, request=review_request, review=result))
            out = InitiativeReviewOut.from_result(result, review_id=review_id)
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
                "handoff": "An agent failed or did not respond in time. Check the failed step above.",
            })
            yield _sse({"type": "error", "message": detail})

    resp = StreamingHttpResponse(generate(), content_type="text/event-stream")
    resp["Cache-Control"] = "no-cache"
    return resp


def _confirmed_context(app_services: Services, context_id: UUID, version: int) -> StrategicContext:
    context = app_services.strategic_contexts.get(context_id)
    if context is None:
        raise ContextNotFoundError(context_id)
    if context.status is not ContextStatus.CONFIRMED:
        raise ContextNotConfirmedError(context.id)
    if context.version != version:
        raise VersionConflictError(expected=version, current=context.version)
    return context


def _same_version(session: ReviewSession, version: int) -> None:
    if session.request.expected_version != version:
        raise VersionConflictError(expected=version, current=session.request.expected_version)


def get_review_session(request: HttpRequest, context_id: str, review_id: str) -> ReviewSessionOut:
    """Restore a review with challenges and decision without a model call."""
    app_services = services(request)
    return ReviewSessionOut.from_session(
        app_services.reviews.get(
            parse_uuid(context_id, "context_id"), parse_uuid(review_id, "review_id")
        )
    )


def reconsider_review(request: HttpRequest, context_id: str, review_id: str) -> ReviewSessionOut:
    """Weigh founder counterevidence and return a revised or unchanged proposal."""
    app_services = services(request)
    context_uuid = parse_uuid(context_id, "context_id")
    review_uuid = parse_uuid(review_id, "review_id")
    body = parse_json(request, ChallengeRequest)
    _confirmed_context(app_services, context_uuid, body.context_version)
    _same_version(app_services.reviews.get(context_uuid, review_uuid), body.context_version)
    model = selected_ai_model(request, app_services)
    session = app_services.reviews.begin_challenge(context_uuid, review_uuid)
    challenge = Challenge(
        request=session.request,
        assessment=session.review.assessment,
        previous=session.current,
        counterevidence=body.counterevidence,
        earlier=session.earlier,
    )
    try:
        with metered_run("reconsideration", model.name) as run:
            result = run_reconsideration(
                challenge,
                model,
                call_timeout_seconds=app_services.review_limits.call_timeout_seconds,
                deadline_seconds=app_services.review_limits.deadline_seconds,
            )
            run.details["verdict"] = result.recommendation.verdict
            run.details["verdict_changed"] = str(result.verdict_changed).lower()
        result = replace(result, model=answered_by(run, result.model))
    except BaseException:
        app_services.reviews.finish_challenge(context_uuid, review_uuid, None)
        raise
    return ReviewSessionOut.from_session(
        app_services.reviews.finish_challenge(context_uuid, review_uuid, result)
    )


def record_decision(request: HttpRequest, context_id: str, review_id: str) -> ReviewSessionOut:
    """Record the founder's decision without a model call or other changes."""
    app_services = services(request)
    context_uuid = parse_uuid(context_id, "context_id")
    review_uuid = parse_uuid(review_id, "review_id")
    body = parse_json(request, DecisionRequest)
    _confirmed_context(app_services, context_uuid, body.context_version)
    _same_version(app_services.reviews.get(context_uuid, review_uuid), body.context_version)
    now: Callable[[], datetime] = app_services.clock

    def decide(session: ReviewSession) -> FounderDecision:
        ai = session.current
        plan = check_decision(
            session.review.assessment,
            verdict=body.verdict,
            paused_ids=body.paused_commitment_ids,
            reason=body.reason,
            acknowledge_over_capacity=body.acknowledge_over_capacity,
            ai_verdict=ai.verdict,
            ai_paused_ids=ai.paused_commitment_ids,
        )
        return FounderDecision(
            verdict=body.verdict,
            follows_ai=follows_ai(
                body.verdict,
                body.paused_commitment_ids,
                ai_verdict=ai.verdict,
                ai_paused_ids=ai.paused_commitment_ids,
            ),
            ai_verdict=ai.verdict,
            reason=body.reason,
            plan=plan,
            acknowledged_over_capacity=body.acknowledge_over_capacity and not plan.feasible,
            recorded_at=now(),
        )

    return ReviewSessionOut.from_session(
        app_services.reviews.record_decision(context_uuid, review_uuid, decide)
    )
