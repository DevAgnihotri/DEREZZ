"""Response contract for the health endpoint."""

from typing import Literal

from pydantic import BaseModel, ConfigDict


class HealthResponse(BaseModel):
    """Liveness information. Deliberately excludes configuration and secrets."""

    model_config = ConfigDict(frozen=True)

    status: Literal["ok"]
    service: str
    version: str
