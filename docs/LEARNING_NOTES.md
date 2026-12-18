# Learning notes

Plain-language explanations of the current stack.

## One repository, two applications

`frontend/` and `backend/` use different languages and package managers but share documentation, CI and history.

## Vite, React and React Router

Vite runs the local frontend server and creates the production files in `dist/`. React builds the interface. React Router maps browser URLs to pages without asking Django to render HTML. The host must return `index.html` for frontend deep links.

The browser normally requests API paths on its own origin. Vite forwards those paths to Django during development. Production uses equivalent host rewrites. `VITE_API_BASE_URL` is an optional public browser-visible override, not a place for secrets.

## Django and Pydantic

Django maps URLs to Python functions and sends responses. This project does not use Django templates, ORM, sessions or admin. Pydantic checks incoming JSON, outgoing JSON and AI output against typed models.

## Application factory and settings

`create_app(settings)` builds an application with explicit storage, clock and model services. Tests can create isolated applications. `pydantic-settings` validates environment values at startup so a typo fails early.

## Deterministic rules and AI workflows

Capacity and feasibility come from pure Python functions. LangGraph coordinates AI roles around those facts. The model may explain or argue, but code validates its structured result and the founder still makes the final decision.

## Optimistic concurrency

Each draft carries a version. Updates and confirmation name the version the founder saw. Django returns a conflict instead of overwriting a newer change.

## Ports and adapters

Domain code depends on small interfaces rather than a storage vendor. Memory and Blob implementations can change without rewriting the rules or HTTP endpoints.

## Quality checks

ESLint and TypeScript check the frontend. Ruff, mypy and pytest check the backend. Playwright starts real Django and Vite preview processes to test browser flows. GitHub Actions repeats these checks on clean Linux machines.
