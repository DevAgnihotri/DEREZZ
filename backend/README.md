# Derez backend

A JSON-only Django 6.1 WSGI service. Django handles requests and routing; Pydantic owns API contracts, and the existing domain, orchestration, model adapters, and repositories own behavior. The service does not use Django's ORM, database, admin, sessions, templates, or static-file stack.

## Setup and checks

```bash
python -m venv .venv
.venv/Scripts/pip install -e ".[dev]"   # Windows
.venv/Scripts/python manage.py runserver

ruff check .
ruff format --check .
mypy
pytest
pip-audit
```

Interactive Swagger documentation is available at `/docs`, with OpenAPI 3.1 JSON at `/openapi.json`, outside `API_ENV=production`.

## Application and storage

`derez_api.main.create_app(...)` returns an independently wired WSGI application. Tests can inject repositories, a clock, a structured model, and a review store. Services travel in each WSGI request environ, so multiple application instances can coexist without sharing test wiring.

`API_STORAGE=memory` keeps strategic contexts and reviews in one process. `API_STORAGE=blob` uses Vercel Blob for durable, multi-instance storage. If both Groq and Gemini keys are configured, AI endpoints accept the allowlisted `X-AI-Provider` selector from the UI. The header selects a server-built model; no key or arbitrary model id is accepted, returned or logged.

`OPENROUTER_API_KEY` enables the comma-separated `OPENROUTER_MODELS` allowlist (default: `openai/gpt-oss-120b,qwen/qwen3.8-flash-next`). `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` must both be set to enable the comma-separated `CLOUDFLARE_MODELS` allowlist (default: `@cf/meta/llama-3.3-70b-instruct-fp8-fast,@cf/deepseek-ai/deepseek-r1-distill-qwen-32b`). These values stay server-side.

Clients can send `X-AI-Routes` instead of `X-AI-Provider`. Its value is a JSON object mapping an allowlisted workflow role to an opaque option id from `GET /ai/catalog`, for example `{"analyst":"groq:openai/gpt-oss-120b"}`. Unspecified roles use the server default. The header is limited to 4096 characters; unknown roles, unknown option ids, malformed values, and requests containing both selector headers return 422.

## Endpoints

- `GET /health`
- `GET /ai/status`
- `GET /ai/providers`
- `GET /ai/catalog`
- `POST /strategic-contexts`
- `GET|PUT /strategic-contexts/{context_id}`
- `POST /strategic-contexts/{context_id}/confirmation`
- `POST /strategic-contexts/{context_id}/capacity-assessments`
- `POST /strategic-contexts/{context_id}/initiative-reviews`
- `GET /strategic-contexts/{context_id}/initiative-reviews/{review_id}`
- `POST /strategic-contexts/{context_id}/initiative-reviews/{review_id}/reconsiderations`
- `POST /strategic-contexts/{context_id}/initiative-reviews/{review_id}/decision`
- `POST /strategic-contexts/{context_id}/week-plans/assessment`
- `POST /strategic-contexts/{context_id}/week-plans/estimate-guesses`
- `POST /strategic-contexts/{context_id}/week-plans/sort`

All errors use the shared JSON envelope. Access logs redact full UUIDs.

## Deployment

The container runs Gunicorn with one worker, eight threads, and a 300-second timeout. `vercel_app.py` continues to export the WSGI `app` expected by the Vercel entrypoint.
