# Testing

## Current test layers

### Backend

Tests live in `backend/tests/` and run with pytest. They cover Django health and API routing, settings, error envelopes, strategic-context versioning, deterministic capacity rules, storage, AI provider adapters, LangGraph workflows, review/challenge/decision rules, Monday Sort behavior, metrics and log redaction. Model tests use fakes or stand-in clients and do not make paid calls.

```bash
cd backend
.venv/bin/ruff check .
.venv/bin/ruff format --check .
.venv/bin/mypy
.venv/bin/pytest
```

### Frontend

Pure TypeScript tests live beside frontend modules and use Node's test runner. They cover request mapping, runtime response checks, error wording, capacity presentation, week-plan helpers, review sessions and the scripted demo.

```bash
cd frontend
npm run lint
npm run typecheck
npm test
npm run build
```

### Browser

Playwright tests live in `frontend/e2e/`. The configuration starts three non-reused processes: Django on port 8799, Vite preview on 3799 with a working proxy, and Vite preview on 3798 with `VITE_API_BASE_URL` pointing to a deliberately closed port 8798. Tests cover the landing page, intake, capacity, review, Monday Sort, API-unavailable behavior, the demo and responsive layouts.

The suite builds the Vite frontend, runs Chromium with no retries, and stops all servers. It stores no traces, screenshots or videos by default.

```bash
make e2e
# or, after dependencies and Chromium are installed:
cd frontend && npm run test:e2e
```

Override ports with `E2E_API_PORT`, `E2E_WEB_PORT`, `E2E_WEB_NO_API_PORT`, and `E2E_CLOSED_PORT`. The closed port must remain unused.

## Root commands

```bash
make install   # frontend npm dependencies and backend virtual environment
make check     # lint, type checks, unit tests and Vite production build
make e2e       # install Chromium if needed and run browser tests
```

## CI

`.github/workflows/ci.yml` runs three Linux jobs:

- Frontend: install, production dependency audit, lint, typecheck, unit tests and build.
- Backend: install, Ruff, mypy, pytest, dependency audit, then a live Django `/health` smoke test.
- E2E: create `backend/.venv`, install frontend dependencies and Chromium, then run Playwright against Django and Vite preview.

CI uses read-only repository permissions. Update this document when commands or coverage change; do not claim a test count without a fresh run.
