/**
 * The fixed, synthetic LaunchPad AI scenario behind the /demo prototype.
 *
 * Everything here is sample content. No AI model wrote it and none is called: the
 * "recommendations" are scripted to show what a Milestone 3 review could look like.
 * The capacity figures are constants, not calculations: they are the values the real
 * capacity API returns for exactly these inputs (see e2e/capacity.spec.ts and
 * backend/tests/test_capacity_domain.py), so the prototype never does arithmetic
 * of its own (ADR-003).
 * Type-only imports, so `node --test` can run the modules that use this file.
 */

import type { Verdict } from "@/content/landing";

export type { Verdict };

export const COMPANY = {
  name: "LaunchPad AI",
  stage: "Pre-seed",
  team: "Team of 2",
  product: "An onboarding assistant for B2B SaaS trials",
  goal: "Acquire 20 beta users in 30 days",
  constraint: "No paid acquisition before the beta",
  week: "2026-W49",
} as const;

/** Hours for the fixed scenario, as returned by the capacity API for these inputs. */
export const HOURS = {
  capacity: 15,
  committed: 12,
  remaining: 3,
  proposal: 10,
  plannedWithProposal: 22,
  shortfall: 7,
  /** Minimum existing work to pause for the proposal to fit. */
  displacement: 7,
  /** Existing work kept once that minimum is paused. */
  keptAfterPause: 5,
  /** Planned once that minimum is paused: an exact fit. */
  plannedAfterPause: 15,
} as const;

export type Commitment = { id: string; title: string; hours: number; note: string };

/** The same three commitments the browser tests enter into the real capacity check. */
export const COMMITMENTS: readonly Commitment[] = [
  { id: "onboarding", title: "Onboarding flow", hours: 4, note: "First-run experience for beta accounts" },
  { id: "interviews", title: "User interviews", hours: 5, note: "Recruit and interview prospective beta users" },
  { id: "signup", title: "Beta signup page", hours: 3, note: "Waitlist and signup for beta invitations" },
];

/** Work the sample output says to pause to make room: 4 h + 3 h = HOURS.displacement. */
export const PAUSED_IDS: readonly string[] = ["onboarding", "signup"];

/** What the founder submits for review. Every field is text, as typed. */
export type InitiativeValues = {
  title: string;
  description: string;
  whyNow: string;
  benefit: string;
  /** Estimated hours this week, as typed. */
  effort: string;
  /** Optional supporting evidence. */
  evidence: string;
};

/** The sample initiative. The scripted review is written for exactly this one. */
export const SAMPLE_INITIATIVE: InitiativeValues = {
  title: "Backend migration",
  description: "Move the API and background jobs from the current single server to a managed platform with a new database.",
  whyNow: "The current setup is getting hard to maintain, and it will need to scale after the beta.",
  benefit: "Fewer outages, faster deploys and room to grow past the beta.",
  effort: String(HOURS.proposal),
  evidence: "",
};

export type PastDecision = { title: string; verdict: Verdict; when: string; note: string };

/** Earlier decisions for the dashboard. Synthetic, like everything here. */
export const SAMPLE_HISTORY: readonly PastDecision[] = [
  {
    title: "Paid LinkedIn ads test",
    verdict: "DROP",
    when: "2 weeks ago",
    note: "Conflicts with the constraint: no paid acquisition before the beta.",
  },
  { title: "Beta signup page", verdict: "DO", when: "3 weeks ago", note: "Directly serves the beta goal." },
  { title: "Public changelog", verdict: "DEFER", when: "4 weeks ago", note: "Useful after launch, not before it." },
];

export const AGENT_ROLES = ["Strategist", "Analyst", "Skeptic", "Verifier"] as const;
export type AgentRole = (typeof AGENT_ROLES)[number];

export const AGENT_FOCUS: Record<AgentRole, string> = {
  Strategist: "Fit with the current goal",
  Analyst: "Capacity and trade-offs",
  Skeptic: "Weak evidence and risks",
  Verifier: "Consistency of the whole review",
};

export type EvidenceItem = { text: string; source: string };

export type Recommendation = {
  id: "initial" | "revised";
  verdict: Verdict;
  headline: string;
  summary: string;
  /** The trade-off in one sentence, for the ten-second read. */
  tradeoff: string;
  evidence: readonly EvidenceItem[];
  assumptions: readonly string[];
  wouldChange: readonly string[];
  notAssessed: readonly string[];
  agents: readonly { role: AgentRole; stance: string; detail: string }[];
};

const NOT_ASSESSED = [
  "The technical quality of the current backend or the new platform.",
  "The long-term cost of waiting to migrate.",
  "Hosting prices and contracts.",
  "Anything not entered in this prototype.",
] as const;

const BASE_EVIDENCE: readonly EvidenceItem[] = [
  { text: "Your current goal is 20 beta users in 30 days.", source: "Company goal" },
  {
    text: "12 of 15 hours are committed this week: onboarding flow, user interviews and the beta signup page.",
    source: "Your commitments",
  },
  {
    text: "With the migration, 22 h are planned against 15 h: 7 h over capacity.",
    source: "Capacity check (deterministic)",
  },
  {
    text: "The reasons given are maintainability and future scale, not a current problem for beta users.",
    source: "Your initiative: why now",
  },
];

export const INITIAL_RECOMMENDATION: Recommendation = {
  id: "initial",
  verdict: "DEFER",
  headline: "Defer the migration until the beta push is over.",
  summary:
    "It needs 10 h and you have 3 h free. Making room means stopping 7 h of work that recruits beta users, and nothing you have shared shows the current backend is holding the beta back.",
  tradeoff: "10 h on infrastructure would stop 7 h of beta-recruitment work.",
  evidence: BASE_EVIDENCE,
  assumptions: [
    "The current backend can serve 20 beta users.",
    "The 10 h estimate is roughly right. Migrations are hard to estimate before they start.",
    "All three current commitments help recruit beta users.",
  ],
  wouldChange: [
    "Evidence that the current backend blocks or loses beta signups.",
    "A hard external deadline for the migration, such as a provider shutting down.",
    "Beta work finishing early and freeing capacity.",
  ],
  notAssessed: NOT_ASSESSED,
  agents: [
    {
      role: "Strategist",
      stance: "Not on the goal's critical path",
      detail:
        "The goal is 20 beta users in 30 days. The migration's benefits (fewer outages, room to grow) matter after the beta, not for reaching it.",
    },
    {
      role: "Analyst",
      stance: "7 h over capacity",
      detail:
        "22 h planned against 15 h. The migration needs 10 h and 3 h are free, so 7 h of existing work would stop. These figures come from the deterministic capacity check, not from a model.",
    },
    {
      role: "Skeptic",
      stance: "The urgency is unproven",
      detail:
        "Hard to maintain and will need to scale both describe the future. Has anything broken for a beta user yet? If not, this prepares for a problem you do not have.",
    },
    {
      role: "Verifier",
      stance: "Consistent",
      detail:
        "Every figure matches the capacity check, and every claim traces to your answers. No outside data was used.",
    },
  ],
};

export const REVISED_RECOMMENDATION: Recommendation = {
  id: "revised",
  verdict: "DO",
  headline: "Do the migration now, and pause 7 h of signup-dependent work.",
  summary:
    "If the current backend blocks beta signups, the goal is stuck at its first step. The onboarding flow and the signup page cannot pay off until signups work, so pausing them costs little. Keep the user interviews.",
  tradeoff: "Pausing 7 h of signup-dependent work makes the 10 h migration fit: 15 h of 15 h.",
  evidence: BASE_EVIDENCE,
  assumptions: [
    "Your report is accurate: the current backend blocks beta signups. It has not been verified.",
    "The migration fixes the signup failure. A smaller fix might, too.",
    "The 10 h estimate holds.",
  ],
  wouldChange: [
    "A fix under 3 h that unblocks signups: then DEFER the full migration again.",
    "The signup failure turning out to have another cause.",
  ],
  notAssessed: NOT_ASSESSED,
  agents: [
    {
      role: "Strategist",
      stance: "Now on the critical path",
      detail: "Blocked signups stop the beta goal outright. Unblocking them is the most direct route to 20 users.",
    },
    {
      role: "Analyst",
      stance: "Fits if 7 h are paused",
      detail:
        "Still 22 h against 15 h unless 7 h of existing work stops. Pausing the onboarding flow (4 h) and the beta signup page (3 h) brings the week to exactly 15 h.",
    },
    {
      role: "Skeptic",
      stance: "Confirm the cause first",
      detail:
        "Try one signup yourself and read the error logs before starting. Is the whole migration needed, or one broken component?",
    },
    {
      role: "Verifier",
      stance: "Consistent; one unverified input",
      detail: "Figures still match the capacity check. The verdict now rests on your report, which is marked unverified.",
    },
  ],
};

/** Shown with the revised recommendation: why the scripted verdict changed. */
export const WHAT_CHANGED =
  "Before, nothing showed the backend affecting the beta, so the 7 h of beta work it would displace was the bigger cost. You now report that signups are blocked, so that work cannot pay off until the backend is fixed.";

export const EXAMPLE_COUNTEREVIDENCE =
  "Beta users can't sign up: the current backend times out during registration, so invited users never get in.";

export const VERDICT_MEANING: Record<Verdict, string> = {
  DO: "Commit to it this week",
  DEFER: "Revisit it later",
  DROP: "Remove it from the plan",
};
