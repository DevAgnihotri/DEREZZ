# Architecture decision log

Short records of significant decisions: context, decision, trade-offs. Newest last.
Status values: Accepted, Superseded, Proposed.

---

## ADR-001: Modular monolith, not agent microservices

- **Status:** Accepted (Milestone 1)
- **Context:** The product will use several AI "roles" (clarifier, reviewer). It is
  tempting to deploy each as a separate agent service.
- **Decision:** One Django service with internal layers (`api`, `schemas`, `domain`,
  `orchestration`, `infrastructure`). Multi-step AI behaviour will be a LangGraph graph
  inside the process.
- **Trade-offs:** Simpler deploys, local debugging, transactions and testing. Gives up
  independent scaling per agent, which a lean product does not need.
  Boundaries are enforced by code review and imports, not network separation.

## ADR-002: Separate TypeScript frontend and Python backend

- **Status:** Superseded in implementation detail by ADR-040; the two-toolchain boundary remains accepted.
- **Context:** The AI ecosystem we plan to use (LangGraph, Pydantic, document extraction)
  is strongest in Python; the best tooling for a polished responsive UI is in TypeScript.
- **Decision:** `frontend` (the former frontend framework) for presentation; `backend` (Django) for all
  business logic and AI orchestration.
- **Trade-offs:** Two toolchains and two CI jobs. In exchange, each side uses mature,
  well-documented tools, and the business rules live in one place.

## ADR-003: Deterministic calculations outside the LLM

- **Status:** Accepted (enforced from Milestone 2)
- **Decision:** Capacity, hours, percentages and any scoring are computed by tested pure
  functions in `domain/`. The model receives these as facts and may only reason about them.
- **Trade-offs:** More code to write, but numbers are reproducible and testable, and
  hallucinated arithmetic cannot reach a founder.

## ADR-004: Mandatory founder approval

- **Status:** Accepted (enforced from Milestone 3)
- **Decision:** AI output is stored only as a *proposal*. A separate, explicit approval
  action records the final decision.
- **Trade-offs:** One extra step per decision. That step is the point of the product: the
  founder owns strategy.

## ADR-005: Application factory and typed settings in the API

- **Status:** Accepted (Milestone 1)
- **Decision:** `create_app(settings)` builds the Django app; `Settings` (pydantic-settings)
  validates `API_*` environment variables. Tests construct apps with explicit settings.
- **Trade-offs:** Slightly more structure than a module-level app object, but tests
  avoid global state and invalid configuration fails at startup rather than at runtime.

## ADR-006: Exact dependency pins; latest stable versions at scaffold time

- **Status:** Accepted (Milestone 1)
- **Decision:** Python dependencies pinned with `==` in `pyproject.toml`; npm versions locked
  by `package-lock.json`. Scaffolded with the former frontend framework 16.5.0, React 19.3.1, Django 6.1.4,
  Pydantic 2.14.4.
- **Trade-offs:** Reproducible CI. Upgrades become deliberate (manual or via a future
  Dependabot config) rather than automatic.

## ADR-007: `httpx2` as the HTTP library for tests

- **Status:** Accepted (Milestone 1)
- **Context:** The model SDKs built on `httpx` now point to `httpx2` (maintained under the
  `pydantic` GitHub organisation), and the tests build SDK errors with it.
- **Decision:** Use `httpx2` as the dev dependency and run pytest with warnings as errors,
  so future deprecations fail loudly.
- **Trade-offs:** A newer package name, but it follows the SDKs' own guidance.

## ADR-008: Static, server-rendered landing page with no simulated AI

- **Status:** Accepted (Milestone 1)
- **Decision:** The landing page is fully static browser-rendered React components. It shows the shape of a
  recommendation using the demo inputs, but leaves the verdict and reasoning empty and
  labels the card "Static example". All workflows are labelled "Planned".
- **Trade-offs:** Less flashy than a fake interactive demo. In exchange the page doesn't
  claim features that don't exist yet.

## ADR-009: No web ↔ API integration or CORS in Milestone 1

- **Status:** Accepted (Milestone 1)
- **Decision:** The landing page does not call `/health`, and the API has no CORS policy.
- **Trade-offs:** The two apps are verified separately. This avoids shipping an untested
  cross-origin configuration before there is a real use for it (Milestone 2).

## ADR-010: No arithmetic in the landing-page preview

- **Status:** Accepted (Milestone 1 correction pass)
- **Context:** The static preview card computed a capacity percentage and remaining hours
  in the browser, which conflicts with ADR-003 and the "web is presentation only" rule.
- **Decision:** The demo inputs live in `src/content/landing.ts` as display-only strings
  (`demoScenario`), and the card shows them unchanged. Capacity impact is shown as
  "not calculated" until the API's domain layer computes it.
- **Trade-offs:** The card loses its progress bar. In exchange the front end contains no
  business arithmetic to drift from the future domain code.

## ADR-011: Historical frontend configuration

- **Status:** Superseded by ADR-040.
- **Decision:** Removed `cacheComponents` and `partialPrefetching`. The Milestone 1 page is
  fully static with no data fetching, `use cache` or `<Link>` prefetching, so neither
  option had any effect worth carrying. Kept the `turbopack.rules` entry for
  `@tailwindcss/turbopack`, matching the bundled the former frontend framework 16 CSS guide, and dropped the
  redundant `as: "*.css"` that the guide omits.
- **Trade-offs:** Re-enable both options together when the first data-driven route lands.
  The bundled docs say they become defaults in the next major release.

## ADR-012: Keep `@types/node` at `^20` on a Node 26 runtime

- **Status:** Accepted (Milestone 1 correction pass)
- **Context:** `.nvmrc` and CI use Node 26, but `@types/node` resolves to 20.19.x.
  `@types/node` 26.x is available.
- **Decision:** No change. No web source or config file imports a Node API, so the types
  check nothing today. Older types mostly fail safe: a newer API they lack is a type error,
  not a silent runtime bug. `^20` also matches the former frontend framework 16.5's own engine
  floor (`node >= 20.9.0`).
- **Trade-offs:** If server code starts using Node 22+ APIs, raise `@types/node` to match
  `.nvmrc` at that point, in a separate dependency change.

## ADR-013: Historical frontend-to-API integration design

- **Status:** Superseded by ADR-040. Historical M2.1 design.
- **Decision:** Intake pages read with browser-rendered React components and write with browser request handlers;
  both call the API through a `server-only` client. The browser talks only to the former frontend framework.
- **Trade-offs:** No CORS policy to get wrong, the API address stays private, and forms
  keep working through the former frontend framework's built-in action handling. Every request makes one extra
  hop through the the former frontend framework server, and browser request handlers are public POST endpoints, so they
  re-validate every argument.

## ADR-014: In-memory storage behind a repository port

- **Status:** Accepted (M2.1). To be replaced by PostgreSQL in Milestone 4.
- **Decision:** `domain/repository.py` defines the storage interface;
  `InMemoryStrategicContextRepository` implements it with a lock, compare-and-set saves
  and a 1,000-entry cap that evicts the oldest entry.
- **Trade-offs:** No database to run locally. Data is lost on restart and not
  shared between server workers; the UI says so. The port means the database swap won't
  touch routes or rules.

## ADR-015: Versioned drafts and explicit, version-bound confirmation

- **Status:** Accepted (M2.1). First implementation of ADR-004 (mandatory approval).
- **Decision:** Every draft has a version. Edits and confirmation must name the version
  the founder was looking at; a mismatch returns 409 and changes nothing. Confirmation
  needs `confirmed: true`, the JSON boolean, and, in the UI, a ticked checkbox that the Server
  Action re-checks. The confirm button is disabled while the editor has unsaved changes,
  so the founder can only confirm the version shown in the summary. Confirmed context is
  final.
- **Trade-offs:** One more field in each request, and a reload when two tabs collide. In
  exchange, nobody confirms a version they did not see.
- **Note:** Pydantic's `Literal[True]` accepts `1` and `1.0` (they equal `True`), and
  Pydantic 2.14 cannot apply `strict=True` to a `Literal`. A `BeforeValidator` checks that
  the value *is* `True`, so only the JSON boolean confirms.

## ADR-016: One error envelope that never echoes input

- **Status:** Accepted (M2.1)
- **Decision:** All error responses use `{"error": {"code", "message", "fields"}}`.
  Validation errors list field paths relative to the details and a short reason, with
  friendlier wording for common cases; submitted values are never included. Keys are
  input too: a path segment is shown only if it looks like a field name (letters, digits,
  underscores, at most 64 characters), otherwise it reads `(unrecognised field)`;
  duplicates are merged, at most 20 problems are listed and messages are capped at 200
  characters.
- **Trade-offs:** Replaces the framework's default 422 body, which echoes the input. Founder text
  stays out of error logs, and the web app maps errors to fields with one parser. A
  mistyped key with spaces in it is reported less precisely.

## ADR-017: Goal deadlines are time-zone-free dates, checked against every time zone

- **Status:** Accepted (M2.1 correction)
- **Decision:** `goal_deadline` is a calendar date with no time zone, and the API does not
  ask for the founder's. A deadline is "in the past" only if it is earlier than the
  earliest date in use anywhere (UTC−12:00); the five-year horizon is counted from the
  latest date in use (UTC+14:00). The server clock is the only time source; nothing the
  browser sends affects the rule.
- **Trade-offs:** A founder's own "today" is never refused, wherever they are, without
  trusting a client-supplied time zone. The price is up to 26 hours of tolerance: a date
  that has just ended for the founder is accepted until it has ended everywhere (just
  after midnight in UTC+14, that includes the date two days earlier). The founder sees
  the date in the draft before confirming.

## ADR-018: Say what is known after a failed write; never retry automatically

- **Status:** Accepted (M2.1 correction)
- **Decision:** The web client distinguishes failures that prove nothing was written
  (connection refused, host not found) from ones that leave the outcome unknown (timeout,
  dropped connection, 5xx, unreadable answer). For the latter it says the outcome is
  unknown and offers a read-only check of the draft's current version; it never retries a
  create, save or confirmation on its own. Re-sending a save or confirmation is safe
  because both are bound to a version: if the first attempt went through, the second gets
  a 409 instead of being applied twice.
- **Trade-offs:** No false "not saved" messages, and no idempotency keys yet. A create
  that timed out cannot be checked (there is no id), so the founder is told that submitting
  again at worst leaves an unused draft behind.

## ADR-019: Web unit tests with Node's built-in test runner

- **Status:** Accepted (M2.1 correction)
- **Decision:** Pure web modules (for example `src/lib/strategic-context/outcomes.ts`) are
  tested with `node --test`, which runs TypeScript directly on Node 26. `tsconfig.json`
  sets `allowImportingTsExtensions` (valid with `noEmit`) so tests can import `./x.ts`.
  `npm test` runs in `make check` and CI.
- **Trade-offs:** No new dependency. Only modules without the former frontend framework or React imports can be
  tested this way; components and pages still rely on the browser checks until Playwright
  arrives.

## ADR-020: A stateless, verdict-free capacity assessment in integer minutes

- **Status:** Accepted (M2.2)
- **Context:** Before any model argues about a new commitment, the founder needs hard
  facts: how much of their confirmed weekly capacity is already allocated and what the
  proposal would do to it. Those facts must be exact and repeatable (ADR-003).
- **Decision:**
  - `domain/capacity.py` holds effort as **integer minutes**. The API accepts hours in
    quarter-hour steps (0–168, `multiple_of 0.25`, parsed as `Decimal`) and returns hours
    as numbers that are always multiples of 0.25, which binary floats represent exactly.
    No sum can drift (0.1 + 0.2 style errors are impossible).
  - A planning period is an **ISO week** (`YYYY-Www`, ASCII digits only; numerals from
    other scripts, which Python's `int()` would accept, are refused). Every commitment
    names its week; one planned for a different week than the one assessed is refused
    (422), not silently dropped.
  - Each commitment is either `committed` (existing) or `proposed`. The status is set by
    where it appears in the request, never by the client.
  - Remaining capacity never goes negative: existing work beyond capacity is reported as
    a separate **overage**. A shortfall is split into that overage and the
    **added shortfall** the proposal causes. Pre-existing overload is never attributed
    to the proposal, and the two always add up to the shortfall.
  - **Minimum displacement** (the least existing work that would have to give way) is
    reported only when displacement can make the total fit. If the proposal alone needs
    more than the whole week, it is `null`, and the **unavoidable shortfall**
    (proposal − capacity, exact) is reported with `proposal_exceeds_capacity: true`. No
    output suggests that removing existing work could make such a proposal fit.
  - A missing estimate is not treated as zero. Figures carry a **bound** (`exact`,
    `at_least`, `at_most`) and the result a **completeness** (`complete`, `partial`,
    `insufficient`); with no estimate for the proposal, its figures are `null` and the
    explanation says they cannot be calculated. "At most 0 h" is reported as exact 0 h,
    and "at least 0 h" is worded as unknown, without changing the bound.
  - `POST /strategic-contexts/{id}/capacity-assessments` is **stateless**: it stores and
    changes nothing. It is refused (409) unless the context is confirmed and the request
    names its current version, so every result is traceable to one confirmed baseline.
  - The result separates facts (`figures`), a plain-language `explanation`,
    `assumptions` and `not_assessed`. It carries `recommendation: null`; no DO / DEFER /
    DROP is produced and no commitment is chosen for displacement.
- **Trade-offs:** Founders cannot enter effort finer than 15 minutes. Nothing is
  persisted, so commitments must be re-entered for each check until persistence arrives
  (Milestone 4). Only one proposal is assessed at a time.

## ADR-021: A small Playwright suite against the real services

- **Status:** Proposed (M2.3, awaiting review)
- **Context:** The browser flows had been checked only with throwaway scripts outside
  the repo. M2.3 needs a reproducible suite that runs in CI, while staying small and
  stable.
- **Decision:**
  - `@playwright/test` 1.65.2, pinned exactly because each version is tied to a browser
    build. Chromium only.
  - Tests run against the production build (`Vite preview`) and the real Django server, as the
    bundled the former frontend framework testing guide recommends. There are no mocks.
  - Playwright's `webServer` starts three processes on dedicated ports (8799, 3799,
    3798) with `reuseExistingServer: false`, and stops them with SIGTERM. A busy port
    fails the run instead of testing whatever is running there.
  - "API unavailable" is a second `Vite preview` whose same-origin deployment rewrites is a closed port.
    Stopping the shared API would interfere with tests running in parallel. The closed
    port must not be on the Fetch standard's blocked list, or `fetch()` rejects it before
    connecting. A global-setup preflight makes one connection attempt and fails the run
    unless that port refuses it.
  - Each test creates its own strategic context through the API, so the tests can run on
    2 workers with no retries. Waiting uses Playwright's auto-waiting assertions, not
    sleeps.
  - Traces, screenshots and videos are off.
  - CI runs the suite as a separate E2E job, so the fast Web and API jobs are unchanged.
- **Trade-offs:**
  - Each E2E run builds the web app and downloads Chromium in CI (about 100 MB), so it is
    slower than the unit jobs.
  - With no traces or screenshots, a CI failure has to be diagnosed from the test output
    and the servers' stderr, which Playwright prints with draft ids shortened.
  - Firefox and WebKit are not covered.

## ADR-022: A scripted, client-only UI prototype at `/demo`

- **Status:** Proposed (UI/UX prototype, awaiting review)
- **Context:** Before building the Milestone 3 AI review, the project owner wants to see
  and click through the founder experience: a dashboard, evaluating an initiative, the
  AI decision review with a challenge, and the decision's outcome, behind a cinematic
  landing page. This must not touch the live intake and capacity flows, call a model,
  or put business arithmetic in the browser.
- **Decision:**
  - A separate `/demo` route group with its own layout and a bright theme (new tokens in
    `globals.css` with names of their own, so the rest of the app is unaffected).
  - Two prepared recommendations exist; `src/lib/demo/simulate.ts` picks the revised one
    only when counterevidence mentions signups and something going wrong. The initiative
    form is validated there too, and fields changed from the sample are named on the
    review, which says the script does not consider them. Every recommendation is
    labelled as sample output, and the demo says no AI model is called. No confidence
    scores, citations or measured impact are shown.
  - One fixed LaunchPad AI scenario (`src/lib/demo/scenario.ts`). Its hours are constants
    copied from what the capacity API returns for the same inputs, and a unit test keeps
    them consistent. Bar widths are layout only.
  - State (the initiative, the challenge, the founder's decision) lives in a React context
    in the `/demo` layout. It survives moving between screens, but not a reload, and is
    never sent or stored, so a sample decision can't become a founder record.
  - Motion for React (`motion`, pinned at 14.14.0) for interface motion, inside
    `MotionConfig reducedMotion="user"`, so transform and layout animations stop when
    the system asks for reduced motion. The few CSS keyframes stop too.
  - The landing centerpiece is CSS 3D transforms animated by Motion, not WebGL. The
    scene is a handful of boxes, so Three.js or React Three Fiber would add weight and a
    canvas needing a fallback without adding meaning. It stays off the app screens. No
    smooth-scroll library (Lenis) either: native scrolling with scroll-linked
    transforms is enough and does not take over the scroll wheel.
- **Trade-offs:**
  - Edited initiative details don't change the scenario; the review says so.
  - The re-evaluation recognises only one case. Any other counterevidence is answered
    with an explicit "unchanged" message.
  - Short staged pauses (reviewers "checking in", a re-check) are timers, skipped under
    reduced motion. They imply nothing about model latency and say they are scripted.
  - CSS 3D depth sorting differs slightly between browsers; the scene is decorative and
    its state is always given in text beside it.
  - Reloading a prototype page resets the demo.

## ADR-023: A four-role LangGraph review on OpenAI, checked by deterministic Python (M3.1)

- **Status:** Accepted for M3.1 (built locally, not yet committed or merged)
- **Context:** Milestone 3.1 adds the first real AI review of one proposed initiative:
  DO / DEFER / DROP with evidence, uncertainty and opportunity cost. The project owner
  chose OpenAI GPT as the first provider. That conflicts with the earlier rule in
  `CLAUDE.md` ("Runtime AI must be free-tier or open-weight"). The owner's explicit
  instruction takes precedence, so the rule is now "a cost-efficient, configurable model
  behind a provider-independent interface".
- **Decision:**
  - **Provider-independent interface.** `orchestration/llm.py` defines `StructuredModel`:
    instructions + a JSON data document + a Pydantic output type → a validated instance,
    or one of four errors (not configured, timeout, unavailable, invalid output). The
    agents and the graph know nothing else. `infrastructure/openai_model.py` is the only
    OpenAI code, using the Responses API with Structured Outputs (`responses.parse`) and
    `store=False`. Adding Gemini later means one more class.
  - **Model.** `API_REVIEW_MODEL`, default `gpt-6-luna`. It was checked on
    developers.openai.com on 2026-12-03: current, supports Structured Outputs and
    reasoning effort, $0.10 / $0.50 per 1M input / output tokens. `gpt-5.4-mini` is a
    stronger, costlier alternative. Effort `low`, at most 4000 output tokens per call,
    1 SDK retry, 40 s per call and a 150 s deadline for the whole review. All of these
    are configurable.
  - **LangGraph `StateGraph`.** `prepare_context → analyst → strategist → skeptic →
    synthesize → verifier → validate → END`, with `validate → revise → synthesize` at
    most once. Roles run one after another because each one builds on the last. Synthesis
    is a node, not a fifth agent. There are five model calls per review, at most seven
    with the revision, plus at most one retry per role.
  - **Python decides facts; the model argues.** `prepare_context` calls the existing
    `assess_capacity` exactly as the capacity endpoint does, and it also enforces a
    confirmed context at the current version. `domain/review_rules.py` then checks:
    - every hour figure in model text comes from the engine, from pauses computed in
      Python, or from the founder's own words;
    - there are no percentages or links;
    - every commitment id exists;
    - DO is impossible if the proposal alone exceeds capacity;
    - a DO with a shortfall must pause enough estimated work;
    - only DO may pause work;
    - uncertainty cannot be "low" while an estimate is missing.
    A failure sends the draft back once with the problems; a second failure is a 502,
    and nothing is shown. The model Verifier is a second opinion: its blocking findings
    count as failures, but it can't override the code checks.
  - **Untrusted text.** Founder text travels only in the data document, never in the
    instructions, and every role is told to treat it as data. Model text is rendered as
    React text. Errors never echo founder text or model output, and logs carry only the
    role, model, token counts and duration.
  - **No persistence.** The endpoint stores nothing. The response is fixed as
    `status: "proposal"` and `approval_required: true`. Challenge, re-evaluation and the
    founder's decision belong to M3.2 / M3.3.
  - **Web.** A separate bright route, `/review/[contextId]`, uses the prototype's theme
    with a blue "Live AI · model" label, never the yellow "Demo" label. It calls the API
    through a browser request handler (ADR-013), with a 175 s client timeout. `/demo` is unchanged.
- **Trade-offs:**
  - A paid API: each review costs real money, roughly a fraction of a cent at the
    default model and effort. Tests always use a fake model; e2e forces an empty key.
  - Sequential roles take 30–90 s. Parallel Strategist/Analyst would be faster, but the
    Strategist uses the Analyst's feasibility reading.
  - The hour-figure check is a regular expression over "N h / hours". It can reject a
    reasonable sentence, which costs a revision, and it doesn't catch figures written in
    words ("seven hours").
  - The strict schema has been checked offline with the SDK's own converter. It has not
    been confirmed against the live API: no key has been used yet.

## ADR-024: Plain language, a guided review and the model named from the API (M3.1)

- **Status:** accepted by the owner's request; built locally, awaiting review.
- **Context:** The owner found the questions hard to follow and the fonts too familiar.
  The target reader is a first-time founder who does not know what to prioritise. The
  owner asked for an interactive site that names the model doing the review, not just
  "OpenAI".
- **Decision:**
  - **Fonts.** Bricolage Grotesque (headings, optical sizes), Onest (body) and Spline Sans
    Mono (figures), loaded with `next/font/google`, replacing the italic display serif.
  - **Guided review.** `/review/[contextId]` is two steps and a result: your week, then
    the idea, then the review. Chips fill in common tasks, ideas and hour estimates.
  - **Live week bar.** As the founder types, a browser request handler calls the existing
    capacity endpoint (no AI, no cost), debounced at 450 ms. Before the idea is entered,
    the proposal is a 0 h placeholder. The browser draws the bar but computes no
    figure; the captions come from the API.
  - **Model name from the API.** `GET /ai/status` returns `configured`, the model id and
    the provider, and never the key. The web turns the id into a display name
    ("GPT-6 Luna"). The landing page, the confirmation page and the review page name it,
    or say the AI review is off. Nothing hardcodes a model name.
  - **Landing page.** Plain copy, "Get started" goes to `/intake`, and a clickable
    example shows three made-up ideas. Its figures and verdicts are fixed, hand-written
    copy labelled "Example", not model output. The build-status list now marks the AI
    review as built and challenge, recorded decisions and the weekly check-in as planned.
- **Trade-offs:**
  - The live bar makes a capacity request every pause in typing. It is cheap and local,
    but it is more traffic than one request on submit.
  - The landing page is now rendered per request, because it asks the API for the model.
    If the API is down, it says the AI review is off.
  - The browser tests cannot cover a successful review: no model is called in tests.

## ADR-025: One bright site with the week cube as the interface; product focus agreed

- **Status:** accepted in a product session with the owner (2026-12-03); built locally,
  awaiting review. Supersedes the landing-page part of ADR-024.
- **Context:** The home page was still the Milestone 1 "paper" page while the review and
  the prototype used the bright cube design, so the site looked like two products. The
  owner asked to combine them and to agree what the product is for first.
- **Product decisions (owner):**
  - For first-time founders with more to do than hours, and nobody to push back.
  - Front door: the Monday check-in. The founder pours in everything, and gets back
    one week that fits, sorted into This week / Later / Drop, which they can rearrange.
    Second use: checking a new idea midweek (built, M3.1).
  - Time estimates: GPT-6 Luna guesses each task's hours as a range; only hours the
    founder confirms enter the deterministic arithmetic. **Planned**, not built.
  - Headline: "Every great company said no to almost everything. Build yours, one
    focused week at a time." Copy may be ambitious but must not promise outcomes.
- **Design decisions:**
  - The "paper" colour tokens now hold the bright palette's values, so every page shares
    one theme without rewriting each page's classes.
  - `WeekCube` (`components/cube/week-cube.tsx`) draws any week: blocks stacked to the
    founder's hours, the part above the rim hatched red, blocks that can hover, sit aside
    or float away. Pixel heights are layout only; every figure and status line comes
    from the API or from fixed example copy. It is hidden from assistive technology, and
    each use states the same thing in text.
  - The review's week view shows the cube with the flat bar as its legend.
  - The home page reuses the prototype's sections. Its Monday example is fixed,
    hand-written copy labelled "Example · sample week" (it said "the Monday sort is coming
    next" until ADR-026 built it). Each feature is marked "Works today" or "Coming next". `/demo` stays as the scripted tour.
- **Trade-offs:** The cube costs more to render than a bar, and on very small screens
  thin slabs drop their labels; the bar and the text caption carry the detail.

## ADR-026: AI run metrics in the logs, and the Monday Sort as two checked single calls

- **Status:** approved by the owner as the next step before M3.2 (2026-12-04); built
  locally, awaiting review.
- **Context:** The owner's live reviews left no usage or timing record: the app logger
  had no handler, so INFO lines were dropped. The product session (ADR-025) made the
  Monday check-in the front door, but only the midweek idea review was built.

### Part A: observability

- `API_LOG_LEVEL` (default `INFO`) configures one stream handler on the
  `derez_api` logger (`core/logging_setup.py`).
- `core/ai_metrics.py` collects one run's calls in a `ContextVar`. The OpenAI adapter
  records each call: role, provider model (`response.model`), outcome, input/output
  tokens and seconds. The review graph notes role retries and revisions; the Monday Sort
  notes its retries.
- Each endpoint run logs one summary line: kind, outcome (`ok` or `error:<Class>`),
  configured and provider models, calls, failed calls, role retries, revisions, token
  totals, `tokens_complete` (false if any successful call reported no usage), seconds,
  and safe details such as the verdict or task count.
- **Never logged:** keys, prompts, founder text, model output text, evidence. Nothing
  is persisted.
- **No costs.** The project has no configured pricing table, so the logs carry tokens
  only. A cost estimate needs an explicit, dated table set by the owner, and would be
  labelled an estimate.

### Part B: the Monday Sort (`/week/[contextId]`)

- **Inputs:** the confirmed context supplies the North Star (primary goal) and weekly
  hours; the founder lists up to 20 tasks with their own hours.
- **Arithmetic:** `domain/week_plan.py` totals everything, each pile and the overload
  with the capacity engine's `calculate`. Missing hours are "at least" bounds, never
  zeros. `POST .../week-plans/assessment` runs on every edit (debounced); the browser
  adds nothing up.
- **AI, two single calls, no LangGraph:** a second multi-agent graph would add cost
  and latency without a better answer for a short list.
  - `POST .../week-plans/estimate-guesses` asks only about tasks without hours and
    returns ranges labelled `suggestion`, `confirmation_required: true`. The page shows
    them as "Guess" and counts nothing until the founder clicks "Use N h" or types
    their own.
  - `POST .../week-plans/sort` needs every task estimated (422 otherwise, before any
    model call) and returns a `proposal` with a reason per task, plus the engine's
    totals for the proposed piles.
  - Python checks every answer: each task placed exactly once, This week within the
    hours, quarter-hour guesses in range, hour figures only from the founder's estimates
    or the engine's totals, no invented dates, percentages or links. One retry carries
    the problems back; a second failure is a 502 and nothing is shown.
  - The prompts forbid inventing deadlines, impact or dependencies.
  - **Time limits (fix, 2026-12-04):** each step (guess or sort, validation retry
    included) has an 80 s deadline (`ReviewLimits.plan_deadline_seconds`). Each model
    call gets `min(call timeout, time left ÷ the client's attempts)`, because the OpenAI
    SDK's `timeout` applies per attempt and it retries once by itself
    (`API_REVIEW_MAX_RETRIES`). So a step ends, with the API's own 504 "took too long",
    before the web stops waiting at 100 s. Before this, one step could run about 160 s
    and the web's cut-off hid the API's answer. The page also turns a browser request handler that
    fails in transit into a message (previously the page crashed) and, after 15 s, says
    the wait is bounded.
- **Founder control:** guesses are never applied by themselves; the AI's piles are
  suggestions the founder moves freely ("You moved this. GPT-6 Luna suggested Later.");
  "I'll sort it myself" skips the AI. "This is my week" is the explicit approval and is
  enabled only when the current totals say This week fits. Nothing is stored.
- **Hand-off to a review:** the accepted week, or a Later/Drop card's "Not sure? Get a
  full second opinion", links to `/review/[contextId]?from=monday`. Task titles are the
  founder's business data, so they never go in a URL (history, logs, shared links).
  Instead the link's click writes a one-time hand-off to the tab's `sessionStorage`,
  keyed by context id (`lib/review/prefill.ts`). The review reads it once after
  hydration, deletes it, and ignores it if it is malformed or older than 30 minutes; the
  values are re-validated and the API validates them again on submit. If it is missing
  (reload, new tab, expired, storage blocked), the review says so and opens empty. No
  server state, no new infrastructure; the review itself is unchanged.
- **Trade-offs:** no saved weeks (planned with persistence); the date check is a pattern
  list, so unusual date wording could slip through; the hand-off works in the same tab
  only. The AI steps have only been tested with a fake model, not live.

## ADR-027: Challenge and reconsideration (M3.2) and the founder's decision (M3.3), in memory

- **Status:** requested by the owner in one pass (2026-12-04); built locally, awaiting
  review. Not run against a live model yet.
- **Context:** A review ended in a proposal the founder could neither argue with nor
  act on. The owner asked for a real challenge-and-reconsider step on the existing
  LangGraph architecture, and an explicit founder decision kept apart from the AI's
  verdict, without a database.

### Review sessions

- `POST .../initiative-reviews` now returns `review_id` and keeps the review (request,
  capacity assessment, role outputs) in `InMemoryReviewStore`
  (`infrastructure/review_store.py`, bounded to 500, lock-protected). Lost on restart;
  each server worker has its own copy. The UI says so.
- The server keeps the review so a challenge is weighed against what the AI actually
  said. A client cannot send back an altered recommendation or capacity figures.
- `GET .../initiative-reviews/{review_id}` returns the session; the review page keeps
  `?review=<id>` in its URL (an opaque id, no business data) to restore it after a
  reload or coming back. A review is only reachable under its own context.

### M3.2: reconsideration

- **Graph (`orchestration/review/reconsider.py`):** Challenge assessor → Reconsider →
  Verifier → `validate`, with at most one revision. It reuses the review's data document,
  `RecommendationDraft`, the capacity and text rules, the Verifier prompt (plus a
  reconsideration addendum) and the deadline budget (`make_caller`, extracted from the
  review graph). That is 3 model calls, at most 5, plus one assessor retry. No second
  platform.
- **Not an automatic change:** `review_rules.check_reconsideration` rejects a changed
  verdict unless at least one *material* point is not contradicted by the data, and
  requires the changed reasoning to be named. A change resting only on unverified
  claims cannot claim low uncertainty. The Verifier is asked to block a verdict moved
  for no material reason.
- **Verified vs unverified:** the model cannot check the outside world. Each point is
  `consistent_with_data`, `contradicted_by_data` or `unverified_claim`, checked against
  the confirmed context, commitments and capacity facts only, and the UI says exactly
  that. Evidence from the challenge is cited as source `founder_challenge`, which the
  original review may not use.
- **Hours:** the stored capacity assessment is reused; a challenge never recomputes it.
  A DO that does not fit is still rejected by `check_recommendation`. To change an
  estimate, the founder changes their answers and runs a new review.
- **Injection and fabrication:** the challenge travels in the data document, never the
  instructions, and is flagged when it reads like an instruction. The same checks as the
  review apply: no invented hour figures, percentages or links.
- **Bounds:** at most 2 successful challenges and 4 attempts per review (failures count),
  one at a time (409 `review_busy`), none after a decision (409 `decision_recorded`),
  then 409 `challenge_limit`. Each run has the review's deadline and is logged as a
  `reconsideration` run (verdict and whether it changed; no text).

### M3.3: the founder's decision

- `POST .../{review_id}/decision` (no model call). The founder accepts the AI's latest
  proposal or picks DO / DEFER / DROP. It is an override if the verdict, or for DO the
  paused work, differs from the AI's, and an override needs a reason (422 `reason`).
- `domain/decision.py` (pure) computes the decided week with `capacity.calculate`:
  kept existing work plus the initiative for DO. `fits` only when every estimate is
  known and it fits; otherwise `over` or `unknown`, never shown as feasible. A DO that is
  not `fits` needs `acknowledge_over_capacity` (422 otherwise) and is recorded as such.
  The sentence shown with it is worded by code.
- The decision is a separate object (`kind: "founder_decision"`, `decided_by:
  "founder"`, `status: "recorded"`) beside the unchanged AI proposals, records the
  original and latest AI verdicts, and is final for the review (409 on a second one).
- Nothing else changes: paused work is the founder's plan, not an action, and no
  calendar, task list or tool is touched.

### Trade-offs

- In-memory only, by the owner's instruction: a restart loses reviews and decisions,
  and the page says so when `?review=` no longer resolves.
- "Verified" means consistent with what the founder entered, not externally checked.
- Playwright cannot reach a real review (its API has no model), so the challenge and
  decision flows are tested in the API with a fake model and in the browser only for the
  restore-a-lost-review path.

## ADR-028: Groq as the default AI provider, OpenAI optional, no automatic fallback

- **Status:** requested by the owner (2026-12-04); built locally, not merged. Tested
  with mocked clients only; no real Groq call has been made.
- **Context:** The owner has a Groq API key and wants the AI to run on Groq, with
  OpenAI kept as an option. Paid OpenAI calls must never happen unless chosen.
- **Decision:**
  - `infrastructure/groq_model.py` implements `StructuredModel` against Groq's
    OpenAI-compatible Chat Completions endpoint (`https://api.groq.com/openai/v1`,
    through the pinned `openai` SDK). The output type is sent as a JSON schema with
    `strict: true`, which Groq enforces by constrained decoding on `openai/gpt-oss-120b`.
    The reply is still validated with Pydantic, so length, size and cross-field rules
    hold as before. Reasoning text is not requested back (`include_reasoning: false`).
  - Configuration: `AI_PROVIDER` (`groq` or `openai`), `AI_MODEL` (default
    `openai/gpt-oss-120b` on Groq; `API_REVIEW_MODEL` on OpenAI), `GROQ_API_KEY` and
    `OPENAI_API_KEY`. With `AI_PROVIDER` unset, a Groq key selects Groq, otherwise OpenAI
    (the behaviour before this change).
  - **No fallback.** Only the selected provider's key is read. If Groq is selected and
    its key is missing, AI is off even when an OpenAI key is set. If a Groq call fails,
    the founder sees the error; it is never retried with OpenAI.
  - `StructuredModel` gains a `provider` name, so `/ai/status` and the review page say
    where founder text is sent ("Groq" or "OpenAI"). The web app shows
    `openai/gpt-oss-120b` as "GPT-OSS 120B".
  - A test checks that every contract's strict schema uses only keywords Groq's strict
    mode documents (objects, arrays, enums, `anyOf`, `$defs`/`$ref`).
- **Trade-offs:** Groq's free tier has per-minute and per-day token limits. A review
  makes five to seven calls in under a minute, so a limit can stop it; the founder then
  sees "rate limiting" and nothing is saved. `openai.lib._pydantic.to_strict_json_schema`
  is an SDK internal, safe only because the SDK version is pinned exactly.

## ADR-029: The Monday Sort as a four-agent graph, and sharper goal questions

- **Status:** requested by the owner (2026-12-04); built locally. Tested with a fake
  model only; no real model call has been made. Supersedes the sort half of ADR-026
  (the time guess stays one checked call).
- **Context:** The owner wants to see how the four AI agents reason about the week, and
  says the setup should ask about the goal more precisely, not only about hours. The
  single "sorter" call could not honestly show four agents' thinking.
- **Decision:**
  - `sort_week` is now a LangGraph `StateGraph` with the review's shape:
    `prepare → analyst → strategist → skeptic → sorter → verifier → validate`, with one
    revision (`revise → sorter`) when validation finds problems. Ravenclaw (Analyst)
    reads the load, Slytherin (Strategist) links every task to the goal (direct,
    indirect or none), Gryffindor (Skeptic) argues for doing less and names the tasks
    that can safely wait or go, the team answer places every task and writes a
    "let it go" note, and Hufflepuff (Verifier) audits the answer.
  - Each role has its own strict contract (`orchestration/week_plan/contracts.py`) and a
    role-level check: ids must be real (and complete for the strategist), and no role may
    write an hour figure, date or percentage that is not in the data. `validate` keeps
    every rule from ADR-026 (every task placed once, This week fits, no invented figures)
    and adds the verifier's blocking findings. A second failure returns no proposal.
  - The sort response adds `team` (each role's findings), `letting_go`, `trace` and
    `revisions`. The page shows what each agent wrote, in the order they ran, then what
    code checked. While the sort runs it shows the agents taking part, without claiming
    which one is running at that moment.
  - The sort uses the review's time limits (40 s a call, 150 s in all); the web waits up
    to 175 s, as for a review.
  - The strategic context gains three required answers: `goal_baseline` (where the
    founder stands today), `goal_why` (why it matters now) and `main_blocker` (the
    biggest thing in the way). Every AI role receives them. (`goal_why` was replaced in
    ADR-030.)
- **Trade-offs:** A sort now makes five to seven model calls instead of one or two, so
  it is slower and uses more of Groq's free-tier limits. Three more required setup
  questions make onboarding longer, in exchange for answers the agents can actually use.

## ADR-030: Six research-backed setup steps, one typeface, a quieter agent panel

- **Status:** requested by the owner (2026-12-05); built locally, awaiting review. Tested
  with a fake model only.
- **Context:** The owner asked for fewer, sharper setup questions grounded in what
  actually decides whether early startups live or die, and said the agent panel looked
  low-end: too much text, quote marks everywhere and a weak font. They also asked for
  every page to feel high-end.
- **Decision:**
  - Setup is six steps, each about one thing research ties to startup survival:
    1. company (unchanged);
    2. customer: `customer_problem`, who has the problem and how they cope today (no
       market need is one of the two most common failure reasons in CB Insights'
       post-mortems);
    3. proof: `evidence`, what people have done, not said (Fitzpatrick, *The Mom Test*);
    4. number: goal, today's figure and date (Paul Graham on one number);
    5. fuel: `runway` plus weekly hours (running out of cash is CB Insights' top reason);
    6. risk: the biggest thing likely to stop them, and what they have chosen not to do
       (premature scaling, Startup Genome).
  - `customer_problem`, `evidence` and `runway` are required, at most 300 characters,
    and reach every AI role. `goal_why` is removed. Other goals move to the draft editor
    only. Each step shows one short line on why it matters, with its source.
  - Two typefaces replace Geist, Geist Mono and Instrument Serif: Bricolage Grotesque
    (optical size and width axes) for headings and big numbers, set bold, and Inter
    (optical size) for reading text. Capitals mark emphasis only, through two utilities:
    `kicker` for section labels and `caps` for buttons and pill links, plus DO / DEFER /
    DROP and the pile badges. Everything else stays in sentence case. The capitals are
    CSS, so accessible names and tests read the words as written.
  - The Monday Sort's agent panel shows each agent's one-line finding, with the reasoning
    folded away. The skeptic's hard question is set off with an icon, not quote marks.
    The idea review folds evidence, assumptions and checks into one "full reasoning"
    drawer.
- **Trade-offs:** Three new required answers replace one, so setup asks for a little
  more, grouped into fewer screens. Answers saved before this change no longer load, but
  storage is in memory only, so nothing persists across restarts anyway. Folding
  reasoning away means founders must open it to read it; the one-line findings stay
  visible.
- **Sources:**
  - [CB Insights, top reasons startups fail](https://www.cbinsights.com/research/startup-failure-reasons-top/)
  - [Startup Genome, premature scaling](https://startupgenome.com/insights/premature-scaling-a-deep-dive)
  - [Paul Graham, Startup = Growth](https://paulgraham.com/growth.html)
  - [Paul Graham, Default Alive or Default Dead?](https://paulgraham.com/aord.html)
  - [The Mom Test, summary](https://mtlynch.io/book-reports/the-mom-test/)

## ADR-031: Week-first setup, reasoning in the open, and Gemini as a provider

- **Status:** requested by the owner (2026-12-05); built locally, awaiting review. Tested
  with fake models only; no live Gemini call has been made.
- **Context:** The owner found the AI answers shallow ("no depth in thinking about how you
  come to a conclusion") and the setup questions out of step with what the product is: a
  weekly planner for a company's time. They asked whether Groq was the cause and offered
  Gemini. The shallowness came mostly from our own settings: every prompt asked for one
  to three sentences, text fields were capped at 300 and 700 characters, reasoning effort
  was `low`, and the panel folded what reasoning there was behind "Show the reasoning".
- **Decision:**
  - **Setup is week-first.** Six steps: company (unchanged), goal (`primary_goal`,
    `goal_baseline`, `goal_deadline`), focused hours this week, what is already booked
    (`booked`, up to 8 lines, optional), this week's hard deadlines (`week_deadlines`, up
    to 5, optional), and what the founder keeps putting off and why (`putting_off`,
    required) with what they decided not to do. `customer_problem`, `evidence`, `runway`
    and `main_blocker` are removed (they supersede part of ADR-030). Every answer reaches
    every agent. Hour figures and dates the founder writes in these answers may be
    restated by the agents; nothing else.
  - **The agents reason, and show it.** Prompts frame tasks as the company's work and ask
    for operator-level reasoning: the gap from baseline to goal, the bottleneck,
    opportunity cost, second-order effects, what must be true, and disagreement where the
    data supports it. Generic advice is named as a failure. New output fields: Ravenclaw
    `pressure_points` (where the week breaks); Slytherin `bottleneck` and `reasoning` (the
    chain to the goal); Gryffindor `challenge` (where it disagrees) and, per cut,
    `risk_if_wrong`; the team answer `reasoning` (numbered steps) and `watch_for`
    (signals that should change the plan). Text fields allow 1,200 characters and short
    ones 400. Every new text passes the same hour and date checks as before.
  - **Defaults for depth:** reasoning effort `medium`, 8,000 output tokens per call,
    60 s per call and 240 s per run. The web waits 265 s for a sort or review.
  - **The panel leads with the reasoning:** the bottleneck, the week's focus, the
    numbered steps, "let it go" and "change the plan if", then each agent's argument
    open on the page. Per-task notes fold away under "Task by task".
  - **Gemini** (`AI_PROVIDER=gemini`, `GEMINI_API_KEY`, default `gemini-3.8-flash`,
    `google-genai==3.7.0`) joins Groq and OpenAI behind `StructuredModel`. It sends the
    output type as `response_json_schema` and validates with Pydantic. Gemini decides
    how long to think, so the effort setting is not sent. Same rules as ADR-028: only the
    selected provider is called, never a fallback. Groq stays the default.
- **Trade-offs:** Longer answers mean more tokens and slower runs (about one to two
  minutes) and use free-tier limits faster. Removing the customer, proof and runway
  questions loses context the idea review used; the founder can still write it into
  their goal or what they put off. Gemini's model names change often: `AI_MODEL` chooses
  a newer one, and the adapter's first live call should be made with the owner present.
- **Sources:**
  - [Gemini API, structured output](https://ai.google.dev/gemini-api/docs/structured-output)
  - [Gemini API, pricing and free tier](https://ai.google.dev/gemini-api/docs/pricing)
  - [google-genai on PyPI](https://pypi.org/project/google-genai/)

## ADR-032: Four connected setup steps, agents that talk like colleagues

- **Status:** Proposed (built locally, awaiting the owner's review), 2026-12-06.
- **Context:** Founders found six setup steps too many, and it was not clear why each
  question was asked or how one answer related to the next. The live Gemini test sort
  (ADR-031) showed the agents pasting whole lines of founder text ("around your Part-time
  job Thursday and Friday") and Hufflepuff approving without engaging Gryffindor's
  objection. `gemini-2.5-flash` is retired; `gemini-3.8-flash` ran the test sort.
- **Decision:**
  - **Four steps, each built on the last:** Your company (name, product, stage, team) ->
    Your goal (the one result and where you are today) -> Your week (focused hours, what
    is booked, hard deadlines) -> Putting off. Each step opens with a line built from the
    answers before it ("Pawtrail is pre-seed. What is the one result it needs next...",
    "Getting from 6 paying walkers to 20 paying walkers takes time...") and says "Why we
    ask" in one line: how the answers change the sort.
  - **The thread:** the dark panel beside setup shows one dot per step; a finished step
    shows its recap (company · stage · team, baseline -> goal, hours · bookings ·
    deadlines, what is put off). Small screens get the same as a row of chips.
  - **Optional detail moves to the draft editor:** the goal's deadline, other goals and
    what is ruled out are asked beside their step on the draft page, not in setup. The
    API contract is unchanged; these fields stay optional.
  - **Prompts:** agents tie every point to the goal, deadlines and bookings, but refer to
    them naturally ("the pilot demo", "your part-time job") and quote exact words only
    for numbers and task titles. Hufflepuff's summary must name Gryffindor's strongest
    objection, say whether the sort answers it, and name one assumption to check.
  - **Gemini default model** is `gemini-3.5-flash-lite`. `gemini-3.8-flash` was tried
    first; on 6 December it could not finish Ravenclaw's call inside a 90-second
    deadline (Gemini answered 504), while `gemini-3.5-flash-lite` ran the whole sort in
    26 seconds, every call first time. The effort setting now reaches Gemini as its
    thinking level, and a missed deadline (504) is reported as a timeout and not
    retried.
- **Trade-offs:** Fewer questions in setup means a founder who never opens the draft
  editor gives no goal deadline or constraints; the agents already treat both as
  unknown. The lead lines are deterministic templates, not AI, so they read plainly but
  never invent anything.


## ADR-033: Each named agent follows its own structure.md

- **Status:** Proposed (built locally, awaiting the owner's review), 2026-12-06.
- **Context:** Ravenclaw, Slytherin, Gryffindor and Hufflepuff each had two prompts (the
  Monday Sort and the idea check) spread across two `prompts.py` files. Nowhere said, in
  one place, what each agent is for, how it reasons and what it must never do, so their
  rules drifted between the two jobs (Hufflepuff's idea-check prompt never named its
  `findings` field, and neither verifier prompt named a finding's `detail`).
- **Decision:** each agent has `orchestration/agents/<agent>/structure.md` with a title,
  an identity paragraph and five sections: Place in the team, Working rules, Never,
  Monday Sort and Idea check. The file is the instruction, not a description of it:
  `rules_for(agent, job)` sends the whole file minus the other job's section, after the
  shared ground rules. The team answer, the time guesser and the reconsideration steps
  are not named agents and stay in `prompts.py`. The files ship as package data.
- **Guards:** a file missing a section stops the API at import; tests check that every
  file loads for both jobs, never leaks the other job's section, names every field its
  answer must fill, and is what the prompts send.
- **Trade-offs:** the shared parts (identity, rules, limits) are sent in both jobs, a few
  hundred tokens more per call than the old prompts. Editing a markdown file now changes
  live behaviour, so prompt changes still need tests and review like code.

## ADR-034: Claim discipline after the first live run with agent rule files

- **Status:** Proposed (built locally, awaiting the owner's review), 2026-12-06.
- **Context:** The first live sort on the agent rule files (ADR-033) was fast and its
  hour maths was right, but Gryffindor invented customer feedback ("none of them
  mentioned the logo") and stated a guess as fact ("the current system supports the
  demo"), Ravenclaw put a Friday demo "before" a Thursday-and-Friday job, Hufflepuff
  checked only the team's draft and missed all three, two answers wrote hour totals as
  words, and one kept task had no real trade-off behind it.
- **Decision:**
  - **Four kinds of statement** in the shared ground rules: founder facts, code facts
    (restated in digits), inferences (worded as inferences) and unknowns. Nothing about
    what customers, users or anyone else said, thought or did unless the data says it.
  - **Hufflepuff audits every agent's material claims**, not only the draft. A bad claim
    in an agent's findings is a warning the founder sees; the same claim in the draft is
    blocking and sends it back. No contract changed.
  - **Gryffindor** names the agent and claim it disputes and looks hardest at work kept
    on a weak justification. The team answer must answer the case against any task it
    keeps that was rated indirect or none, or that Gryffindor argued to cut.
  - **Grounded, not padded:** per-item sentence counts are replaced by "name the
    evidence and the trade-off".
  - **Code checks:** hour figures written as words ("twelve hours", "eight-hour",
    "two and a half hours") are checked like digits, so valid totals pass and invented
    ones are sent back. A schedule check flags "A before/after B" when the founder's own
    weekdays make that order impossible. Hufflepuff's summary is held to the same checks.
- **Trade-offs:** the schedule check is deliberately narrow (two of the founder's dated
  commitments named in one sentence, with "before" or "after" between them) so it does
  not reject correct sentences. A role that fails a check twice still rejects the sort.
  Unsupported claims about customers can only be caught by instruction and by
  Hufflepuff, not by code.

## ADR-035: The founder's words decide what matters; hours decide what fits

- **Status:** Accepted, 2026-12-07.
- **Context:** Founders found the sort ranked tasks by size: five hours of "learn agent
  code" read as a priority, while "Julie's task", a promise, and the gym were treated as
  distractions. Setup answers were sent but not weighed, and short titles ("gym",
  "soccer", "go") were taken literally or ignored.
- **Decision:**
  - **Each task carries the founder's words:** an optional one-line note (at most 200
    characters) and a must-do pin. Both go to every agent as `founder_note` and
    `must_do_this_week`.
  - **Ravenclaw reads every task first:** `readings` gives one plain reading per task, a
    kind (company, personal, promise or unclear) and a question when the title is too
    vague. Code checks that every task is read exactly once. The page shows the reading
    and the question; an answer joins the task's note for the next sort.
  - **An order of weight in the shared rules:** the founder's words, then deadlines and
    promises, then the goal, then the founder's own life. A big task is not an important
    one; a personal task or a promise is never dropped only because it does not move the
    goal; a task read as unclear is never dropped.
  - **Code keeps the pins:** a sort whose pinned tasks alone exceed the week is refused
    before any model call, and an answer that moves a pinned task is sent back.
  - **Free tiers first:** with no `AI_PROVIDER`, a Gemini key selects Gemini (free tier,
    `gemini-3.5-flash-lite`), then Groq, then OpenAI. An explicit `AI_PROVIDER` still
    wins, and there is still no fallback between providers.
- **Overloads are waited out (2026-12-07):** the first live sort on this change failed
  twice when Gemini answered 503 "overloaded" mid-sort. The SDK now retries three times
  (`API_REVIEW_MAX_RETRIES` defaults to 3), with Gemini waiting about 2, 4 then 8 s.
  Because each call's time limit is the step's time left divided by the attempts, a
  call now gets a quarter of the time left rather than half; the lite default answers in
  under ten seconds, so this only bites with a much slower model.
- **One broken sentence no longer sinks the sort (2026-12-07):** the next live run was
  rejected because Gryffindor broke a text rule twice. Now, after the one retry, code
  removes the sentences in Ravenclaw's, Slytherin's or Gryffindor's findings that break
  a figure, date or schedule rule (dropping a cut whose whole case breaks one), and
  keeps the answer if what is left passes every check and the contract. If a required
  line would be empty, the sort is rejected as before. The team's draft and Hufflepuff
  are not trimmed: their failures still reject. The log records only the count.
- **House names are the data keys:** Hufflepuff flagged Gryffindor for writing
  "Slytherin" where the data says `strategist`; the shared rules now map each house name
  to its key. The run after both fixes completed in 48 s on `gemini-3.5-flash-lite`:
  the promise and the gym kept, the course and logo moved to Later, and "Go" kept with
  a question.
- **Trade-offs:** one more field in Ravenclaw's answer (a few hundred output tokens). A
  pin is absolute for the AI but not for the founder, who can still move the task by
  hand. Whether an agent weighed a note well is judged by Hufflepuff and the founder, not
  by code.

## ADR-036: Deploy on Vercel as one project; durable setups in a private Blob store

- **Status:** Superseded in part by ADR-040. Blob storage remains accepted; the original frontend routing is historical.
- **Context:** The app needs a public link. The API kept setups and reviews in
  process memory (ADR-005), which only works with one long-running process. Vercel runs
  functions on Fluid compute, which can start more than one instance, so a setup made on
  one instance could be missing on the next click. The owner's Vercel account was
  available; a separate container host was not.
- **Decision:**
  - **One Vercel project, two services** (`vercel.json`): the the former frontend framework app is public; the
    Django app has no public route and is reached only through a service binding that
    Vercel injects as same-origin deployment rewrites. The architecture is unchanged: the browser talks to
    the web app, the web app's server talks to the API.
  - **`API_STORAGE=blob`** stores setups and reviews in a private Vercel Blob store as
    append-only versions (`contexts/<id>/<version>.json`, `reviews/<id>/<sequence>.json`).
    Nothing is overwritten, so no cache can serve an old copy, and creating the next
    version fails if another request created it first, which keeps the compare-and-set
    rules of the in-memory stores. Records are serialised with Pydantic's `TypeAdapter`
    over the domain dataclasses, so the domain has no storage code.
  - **Memory stays the default** for local runs, tests and single containers.
  - The Blob credential is injected by Vercel when the store is connected; code never
    reads or logs it. The Gemini key is added by the owner in the dashboard.
- **Consequences:** Setups survive restarts and instance changes on the deployment. Each
  read lists a record's versions and fetches the newest (two Blob operations), which is
  fine at demo traffic. This is not Milestone 4's database: there are still no accounts,
  and the random id in the link remains the only key to a setup. The UI no longer says
  data is lost on restart; it says there are no accounts and the link is the key.

## ADR-037: A dark monochrome theme with one shared WebGL dot scene

- **Status:** Accepted, 2026-12-08.
- **Context:** The owner found the 3D landing laggy, not interactive enough and present on
  one page only, and asked for a minimal black theme with transitions (reference: a
  black page where a form dissolves into an animated white dot matrix). The lag came from
  three sources: Canvas 2D dot fields ray-marched on the CPU, a three.js scene with
  transmission glass and shadows, and CSS blur on top of both.
- **Decision:**
  - **One WebGL 2 canvas for the whole site**, mounted once in the root layout
    (`components/scene`). It draws a point cloud and morphs it from one page's form to the
    next on navigation: the week box with its task slabs on the landing and the Monday
    Sort, rings on How it works, a cube on setup, an octahedron on reviews, a torus in the
    demo. Text-heavy pages keep the form small and dim at the bottom right
    (`lib/scene/shapes.ts`, tested).
  - **Interactive:** the cursor pushes the dots aside and moves a dissolve line; to its
    right the form snaps to a pulsing screen grid. A click on empty space scatters the
    dots. Scroll turns the form and fades the hero form out.
  - **Cheap by construction:** no three.js (three, @react-three/fiber and @types/three are
    removed). Points are sampled once on the CPU; every frame is one draw call. It drops
    to fewer points and a lower pixel ratio after repeated slow frames, pauses in a hidden
    tab, draws still frames under reduced motion, and is absent on software WebGL.
    The remaining dot fields ray-march on the GPU at 30 fps and pause off screen.
  - **Dark monochrome tokens:** the token names stay; their values become black
    surfaces, white text and a white accent with white pill buttons. Only the verdicts
    keep colour (green This week, yellow Later, red Drop). Headings use Geist.
  - **Page transitions** use React's `<ViewTransition>`: the old page fades and blurs
    out, the new one rises in. Reduced motion turns them off.
  - The CSS week box in the Monday Sort and the review follows the cursor and can be
    dragged to turn.
- **Consequences:** Every page measured 60 fps (worst frame 17 ms) on an Apple GPU, and
  the browser test run is much faster than with the three.js scene. Browsers without
  hardware WebGL 2 see the same pages with no background form. The visuals are
  decorative: they are hidden from assistive technology and never take a click from a
  control.

## ADR-038: A busy Gemini model hands the call to a backup Gemini model

- **Status:** Accepted, 2026-12-09.
- **Context:** The first live sort on the deployed site failed. The run log shows the
  first four calls answered in 5 to 12 seconds each. Then `gemini-3.5-flash-lite` started
  answering 503 ("high demand"). Each call retried the same model up to four times with
  growing waits, so one call took 28 seconds and the next 33, and after two minutes and
  seven calls the founder saw "Gemini is overloaded". Gemini's overloads and free-tier
  quotas are per model: another Gemini model usually has capacity at the same moment.
- **Decision:**
  - `GeminiStructuredModel` takes backup models (`AI_BACKUP_MODELS`, comma-separated;
    default `gemini-3.6-flash`; empty turns it off). A 503, or a 429 (that model's
    quota), from a model with a backup gets one quick retry; then the same call goes to
    the next model, with the full retries.
  - A model that answered busy is skipped for 60 seconds by every request on that server
    instance, so the rest of a sort does not meet the same overload call after call.
  - Backups think at the low level when the configured effort is medium or high, so the
    hand-over saves time instead of costing it.
  - Other errors (a bad key, a 500, a timeout, an invalid answer) never reach a backup.
    A backup that cannot answer at all (an unknown model id) reports the original
    overload, so the founder is told the real reason.
  - Each call records which model answered. The sort, guesses, review and challenge
    results name the model or models that produced them, and the page shows them
    ("Gemini 3.5 Flash Lite + Gemini 3.6 Flash").
  - This is not a fallback between providers: ADR-028 and ADR-031 stand. Only Gemini is
    called, with the founder's one key.
- **Consequences:** A busy period costs about three seconds and a hand-over instead of up
  to half a minute per call, and a sort finishes unless both models are busy at once.
  Answers can mix two models within one sort. The backup's quality was not measured
  against the main model in a live run before this shipped, and its name may need
  updating when Google retires it: `AI_BACKUP_MODELS` changes it without a code change.


## ADR-039: Django is the HTTP layer

- **Status:** Accepted. Applies to the API wherever earlier ADRs name the web framework;
  the layering, the error envelope and every URL and JSON shape are as they were.
- **Context:** The team wanted the backend on Django. Only the HTTP edge depended on
  the web framework: `domain/`, `orchestration/` and `infrastructure/` are plain Python, and
  `schemas/` are Pydantic models.
- **Decision:**
  - Django is used for routing and request handling only: no ORM, database, sessions,
    admin, templates or static files. `django_settings.py` is a few lines.
  - Pydantic stays the validation layer, so request limits, messages and the field-level
    error envelope are unchanged. A view reads its body with `parse_body`, which raises
    `InvalidRequestError`, and returns a Pydantic model.
  - Each endpoint is declared once as an `Endpoint` in `api/routing.py`. The URL patterns
    and `/openapi.json` are generated from that list. `/docs` serves Swagger UI. Both are
    off when `API_ENV=production`.
  - `ErrorEnvelopeMiddleware` maps domain, model and validation errors to the envelope
    through `process_exception`. Unknown routes and wrong methods use the same envelope.
  - `create_app()` returns a WSGI `Application` that puts its services in each request's
    environ. Tests build several differently wired apps in one process, which a module
    global could not do.
  - The development server is `python manage.py runserver`; production runs Gunicorn
    with one worker and eight threads, because stores are in memory and a review blocks
    for minutes.
  - Access-log redaction filters `django.server` and `django.request`.
- **Trade-offs:** Django has no built-in typed request parsing or OpenAPI, so
  `api/http.py` and `api/routing.py` provide them (about 250 lines). A path id and a
  body that are both invalid report the path error first. Handlers are synchronous and rely on server threads, as before. The tests use a
  small `ApiClient` on Django's test client.

## ADR-040: Vite React SPA with browser routing and same-origin API forwarding

- **Status:** Accepted. Supersedes ADR-002, ADR-008, ADR-009, ADR-011, ADR-013, the frontend-serving parts of ADR-021 and ADR-024, and the service-binding part of ADR-036.
- **Context:** The completed frontend is a Vite-built React application using React Router. It runs in the browser and emits static files, so it has no frontend server process that can make private backend calls.
- **Decision:** `frontend/` owns presentation and browser routing; `backend/` remains the Django service for contracts, rules, persistence and AI workflows. Browser API calls use relative paths. Vite forwards `/health`, `/ai` and `/strategic-contexts` during development and Playwright runs. Production must provide equivalent ordered same-origin rewrites to Django before the SPA fallback. `VITE_API_BASE_URL` is allowed only for an intentional public direct API origin and requires a restricted Django CORS policy. Secrets remain backend-only.
- **Testing:** Frontend lint, typecheck, unit tests and Vite build run separately from backend Ruff, mypy, pytest, audit and health checks. Playwright starts Django and Vite preview processes on dedicated ports.
- **Trade-offs:** Static hosting is simpler and React Router controls navigation, but private service bindings are unavailable to browser code. Same-origin API routes are public HTTP endpoints and need normal authentication, rate limiting and input validation as the product matures. Split-origin hosting adds CORS configuration and embeds the public API origin in the frontend bundle.

## ADR-041: Explicit per-run Groq or Gemini selection

- **Status:** Accepted (2026-12-16).
- **Context:** Groq's minute/day limits can stop a multi-call review, while both Groq and
  Gemini keys may already be configured. Restarting the backend to change providers loses
  process-memory contexts and makes recovery worse.
- **Decision:** Django builds every configured provider once at startup. `/ai/providers`
  exposes only safe ids, display names and model ids. The Review and Monday Sort pages
  show a Groq/Gemini selector when both are available and store only that id in browser
  `localStorage`. The four model-backed requests send `X-AI-Provider: groq|gemini`.
  Django validates the allowlist and chooses its server-held model; API keys and arbitrary
  model ids never cross the boundary. Restores, decisions, capacity and deterministic
  week totals carry no provider header. `AI_PROVIDER` remains the no-header/default choice,
  and `GROQ_MODEL`/`GEMINI_MODEL` configure models independently.
- **Trade-offs:** Switching providers is deliberate, not an automatic fallback, so the
  founder knows where their text goes. A challenge may use a different provider from its
  original review if the founder switches first. The process-local abuse limit still spans
  both providers, and completed results continue to name the model that actually answered.

## ADR-042: Server-advertised per-role AI routing

- **Status:** Accepted (2026-12-16). Supersedes ADR-041's one-provider-per-run UI while
  retaining its no-silent-fallback and server-side-key rules.
- **Context:** One provider can be rate-limited or better suited to one job than another.
  A review already names stable semantic roles, and retries/revisions keep the same role.
- **Decision:** Django builds an immutable catalog of configured model adapters for Groq,
  Gemini, OpenAI, OpenRouter and Cloudflare Workers AI. `/ai/catalog` returns only opaque
  option ids and safe provider/model labels. The React **Choose the AI team** board assigns
  one option to each of nine roles and stores only that validated map in local storage.
  Model-backed requests send the compact map in `X-AI-Routes`; Django rejects unknown
  roles, unknown options, duplicate/malformed JSON, oversized headers, and ambiguous use
  with the legacy provider header. A `RoutedStructuredModel` delegates at the existing
  `StructuredModel.generate(role=...)` seam, so graph logic, retries and deterministic
  validation stay unchanged. Unspecified roles use the server default for compatibility.
- **Security:** Credentials, account ids and base URLs stay in backend settings. The
  browser cannot supply an arbitrary model, URL or key. Provider/model metadata and actual
  models used may be logged; prompts, founder text, output and credentials are not.
- **Trade-offs:** A mixed team is more flexible but more complex to explain and can use
  several providers in one run. The board groups roles and offers one-provider presets.
  Cloudflare requires both a token and Account ID; a token alone produces no catalog option.
