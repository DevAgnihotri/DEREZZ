"""Fail-closed role routing across server-built structured models."""

from __future__ import annotations

from collections.abc import Mapping
from types import MappingProxyType
from typing import Literal

from derez_api.orchestration.llm import (
    ModelUnavailableError,
    OutputT,
    ProviderName,
    StructuredModel,
)

RoleName = Literal[
    "analyst",
    "strategist",
    "skeptic",
    "synthesize",
    "verifier",
    "sorter",
    "estimator",
    "challenge_assessor",
    "reconsider",
]

ROLE_NAMES: tuple[RoleName, ...] = (
    "analyst",
    "strategist",
    "skeptic",
    "synthesize",
    "verifier",
    "sorter",
    "estimator",
    "challenge_assessor",
    "reconsider",
)
ROLE_NAME_SET = frozenset(ROLE_NAMES)


class RoutedStructuredModel:
    """Delegate each allowlisted workflow role to its configured model."""

    def __init__(
        self,
        default_model: StructuredModel,
        routes: Mapping[str, StructuredModel],
    ) -> None:
        unknown = set(routes) - ROLE_NAME_SET
        if unknown:
            raise ValueError(f"Unknown AI roles: {', '.join(sorted(unknown))}")
        self._default_model = default_model
        self._routes = MappingProxyType(dict(routes))

    @property
    def name(self) -> str:
        selected = list(self._routes.values())
        if set(self._routes) != ROLE_NAME_SET:
            selected.insert(0, self._default_model)
        models = dict.fromkeys(f"{model.provider}: {model.name}" for model in selected)
        return ", ".join(models)

    @property
    def provider(self) -> ProviderName:
        return "Mixed"

    def generate(
        self,
        *,
        role: str,
        instructions: str,
        data: str,
        output_type: type[OutputT],
        timeout_seconds: float,
    ) -> OutputT:
        if role not in ROLE_NAME_SET:
            raise ModelUnavailableError(f'Unknown AI workflow role "{role}".')
        model = self._routes.get(role, self._default_model)
        return model.generate(
            role=role,
            instructions=instructions,
            data=data,
            output_type=output_type,
            timeout_seconds=timeout_seconds,
        )
