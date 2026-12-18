import { useCallback, useState } from "react";

import { useAuth } from "@/components/auth/auth-context";
import { logActivity } from "@/lib/company-activity";
import { Eyebrow, Icon } from "@/components/demo/ui";
import { SiteShell } from "@/components/home/shell";
import { FeatureProviderSelect } from "@/components/studio/feature-provider-select";
import { StreamProgressPanel } from "@/components/studio/stream-progress-panel";
import { DotField } from "@/components/visual/dot-field";
import { Depth, Tilt } from "@/components/visual/tilt";

interface PrdResult {
  title: string;
  executive_summary?: string;
  problem_statement: string;
  target_users: string[];
  success_metrics?: string[];
  functional_requirements: string[];
  user_stories: string[];
  acceptance_criteria: string[];
  edge_cases: string[];
  non_functional_requirements?: string[];
  out_of_scope: string[];
}

const MOCK_PRDS = [
  {
    label: "AI Invoice Chaser",
    text: "A lightweight tool for freelance designers that connects to Stripe, spots overdue invoices, and sends polite, escalating follow-up emails automatically.",
  },
  {
    label: "Founder Weekly Check-in",
    text: "A Monday morning web app where solo founders list their tasks, see their real available hours in a 3D box, and get pushback on low-impact work.",
  },
  {
    label: "Smart Support Triage",
    text: "An internal tool that reads incoming support emails, tags urgency, drafts a reply from our docs, and routes billing bugs straight to engineering.",
  },
  {
    label: "Team Standup Bot",
    text: "A lightweight Slack/web check-in where remote engineers post 3 bullets each morning and managers get a single blocker summary.",
  },
  {
    label: "Usage Billing Portal",
    text: "A customer-facing dashboard showing real-time API token usage, spend alerts, and one-click plan upgrades via Stripe.",
  },
];

function toMarkdown(prd: PrdResult): string {
  const list = (items: string[]) => items.map((x) => `- ${x}`).join("\n");
  return [
    `# ${prd.title}`,
    "",
    ...(prd.executive_summary ? ["## Executive Summary", prd.executive_summary, ""] : []),
    "## Problem Statement",
    prd.problem_statement,
    "",
    "## Target Users",
    list(prd.target_users),
    "",
    ...(prd.success_metrics?.length ? ["## Success Metrics", list(prd.success_metrics), ""] : []),
    "## Functional Requirements",
    list(prd.functional_requirements),
    "",
    "## User Stories",
    list(prd.user_stories),
    "",
    "## Acceptance Criteria",
    list(prd.acceptance_criteria),
    "",
    "## Edge Cases",
    list(prd.edge_cases),
    "",
    ...(prd.non_functional_requirements?.length
      ? ["## Non-Functional Requirements", list(prd.non_functional_requirements), ""]
      : []),
    "## Out-of-Scope Items",
    list(prd.out_of_scope),
  ].join("\n");
}

export default function PrdGeneratorPage() {
  const { company } = useAuth();
  const [prompt, setPrompt] = useState("");
  const [providerId, setProviderId] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState("");
  const [done, setDone] = useState<string[]>([]);
  const [remaining, setRemaining] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PrdResult | null>(null);
  const [copied, setCopied] = useState(false);

  const handleProviderChange = useCallback((id: string) => {
    setProviderId(id);
  }, []);

  const runPrd = async () => {
    if (!prompt.trim() || streaming) return;
    setStreaming(true);
    setError(null);
    setResult(null);
    setDone([]);
    setRemaining([]);
    setStatus("Connecting to PRD Generator...");

    try {
      const companyContext = company
        ? `${company.company_name} — Goal: ${company.goal} (${company.weekly_hours}h/week)`
        : undefined;

      const res = await fetch("/ai/prd-generator/stream", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: prompt.trim(),
          provider_id: providerId || undefined,
          company_context: companyContext,
        }),
      });

      if (!res.ok || !res.body) {
        throw new Error(`Request failed (${res.status})`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { value, done: streamDone } = await reader.read();
        if (streamDone) break;
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";

        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data:")) continue;
          const payload = JSON.parse(line.slice(5).trim()) as {
            type: string;
            status?: string;
            done?: string[];
            remaining?: string[];
            data?: PrdResult;
            message?: string;
          };

          if (payload.type === "progress") {
            if (payload.status) setStatus(payload.status);
            if (payload.done) setDone(payload.done);
            if (payload.remaining) setRemaining(payload.remaining);
          } else if (payload.type === "result" && payload.data) {
            const raw = payload.data;
            const safe: PrdResult = {
              title: typeof raw.title === "string" ? raw.title : "Product Requirements Document",
              executive_summary: typeof raw.executive_summary === "string" ? raw.executive_summary : "",
              problem_statement: typeof raw.problem_statement === "string" ? raw.problem_statement : "",
              target_users: Array.isArray(raw.target_users) ? raw.target_users : [],
              success_metrics: Array.isArray(raw.success_metrics) ? raw.success_metrics : [],
              functional_requirements: Array.isArray(raw.functional_requirements)
                ? raw.functional_requirements
                : [],
              user_stories: Array.isArray(raw.user_stories) ? raw.user_stories : [],
              acceptance_criteria: Array.isArray(raw.acceptance_criteria) ? raw.acceptance_criteria : [],
              edge_cases: Array.isArray(raw.edge_cases) ? raw.edge_cases : [],
              non_functional_requirements: Array.isArray(raw.non_functional_requirements)
                ? raw.non_functional_requirements
                : [],
              out_of_scope: Array.isArray(raw.out_of_scope) ? raw.out_of_scope : [],
            };
            setResult(safe);
            logActivity({
              kind: "prd-generator",
              title: `PRD: ${safe.title}`,
              summary: `${safe.functional_requirements.length} reqs · ${safe.user_stories.length} stories · ${safe.edge_cases.length} edge cases`,
              companyName: company?.company_name,
            });
          } else if (payload.type === "error") {
            setError(payload.message ?? "Something went wrong.");
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate PRD.");
    } finally {
      setStreaming(false);
    }
  };

  const downloadMarkdown = () => {
    if (!result) return;
    const blob = new Blob([toMarkdown(result)], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "prd.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyMarkdown = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(toMarkdown(result));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <SiteShell>
      <section className="relative overflow-hidden px-5 py-14 sm:py-20">
        <div className="pointer-events-none absolute inset-0 opacity-25 print:hidden">
          <DotField shape="torus" cell={7} size={0.95} speed={0.4} className="h-full w-full" />
        </div>

        <div className="relative mx-auto max-w-[1320px]">
          <div className="grid items-center gap-10 rounded-[36px] bg-surface/85 p-7 ring-1 ring-white/10 backdrop-blur-xl sm:p-12 lg:grid-cols-[1.25fr_0.75fr] print:hidden">
            <div>
              <Eyebrow>Plain English → Structured Spec</Eyebrow>
              <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,4rem)] font-bold leading-[0.96] tracking-[-0.02em] text-white">
                Instant <span className="text-quiet">PRD Generator.</span>
              </h1>
              <p className="mt-4 max-w-xl text-base text-white/65">
                Describe your product idea in plain English. Get a structured PRD with{" "}
                <span className="text-white">user stories</span>,{" "}
                <span className="text-violet-300">acceptance criteria</span>,{" "}
                <span className="text-white">edge cases</span>, and{" "}
                <span className="text-cut">out-of-scope items</span>.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <FeatureProviderSelect
                  featureKey="prd-generator"
                  value={providerId}
                  onChange={handleProviderChange}
                />
                {MOCK_PRDS.map((mock) => (
                  <button
                    key={mock.label}
                    type="button"
                    onClick={() => setPrompt(mock.text)}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-medium text-white/80 transition hover:border-white/30 hover:bg-white/10"
                  >
                    <Icon name="spark" className="size-3.5" />
                    Import mock: {mock.label}
                  </button>
                ))}
              </div>

              <div className="mt-5">
                <textarea
                  rows={4}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  placeholder="Describe your product idea in plain English..."
                  className="w-full rounded-2xl border border-white/15 bg-black/60 p-4 text-sm text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
                />
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={streaming || !prompt.trim()}
                    onClick={() => void runPrd()}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-xs font-semibold uppercase tracking-wider text-black transition hover:bg-neutral-200 disabled:opacity-40"
                  >
                    {streaming ? "Drafting PRD..." : "Generate PRD"}
                    <Icon name="arrow" className="size-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="relative h-64 w-full overflow-hidden rounded-3xl bg-raised ring-1 ring-white/10 sm:h-80">
              <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
              <DotField shape="blob" cell={6} size={0.88} speed={0.55} glow={0} className="h-full w-full" />
            </div>
          </div>

          <div className="mt-8 space-y-6">
            <div className="print:hidden">
              <StreamProgressPanel
                status={status}
                done={done}
                remaining={remaining}
                active={streaming}
              />
            </div>

            {error && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
                {error}
              </div>
            )}

            {result && (
              <div className="space-y-6 rounded-[32px] bg-surface p-7 ring-1 ring-white/10 print:bg-white print:p-0 print:text-black print:ring-0 sm:p-10">
                <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5 print:border-black/20">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-violet-300 print:text-black">
                      Product Requirements Document
                    </span>
                    <h2 className="mt-1 font-display text-2xl font-semibold text-white print:text-black sm:text-3xl">
                      {result.title}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2.5 print:hidden">
                    <button
                      type="button"
                      onClick={() => void copyMarkdown()}
                      className="rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-white transition hover:bg-white/20"
                    >
                      {copied ? "Copied ✓" : "Copy Markdown"}
                    </button>
                    <button
                      type="button"
                      onClick={downloadMarkdown}
                      className="rounded-full border border-white/20 bg-white/10 px-4 py-2 text-xs font-medium text-white transition hover:bg-white/20"
                    >
                      Export Markdown (.md)
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-neutral-200"
                    >
                      Export PDF
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2 text-[11px] text-white/70 print:hidden">
                  <span className="rounded-full bg-white/10 px-3 py-1">{result.target_users.length} Target Users</span>
                  <span className="rounded-full bg-white/10 px-3 py-1">{result.functional_requirements.length} Functional Reqs</span>
                  <span className="rounded-full bg-white/10 px-3 py-1">{result.user_stories.length} User Stories</span>
                  <span className="rounded-full bg-white/10 px-3 py-1">{result.acceptance_criteria.length} Acceptance Criteria</span>
                  <span className="rounded-full bg-white/10 px-3 py-1">{result.edge_cases.length} Edge Cases</span>
                </div>

                {result.executive_summary && (
                  <section className="rounded-2xl border border-white/10 bg-black/50 p-5 print:border-black/15 print:bg-transparent">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-white/60 print:text-black">
                      Executive Summary
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-white/85 print:text-black">
                      {result.executive_summary}
                    </p>
                  </section>
                )}

                <section className="rounded-2xl border border-white/10 bg-black/50 p-5 print:border-black/15 print:bg-transparent">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300 print:text-black">
                    Problem Statement
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/85 print:text-black">
                    {result.problem_statement}
                  </p>
                </section>

                <div className="grid gap-5 md:grid-cols-2">
                  <PrdCard title="Target Users" items={result.target_users} />
                  {result.success_metrics && result.success_metrics.length > 0 && (
                    <PrdCard title="Success Metrics (KPIs)" items={result.success_metrics} />
                  )}
                  <PrdCard title="Functional Requirements" items={result.functional_requirements} />
                  <PrdCard title="User Stories" items={result.user_stories} />
                  <PrdCard title="Acceptance Criteria" items={result.acceptance_criteria} />
                  <PrdCard title="Edge Cases" items={result.edge_cases} />
                  {result.non_functional_requirements && result.non_functional_requirements.length > 0 && (
                    <PrdCard title="Non-Functional Requirements" items={result.non_functional_requirements} />
                  )}
                  <PrdCard title="Out-of-Scope Items" items={result.out_of_scope} />
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}

function PrdCard({ title, items }: { title: string; items: string[] }) {
  return (
    <Tilt className="h-full" rounded="rounded-2xl" max={5}>
      <section className="h-full rounded-2xl border border-white/10 bg-black/50 p-5 print:border-black/15 print:bg-transparent">
        <Depth z={15}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300 print:text-black">
            {title}
          </h3>
        </Depth>
        <ul className="mt-3 space-y-2.5 text-xs leading-relaxed text-white/80 print:text-black">
          {items.map((item, idx) => (
            <li key={idx} className="flex gap-2.5">
              <span className="font-mono text-[11px] text-white/40 print:text-black">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>
    </Tilt>
  );
}
