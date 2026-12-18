# Roadmap

Legend: ✅ built and verified · 🟡 written, not yet verified · ⏳ planned · ❓ open question

Milestones after 1 are a proposal. Each needs the project owner's approval before work
starts, and scope may change.

## Milestone 1: Foundation ✅

| Item                                                        | Status |
| ----------------------------------------------------------- | ------ |
| Monorepo layout: `frontend`, `backend`, `docs/`        | ✅     |
| Responsive landing page introducing the product and its two workflows | ✅ |
| Django `GET /health` with typed response model              | ✅     |
| Typed environment settings; docs disabled in production     | ✅     |
| pytest suite (8 tests)                                      | ✅     |
| mypy `--strict` covers source and tests                     | ✅     |
| Ruff, mypy `--strict`, ESLint, `tsc` type-check             | ✅     |
| GitHub Actions CI for web and API (passed for initial commit `ecbe51b`) | ✅ |
| `.gitignore`, `.env.example`, setup instructions, `CLAUDE.md` | ✅   |
| Product, architecture, decisions, testing and learning docs | ✅ |

Not included, by design: LLM integration, LangGraph, database, uploads, authentication,
prioritisation logic, web ↔ API integration.

### Known open risks

Accepted for Milestone 1 and carried forward. None blocks the foundation; each should be
resolved or consciously re-accepted before it starts to matter.

- **No Python lockfile.** `pyproject.toml` pins direct dependencies only; transitive
  versions (Django, pydantic-core, ...) resolve at install time, so CI and local
  environments can drift.
- **No automated secret scanning or Python dependency audit.** gitleaks/trufflehog and
  pip-audit have never run. Coverage so far is a manual pattern-based scan and `npm audit`
  (also reported by `npm ci` in CI: 0 vulnerabilities). Planned for Milestone 5.
- **Actions pinned to mutable tags.** `actions/checkout`, `setup-node` and `setup-python`
  use `@v7`, not commit SHAs.
- **Browser tests are a small essential set.** Since M2.3, Playwright covers intake,
  confirmation, a version conflict, the capacity check, invalid input, an unavailable API
  and overflow at 375 and 1440 px, in Chromium only. Other browsers, timeout recovery,
  screen readers and the pages without JavaScript are still untested (see
  `docs/TESTING.md`).
- **Python 3.13 untested.** README lists 3.12 and 3.13 as supported; local and CI runs
  use 3.12 only.
- **`@types/node` ^20 on a Node 26 runtime.** Accepted in ADR-012; revisit when server
  code uses Node APIs.

Added by M2.1, accepted for local demo use only:

- **No authentication.** A draft's random id (UUID) is the only key to it. Anyone who has
  the link, or can reach the API, can read, edit or confirm it. Use synthetic data.
- **In-memory storage.** Contexts are lost when the API restarts, are not shared between
  server workers, and the oldest are evicted beyond 1,000. PostgreSQL arrives in
  Milestone 4.
- **No API request-size limit, and only a light rate limit.** Field limits bound what is accepted, not the raw body size. AI runs are capped per visitor per backend instance; other requests are not. Full shared rate limiting is planned.

Added by M2.2, accepted as low priority (cosmetic; none gives a wrong figure or blocks a
workflow):

- **Malformed-JSON error field.** For a request body that is not valid JSON, the error's
  `field` can be a character position (for example `"12"`) rather than a field name. The
  message ("The request body is not valid JSON.") is correct, and the web app always sends
  valid JSON.
- **Redundant "0 h to displace" row.** When a proposal fits, the capacity result can still
  show "Existing work to displace for it to fit: 0 h". The figure is correct, just
  unnecessary.
- **Interactive browser checks only partly automated.** Since M2.3, Playwright covers the
  capacity page's LaunchPad result, its announcement, out-of-date marking and invalid
  input. The other result states (proposal larger than the week, existing overload,
  unknown estimates) and the accessible names were checked only by the M2.2 builder
  scripts (see `docs/TESTING.md`).

## Milestone 2: Deterministic core and strategic context ⏳ (approved, in progress)

### M2.1 Founder intake and confirmation ✅

| Item                                                                         | Status |
| ---------------------------------------------------------------------------- | ------ |
| `domain/strategic_context.py`: input limits, deadline rule, list de-duplication, draft → confirmed lifecycle with version checks | ✅ |
| Storage port plus in-memory implementation with compare-and-set saves (no database) | ✅ |
| `POST /strategic-contexts`, `GET`/`PUT /strategic-contexts/{id}`, `POST /strategic-contexts/{id}/confirmation`; one error envelope for 404/409/422 | ✅ |
| Web `/intake` → `/intake/[id]`: create, review, edit, explicit confirmation, via Browser form submission and fetch handlers | ✅ |
| Handling of invalid input, stale versions, missing drafts, API down and API timeout | ✅ |
| Tests: 105 pytest (API) and 21 web unit tests (`node --test`)               | ✅ |
| Browser React → Vite proxy → Django flow verified (manual script, outside CI)   | ✅ |

Normal development and production use same-origin API forwarding, so browser CORS setup is unnecessary. A direct `VITE_API_BASE_URL` deployment requires a restricted Django CORS policy (ADR-040).

### M2.2 Deterministic commitment and capacity core ✅

| Item                                                                         | Status |
| ---------------------------------------------------------------------------- | ------ |
| `domain/capacity.py`: commitments (id, description, estimate, ISO week, committed/proposed), integer-minute arithmetic, bounds for missing estimates; existing overage kept apart from the shortfall the proposal adds; minimum displacement only when displacement can make it fit, otherwise the unavoidable shortfall; plain-language explanation (ADR-020) | ✅ |
| `POST /strategic-contexts/{id}/capacity-assessments`: stateless; confirmed context and current version required; duplicate ids and week mismatches refused; `recommendation` always `null` | ✅ |
| Web `/intake/[id]/capacity`: minimal form that calls the API and displays its figures (no calculations in the browser) | ✅ |
| Tests: 115 new pytest (66 domain, 49 API) and 18 new web unit tests; LaunchPad AI gives 12 h allocated, 3 h remaining, 22 h total, 7 h shortfall | ✅ |
| Real HTTP and browser checks (builder-run temporary scripts, outside CI; see `docs/TESTING.md`) | ✅ |

Nothing is stored: commitments are re-entered per check until persistence (Milestone 4).

### M2.3 Essential browser automation ✅ (merged in PR #3)

| Item | Status |
| ---- | ------ |
| Playwright 1.65.2 (Chromium) in `frontend`, run against the real Django server and `Vite preview` through Playwright's `webServer`, with dedicated ports, no server reuse and a clean shutdown (ADR-021) | ✅ |
| 9 tests: intake, edit and confirm; invalid intake input; stale-version conflict; LaunchPad AI capacity (15 h, 12 h, 10 h, 7 h short); invalid capacity input; API unavailable (intake and pages); no overflow at 375 and 1440 px | ✅ |
| One command: `make e2e` (`npm run test:e2e`); local results 9 of 9, 90 of 90 with `--repeat-each=10`, and 3 clean back-to-back runs | ✅ |
| CI: a separate E2E job (API venv, `npx playwright install --with-deps chromium`, `npm run test:e2e`); the Web and API jobs are unchanged. Passed on GitHub Actions for PR #3 head `33f25c7` (run 47234293692: Web, API and E2E all succeeded; 9 E2E tests passed) | ✅ |

### UI/UX prototype (before Milestone 3) 🔍 (built, awaiting review)

| Item | Status |
| ---- | ------ |
| `/demo`: a bright, editorial landing page and four screens: dashboard, evaluate an initiative, decision review, decision outcome | ✅ |
| Landing: oversized masked headline, an interactive CSS 3D "week box" (15 h of glass, the commitments as slabs, a 10 h migration that does not fit), and three sticky scroll chapters (the problem, the reasoning, your call) that drive the same box | ✅ |
| Dashboard: metric cards, the week's capacity bar and commitments, recent sample decisions (plus this tab's decision) | ✅ |
| Evaluate: a validated initiative form with a live preview and a sample fill; the review screen names any fields changed from the sample, which the script does not consider | ✅ |
| Review: the sample verdict, trade-off with a capacity bar, evidence, assumptions, what would change it, what was not assessed, four reviewer cards; challenge with new information (one recognised case revises DEFER to DO, anything else is explicitly left unchanged); the founder's DO/DEFER/DROP with a required reason to override | ✅ |
| Outcome: the decision, accepted or overridden, the week after it, suggested next steps | ✅ |
| DO/DEFER/DROP each have a shape and symbol as well as a colour (circle and tick, rounded square and pause, diamond and cross) | ✅ |
| Fixed LaunchPad AI figures as constants matching the capacity check; no arithmetic for displayed figures in the browser (ADR-022) | ✅ |
| Brand mark recoloured for the bright theme (also the favicon and the landing header logo) | ✅ |
| Motion for React (`motion` 14.14.0, the only new dependency) under `MotionConfig reducedMotion="user"`; CSS keyframes stopped under `prefers-reduced-motion`; no WebGL, Three.js or smooth-scroll library | ✅ |
| Tests: 8 web unit tests and 2 Playwright tests (journey; no overflow at 375 px) | ✅ |

The existing landing, intake and capacity routes are unchanged, apart from a "Try the
prototype" link and the new logo in the landing header, and the new favicon.

### Remaining in Milestone 2

- Nothing beyond review of the UI/UX prototype. Broader browser coverage (other browsers, timeout
  recovery, screen readers) is not planned for Milestone 2.

## Milestone 3: AI-assisted reviews ⏳ (in progress)

### M3.1 Four-role AI review of one initiative 🔍 (built locally, awaiting review; ADR-023)

- `StructuredModel` interface (`orchestration/llm.py`), with an OpenAI implementation
  (`infrastructure/openai_model.py`). The model is set by `API_REVIEW_MODEL` (default
  `gpt-6-luna`); without `OPENAI_API_KEY` the endpoint answers 503 `ai_not_configured`.
- LangGraph workflow (`orchestration/review/graph.py`): Analyst, Strategist, Skeptic,
  synthesis, Verifier, then deterministic validation with at most one revision.
- `POST /strategic-contexts/{id}/initiative-reviews`: needs a confirmed context at its
  current version. It reuses the capacity engine unchanged and returns a proposal only.
  Nothing is stored.
- Web: `/review/[contextId]`, linked from a confirmed context, labelled "Live AI".
- Tests use a fake model only. The owner has run live reviews by hand (about 15 s each).
- Plain-language pass (ADR-024): the review is a guided two-step flow (your week, then
  the idea) with a live week bar from the capacity check, quick-pick chips and the model
  named by `GET /ai/status`. The intake, confirmation and landing pages were rewritten
  for first-time founders, and the fonts changed to Bricolage Grotesque, Onest and Spline
  Sans Mono.

- One bright site (ADR-025): the home page is the cube design with the agreed headline
  and a labelled Monday example; setup pages use the same theme; the review's week view
  is the cube.

- Owner's UI pass (built locally, awaiting review): the home page has a quote-style
  headline, an uppercase tagline and a larger GET STARTED button. Its box can be dragged
  to spin, and visitors tap tasks to drop them in; the sort is hand-written content, and
  code only adds up the hours (`homeBox`). The four AI agents have names (Ravenclaw analyst,
  Slytherin strategist, Gryffindor skeptic, Hufflepuff verifier). DO/DEFER/DROP are green/yellow/red.
  How it works now has its own page (`/how-it-works`). The home page no longer links to
  `/demo`, and real pages don't use "example", "sample" or the LaunchPad AI name. Setup
  says "company", not "startup", and asks simpler questions. The review is five steps:
  your week, your idea, the AI's answer, push back, your call.
- Rebrand (owner's request, built locally): a bright green replaces the blue and purple
  (aqua stands in for purple in the cube). Fonts are Geist and Geist Mono, with
  Instrument Serif for the home quote. The logo is now a dark tile: three points on a
  line (a roadmap) with one red stroke across it; "Roadmap" stays struck through in the
  wordmark. The home page leads with "Your AI team",
  and copy is cut to short lines across home, How it works, setup and the review.
- Futuristic pass (owner's request, built locally): a dot-matrix motion visual
  (`components/visual/dot-field.tsx`). It draws a turning 3D form in a grid of dots on
  black, as a morphing, iridescent green-to-teal form with a soft glow that leans toward
  the cursor. It's decorative only,
  shows no data, respects reduced motion and pauses off screen. It's used in the dark
  home hero, on each agent's card and on the company setup page. The four AI agents are
  now Ravenclaw (analyst), Slytherin (strategist), Gryffindor (skeptic) and Hufflepuff (verifier), each
  with an icon and an "AI agent" label.
- Setup flashcards (owner's request, built locally): `/intake` asks one question per
  card (`lib/strategic-context/cards.ts`): type, tap a quick answer or pick a stage, then
  Next. Required cards can't be skipped. A summary card lists every answer with Edit
  links before "Create draft". If the API rejects an answer, the first card with an error
  opens, focused, and nothing typed is lost. Beside the cards, the AI agent that uses the
  answer lights up. The draft editor still shows all fields on one page.
- Button fixes: "Meet your AI agents" scrolls every time, even when the address already
  ends in `#team`. Buttons no longer lift on hover, because the lift moved them out from
  under a still cursor and made them flicker.

### M3.1 follow-up: AI run metrics 🔍 (built locally, awaiting review; ADR-026)

- `API_LOG_LEVEL` configures logging; each AI call and each run logs provider model,
  calls, failures, retries, revisions, tokens and seconds. No prompts, founder text or
  keys; no costs (no pricing table configured).

### Monday Sort 🔍 (built locally, awaiting review; ADR-026)

- `/week/[contextId]`, the primary action after confirming a setup. The founder lists
  tasks with hours, sees the live overload from the capacity engine, can ask the model
  to guess missing hours (labelled, confirmed one by one) and to propose This week /
  Later / Drop with reasons, moves anything, and approves with "This is my week".
- API: `POST /strategic-contexts/{id}/week-plans/assessment` (no AI),
  `/estimate-guesses` and `/sort` (one checked model call each, one retry).
- Hands This week's tasks (and an optional idea) to `/review/[contextId]` through a one-time, 30-minute sessionStorage hand-off; no task data in the URL.
- Not stored; AI steps tested only with a fake model.

### M3.2 Founder challenge and AI reconsideration 🔍 (built locally, awaiting review; ADR-027)

- A finished review is kept in the API's memory under a `review_id` (lost on restart).
- `POST /strategic-contexts/{id}/initiative-reviews/{review_id}/reconsiderations`: the
  founder's counterevidence (10–1,500 characters). The original request, capacity
  assessment and recommendation come from the stored review, not the client.
- LangGraph `orchestration/review/reconsider.py`: Challenge assessor → Reconsider →
  Verifier → validation, at most one revision. Returns a revised or unchanged verdict
  with the new evidence, each point labelled as matching the data, conflicting with it,
  or an unverified founder claim, the reasoning that changed, what did not change, and
  why.
- Python rejects a changed verdict without a material point that the data does not
  contradict. The capacity engine stays the authority on hours.
- At most 2 challenges and 4 attempts per review, one at a time, none after a decision.
- Web: a challenge panel and reconsideration cards on `/review/[contextId]`, with
  loading, error and timeout states.
- Tested with a fake model only; not yet run live.

### M3.3 Founder-controlled final decision 🔍 (built locally, awaiting review; ADR-027)

- `POST .../initiative-reviews/{review_id}/decision`: accept the AI's latest proposal, or
  choose DO / DEFER / DROP. An override needs a reason. A DO that the engine cannot show
  fits needs an explicit acknowledgement, and is recorded as not feasible.
- `domain/decision.py` works out the decided week with the capacity engine's
  `calculate`, so its hours come from the same code. Pausing work is recorded as the
  founder's plan; nothing is changed.
- `GET .../initiative-reviews/{review_id}` restores the review, challenges and decision.
  The page keeps `?review=<id>` in its URL, so going back or reloading restores it.
- Web: a dark "Make your decision" panel, separate from the AI's verdict, then the
  bright decision outcome (reused from the prototype) with the engine's figures.
- Session-scoped: kept in memory until the API restarts. No database.

### Groq provider 🔍 (built locally, awaiting review; ADR-028)

- `AI_PROVIDER=groq` with `GROQ_API_KEY` runs every AI call (reviews, challenges, Monday
  Sort guesses and sorts) on Groq's `openai/gpt-oss-120b` through the same
  `StructuredModel` interface, with strict JSON schemas and the same Pydantic and
  deterministic checks. OpenAI stays optional (`AI_PROVIDER=openai`). There is no
  automatic fallback between providers.
- `/ai/status` names the provider; the review page says where text is sent.
- Tested with mocked clients only. A real Groq review has not been run yet.

### UI polish: setup, draft and Monday Sort 🔍 (built locally, awaiting review)

Presentation only; no new features and no change to the API.

- Setup cards: Enter moves to the next card on every card (Shift+Enter adds a line in long
  answers). Bigger, bolder inputs, and a clearer check-your-answers summary.
- Draft and confirmed pages: bolder headings, grouped form sections, a dark confirm panel,
  and next steps as large cards with icons.
- Monday Sort: a dark hero, and the piles use the same colours everywhere (This week
  green, Later yellow, Drop red). Quick-add tasks have icons, the copy is shorter, and the
  page uses the full width. The live-AI pill and the sort button name the provider (Groq).
- How it works: one icon per step.
- Every mention of an AI agent's house name now carries its role, such as
  "Ravenclaw (Analyst)".

### Four-agent Monday Sort and sharper goal questions 🔍 (built locally, awaiting review; ADR-029)

- The Monday Sort's AI sort is now the four-agent team as a LangGraph graph: Ravenclaw
  (Analyst) reads the load, Slytherin (Strategist) links every task to the goal,
  Gryffindor (Skeptic) argues for doing less, the team places every task, Hufflepuff
  (Verifier) audits it, and code validates it (one revision at most). The page shows what
  each agent wrote, in order, plus a guilt-free "let it go" note and a goal-impact tag on
  every task.
- Setup asks three more required questions: where you are today on the goal, why it
  matters now, and the biggest thing in the way. Every AI role receives them. The other
  questions are more precise.
- The quick-add sample tasks are replaced by prompts built from the founder's own goal and
  blocker. Each one opens a blank task and suggests nothing.
- New logo: three bars in the pile colours (This week, Later, Drop). Glass-style next-step
  cards on the confirmed page.
- Tested with a fake model only. A real four-agent sort has not been run yet.
- Deployment-ready, not deployed: a production `Dockerfile` for the API and
  `docs/DEPLOYMENT.md` (one API instance, keys set only in the host).

### Six setup steps and a site-wide polish 🔍 (built locally, awaiting review; ADR-030)

- Setup is six research-backed steps: company, customer, proof, number, fuel (runway and
  hours) and risk. New required answers: who has the problem, what people have actually
  done, and how long the founder can keep going. Every AI role receives them.
- Bricolage Grotesque for bold headings and figures, Inter for reading text. Capitals
  for emphasis only: section labels, buttons and DO / DEFER / DROP.
- The Monday Sort's agent panel shows one line per agent, reasoning folded away, no
  quote marks. The idea review folds its detail into one drawer.
- Every page restyled: setup, draft, confirmed, capacity check, Monday Sort, home and
  the scripted demo (landing, dashboard, evaluate, review, outcome). Demo reviewers show
  their house name and role with the same icons as the live agents.

### Week-first setup and deeper agents 🔍 (built locally, awaiting review; ADR-031)

- Setup asks about this week: the goal and where you stand, focused hours, what is already
  booked, hard deadlines, and what you keep putting off.
- The four agents reason at company level and show it: the bottleneck, where the week
  breaks, where they disagree, the risk if a cut is wrong, numbered steps to the sort, and
  what should change the plan.
- Gemini can be chosen as the AI provider (`AI_PROVIDER=gemini`). Groq stays the default.

### Four connected setup steps 🔍 (built locally, awaiting review; ADR-032)

- Setup is four steps (company, goal, this week, putting off), each opening with a line
  built from the previous answers and a "Why we ask" note; the thread of answers shows
  beside the form.
- The goal's deadline, other goals and what is ruled out move to the draft editor.
- Agents refer to the founder's entries naturally; Hufflepuff must engage Gryffindor's
  strongest objection. Gemini's default model is `gemini-3.5-flash-lite` (a live
  test sort took 26 s; `gemini-3.8-flash` timed out).
- Each named agent follows its own rules file, `orchestration/agents/<agent>/structure.md`
  (its place in the team, working rules, limits and output for each job); the prompts
  are built from it (ADR-033).
- Claim discipline after the first live run (ADR-034): agents keep founder facts, code
  facts, inferences and unknowns apart and never report what customers said unless the
  data does; Hufflepuff audits every agent's claims; hour figures in words and
  impossible before/after claims about the founder's days are caught by code.

### Founder priorities and free-tier default ✅ (ADR-035)

- Each task takes an optional note in the founder's words and a "Must do this week" pin.
- Ravenclaw reads every task (company work, the founder's own life, a promise, or
  unclear) and asks when a title is too vague; the answer joins the note for a re-sort.
- The agents weigh the founder's words, deadlines and promises, and the goal before
  hours. Code refuses pins that cannot fit and sends back any sort that moves a pin.
- A Gemini key alone now selects Gemini's free tier.
- Everything the founder types (setup answers, tasks, notes, answers to the agents, ideas,
  challenges and reasons) starts with a capital letter, and so does each line of a list.
  Numbers, dates and hours are left as typed.
- [RESPONSIBLE_AI.md](RESPONSIBLE_AI.md)
  for the submission.

### Deployment ✅ (ADR-036)

- Live deployment uses a Vite static frontend and Django service with ordered same-origin rewrites for API paths.
- `API_STORAGE=blob` keeps setups and reviews in a private Vercel Blob store as append-only versions, so several backend instances behave as one API. Memory stays the default locally.
- A store outage answers 503 `storage_unavailable` ("nothing was changed").

### 3D visuals and hardening 🔍 (built locally, awaiting review)

- A dark monochrome theme (ADR-037): black surfaces, white text and buttons; only the
  verdicts keep colour. Page transitions with React's `<ViewTransition>`.
- One shared WebGL 2 dot scene behind every page that morphs between per-page forms
  (the week box on the landing and the Monday Sort). The cursor pushes the dots and
  dissolves the form into a dot matrix; a click scatters it. It adapts its quality,
  pauses in hidden tabs, holds still under reduced motion and is absent on software
  WebGL. three.js and React Three Fiber are removed.
- The Monday Sort and review week box follows the cursor and can be dragged to turn.
- Cards on the landing tilt toward the mouse (Motion); touch and reduced motion stay flat.
- A Content-Security-Policy in production, `frame-ancestors 'none'`, a wider
  Permissions-Policy and `Cross-Origin-Opener-Policy: same-origin`.
- An AI run limit: 12 guesses, sorts, reviews or challenges per visitor per 10 minutes,
  per server instance. This bounds accidental cost on a public demo; it is not abuse
  protection (no accounts, and Fluid compute keeps one count per instance).
- CI runs `npm audit --omit=dev --audit-level=high` and `pip-audit`.

### Busy-model hand-over ✅ (ADR-038)

- When Gemini answers that the main model is busy (503 overload, or 429 when that
  model's free quota is used up), the call moves to a backup Gemini model
  (`gemini-3.6-flash`, same key) after one quick retry, and the busy model is skipped for
  a minute. Before, one overloaded call retried the same model up to four times and a
  live sort failed after two minutes.
- The answer names the model that produced it ("Gemini 3.5 Flash Lite + Gemini 3.6
  Flash" when a backup helped). Never another provider.

### Next in Milestone 3 (not started; needs approval)

- Persistence for reviews, decisions and saved weeks (planned with Milestone 4).
- Context clarification workflow.

## Milestone 4: Weekly review, documents and persistence ⏳ (proposed)

- Weekly strategic review workflow.
- PostgreSQL persistence for context, commitments and approved decisions.
- PDF / Markdown / text upload with size and type limits and text extraction.
- Authentication sufficient for a demo.

## Milestone 5: Hardening and demo ⏳ (proposed)

- Content-Security-Policy, rate limiting, secret scanning and dependency audit in CI.
- Deployment (front end and API) and end-to-end Playwright demo of the LaunchPad AI
  scenario.

## Open questions ❓

- Does the default `gpt-6-luna` give good enough reviews, or is `gpt-5.4-mini` worth its cost?
  (Needs a live smoke test with the owner's API key.)
- How to measure "better decisions" and "time saved" credibly in practice?
- Single-founder accounts only, or co-founder workspaces?
- Hosting choice for the Django service and PostgreSQL within free tiers.
