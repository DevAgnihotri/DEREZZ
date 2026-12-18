"""Endpoint declarations shared by Django routing and OpenAPI generation."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any

from django.http import HttpRequest, HttpResponse, HttpResponseNotAllowed
from django.urls import URLPattern, path
from django.views.decorators.csrf import csrf_exempt
from pydantic import BaseModel

from derez_api.schemas.errors import ErrorResponse

View = Callable[..., BaseModel]


@dataclass(frozen=True, slots=True)
class Endpoint:
    route: str
    method: str
    view: View
    response_model: type[BaseModel]
    request_model: type[BaseModel] | None = None
    status_code: int = 200
    tags: tuple[str, ...] = ()
    summary: str = ""
    error_responses: Mapping[int, str] | None = None

    @property
    def name(self) -> str:
        route_name = self.route.replace("/", "-").replace("<str:", "").replace(">", "")
        return f"{self.method.lower()}-{route_name}"

    def pattern(self) -> URLPattern:
        endpoint = self

        @csrf_exempt
        def dispatch(request: HttpRequest, **kwargs: str) -> HttpResponse:
            if request.method != endpoint.method:
                return HttpResponseNotAllowed([endpoint.method])
            result = endpoint.view(request, **kwargs)
            from derez_api.api.http import json_response

            return json_response(result, status=endpoint.status_code)

        return path(self.route, dispatch, name=self.name)


def url_patterns(endpoints: list[Endpoint]) -> list[URLPattern]:
    grouped: dict[str, list[Endpoint]] = {}
    for endpoint in endpoints:
        grouped.setdefault(endpoint.route, []).append(endpoint)

    patterns: list[URLPattern] = []
    for route, choices in grouped.items():

        @csrf_exempt
        def dispatch(
            request: HttpRequest,
            _choices: list[Endpoint] = choices,
            **kwargs: str,
        ) -> HttpResponse:
            for endpoint in _choices:
                if request.method == endpoint.method:
                    result = endpoint.view(request, **kwargs)
                    from derez_api.api.http import json_response

                    return json_response(result, status=endpoint.status_code)
            return HttpResponseNotAllowed([endpoint.method for endpoint in _choices])

        patterns.append(path(route, dispatch, name=choices[0].name))
    return patterns


def _openapi_path(route: str) -> str:
    parts = route.replace("<str:", "{").replace(">", "}")
    return f"/{parts}"


def openapi_document(endpoints: list[Endpoint], *, title: str, version: str) -> dict[str, Any]:
    schemas: dict[str, Any] = {}

    def add_model(model: type[BaseModel]) -> dict[str, str]:
        schema = model.model_json_schema(ref_template="#/components/schemas/{model}")
        definitions = schema.pop("$defs", {})
        schemas.update(definitions)
        schemas[model.__name__] = schema
        return {"$ref": f"#/components/schemas/{model.__name__}"}

    paths: dict[str, dict[str, Any]] = {}
    for endpoint in endpoints:
        operation: dict[str, Any] = {
            "operationId": endpoint.name,
            "summary": endpoint.summary or endpoint.view.__doc__ or endpoint.name,
            "tags": list(endpoint.tags),
            "responses": {
                str(endpoint.status_code): {
                    "description": "Successful response",
                    "content": {"application/json": {"schema": add_model(endpoint.response_model)}},
                }
            },
        }
        parameters = []
        for part in endpoint.route.split("/"):
            if part.startswith("<str:"):
                name = part[5:-1]
                parameters.append(
                    {
                        "name": name,
                        "in": "path",
                        "required": True,
                        "schema": {"type": "string", "format": "uuid"},
                    }
                )
        if parameters:
            operation["parameters"] = parameters
        if endpoint.request_model is not None:
            operation["requestBody"] = {
                "required": True,
                "content": {"application/json": {"schema": add_model(endpoint.request_model)}},
            }
        for status, description in (endpoint.error_responses or {}).items():
            operation["responses"][str(status)] = {
                "description": description,
                "content": {"application/json": {"schema": add_model(ErrorResponse)}},
            }
        paths.setdefault(_openapi_path(endpoint.route), {})[endpoint.method.lower()] = operation
    return {
        "openapi": "3.1.0",
        "info": {"title": title, "version": version},
        "paths": paths,
        "components": {"schemas": schemas},
    }
