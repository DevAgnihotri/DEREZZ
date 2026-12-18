# frontend

Vite + React frontend for Derez. React Router keeps the existing page URLs, and the browser calls the Django backend through same-origin relative paths.

## Commands

```bash
npm ci
npm run dev        # http://localhost:3000
npm run lint
npm run typecheck
npm test           # 118 unit tests
npm run build      # static output in dist/
npm run test:e2e   # Django + two Vite preview servers + Chromium
```

## Structure

```text
src/app/                         route components and client request actions
src/components/                  the existing UI, motion and WebGL visuals
src/lib/                         API client, wire types and pure helpers
src/content/                     typed landing-page copy
e2e/                             Playwright browser tests against real services
vite.config.ts                   React, Tailwind and Django development proxy
playwright.config.ts             starts and stops Django and Vite preview servers
```

Normal development needs no frontend environment variable. Vite proxies `/health`, `/ai`, and `/strategic-contexts` to Django on port 8000. `VITE_API_BASE_URL` is only for a deliberately public API origin and is visible in the browser bundle.

## AI routing

The Review and Monday Sort pages load Django's `/ai/catalog` and show the shared **Choose the AI team** board. Each catalog role can use a different configured provider/model option, or a provider preset can assign one option to every role. The validated role-to-option mapping is shared between both pages in `localStorage` under `derez.ai-routes`; stale option ids are discarded whenever a fresh catalog loads.

Only model-backed review, reconsideration, estimate, and sort requests send the compact mapping in `X-AI-Routes`. Capacity checks, week totals, restored sessions, and founder decisions never send it. Provider keys remain in Django.
