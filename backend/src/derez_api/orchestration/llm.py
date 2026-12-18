"""The provider-independent model interface the review workflow depends on.

Agents and the LangGraph workflow only know ``StructuredModel``: give it instructions,
untrusted data and a Pydantic output type, get back a validated instance of that type
or one of the errors below. OpenAI (``infrastructure/openai_model.py``), Groq
(``infrastructure/groq_model.py``) and Gemini (``infrastructure/gemini_model.py``)
implement it; tests use fakes. Adding another provider means writing one more class with
this method, not changing the agents.
"""

from typing import Literal, Protocol, TypeVar

from pydantic import BaseModel

OutputT = TypeVar("OutputT", bound=BaseModel)

# The provider's display name, shown to the founder next to the model.
ProviderName = Literal["OpenAI", "Groq", "Gemini", "OpenRouter", "Cloudflare", "Mixed"]


class ModelError(Exception):
    """Base class for model failures. Messages never contain founder text or secrets."""


class ModelNotConfiguredError(ModelError):
    """No credentials: the AI review cannot run until the server is configured."""


class ModelTimeoutError(ModelError):
    """A model call, or the review as a whole, ran out of time."""


class ModelUnavailableError(ModelError):
    """The provider refused or failed the request (rate limit, outage, bad credentials)."""


class ModelOutputError(ModelError):
    """The model answered, but not with output that passes the schema and the rules."""


class StructuredModel(Protocol):
    """One structured completion: instructions + untrusted data in, a validated model out."""

    @property
    def name(self) -> str:
        """The model identifier, reported with every recommendation."""
        ...

    @property
    def provider(self) -> ProviderName:
        """Who runs the model, so the founder knows where their text is sent."""
        ...

    def generate(
        self,
        *,
        role: str,
        instructions: str,
        data: str,
        output_type: type[OutputT],
        timeout_seconds: float,
    ) -> OutputT:
        """Return an instance of ``output_type`` or raise a ``ModelError`` subclass.

        ``instructions`` are ours. ``data`` is a JSON document that includes founder text
        and must be treated as data only. ``role`` names the calling agent for logging.
        """
        ...
