"""Streaming endpoints for Scope Cutter and Instant PRD Generator."""

from __future__ import annotations

import json
import os
from collections.abc import Iterator
from typing import Any

from django.http import HttpRequest, StreamingHttpResponse
from pydantic import BaseModel, Field

from derez_api.api.http import services


class StudioStreamRequest(BaseModel):
    prompt: str = Field(min_length=3, max_length=8000)
    provider_id: str | None = None
    company_context: str | None = None


def _sse(payload: dict[str, Any]) -> bytes:
    return f"data: {json.dumps(payload)}\n\n".encode("utf-8")


def _call_provider_text(provider_id: str | None, model_name: str, system_prompt: str, user_prompt: str) -> str:
    """Call the selected provider using server-side credentials."""
    pid = (provider_id or "").lower()

    if pid == "gemini" or "gemini" in model_name.lower():
        from google import genai
        from google.genai import types

        api_key = os.environ.get("GEMINI_API_KEY", "")
        if not api_key:
            raise RuntimeError("GEMINI_API_KEY is not configured on the server.")
        client = genai.Client(api_key=api_key)
        resp = client.models.generate_content(
            model=model_name,
            contents=f"{system_prompt}\n\n{user_prompt}",
            config=types.GenerateContentConfig(response_mime_type="application/json"),
        )
        return resp.text or ""

    from openai import OpenAI

    if pid == "groq":
        api_key = os.environ.get("GROQ_API_KEY", "")
        base_url = "https://api.groq.com/openai/v1"
    elif pid == "openrouter":
        api_key = os.environ.get("OPENROUTER_API_KEY", "")
        base_url = "https://openrouter.ai/api/v1"
    elif pid == "cloudflare":
        api_key = os.environ.get("CLOUDFLARE_API_TOKEN", "")
        account_id = os.environ.get("CLOUDFLARE_ACCOUNT_ID", "")
        base_url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1"
    else:
        api_key = os.environ.get("OPENAI_API_KEY", "")
        base_url = None

    if not api_key:
        raise RuntimeError(f"API key for provider '{pid or 'openai'}' is not configured on the server.")

    client = OpenAI(api_key=api_key, base_url=base_url) if base_url else OpenAI(api_key=api_key)
    kwargs: dict[str, Any] = {
        "model": model_name,
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "temperature": 0.35,
    }
    if pid != "cloudflare":
        kwargs["response_format"] = {"type": "json_object"}
    try:
        resp = client.chat.completions.create(**kwargs)
    except Exception as exc:
        msg = str(exc)
        if "410" in msg and pid == "cloudflare":
            raise RuntimeError(
                f"Cloudflare model '{model_name}' returned 410 (retired/unavailable). "
                "Try @cf/meta/llama-3.3-70b-instruct-fp8-fast or switch provider."
            ) from exc
        if "response_format" in kwargs:
            kwargs.pop("response_format", None)
            resp = client.chat.completions.create(**kwargs)
        else:
            raise
    return resp.choices[0].message.content or ""


def _resolve_model(request: HttpRequest, provider_id: str | None) -> tuple[str, str]:
    app_services = services(request)
    if provider_id and provider_id in app_services.model_options:
        opt = app_services.model_options[provider_id]
        return opt.provider.lower(), opt.model
    if provider_id and provider_id in app_services.reasoning_models:
        m = app_services.reasoning_models[provider_id]
        return m.provider.lower(), m.name
    if app_services.default_model_option and app_services.default_model_option in app_services.model_options:
        opt = app_services.model_options[app_services.default_model_option]
        return opt.provider.lower(), opt.model
    if app_services.reasoning_model is not None:
        m = app_services.reasoning_model
        return m.provider.lower(), m.name
    raise RuntimeError("No AI model is configured on the server. Add an API key in .env.")


def _extract_json(raw: str) -> dict[str, Any]:
    import re

    # Strip <think>...</think> reasoning blocks emitted by DeepSeek / GLM models
    text = re.sub(r"<think>[\s\S]*?</think>", "", raw, flags=re.IGNORECASE).strip()
    if text.startswith("```"):
        lines = text.splitlines()
        if lines[0].startswith("```"):
            lines = lines[1:]
        if lines and lines[-1].strip() == "```":
            lines = lines[:-1]
        text = "\n".join(lines).strip()

    # Try decoding from every '{' position (handles stray braces in prose)
    decoder = json.JSONDecoder(strict=False)
    for idx, ch in enumerate(text):
        if ch != "{":
            continue
        candidate = re.sub(r",\s*([}\]])", r"\1", text[idx:])
        try:
            obj, _ = decoder.raw_decode(candidate)
            if isinstance(obj, dict):
                return obj
        except json.JSONDecodeError:
            continue

    raise RuntimeError(
        "The selected model returned malformed JSON. Try clicking again or switch to another model."
    )


def scope_cutter_stream(request: HttpRequest) -> StreamingHttpResponse:
    body = StudioStreamRequest.model_validate_json(request.body or b"{}")

    def generate() -> Iterator[bytes]:
        steps = [
            "Reading your product idea",
            "Sorting into Essential, Later, and Not Required",
            "Mapping dependencies & launch timeline",
            "Writing your clean MVP scope document",
        ]
        try:
            yield _sse({
                "type": "progress",
                "status": "Reading your product idea...",
                "done": [],
                "remaining": steps,
            })

            pid, model_name = _resolve_model(request, body.provider_id)

            yield _sse({
                "type": "progress",
                "status": f"Using {pid} ({model_name}) to cut scope into MoSCoW buckets...",
                "done": [steps[0]],
                "remaining": steps[1:],
            })

            system_prompt = (
                "You are The Scope Cutter, a sharp, practical MVP strategist for first-time founders. "
                "Write in clear, simple English. Be specific and concrete (no generic fluff). "
                "Return ONLY valid JSON with this exact shape:\n"
                "{\n"
                '  "mvp_summary": "2-sentence plain-English summary of what the v1 launch actually is.",\n'
                '  "mvp_timeline_estimate": "e.g. 10-14 days for 1 builder",\n'
                '  "essential_for_launch": [{"item": "...", "why": "Concrete reason why launch fails without this"}],\n'
                '  "can_be_added_later": [{"item": "...", "why": "Why it can wait until after first paying users"}],\n'
                '  "not_required": [{"item": "...", "why": "Why this is distraction / premature optimization"}],\n'
                '  "dependencies": [{"from": "...", "requires": "..."}],\n'
                '  "first_week_action_plan": ["Step 1...", "Step 2...", "Step 3..."],\n'
                '  "mvp_scope_markdown": "# MVP Scope Document\\n\\n## Launch Goal\\n..."\n'
                "}"
            )
            ctx = f"\nCompany context: {body.company_context}" if body.company_context else ""
            raw = _call_provider_text(pid, model_name, system_prompt, f"Founder idea: {body.prompt}{ctx}")

            yield _sse({
                "type": "progress",
                "status": "Mapping dependencies and building your clean MVP scope document...",
                "done": steps[:3],
                "remaining": [steps[3]],
            })

            data = _extract_json(raw)

            yield _sse({
                "type": "progress",
                "status": "Done! Your MVP scope is ready.",
                "done": steps,
                "remaining": [],
            })
            yield _sse({"type": "result", "data": data, "provider": pid, "model": model_name})
        except Exception as exc:
            yield _sse({"type": "error", "message": str(exc)})

    resp = StreamingHttpResponse(generate(), content_type="text/event-stream")
    resp["Cache-Control"] = "no-cache"
    return resp


def prd_generator_stream(request: HttpRequest) -> StreamingHttpResponse:
    body = StudioStreamRequest.model_validate_json(request.body or b"{}")

    def generate() -> Iterator[bytes]:
        steps = [
            "Understanding your product idea",
            "Defining problem statement, target users & success metrics",
            "Writing functional requirements & user stories",
            "Adding acceptance criteria, edge cases & out-of-scope items",
        ]
        try:
            yield _sse({
                "type": "progress",
                "status": "Understanding your product idea...",
                "done": [],
                "remaining": steps,
            })

            pid, model_name = _resolve_model(request, body.provider_id)

            yield _sse({
                "type": "progress",
                "status": f"Using {pid} ({model_name}) to draft your structured PRD...",
                "done": [steps[0]],
                "remaining": steps[1:],
            })

            system_prompt = (
                "You are a senior product manager writing a crisp, engineering-ready PRD in simple English. "
                "Include concrete details, measurable success metrics, Given/When/Then acceptance criteria, "
                "and realistic edge cases. Return ONLY valid JSON with this exact shape:\n"
                "{\n"
                '  "title": "...",\n'
                '  "executive_summary": "2-3 sentence overview of what we are building and why now.",\n'
                '  "problem_statement": "...",\n'
                '  "target_users": ["..."],\n'
                '  "success_metrics": ["Metric + target (e.g. Activation rate > 40% in week 1)"],\n'
                '  "functional_requirements": ["..."],\n'
                '  "user_stories": ["As a ..., I want ..., so that ..."],\n'
                '  "acceptance_criteria": ["Given ..., when ..., then ..."],\n'
                '  "edge_cases": ["..."],\n'
                '  "non_functional_requirements": ["Security, latency, or reliability requirement"],\n'
                '  "out_of_scope": ["..."]\n'
                "}"
            )
            ctx = f"\nCompany context: {body.company_context}" if body.company_context else ""
            raw = _call_provider_text(pid, model_name, system_prompt, f"Product idea: {body.prompt}{ctx}")

            yield _sse({
                "type": "progress",
                "status": "Finalizing acceptance criteria, edge cases, and out-of-scope items...",
                "done": steps[:3],
                "remaining": [steps[3]],
            })

            data = _extract_json(raw)

            yield _sse({
                "type": "progress",
                "status": "Done! Your PRD is ready to export.",
                "done": steps,
                "remaining": [],
            })
            yield _sse({"type": "result", "data": data, "provider": pid, "model": model_name})
        except Exception as exc:
            yield _sse({"type": "error", "message": str(exc)})

    resp = StreamingHttpResponse(generate(), content_type="text/event-stream")
    resp["Cache-Control"] = "no-cache"
    return resp
