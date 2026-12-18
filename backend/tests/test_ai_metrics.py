"""Per-call and per-run AI metrics: aggregation, failures and what never gets logged."""

import logging

import httpx2
import openai
import pytest

from derez_api.core.ai_metrics import (
    AI_LOGGER,
    CallRecord,
    current_run,
    metered_run,
    note_revision,
    note_role_retry,
    record_call,
)
from derez_api.core.logging_setup import APP_LOGGER, configure_logging
from derez_api.orchestration.llm import (
    ModelOutputError,
    ModelTimeoutError,
    ModelUnavailableError,
)
from derez_api.orchestration.review.contracts import (
    AnalystFindings,
    RecommendationDraft,
    StrategistFindings,
)
from tests import review_fakes as fx
from tests.review_fakes import FakeModel
from tests.test_capacity_api import confirmed_context
from tests.test_openai_model import adapter, generate, response
from tests.test_review_api import MIGRATION_INITIATIVE, app_client, review
from tests.test_review_graph import run


class Ticks:
    """A clock that advances 2.5 s per reading."""

    def __init__(self) -> None:
        self.now = 0.0

    def __call__(self) -> float:
        self.now += 2.5
        return self.now


def summary_line(caplog: pytest.LogCaptureFixture) -> str:
    lines = [r.getMessage() for r in caplog.records if r.getMessage().startswith("ai run ")]
    assert len(lines) == 1
    return lines[0]


class TestAggregation:
    def test_sums_calls_tokens_retries_and_revisions(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        with (
            caplog.at_level("INFO", logger=AI_LOGGER),
            metered_run("test", "gpt-x", clock=Ticks()) as m,
        ):
            record_call(CallRecord("analyst", 1.0, True, "gpt-x-2026", 100, 20))
            record_call(CallRecord("skeptic", 1.0, True, "gpt-x-2026", 50, 10))
            record_call(CallRecord("verifier", 1.0, False, None, None, None))
            note_role_retry()
            note_revision()
            m.details["verdict"] = "DEFER"

        line = summary_line(caplog)
        for part in [
            "kind=test",
            "outcome=ok",
            "model=gpt-x",
            "provider_models=gpt-x-2026",
            "calls=3",
            "failed_calls=1",
            "role_retries=1",
            "revisions=1",
            "input_tokens=150",
            "output_tokens=30",
            "tokens_complete=True",
            "seconds=2.5",
            "verdict=DEFER",
        ]:
            assert part in line

    def test_a_successful_call_without_usage_marks_tokens_incomplete(self) -> None:
        with metered_run("test", "gpt-x") as m:
            record_call(CallRecord("analyst", 1.0, True, "gpt-x", 100, 20))
            record_call(CallRecord("skeptic", 1.0, True, "gpt-x", None, None))
        summary = m.summary(outcome="ok", seconds=1.0)
        assert summary["input_tokens"] == 100
        assert summary["tokens_complete"] is False

    def test_no_dollar_amounts_are_reported(self) -> None:
        with metered_run("test", "gpt-x") as m:
            record_call(CallRecord("analyst", 1.0, True, "gpt-x", 100, 20))
        assert not any("cost" in key or "usd" in key for key in m.summary(outcome="ok", seconds=1))

    def test_calls_outside_a_run_are_ignored(self) -> None:
        record_call(CallRecord("analyst", 1.0, True))
        note_role_retry()
        assert current_run() is None


class TestFailures:
    def test_a_failed_run_logs_its_error_class_and_reraises(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        with (
            caplog.at_level("INFO", logger=AI_LOGGER),
            pytest.raises(ModelUnavailableError),
            metered_run("test", "gpt-x"),
        ):
            record_call(CallRecord("analyst", 1.0, False))
            raise ModelUnavailableError("Secret detail that must not be logged.")

        line = summary_line(caplog)
        assert "outcome=error:ModelUnavailableError" in line
        assert "failed_calls=1" in line
        assert "Secret detail" not in line
        assert current_run() is None

    def test_adapter_records_provider_model_and_usage(self) -> None:
        model, _ = adapter(response(fx.verifier()))
        with metered_run("test", "gpt-test") as m:
            generate(model)
        assert m.calls == [m.calls[0]]
        call = m.calls[0]
        assert (call.role, call.ok, call.provider_model) == (
            "verifier",
            True,
            "gpt-test-2026-01-01",
        )
        assert (call.input_tokens, call.output_tokens) == (100, 50)

    def test_adapter_records_a_failed_call(self) -> None:
        timeout = openai.APITimeoutError(request=httpx2.Request("POST", "https://api.invalid"))
        model, _ = adapter(timeout)
        with metered_run("test", "gpt-test") as m, pytest.raises(ModelTimeoutError):
            generate(model)
        assert [(c.role, c.ok) for c in m.calls] == [("verifier", False)]

    def test_an_incomplete_answer_counts_its_tokens_as_a_failed_call(self) -> None:
        model, _ = adapter(response(fx.verifier(), status="incomplete", reason="max_output_tokens"))
        with metered_run("test", "gpt-test") as m, pytest.raises(ModelOutputError):
            generate(model)
        assert m.failed_calls == 1
        assert m.summary(outcome="x", seconds=0)["output_tokens"] == 50


class TestWorkflowCounts:
    def test_a_revision_is_counted(self) -> None:
        model = FakeModel(
            {RecommendationDraft: [fx.recommendation(verdict="DO"), fx.recommendation()]}
        )
        with metered_run("initiative_review", model.name) as m:
            run(model)
        assert (m.revisions, m.role_retries) == (1, 0)
        assert len(m.calls) == 7  # five calls, then synthesis and verification again

    def test_a_role_retry_is_counted(self) -> None:
        bad = fx.strategist(goal_impact="It would save 9 hours a week.")
        model = FakeModel({StrategistFindings: [bad, fx.strategist()]})
        with metered_run("initiative_review", model.name) as m:
            run(model)
        assert (m.revisions, m.role_retries, len(m.calls)) == (0, 1, 6)


class TestEndpoint:
    def test_a_review_logs_one_summary_without_founder_text(
        self, caplog: pytest.LogCaptureFixture
    ) -> None:
        with app_client(FakeModel()) as client, caplog.at_level("INFO", logger=AI_LOGGER):
            res = review(client, confirmed_context(client))
        assert res.status_code == 200
        line = summary_line(caplog)
        for part in [
            "kind=initiative_review",
            "outcome=ok",
            "calls=5",
            f"provider_models={fx.FAKE_PROVIDER_MODEL}",
            f"input_tokens={5 * fx.FAKE_INPUT_TOKENS}",
            "verdict=DEFER",
        ]:
            assert part in line
        for founder_text in MIGRATION_INITIATIVE.values():
            if isinstance(founder_text, str) and founder_text:
                assert founder_text not in caplog.text

    def test_a_failed_review_still_logs_a_summary(self, caplog: pytest.LogCaptureFixture) -> None:
        model = FakeModel({AnalystFindings: [ModelUnavailableError("down")]})
        with app_client(model) as client, caplog.at_level("INFO", logger=AI_LOGGER):
            res = review(client, confirmed_context(client))
        assert res.status_code == 502
        line = summary_line(caplog)
        assert "outcome=error:ModelUnavailableError" in line
        assert "calls=1" in line
        assert "failed_calls=1" in line


def test_configure_logging_adds_one_handler_and_sets_the_level() -> None:
    logger = logging.getLogger(APP_LOGGER)
    configure_logging("WARNING")
    configure_logging("INFO")
    named = [h for h in logger.handlers if h.get_name() == "derez_api.stream"]
    assert len(named) == 1
    assert logger.level == logging.INFO
