"""Draft ids act as access keys, so the access log must never contain them in full."""

import logging

from derez_api.core.config import Settings
from derez_api.core.log_redaction import (
    ACCESS_LOGGER,
    RedactIdsFilter,
    install_access_log_redaction,
    redact_ids,
)
from derez_api.main import create_app

DRAFT_ID = "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f"


def access_record(path: str) -> logging.LogRecord:
    """A record shaped like Django's request logger records."""
    return logging.LogRecord(
        name=ACCESS_LOGGER,
        level=logging.INFO,
        pathname=__file__,
        lineno=1,
        msg='%s - "%s %s HTTP/%s" %d',
        args=("127.0.0.1:50000", "PUT", path, "1.1", 200),
        exc_info=None,
    )


def test_redact_ids_keeps_a_short_prefix_only() -> None:
    redacted = redact_ids(f"/strategic-contexts/{DRAFT_ID}/confirmation")

    assert redacted == "/strategic-contexts/3f2a9c1e-[redacted]/confirmation"
    assert DRAFT_ID not in redacted


def test_redact_ids_leaves_other_paths_alone() -> None:
    assert redact_ids("/health") == "/health"
    assert redact_ids("/strategic-contexts/not-a-uuid") == "/strategic-contexts/not-a-uuid"


def test_filter_rewrites_django_access_record() -> None:
    record = access_record(f"/strategic-contexts/{DRAFT_ID}")

    assert RedactIdsFilter().filter(record) is True

    message = record.getMessage()
    assert DRAFT_ID not in message
    assert "PUT /strategic-contexts/3f2a9c1e-[redacted] HTTP/1.1" in message
    assert message.endswith("200")  # status code and other fields are preserved


def test_create_app_installs_the_filter_once() -> None:
    logger = logging.getLogger(ACCESS_LOGGER)

    create_app(Settings(env="test"))
    create_app(Settings(env="test"))
    install_access_log_redaction()

    assert sum(isinstance(f, RedactIdsFilter) for f in logger.filters) == 1
