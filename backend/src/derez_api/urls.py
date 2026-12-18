"""Django URL configuration generated from endpoint declarations."""

from django.http import JsonResponse
from django.urls import path

from derez_api.api.docs import openapi, swagger
from derez_api.api.endpoints import ENDPOINTS
from derez_api.api.routing import url_patterns
from derez_api.api.review import review_initiative_stream
from derez_api.api.studio import prd_generator_stream, scope_cutter_stream
from derez_api.api.week_plan import sort_week_plan_stream

urlpatterns = [
    *url_patterns(ENDPOINTS),
    path("v1/models", lambda _req: JsonResponse({"object": "list", "data": []}), name="openai-models-noop"),
    path("ai/scope-cutter/stream", scope_cutter_stream, name="scope-cutter-stream"),
    path("ai/prd-generator/stream", prd_generator_stream, name="prd-generator-stream"),
    path("strategic-contexts/<str:context_id>/week-plan/sort/stream", sort_week_plan_stream, name="week-sort-stream"),
    path("strategic-contexts/<str:context_id>/reviews/stream", review_initiative_stream, name="review-initiative-stream"),
    path("docs", swagger, name="swagger-ui"),
    path("openapi.json", openapi, name="openapi"),
]
