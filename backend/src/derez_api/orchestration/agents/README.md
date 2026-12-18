# The four agents' rules

Each named agent has one file, `<agent>/structure.md`, and that file **is** what the
agent is told. `rules_for(agent, job)` in `__init__.py` builds the agent's prompt for a
job from it, and `week_plan/prompts.py` and `review/prompts.py` put the shared ground
rules in front.

| Agent | Role | Goes | Monday Sort writes | Idea check writes |
| --- | --- | --- | --- | --- |
| TRON | Analyst | 1st | the load and where the week breaks | capacity and evidence grades |
| CLU | Strategist | 2nd | the bottleneck and each task's goal impact | fit with the goal |
| RINZLER | Skeptic | 3rd | the case for a smaller week, cuts, a hard question | objections and alternatives |
| QUORRA | Verifier | last | an audit of the team's sort | an audit of the recommendation |

The team answer (the draft sort or recommendation) and the time guesser are not named
agents; their instructions stay in the `prompts.py` files.

## Format

Every file has a `# ` title and short identity paragraph, then exactly these `## `
sections, in any order:

- **Place in the team**: what it reads and who builds on its work.
- **Working rules**: how it reasons, numbered, most important first.
- **Never**: hard limits.
- **Monday Sort**: the output fields for the weekly sort.
- **Idea check**: the output fields for checking a new idea.

For a job, the agent receives everything except the other job's section. Field names in
the job sections must match the Pydantic contracts in `week_plan/contracts.py` and
`review/contracts.py`; Pydantic validates every answer.

Keep the rules short and specific. Every line costs tokens on every call, and a rule the
model cannot act on is noise. Shared rules (untrusted input, no invented facts, code does
the arithmetic) belong in the ground rules, not here.

After editing a file, run `pytest`: the tests check every file loads and keeps its
sections.
