import { useCallback, useState } from "react";

import { useAuth } from "@/components/auth/auth-context";
import { logActivity } from "@/lib/company-activity";
import { Eyebrow, Icon } from "@/components/demo/ui";
import { SiteShell } from "@/components/home/shell";
import { FeatureProviderSelect } from "@/components/studio/feature-provider-select";
import { StreamProgressPanel } from "@/components/studio/stream-progress-panel";
import { DotField } from "@/components/visual/dot-field";
import { Depth, Tilt } from "@/components/visual/tilt";

interface ScopeItem {
  item: string;
  why: string;
}

interface ScopeDependency {
  from: string;
  requires: string;
}

interface ScopeResult {
  mvp_summary?: string;
  mvp_timeline_estimate?: string;
  essential_for_launch: ScopeItem[];
  can_be_added_later: ScopeItem[];
  not_required: ScopeItem[];
  dependencies: ScopeDependency[];
  first_week_action_plan?: string[];
  mvp_scope_markdown: string;
}

const MOCK_IDEAS = [
  {
    label: "E-commerce Store",
    text: "I want to build an e-commerce website with payments, inventory, analytics, AI recommendations, loyalty points, multi-currency checkout, live chat support, social login, wishlist sharing, and 20 other things.",
  },
  {
    label: "Dog-Walking Marketplace",
    text: "A two-sided marketplace for dog walkers with GPS live tracking, in-app video calls, automated tip splitting, subscription passes, vet record storage, and AI breed matching.",
  },
  {
    label: "AI SaaS Copilot",
    text: "An AI customer support copilot with Zendesk/Intercom sync, auto-drafted replies, sentiment analytics, custom LLM fine-tuning, multi-language translation, and billing portal.",
  },
  {
    label: "Creator Newsletter",
    text: "A paid newsletter platform with custom domains, referral leaderboards, podcast hosting, sponsor ad marketplace, A/B subject testing, and Stripe payouts.",
  },
  {
    label: "B2B Invoice Tool",
    text: "An automated B2B invoicing app with recurring billing, PDF templates, QuickBooks sync, multi-currency tax calculation, late-fee reminders, and client portal.",
  },
];

export default function ScopeCutterPage() {
  const { company } = useAuth();
  const [prompt, setPrompt] = useState("");
  const [providerId, setProviderId] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [status, setStatus] = useState("");
  const [done, setDone] = useState<string[]>([]);
  const [remaining, setRemaining] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScopeResult | null>(null);
  const [copied, setCopied] = useState(false);

  const handleProviderChange = useCallback((id: string) => {
    setProviderId(id);
  }, []);

  const runCut = async () => {
    if (!prompt.trim() || streaming) return;
    setStreaming(true);
    setError(null);
    setResult(null);
    setDone([]);
    setRemaining([]);
    setStatus("Connecting to Scope Cutter...");

    try {
      const companyContext = company
        ? `${company.company_name} — Goal: ${company.goal} (${company.weekly_hours}h/week)`
        : undefined;

      const res = await fetch("/ai/scope-cutter/stream", {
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
            data?: ScopeResult;
            message?: string;
          };

          if (payload.type === "progress") {
            if (payload.status) setStatus(payload.status);
            if (payload.done) setDone(payload.done);
            if (payload.remaining) setRemaining(payload.remaining);
          } else if (payload.type === "result" && payload.data) {
            const raw = payload.data;
            const safe: ScopeResult = {
              mvp_summary: typeof raw.mvp_summary === "string" ? raw.mvp_summary : "",
              mvp_timeline_estimate:
                typeof raw.mvp_timeline_estimate === "string" ? raw.mvp_timeline_estimate : "",
              essential_for_launch: Array.isArray(raw.essential_for_launch) ? raw.essential_for_launch : [],
              can_be_added_later: Array.isArray(raw.can_be_added_later) ? raw.can_be_added_later : [],
              not_required: Array.isArray(raw.not_required) ? raw.not_required : [],
              dependencies: Array.isArray(raw.dependencies) ? raw.dependencies : [],
              first_week_action_plan: Array.isArray(raw.first_week_action_plan)
                ? raw.first_week_action_plan
                : [],
              mvp_scope_markdown:
                typeof raw.mvp_scope_markdown === "string" ? raw.mvp_scope_markdown : "",
            };
            setResult(safe);
            logActivity({
              kind: "scope-cutter",
              title: "Cut Scope (MoSCoW)",
              summary: `${safe.essential_for_launch.length} essential, ${safe.can_be_added_later.length} later, ${safe.not_required.length} cut`,
              companyName: company?.company_name,
            });
          } else if (payload.type === "error") {
            setError(payload.message ?? "Something went wrong.");
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to run Scope Cutter.");
    } finally {
      setStreaming(false);
    }
  };

  const downloadMarkdown = () => {
    if (!result) return;
    const blob = new Blob([result.mvp_scope_markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "mvp-scope.md";
    a.click();
    URL.revokeObjectURL(url);
  };

  const copyMarkdown = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.mvp_scope_markdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const totalCount = result
    ? result.essential_for_launch.length +
      result.can_be_added_later.length +
      result.not_required.length
    : 0;
  const essentialPct =
    result && totalCount ? Math.round((result.essential_for_launch.length / totalCount) * 100) : 0;
  const laterPct =
    result && totalCount ? Math.round((result.can_be_added_later.length / totalCount) * 100) : 0;
  const cutPct = totalCount ? Math.max(0, 100 - essentialPct - laterPct) : 0;

  return (
    <SiteShell>
      <section className="relative overflow-hidden px-5 py-14 sm:py-20">
        <div className="pointer-events-none absolute inset-0 opacity-25">
          <DotField shape="torus" cell={7} size={0.95} speed={0.4} className="h-full w-full" />
        </div>

        <div className="relative mx-auto max-w-[1320px]">
          <div className="grid items-center gap-10 rounded-[36px] bg-surface/85 p-7 ring-1 ring-white/10 backdrop-blur-xl sm:p-12 lg:grid-cols-[1.25fr_0.75fr]">
            <div>
              <Eyebrow>MoSCoW Matrix · MVP Scope</Eyebrow>
              <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,4rem)] font-bold leading-[0.96] tracking-[-0.02em] text-white">
                The Scope <span className="text-quiet">Cutter.</span>
              </h1>
              <p className="mt-4 max-w-xl text-base text-white/65">
                Pour in your sprawling product idea. We cut it into{" "}
                <span className="text-go">Essential for launch</span>,{" "}
                <span className="text-sky-300">Can be added later</span>,{" "}
                <span className="text-cut">Not required</span>, and map the{" "}
                <span className="text-white">Dependencies</span>.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <FeatureProviderSelect
                  featureKey="scope-cutter"
                  value={providerId}
                  onChange={handleProviderChange}
                />
                {MOCK_IDEAS.map((mock) => (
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
                  placeholder="e.g. I want to build an e-commerce website with payments, inventory, analytics, AI recommendations, loyalty points and 20 other things."
                  className="w-full rounded-2xl border border-white/15 bg-black/60 p-4 text-sm text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
                />
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={streaming || !prompt.trim()}
                    onClick={() => void runCut()}
                    className="inline-flex items-center gap-2 rounded-full bg-white px-6 py-3 text-xs font-semibold uppercase tracking-wider text-black transition hover:bg-neutral-200 disabled:opacity-40"
                  >
                    {streaming ? "Cutting scope..." : "Cut Scope & Build MVP"}
                    <Icon name="arrow" className="size-4" />
                  </button>
                </div>
              </div>
            </div>

            <div className="relative h-64 w-full overflow-hidden rounded-3xl bg-raised ring-1 ring-white/10 sm:h-80">
              <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
              <DotField shape="octa" cell={6} size={0.88} speed={0.55} glow={0} className="h-full w-full" />
            </div>
          </div>

          <div className="mt-8 space-y-6">
            <StreamProgressPanel
              status={status}
              done={done}
              remaining={remaining}
              active={streaming}
            />

            {error && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
                {error}
              </div>
            )}

            {result && (
              <div className="space-y-6">
                <div className="rounded-[28px] bg-surface p-6 ring-1 ring-white/10">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                        Scope Cut Ratio
                      </p>
                      <p className="mt-1 font-display text-2xl font-semibold text-white">
                        {essentialPct}% Essential · {laterPct}% Later · {cutPct}% Cut
                      </p>
                    </div>
                    <div className="flex gap-4 text-xs text-white/70">
                      <span><span className="font-semibold text-go">{result.essential_for_launch.length}</span> launch</span>
                      <span><span className="font-semibold text-white">{result.can_be_added_later.length}</span> later</span>
                      <span><span className="font-semibold text-cut">{result.not_required.length}</span> cut</span>
                    </div>
                  </div>
                  <div className="mt-4 flex h-2.5 w-full overflow-hidden rounded-full bg-white/10">
                    <div style={{ width: `${essentialPct}%` }} className="bg-go transition-all duration-500" />
                    <div style={{ width: `${laterPct}%` }} className="bg-white/40 transition-all duration-500" />
                    <div style={{ width: `${cutPct}%` }} className="bg-cut transition-all duration-500" />
                  </div>
                </div>

                {(result.mvp_summary || result.mvp_timeline_estimate) && (
                  <div className="grid gap-4 rounded-[28px] bg-surface p-6 ring-1 ring-white/10 md:grid-cols-[1.5fr_0.5fr]">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                        MVP Launch Summary
                      </p>
                      <p className="mt-2 text-sm leading-relaxed text-white/85">
                        {result.mvp_summary}
                      </p>
                    </div>
                    {result.mvp_timeline_estimate && (
                      <div className="rounded-2xl border border-white/10 bg-black/50 p-4">
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                          Estimated Build Time
                        </p>
                        <p className="mt-1.5 font-display text-xl font-semibold text-white">
                          {result.mvp_timeline_estimate}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                <div className="grid gap-5 md:grid-cols-3">
                  <Tilt className="h-full" rounded="rounded-[28px]" max={7}>
                    <div className="h-full rounded-[28px] bg-surface p-6 ring-1 ring-white/10">
                      <Depth z={25}>
                        <span className="inline-block rounded-full bg-go/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-go">
                          Must Have
                        </span>
                        <h2 className="mt-3 font-display text-xl font-semibold text-white">
                          Essential for launch
                        </h2>
                      </Depth>
                      <ul className="mt-4 space-y-3 text-xs">
                        {result.essential_for_launch.map((x, i) => (
                          <li key={i} className="border-b border-white/10 pb-2.5 last:border-0">
                            <p className="font-medium text-white">{x.item}</p>
                            <p className="mt-0.5 text-white/60">{x.why}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </Tilt>

                  <Tilt className="h-full" rounded="rounded-[28px]" max={7}>
                    <div className="h-full rounded-[28px] bg-surface p-6 ring-1 ring-white/10">
                      <Depth z={25}>
                        <span className="inline-block rounded-full bg-sky-400/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                          Should / Could
                        </span>
                        <h2 className="mt-3 font-display text-xl font-semibold text-white">
                          Can be added later
                        </h2>
                      </Depth>
                      <ul className="mt-4 space-y-3 text-xs">
                        {result.can_be_added_later.map((x, i) => (
                          <li key={i} className="border-b border-white/10 pb-2.5 last:border-0">
                            <p className="font-medium text-white">{x.item}</p>
                            <p className="mt-0.5 text-white/60">{x.why}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </Tilt>

                  <Tilt className="h-full" rounded="rounded-[28px]" max={7}>
                    <div className="h-full rounded-[28px] bg-surface p-6 ring-1 ring-white/10">
                      <Depth z={25}>
                        <span className="inline-block rounded-full bg-cut/15 px-3 py-1 text-[11px] font-semibold uppercase tracking-wider text-cut">
                          Won&apos;t Have
                        </span>
                        <h2 className="mt-3 font-display text-xl font-semibold text-white">
                          Not required
                        </h2>
                      </Depth>
                      <ul className="mt-4 space-y-3 text-xs">
                        {result.not_required.map((x, i) => (
                          <li key={i} className="border-b border-white/10 pb-2.5 last:border-0">
                            <p className="font-medium text-white">{x.item}</p>
                            <p className="mt-0.5 text-white/60">{x.why}</p>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </Tilt>
                </div>

                {result.first_week_action_plan && result.first_week_action_plan.length > 0 && (
                  <div className="rounded-[28px] bg-surface p-6 ring-1 ring-white/10">
                    <h2 className="font-display text-lg font-semibold text-white">
                      First Week Action Plan
                    </h2>
                    <ol className="mt-3 space-y-2 text-xs text-white/80">
                      {result.first_week_action_plan.map((step, i) => (
                        <li key={i} className="flex gap-2.5">
                          <span className="font-mono text-white/45">0{i + 1}</span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                {result.dependencies.length > 0 && (
                  <div className="rounded-[28px] bg-surface p-6 ring-1 ring-white/10">
                    <h2 className="font-display text-lg font-semibold text-white">Dependencies</h2>
                    <div className="mt-3 flex flex-wrap gap-2.5">
                      {result.dependencies.map((d, i) => (
                        <span
                          key={i}
                          className="rounded-full border border-white/15 bg-black/70 px-3.5 py-1.5 text-xs text-white/80"
                        >
                          <span className="text-sky-300">{d.from}</span> → requires{" "}
                          <span className="text-go">{d.requires}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {result.first_week_action_plan && result.first_week_action_plan.length > 0 && (
                  <div className="rounded-[28px] bg-surface p-6 ring-1 ring-white/10">
                    <h2 className="font-display text-lg font-semibold text-white">
                      First Week Action Plan
                    </h2>
                    <ol className="mt-3 space-y-2 text-xs text-white/80">
                      {result.first_week_action_plan.map((step, i) => (
                        <li key={i} className="flex gap-2.5">
                          <span className="font-mono text-white/45">0{i + 1}</span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}

                <div className="rounded-[28px] bg-surface p-6 ring-1 ring-white/10 sm:p-8">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-white/45">
                        Ready to ship
                      </p>
                      <h2 className="mt-0.5 font-display text-xl font-semibold text-white">
                        Clean MVP Scope Document
                      </h2>
                    </div>
                    <div className="flex items-center gap-2">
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
                        className="rounded-full bg-white px-4 py-2 text-xs font-semibold text-black transition hover:bg-neutral-200"
                      >
                        Export Markdown (.md)
                      </button>
                    </div>
                  </div>
                  <div className="mt-5 space-y-2 rounded-2xl border border-white/10 bg-black/70 p-6 text-xs leading-relaxed text-white/80">
                    {result.mvp_scope_markdown.split("\n").map((line, i) => {
                      if (line.startsWith("# ")) {
                        return <h3 key={i} className="pt-2 font-display text-lg font-semibold text-white">{line.slice(2)}</h3>;
                      }
                      if (line.startsWith("## ")) {
                        return <h4 key={i} className="pt-3 text-xs font-semibold uppercase tracking-wider text-white/90">{line.slice(3)}</h4>;
                      }
                      if (line.startsWith("- ") || line.startsWith("* ")) {
                        return <p key={i} className="flex gap-2 pl-2 text-white/75"><span className="text-go">•</span><span>{line.slice(2)}</span></p>;
                      }
                      if (!line.trim()) return <div key={i} className="h-1" />;
                      return <p key={i}>{line}</p>;
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
