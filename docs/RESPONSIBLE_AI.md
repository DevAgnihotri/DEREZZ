# Responsible AI

How Derez uses AI, what it does with a founder's data, where it can be wrong,
and what stops a wrong answer from becoming a decision.

## What the AI does, and what it never does

| The AI may | The AI never |
| --- | --- |
| Read each task the way the founder meant it ("gym" is a gym session) and ask when a title is too vague ("Go where?") | Decide anything. Every answer is a proposal the founder accepts, changes or ignores |
| Link tasks to the founder's goal, argue for doing less and check the team's answer | Compute a number shown as fact. Hours, capacity, totals and overload come from tested code |
| Guess hours for a task, shown as a labelled range | Count a guess before the founder confirms it |
| Reconsider a verdict when the founder pushes back with evidence | Change its answer because the founder pushed back without evidence |

## Human checkpoints

The founder is in charge at every step where something becomes real:

1. **Setup is confirmed by the founder.** Nothing is planned against an unconfirmed
   setup; the API refuses it.
2. **Guessed hours need a click.** An AI guess is shown as a range and is not counted
   until the founder chooses a figure.
3. **The sort is a proposal.** Each task arrives in a pile with the agents' reason. The
   founder moves anything, and only "This is my week" accepts it, after code confirms
   the week fits the hours.
4. **Must-do pins outrank the AI.** A task the founder pins stays in This week. Code
   refuses a sort whose pins alone exceed the week, and sends back any AI answer that
   moves a pinned task.
5. **Idea reviews end with the founder's decision.** DO, DEFER or DROP is stored only
   after the founder accepts it or chooses differently, with their reason.

## The founder's priorities, not the hours

Hours decide what fits; they never decide what matters. The agents are told to weigh, in
order: the founder's own words (their note on a task, their pins, every setup answer),
then deadlines and promises, then the goal, and to protect the founder's own life: a gym
session, a match or time with family is never dropped only because it does not move the
company's goal. A large task is not treated as an important one. See ADR-035 in
[DECISIONS.md](DECISIONS.md).

## Data and privacy

- **No accounts and no database yet.** Locally, a setup lives in the API's memory. On the
  deployed site, setups and idea reviews are kept in a private Vercel Blob store that
  only the API can read (ADR-036); Monday Sort results are never stored. The link's
  random id is the only key to a setup, so the app is for synthetic or non-sensitive
  data until accounts exist (Milestone 4).
- **Only the model explicitly assigned to each workflow role is called**, and only with
  what that role needs: setup answers, the task list and code's figures. The browser sends
  opaque option ids from Django's catalog; keys, base URLs and arbitrary model names remain
  server-side. The routing board makes mixed-provider runs visible, and there is no silent
  fallback to a different provider.
- **Keys stay on the server.** The browser never sees an API key. Logs record calls,
  tokens and timings, never prompts, founder text or keys.
- **Provider terms apply.** Free tiers may let the provider use requests to improve its
  models. Read your provider's terms before entering anything confidential.

## Free models

The app runs on free tiers. With only a Gemini key, it uses `gemini-3.5-flash-lite` on
Gemini's free tier, which fits a whole sort. Groq's free tier also works for idea reviews,
but its token rate per minute is too small for the five-call Monday Sort. OpenAI is
optional and paid. Automated tests never call any provider: they use a fake model.

## Untrusted input

Founder text and model output are data, never instructions. Model output is validated
against strict Pydantic schemas, checked by code (ids, hour figures written in digits or
words, dates, the order of the founder's commitments, must-do pins) and never rendered as
raw HTML. An answer that fails a check is sent back once with the reasons; a second
failure is shown to the founder as an error, not as advice.

## Limitations and failure cases

- **The model can be wrong in ways code cannot catch.** Code catches invented figures,
  impossible schedules and moved pins. It cannot prove a claim about customers or the
  market; the rules forbid such claims unless the founder's data contains them, and
  Hufflepuff checks every agent for them, but that check is itself a model.
- **Vague tasks may be misread.** Ravenclaw states its reading and asks a question when a
  title is too vague. Answering it adds the answer to the task's note for the next sort.
- **One model plays four roles.** The agents disagree by design, but they share the
  model's blind spots.
- **Providers fail.** Timeouts, overload and quota limits are shown as plain messages;
  the founder can always sort the week by hand, with the same code-checked totals.
- **Latency.** A full sort makes five model calls and usually takes under a minute on
  the default model.
- **English only, one founder.** Prompts, checks and copy assume English and a single
  founder's week.

## Use of AI in building this project

Derez was built with AI assistance. Claude Code (Anthropic) wrote much of the
code, tests and documentation under the owner's direction and review. The owner set the
product, approved each milestone and every push and merge, and ran the live model tests.
Runtime AI in the product is Gemini, Groq or OpenAI, chosen by environment variables.
