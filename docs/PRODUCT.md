# Product

> **Built vs planned.** Every workflow and capability below is **planned** unless marked
> **[Built]**. Track progress in [ROADMAP.md](ROADMAP.md).

## Problem

Early-stage founders face more plausible commitments than they have hours: integrations,
customer requests, rewrites, partnerships. Roadmaps tend to grow because adding feels
productive and removing feels like failure. The cost of a "yes" (what it displaces) is
rarely made explicit, and optimism is easily mistaken for evidence.

## Audience

Early-stage technology startup founders, typically pre-seed or seed, often with fewer than
five people, where the founder's own weekly hours are the binding constraint.

**Agreed focus (ADR-025):** first-time founders with more to do than hours and nobody to
push back. The front door is the Monday check-in, the **Monday Sort** (pour in everything,
get one week that fits: This week / Later / Drop) **[Built locally, ADR-026]**; the second
use is checking a new idea midweek **[Built, M3.1]**. The AI can guess task durations as
ranges, which the founder confirms before any arithmetic uses them **[Built locally]**.
Saving a week is planned.

## Personality

A **constructive skeptical cofounder**. It asks hard questions because it wants the company
to succeed. It is direct but not cynical, separates evidence from assumption, and always
leaves the final decision to the founder.

## Core flow (planned)

### 0. Strategic context setup (first use)

1. The founder describes the company, goals, direction and constraints (manual entry
   **[Built]**, optionally with PDF / Markdown / plain-text uploads, planned).
2. The AI asks clarifying questions where information is missing or ambiguous (planned).
3. The founder reviews and edits the structured draft, then explicitly confirms the
   **strategic context** (current goal, weekly capacity, constraints) **[Built]**. Only
   confirmed context will be used for later reviews.

### 1. Weekly strategic review

A recurring review of all current commitments against the confirmed goal and this week's
capacity. Each commitment receives a recommendation; the founder approves, edits or rejects
each one.

### 2. New commitment review (on demand)

Triggered when something new comes up. The founder describes the proposal and its
estimated hours; the tool shows how it fits capacity and current commitments, makes the
strongest case against it, and states what would change the answer. The founder decides.

## Output: the recommendation

Each recommendation is one of:

| Verdict   | Meaning                                                                  |
| --------- | ------------------------------------------------------------------------ |
| **DO**    | Clearly advances the current goal and fits available capacity.           |
| **DEFER** | Possibly valuable, not now. Comes with a condition for revisiting.       |
| **DROP**  | Expected cost outweighs expected benefit.                                |

and always carries:

- **Evidence**: what supports it, traceable to founder input or uploaded documents.
- **Uncertainty**: what is unknown or assumed.
- **Opportunity cost**: what saying yes displaces, in hours and in goal progress.
- **Founder approval**: required before any decision is recorded as final.

Numbers in a recommendation (hours, capacity share, totals) are computed by deterministic
code, not by the language model.

## Inputs

- Manual entry (planned).
- Optional uploads: PDF, Markdown, plain text (planned). Treated as untrusted data.

## Success criteria

- **Better decisions**: founders can articulate why each commitment is DO / DEFER / DROP.
- **Time saved**: fewer hours spent on work that doesn't serve the current goal.
- **Clearer trade-offs**: opportunity cost is explicit before a commitment is accepted.

How these will be measured is an open question tracked in [ROADMAP.md](ROADMAP.md).

## Demo scenario

**LaunchPad AI** (fictional): goal of 20 beta users, 15 hours of weekly founder capacity,
and a proposal to spend 10 hours on an infrastructure migration. The interesting question
is what 10 of 15 hours (≈67% of the week) would displace.

## Explicitly out of scope (for now)

Team task management, calendar sync, financial modelling, and any autonomous action taken
without founder approval.

## What exists today

- **[Built]** Landing page introducing the product and both workflows, clearly labelled as
  an early preview. It contains one static, labelled example of the recommendation format
  using the demo inputs. It performs no analysis.
- **[Built, M2.1]** Founder intake at `/intake`: company, product, stage, team size,
  current goal and optional target date, up to three other goals, weekly capacity in whole
  hours, and up to five constraints. The API validates and structures the input into a
  draft; the founder edits it and confirms it with an explicit checkbox. No AI is involved,
  and drafts are held in memory only.
- **[Built, M2.2]** Capacity check at `/intake/[id]/capacity`, after confirmation: the
  founder lists this week's existing commitments and one proposed commitment with
  estimated hours. The API reports allocated and remaining hours, the total with the
  proposal, any surplus or shortfall, and the minimum existing work that would have to
  give way. Missing estimates are reported, never assumed to be zero. It makes no
  DO / DEFER / DROP recommendation, changes no commitment and stores nothing.
