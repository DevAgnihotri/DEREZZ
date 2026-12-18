"""Development-only OpenAPI document and Swagger UI views."""

import json

from django.http import Http404, HttpRequest, HttpResponse

from derez_api import __version__
from derez_api.api.endpoints import ENDPOINTS
from derez_api.api.http import DOCS_ENVIRON_KEY
from derez_api.api.routing import openapi_document


def _enabled(request: HttpRequest) -> None:
    if request.META.get(DOCS_ENVIRON_KEY) is not True:
        raise Http404


def openapi(request: HttpRequest) -> HttpResponse:
    _enabled(request)
    document = openapi_document(ENDPOINTS, title="DEREZZ API", version=__version__)
    return HttpResponse(json.dumps(document), content_type="application/json")


def swagger(request: HttpRequest) -> HttpResponse:
    _enabled(request)
    html = """<!doctype html><html><head><title>DEREZZ API</title>
<link rel=\"stylesheet\" href=\"https://unpkg.com/swagger-ui-dist@5/swagger-ui.css\"></head>
<body><div id=\"swagger-ui\"></div><script src=\"https://unpkg.com/swagger-ui-dist@5/swagger-ui-bundle.js\"></script>
<script>SwaggerUIBundle({url:'/openapi.json',dom_id:'#swagger-ui'});</script></body></html>"""
    return HttpResponse(html, content_type="text/html; charset=utf-8")
