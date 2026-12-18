"""Fast JSON test client for independently wired Django WSGI applications."""

from __future__ import annotations

import json as json_module
from types import TracebackType
from typing import Any, Self, cast

from django.test import Client

from derez_api.api.http import DOCS_ENVIRON_KEY, SERVICES_ENVIRON_KEY
from derez_api.main import Application

_UNSET = object()


class ApiClient:
    """Small compatibility layer over ``django.test.Client``."""

    __test__ = False

    def __init__(self, app: Application) -> None:
        self.app = app
        self._client = Client()

    def __enter__(self) -> Self:
        return self

    def __exit__(
        self,
        exc_type: type[BaseException] | None,
        exc_value: BaseException | None,
        traceback: TracebackType | None,
    ) -> None:
        return None

    def _environ(self) -> dict[str, object]:
        return {
            SERVICES_ENVIRON_KEY: self.app.services,
            DOCS_ENVIRON_KEY: self.app.docs_enabled,
        }

    def get(self, path: str, *, headers: dict[str, str] | None = None) -> Any:
        response = self._client.get(
            path,
            headers=headers,
            **self._environ(),  # type: ignore[arg-type]
        )
        return cast(Any, response)

    def post(
        self,
        path: str,
        *,
        json: Any = _UNSET,
        content: bytes | str | None = None,
        headers: dict[str, str] | None = None,
    ) -> Any:
        return self._write("post", path, json=json, content=content, headers=headers)

    def put(
        self,
        path: str,
        *,
        json: Any = _UNSET,
        content: bytes | str | None = None,
        headers: dict[str, str] | None = None,
    ) -> Any:
        return self._write("put", path, json=json, content=content, headers=headers)

    def _write(
        self,
        method: str,
        path: str,
        *,
        json: Any,
        content: bytes | str | None,
        headers: dict[str, str] | None,
    ) -> Any:
        if json is not _UNSET:
            data: bytes | str = json_module.dumps(json)
            content_type = "application/json"
        else:
            data = content or b""
            content_type = (headers or {}).get("content-type", "application/octet-stream")
        request = getattr(self._client, method)
        response = request(
            path,
            data=data,
            content_type=content_type,
            headers=headers,
            **self._environ(),
        )
        return cast(Any, response)
