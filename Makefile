# Root task runner for the Vite frontend and Django backend.

PYTHON ?= python3.12
WEB := frontend
API := backend

.PHONY: help install install-web install-api dev-web dev-api lint typecheck test build check e2e

help:
	@echo "install    Install frontend (npm ci) and backend (venv + pip) dependencies"
	@echo "dev-web    Run Vite on http://localhost:3000"
	@echo "dev-api    Run Django on http://localhost:8000"
	@echo "lint       ESLint (frontend) + Ruff lint/format check (backend)"
	@echo "typecheck  TypeScript (frontend) + mypy (backend)"
	@echo "test       Frontend unit tests + backend pytest"
	@echo "build      Build the Vite frontend"
	@echo "check      Run lint, typecheck, unit tests and frontend build"
	@echo "e2e        Run Playwright against Django and Vite preview"

install: install-web install-api

install-web:
	cd $(WEB) && npm ci

install-api:
	cd $(API) && $(PYTHON) -m venv .venv && .venv/bin/pip install --upgrade pip && .venv/bin/pip install -e ".[dev]"

dev-web:
	cd $(WEB) && npm run dev -- --host 127.0.0.1 --port 3000

# Export the root .env before Django starts. The backend does not load it itself.
dev-api:
	set -a; [ -f .env ] && . ./.env; set +a; cd $(API) && .venv/bin/python manage.py runserver 8000

lint:
	cd $(WEB) && npm run lint
	cd $(API) && .venv/bin/ruff check . && .venv/bin/ruff format --check .

typecheck:
	cd $(WEB) && npm run typecheck
	cd $(API) && .venv/bin/mypy

test:
	cd $(WEB) && npm test
	cd $(API) && .venv/bin/pytest

build:
	cd $(WEB) && npm run build

check: lint typecheck test build

# Playwright builds the frontend and starts Django plus Vite preview on dedicated ports.
e2e:
	cd $(WEB) && npx playwright install chromium && npm run test:e2e
