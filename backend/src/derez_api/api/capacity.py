"""Capacity assessment for a proposed commitment in a confirmed week."""

from django.http import HttpRequest

from derez_api.api.http import parse_json, parse_uuid, services
from derez_api.domain import capacity as domain
from derez_api.domain.capacity import CommitmentStatus
from derez_api.domain.errors import ContextNotFoundError
from derez_api.schemas.capacity import CapacityAssessmentOut, CapacityAssessmentRequest


def assess_capacity(request: HttpRequest, context_id: str) -> CapacityAssessmentOut:
    """Calculate capacity facts for one proposal without storing or changing anything."""
    context_uuid = parse_uuid(context_id, "context_id")
    body = parse_json(request, CapacityAssessmentRequest)
    context = services(request).strategic_contexts.get(context_uuid)
    if context is None:
        raise ContextNotFoundError(context_uuid)
    assessment = domain.assess_capacity(
        context,
        expected_context_version=body.context_version,
        week=body.week,
        existing=[c.to_domain(CommitmentStatus.COMMITTED) for c in body.existing],
        proposal=body.proposal.to_domain(CommitmentStatus.PROPOSED),
    )
    return CapacityAssessmentOut.from_domain(assessment)
