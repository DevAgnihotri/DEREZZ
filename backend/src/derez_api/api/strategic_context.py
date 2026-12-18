"""Founder intake: create, read, revise and confirm a strategic context."""

from uuid import UUID, uuid4

from django.http import HttpRequest

from derez_api.api.http import parse_json, parse_uuid, services
from derez_api.domain import strategic_context as domain
from derez_api.domain.errors import ContextNotFoundError
from derez_api.schemas.strategic_context import (
    ConfirmationRequest,
    StrategicContextDetailsIn,
    StrategicContextOut,
    StrategicContextUpdate,
)


def _load(request: HttpRequest, context_id: UUID) -> domain.StrategicContext:
    context = services(request).strategic_contexts.get(context_id)
    if context is None:
        raise ContextNotFoundError(context_id)
    return context


def create_draft(request: HttpRequest) -> StrategicContextOut:
    """Turn founder input into a structured draft. Nothing is confirmed yet."""
    app_services = services(request)
    body = parse_json(request, StrategicContextDetailsIn)
    draft = domain.new_draft(body.to_domain(), context_id=uuid4(), now=app_services.clock())
    app_services.strategic_contexts.add(draft)
    return StrategicContextOut.from_domain(draft)


def get_context(request: HttpRequest, context_id: str) -> StrategicContextOut:
    return StrategicContextOut.from_domain(_load(request, parse_uuid(context_id, "context_id")))


def revise_draft(request: HttpRequest, context_id: str) -> StrategicContextOut:
    """Replace the draft details using the version the founder was editing."""
    context_uuid = parse_uuid(context_id, "context_id")
    body = parse_json(request, StrategicContextUpdate)
    app_services = services(request)
    current = _load(request, context_uuid)
    revised = domain.revise_draft(
        current, body.details.to_domain(), expected_version=body.version, now=app_services.clock()
    )
    app_services.strategic_contexts.replace(revised, expected_version=current.version)
    return StrategicContextOut.from_domain(revised)


def confirm_context(request: HttpRequest, context_id: str) -> StrategicContextOut:
    """Record explicit confirmation of the version the founder reviewed."""
    context_uuid = parse_uuid(context_id, "context_id")
    body = parse_json(request, ConfirmationRequest)
    app_services = services(request)
    current = _load(request, context_uuid)
    confirmed = domain.confirm(current, expected_version=body.version, now=app_services.clock())
    app_services.strategic_contexts.replace(confirmed, expected_version=current.version)
    return StrategicContextOut.from_domain(confirmed)
