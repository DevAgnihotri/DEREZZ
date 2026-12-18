"""Liveness endpoint used by local checks, CI and deployment probes."""

from django.http import HttpRequest

from derez_api import __version__
from derez_api.schemas.health import HealthResponse

SERVICE_NAME = "derez-api"


def health(_: HttpRequest) -> HealthResponse:
    """Report that the process is up without checking external dependencies."""
    return HealthResponse(status="ok", service=SERVICE_NAME, version=__version__)
