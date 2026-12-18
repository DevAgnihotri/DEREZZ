# Deployment

The intended Vercel topology is one project with two services:

| Service | Root | Build/runtime | Public routes |
| --- | --- | --- | --- |
| `frontend` | `frontend/` | Vite build, static `dist/` output | All non-API routes |
| `backend` | `backend/` | Python WSGI entry `vercel_app:app` | `/health`, `/ai/*`, `/strategic-contexts/*` |

Root [`vercel.json`](../vercel.json) defines ordered same-origin rewrites. API paths go to Django first; the catch-all goes to the Vite service, where unknown browser routes fall back to `index.html` for React Router.

A static frontend has no server process that can consume a private service binding. The browser therefore needs either these same-origin public rewrites or a public API base URL. Same-origin routing is preferred because the backend currently has no cross-origin policy. If services are split across origins, set `VITE_API_BASE_URL` during the frontend build and add a narrow CORS allowlist to Django before deployment. Never expose provider keys or storage tokens through `VITE_*` variables.

## Environment

Set backend-only values in the hosting dashboard:

- `API_ENV=production`
- `API_STORAGE=blob` for serverless or multi-instance operation
- `BLOB_READ_WRITE_TOKEN` from the connected private Blob store
- configured provider credentials and allowlisted models: `GROQ_*`, `GEMINI_*`,
  `OPENAI_API_KEY`, `OPENROUTER_*`, and both `CLOUDFLARE_API_TOKEN` plus
  `CLOUDFLARE_ACCOUNT_ID`
- optional timeout and retry settings documented in `.env.example`

Without an AI key, deterministic workflows still work and AI endpoints report that they are not configured.

## Storage and limits

Process memory is suitable only for local development or one long-running instance. Blob storage keeps append-only context and review versions across serverless instances. AI runs can approach `API_REVIEW_DEADLINE_SECONDS`; confirm the host's function timeout supports the configured deadline. The public demo has no accounts, so use synthetic data and apply platform rate limiting before broader use.

## Other hosts

Serve `frontend/dist/` as a static SPA and forward the API path families to Django on the same origin. Run Django through a production WSGI server. If only cross-origin deployment is possible, use HTTPS, a public `VITE_API_BASE_URL`, and explicit CORS origins.

## Release checklist

1. Run `make check` and `make e2e`.
2. Confirm no secret appears in tracked files or frontend build output.
3. Set backend secrets as sensitive host variables.
4. Test `/health`, a deep React Router URL, and one API-backed browser flow on the deployed origin.
5. Revoke any credential ever pasted into a tracked file, chat, or log.

## Configuration uncertainty

Vercel Services support service roots, framework/runtime settings, output directories, entrypoints, and ordered service rewrites. The feature and schema can evolve. Validate `vercel.json` with the account's current Vercel CLI or dashboard before production because service availability may depend on account rollout.
