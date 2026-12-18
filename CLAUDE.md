# CLAUDE.md: engineering standards for Derez

Read this before changing code. Product scope and built/planned status live in `docs/PRODUCT.md` and `docs/ROADMAP.md`. Do not start a milestone without owner approval.

## Repository map

- `frontend/`: Vite, React 19, React Router, strict TypeScript, Tailwind CSS v4.
- `backend/`: Django for HTTP routing, Pydantic contracts and settings, LangGraph orchestration, and pure Python domain logic under `src/derez_api/`.
- `docs/`: product and engineering documentation. Keep it consistent with the code.

## Architecture rules

1. Keep one modular Django backend, not separate agent services.
2. Keep the frontend presentation-only. It may map forms and display API results, but business rules and arithmetic belong in tested backend domain functions.
3. Keep backend layers separate: `api/` maps HTTP, `schemas/` defines contracts, `domain/` contains pure rules, `orchestration/` coordinates models, and `infrastructure/` implements storage and model clients.
4. Treat model output and uploaded text as untrusted data. Validate it, never execute it, and never render raw HTML.
5. Store an AI answer only as a proposal. A founder must explicitly approve the final decision.
6. Browser requests use relative paths in normal development. Vite proxies API paths to Django. `VITE_API_BASE_URL` is only for an intentional public direct API origin and must never contain secrets.

## Security and dependencies

- Never commit secrets, `.env`, or confidential founder data. `.env.example` contains placeholders only.
- Configuration comes from environment variables through backend settings.
- Tests use fake models. Ask before making a live model call that may cost money.
- Pin Python dependencies and commit `package-lock.json`.

## Code standards

- TypeScript is strict. Avoid `any` unless a comment explains the boundary. Use React Router for navigation and route state.
- Python must pass Ruff and strict mypy. Use Pydantic models for request and response bodies.
- Keep modules focused and comments explanatory. Do not present planned behavior as built.

## Before finishing

Run `make check`, or run these commands individually:

- In `frontend/`: `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`.
- In `backend/`: `.venv/bin/ruff check .`, `.venv/bin/ruff format --check .`, `.venv/bin/mypy`, `.venv/bin/pytest`.
- Run `make e2e` when browser behavior changes; tests live in `frontend/e2e/`.

Update relevant documentation and ADRs, review the diff for secrets, and do not push, merge, or deploy without owner approval.
