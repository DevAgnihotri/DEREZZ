"""Keep strategic-context and review UUIDs out of Django request logs."""

import logging
import re

ACCESS_LOGGER = "django.server"
ACCESS_LOGGERS = ("django.server", "django.request")
_UUID = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")


def redact_ids(text: str) -> str:
    """Replace every UUID with its first eight characters and a marker."""
    return _UUID.sub(lambda match: f"{match.group(0)[:8]}-[redacted]", text)


class RedactIdsFilter(logging.Filter):
    """Rewrite a log record's message and arguments so no full UUID is emitted."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_ids(record.msg)
        if isinstance(record.args, tuple):
            record.args = tuple(
                redact_ids(arg) if isinstance(arg, str) else arg for arg in record.args
            )
        return True


def install_access_log_redaction() -> None:
    """Attach the filter to Django request loggers once."""
    for name in ACCESS_LOGGERS:
        logger = logging.getLogger(name)
        if not any(isinstance(existing, RedactIdsFilter) for existing in logger.filters):
            logger.addFilter(RedactIdsFilter())
        for handler in logger.handlers:
            if not any(isinstance(existing, RedactIdsFilter) for existing in handler.filters):
                handler.addFilter(RedactIdsFilter())
