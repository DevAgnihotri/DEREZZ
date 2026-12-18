# Django in DEREZZ, Made Simple

## The big picture

| Program | Folder | Made with | Port |
| --- | --- | --- | --- |
| Website | `frontend/` | Vite, React and React Router | 3000 |
| API | `backend/` | Django and Python | 8000 |

You open the React website. When it needs data, the browser sends an HTTP request using a relative path. In development, Vite forwards API paths to Django. Django reads the request, calls the project rules, and returns JSON.

```text
Browser
  -> React page
  -> Vite proxy on port 3000
  -> Django on port 8000
  -> API mapping
  -> domain or orchestration code
  -> JSON response back to React
```

The proxy avoids cross-origin setup during normal development. `VITE_API_BASE_URL` bypasses it only when the browser must call a public API origin directly.

## What Django does

Django provides routing, request handling and responses. This project does not use Django templates, ORM, database migrations, sessions or admin. The website HTML and JavaScript come from Vite, not Django.

A request has a method such as `GET`, `POST` or `PUT`, a path such as `/health` or `/strategic-contexts`, and sometimes a JSON body. Common responses are 200, 201, 404, 409, 422, 502, 503 and 504.

## Backend files

Backend code lives in `backend/src/derez_api/`.

- `backend/manage.py`: starts Django locally with `python manage.py runserver 8000`.
- `django_settings.py`: small Django settings module.
- `urls.py`: generated URL patterns and JSON not-found handling.
- `main.py`: builds storage, clock and model services and exposes the WSGI application.
- `api/`: endpoint declarations, request parsing and standard errors.
- `schemas/`: Pydantic request and response models.
- `domain/`: pure business rules and arithmetic. It does not import Django.
- `orchestration/`: AI workflows.
- `infrastructure/`: storage and model provider adapters.
- `core/`: settings and logging.

Each endpoint is declared once with its method, path, handler and response type. The routing layer uses that declaration for Django URLs and API documentation. Pydantic rejects malformed input before domain logic runs. Error responses use one shape and do not echo founder text.

## Services and testing

`create_app()` builds a services box containing storage, the clock and the selected model. It attaches that box to each request. Tests can therefore create isolated applications with fake models and storage.

Backend tests send requests directly into Django and never require a live model. Run them from `backend/`:

```bash
.venv/bin/pytest
.venv/bin/ruff check .
.venv/bin/mypy
```

## Running locally

On Windows, double-click `start-dev.bat`. It installs missing dependencies, loads root `.env` values for the backend, starts Django on 8000 and Vite on 3000, then opens the browser.

Manual Linux/macOS commands:

```bash
# terminal 1
cd backend
.venv/bin/python manage.py runserver 8000

# terminal 2
cd frontend
npm run dev -- --port 3000
```

Open http://localhost:3000. The Django health endpoint is http://localhost:8000/health and development API documentation is http://localhost:8000/docs.

## Useful words

- **Route:** a method and URL path connected to code.
- **Request:** the message sent to Django.
- **Response:** Django's status code and JSON answer.
- **Middleware:** code around every request, used here for standard errors.
- **Pydantic:** runtime validation for typed data.
- **WSGI:** the interface between Django and a production Python web server.
- **Proxy:** a server that forwards matching requests to another server.
