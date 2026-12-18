<div align="center">

# DEREZZ

**Cut the noise. Keep what actually moves the needle.**

An AI-powered weekly planning and idea-pressure-testing workspace built for founders.

[![GitHub Repo](https://img.shields.io/badge/GitHub-DevAgnihotri%2FDEREZZ-0b0d10?style=for-the-badge&logo=github)](https://github.com/DevAgnihotri/DEREZZ)

</div>

---

## About DEREZZ

Most roadmaps and to-do lists grow faster than a week can hold. Founders end up carrying half-finished tasks, reacting to urgent-feeling distractions, and saying yes to ideas before checking whether they actually fit their real hours.

**DEREZZ** forces clarity. Instead of letting everything pile up, it runs your week and your new ideas through a structured four-agent review and sorts every item into three honest piles:

- **This week** — Work that fits your real capacity and directly moves the company toward its goal.
- **Later** — Good work that does not earn a slot right now.
- **Drop** — Noise, busywork, or low-leverage tasks that should be derezzed.

---

## Screenshots

### Home — Weekly Capacity at a Glance
![DEREZZ Home](docs/screenshots/home.png)

### Demo Dashboard — Monday Sort in Action
![DEREZZ Dashboard](docs/screenshots/dashboard.png)

### Log In Page — Pressure-Testing New Ideas
![DEREZZ Login](docs/screenshots/scope-cutter.png)

---

## The Grid: Four-Agent Council

Every **Monday Sort** and **Idea Check** is evaluated by four specialized agents:

| Agent | Role | What They Do |
|---|---|---|
| **TRON** | Analyst | Reads the facts—task scope, real effort, and missing estimates. |
| **CLU** | Strategist | Evaluates what actually moves the company toward its core goal. |
| **RINZLER** | Skeptic | Challenges weak justifications and argues for a leaner commitment. |
| **QUORRA** | Verifier | Audits every agent's findings so nothing slips through unchecked. |

---

## How It Works

1. **Set Your Context & Hours** — Define your company stage, current goal, and the real hours you have available this week.
2. **Monday Sort** — Drop in everything competing for your time. The four-agent council debates what earns a spot, flags unclear estimates, and proposes a realistic **This week / Later / Drop** plan.
3. **Idea Check (Scope Cutter)** — Before adding a new feature or project, test it against your existing commitments to see what it displaces and whether it is worth the trade-off.

---

## Tech Stack

- **Frontend:** React, TypeScript, Vite, Tailwind CSS
- **Backend:** Python 3.12, `derez_api` (Django + Gunicorn), multi-provider AI routing (Gemini, OpenAI, Groq)
- **Deployment:** Render (`render.yaml` Blueprint — see [DEPLOY_GUIDE.md](DEPLOY_GUIDE.md))

---

## Author

Built by **Dev Agnihotri** — [github.com/DevAgnihotri/DEREZZ](https://github.com/DevAgnihotri/DEREZZ)
