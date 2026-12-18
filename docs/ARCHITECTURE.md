# Architecture

Derez is a modular monolith with a browser frontend and one Django backend.

```text
browser
  │ React Router pages and browser fetch requests
  ▼
frontend/ (Vite + React, presentation only)
  │ same-origin /health, /ai and /strategic-contexts requests
  ▼
Vite development proxy or deployment rewrites
  ▼
backend/ (Django WSGI)
  api/             HTTP mapping and error envelope
  schemas/         Pydantic boundary contracts
  domain/          deterministic rules and arithmetic
  orchestration/   LangGraph workflows
  infrastructure/  storage and model providers
```

## Frontend

`frontend/` is a Vite-built React SPA. React Router owns browser routing. The browser API client uses relative URLs by default. During local development and Playwright runs, Vite forwards the API path families to Django. The UI maps form input, validates response shapes, preserves input across errors, and displays backend facts. It must not implement business arithmetic.

`VITE_API_BASE_URL` deliberately bypasses the proxy and is embedded in browser assets. Use it only for a public API origin with a restricted Django CORS policy. Never put credentials in a `VITE_*` variable.

## Backend

`backend/` runs Django for routing and request handling. `create_app(settings)` builds an injectable WSGI application. Django's ORM, templates, sessions and admin are not used. Pydantic validates every request, response and model result.

- `api/`: thin endpoints, standard errors, health and generated API documentation.
- `schemas/`: external contracts.
- `domain/`: strategic context, capacity, review and decision rules. Pure Python, no I/O.
- `orchestration/`: LangGraph roles and workflows. It receives domain facts and cannot redefine them.
- `infrastructure/`: memory or Blob storage and provider adapters.

The capacity engine computes hours and feasibility before model calls. Model output is schema-checked and validated against deterministic rules. The founder makes the final decision.

## Request and deployment flow

Local development uses `http://localhost:3000`. Vite forwards `/health`, `/ai/*`, and `/strategic-contexts/*` to Django at `http://127.0.0.1:8000` unless `API_PROXY_TARGET` changes the target.

Production should keep the same browser-visible origin. Root `vercel.json` routes those API paths to the Django service and all remaining paths to the Vite service, whose SPA fallback serves `index.html`. A static browser bundle cannot use a private server-only service binding. If a host cannot provide same-origin rewrites, deploy Django at a public HTTPS origin, set `VITE_API_BASE_URL` at build time, and configure a narrow CORS allowlist.

## Security posture

- Secrets stay in backend environment variables and never in browser assets.
- Strict schemas reject unknown or invalid values and errors do not echo submitted text.
- Founder text and model output render as React text, not raw HTML.
- Production disables `/docs` and `/openapi.json`.
- CI runs linting, type checks, tests, dependency audits, a live health check, and Playwright.
- No authentication exists. A random context identifier is currently the access key, so use synthetic data.
- Local memory storage is lost on restart. Hosted Blob storage is required for multiple backend instances.
- Direct cross-origin browser calls are unsupported unless Django receives an explicit restricted CORS configuration.
- A process-local Django limit allows 12 model-backed runs per forwarded visitor in ten
  minutes; platform rate limiting is still required for a public deployment.
- Request-size limits and shared cross-instance rate limits remain deployment concerns.
