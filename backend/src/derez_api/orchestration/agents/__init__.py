"""The four named agents' working rules, one ``<agent>/structure.md`` each.

Each file is the agent's own instruction set, not a description of it: the prompt for a
job is the shared ground rules followed by the agent's file, minus the section for the
other job. Editing a file changes what that agent is told, so the file and the agent
cannot drift apart. A file missing a required section stops the API at import, and the
tests check every file. See README.md in this folder for the format.
"""

from functools import cache
from importlib.resources import files
from typing import Literal

Agent = Literal["TRON", "CLU", "RINZLER", "QUORRA"]
Job = Literal["monday_sort", "idea_check"]

AGENTS: tuple[Agent, ...] = ("TRON", "CLU", "RINZLER", "QUORRA")
JOB_HEADINGS: dict[Job, str] = {"monday_sort": "Monday Sort", "idea_check": "Idea check"}
REQUIRED_HEADINGS = ("Place in the team", "Working rules", "Never", *JOB_HEADINGS.values())


class AgentRulesError(ValueError):
    """An agent's structure.md is missing or malformed."""


@cache
def structure(agent: Agent) -> str:
    """The agent's structure.md, as written."""
    try:
        return files(__name__).joinpath(agent, "structure.md").read_text(encoding="utf-8")
    except FileNotFoundError:
        raise AgentRulesError(f"{agent}/structure.md is missing.") from None


def _sections(text: str) -> tuple[str, list[tuple[str, str]]]:
    """Split on level-two headings: the preamble, then (heading, body) pairs in order."""
    preamble: list[str] = []
    sections: list[tuple[str, list[str]]] = []
    for line in text.splitlines():
        if line.startswith("## "):
            sections.append((line[3:].strip(), [line]))
        elif sections:
            sections[-1][1].append(line)
        else:
            preamble.append(line)
    return "\n".join(preamble).strip(), [(h, "\n".join(b).strip()) for h, b in sections]


def rules_for(agent: Agent, job: Job) -> str:
    """The agent's instructions for one job: its whole file except the other job's
    section. Raises ``AgentRulesError`` if the file breaks the format."""
    preamble, sections = _sections(structure(agent))
    if not preamble.startswith("# "):
        raise AgentRulesError(f"{agent}/structure.md must start with a '# ' title.")
    headings = [heading for heading, _ in sections]
    for required in REQUIRED_HEADINGS:
        if headings.count(required) != 1:
            raise AgentRulesError(f"{agent}/structure.md needs exactly one '## {required}'.")
    other = {JOB_HEADINGS[j] for j in JOB_HEADINGS if j != job}
    kept = [body for heading, body in sections if heading not in other]
    return "\n\n".join([preamble, *kept])
