import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Icon } from "@/components/demo/ui";
import {
  optionFor,
  routeSummary,
  sanitizeAiRoutes,
  type AiCatalog,
  type AiOptionId,
  type AiProviderName,
  type AiRoleId,
  type AiRouteMap,
} from "@/lib/ai-routing";
import { modelDisplayName } from "@/lib/review/present";

export const AI_ROUTES_STORAGE_KEY = "DEREZZ.ai-routes";

const GROUPS: { title: string; roles: readonly AiRoleId[] }[] = [
  { title: "Core agents", roles: ["analyst", "strategist", "skeptic", "verifier"] },
  { title: "Team jobs", roles: ["synthesize", "sorter", "estimator"] },
  { title: "Challenges", roles: ["challenge_assessor", "reconsider"] },
];

const ROLE_NAME: Partial<Record<AiRoleId, string>> = {
  analyst: "TRON · Analyst",
  strategist: "CLU · Strategist",
  skeptic: "RINZLER · Skeptic",
  verifier: "QUORRA · Verifier",
  synthesize: "Team answer",
  sorter: "Week sorter",
  estimator: "Time estimator",
};

const GROUP_TIPS: Record<string, string> = {
  "Core agents": "Your 4 main AI advisors. Runs on: Review an Idea & Monday Sort.",
  "Team jobs": "Final decision, week sorting, and hour guessing. Runs on: Review an Idea (Team answer) & Monday Sort (Sorter, Estimator).",
  Challenges: "Weighs your pushback when you disagree. Runs on: Review an Idea after you challenge a verdict.",
};

const ROLE_TIPS: Partial<Record<AiRoleId, string>> = {
  analyst: "Reads your task or idea and checks the hours. Runs on: Review an Idea & Monday Sort.",
  strategist: "Checks if it helps your main company goal. Runs on: Review an Idea & Monday Sort.",
  skeptic: "Points out risks and why you might say no. Runs on: Review an Idea & Monday Sort.",
  verifier: "Double-checks all numbers and facts. Runs on: Review an Idea & Monday Sort.",
  synthesize: "Combines all 4 agents into DO, DEFER, or DROP. Runs on: Review an Idea.",
  sorter: "Puts tasks into This week, Later, or Drop. Runs on: Monday Sort.",
  estimator: "Guesses hours for tasks without estimates. Runs on: Monday Sort.",
  challenge_assessor: "Checks if your pushback has real new facts. Runs on: When you challenge a Review verdict.",
  reconsider: "Updates or keeps the verdict after your pushback. Runs on: When you challenge a Review verdict.",
};

function InfoHint({ label, tip }: { label: string; tip?: string }) {
  if (!tip) return <span>{label}</span>;
  return (
    <span className="group/hint relative inline-flex items-center">
      <span
        tabIndex={0}
        className="cursor-help border-b border-dotted border-white/45 pb-px transition-colors group-hover/hint:border-white group-hover/hint:text-white focus:outline-none"
      >
        {label}
      </span>
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute bottom-full left-0 z-30 mb-2 w-60 rounded-xl border border-white/15 bg-black/90 px-3 py-2 text-[11px] font-normal normal-case tracking-normal leading-relaxed text-white/90 opacity-0 shadow-xl backdrop-blur-xl transition-all duration-150 group-hover/hint:visible group-hover/hint:opacity-100 group-focus-within/hint:visible group-focus-within/hint:opacity-100"
      >
        {tip}
      </span>
    </span>
  );
}

const PROVIDER_STYLE: Record<AiProviderName, string> = {
  Gemini: "bg-sky-300/15 text-sky-200 ring-sky-300/25",
  Groq: "bg-orange-300/15 text-orange-200 ring-orange-300/25",
  OpenAI: "bg-emerald-300/15 text-emerald-200 ring-emerald-300/25",
  OpenRouter: "bg-violet-300/15 text-violet-200 ring-violet-300/25",
  Cloudflare: "bg-amber-300/15 text-amber-200 ring-amber-300/25",
};

export function useAiRoutes(catalog: AiCatalog | null) {
  const [routes, setRoutesState] = useState<AiRouteMap>({});

  useEffect(() => {
    if (!catalog) {
      setRoutesState({});
      return;
    }
    let stored: unknown = null;
    try {
      const raw = window.localStorage.getItem(AI_ROUTES_STORAGE_KEY);
      stored = raw === null ? null : JSON.parse(raw);
    } catch {
      stored = null;
    }
    const next = sanitizeAiRoutes(stored, catalog);
    setRoutesState(next);
    try {
      window.localStorage.setItem(AI_ROUTES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Storage can be disabled. Selection still works for this mounted page.
    }
  }, [catalog]);

  const persist = useCallback((next: AiRouteMap) => {
    setRoutesState(next);
    try {
      window.localStorage.setItem(AI_ROUTES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep the in-memory choice.
    }
  }, []);

  const setRoute = useCallback((role: AiRoleId, optionId: AiOptionId) => {
    if (!catalog?.roles.some((item) => item.id === role) || !catalog.options.some((item) => item.id === optionId)) return;
    persist({ ...routes, [role]: optionId });
  }, [catalog, persist, routes]);

  const applyPreset = useCallback((provider: AiProviderName) => {
    if (!catalog) return;
    const option = catalog.options.find((item) => item.provider === provider);
    if (!option) return;
    persist(Object.fromEntries(catalog.roles.map((role) => [role.id, option.id])) as AiRouteMap);
  }, [catalog, persist]);

  return { routes, setRoute, applyPreset, summary: routeSummary(catalog, routes) };
}

export function AiRoutingBoard({
  catalog,
  routes,
  onRouteChange,
  onPreset,
  allowedRoles,
  onClose,
}: {
  catalog: AiCatalog;
  routes: AiRouteMap;
  onRouteChange: (role: AiRoleId, optionId: AiOptionId) => void;
  onPreset: (provider: AiProviderName) => void;
  allowedRoles?: readonly AiRoleId[];
  onClose?: () => void;
}) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(true);
  const providers = useMemo(
    () => [...new Set(catalog.options.map((option) => option.provider))],
    [catalog.options],
  );
  const roleById = new Map(catalog.roles.map((role) => [role.id, role]));
  const summary = routeSummary(catalog, routes);

  return (
    <section
      aria-labelledby="ai-routing-title"
      className={`relative overflow-hidden rounded-[28px] border border-white/10 bg-[#11131d]/95 text-white shadow-2xl shadow-black/20 backdrop-blur-xl ${
        onClose ? "" : "mt-7"
      }`}
    >
      <div className="relative p-6 sm:p-8">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="kicker text-electric">AI routing</p>
            <h2 id="ai-routing-title" className="mt-1.5 flex items-center gap-2.5 text-xl font-bold tracking-tight sm:text-2xl">
              <Icon name="users" className="size-5 shrink-0 text-electric" />
              <span>Choose the AI team</span>
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/60">
              One model can do every job, or each job can use a different model. Your API keys stay in Django.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              aria-expanded={open}
              aria-controls="ai-routing-roles"
              onClick={() => setOpen((value) => !value)}
              className="rounded-full bg-white/10 px-3.5 py-2 text-xs font-semibold text-white/85 ring-1 ring-white/10 transition hover:bg-white/15"
            >
              {open ? "Hide roles" : "Customize roles"}
            </button>
            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close AI Team dialog"
                className="inline-flex size-9 items-center justify-center rounded-full bg-white/10 text-lg leading-none text-white/80 ring-1 ring-white/10 transition hover:bg-white/20 hover:text-white"
              >
                ×
              </button>
            ) : null}
          </div>
        </div>

        <p className="mt-4 rounded-xl bg-white/[0.06] px-3 py-2 text-xs text-white/60 ring-1 ring-white/10">
          Selected: <strong className="font-semibold text-white">{summary}</strong>
        </p>

        {catalog.options.length === 0 ? (
          <p role="note" className="mt-4 rounded-2xl bg-amber-300/10 p-4 text-sm text-amber-100 ring-1 ring-amber-300/20">
            No AI models are configured. The non-AI checks still work.
          </p>
        ) : (
          <>
            <div className="mt-4 flex flex-wrap gap-2" aria-label="Quick AI team presets">
              {providers.map((provider) => (
                <button
                  key={provider}
                  type="button"
                  onClick={() => onPreset(provider)}
                  className="rounded-full bg-white/[0.07] px-3.5 py-2 text-xs font-bold text-white/75 ring-1 ring-white/10 transition hover:-translate-y-0.5 hover:bg-white/15 hover:text-white"
                >
                  Use {provider} for all
                </button>
              ))}
            </div>

            <AnimatePresence initial={false}>
              {open ? (
                <motion.div
                  id="ai-routing-roles"
                  initial={reduce ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={reduce ? undefined : { opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="mt-6 space-y-6">
                    {GROUPS.map((group) => {
                      const roles = group.roles
                        .filter((id) => !allowedRoles || allowedRoles.includes(id))
                        .map((id) => roleById.get(id))
                        .filter((role) => role !== undefined);
                      if (roles.length === 0) return null;
                      return (
                        <fieldset key={group.title}>
                          <legend className="text-xs font-extrabold uppercase tracking-[0.12em] text-white/50">
                            <InfoHint label={group.title} tip={GROUP_TIPS[group.title]} />
                          </legend>
                          <div className="mt-3 grid gap-3 md:grid-cols-2">
                            {roles.map((role) => {
                              const selected = optionFor(catalog, routes, role.id);
                              return (
                                <label key={role.id} className="flex flex-col justify-between rounded-2xl bg-white/[0.055] p-4 ring-1 ring-white/10 transition hover:bg-white/[0.08]">
                                  <div>
                                    <span className="flex items-center justify-between gap-3">
                                      <span className="font-semibold text-white">
                                        <InfoHint
                                          label={ROLE_NAME[role.id] ?? role.label}
                                          tip={ROLE_TIPS[role.id] ?? role.description}
                                        />
                                      </span>
                                      {selected ? <ProviderBadge provider={selected.provider} /> : null}
                                    </span>
                                    <span className="mt-1.5 block text-xs leading-relaxed text-white/55">{role.description}</span>
                                  </div>
                                  <div className="relative mt-3.5">
                                    <select
                                      aria-label={`${ROLE_NAME[role.id] ?? role.label} model`}
                                      value={selected?.id ?? ""}
                                      onChange={(event) => onRouteChange(role.id, event.target.value as AiOptionId)}
                                      className="w-full appearance-none rounded-xl border border-white/15 bg-black/50 py-2.5 pl-3.5 pr-10 text-xs font-medium text-white outline-none transition hover:border-white/30 focus:border-white/50 focus:ring-2 focus:ring-white/15"
                                    >
                                      {catalog.options.map((option) => (
                                        <option key={option.id} value={option.id} className="bg-[#171923] text-white">
                                          {option.provider} · {modelDisplayName(option.model)}
                                        </option>
                                      ))}
                                    </select>
                                    <svg
                                      className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-white/55"
                                      viewBox="0 0 20 20"
                                      fill="currentColor"
                                      aria-hidden="true"
                                    >
                                      <path
                                        fillRule="evenodd"
                                        d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                                        clipRule="evenodd"
                                      />
                                    </svg>
                                  </div>
                                </label>
                              );
                            })}
                          </div>
                        </fieldset>
                      );
                    })}
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </>
        )}
      </div>
    </section>
  );
}

function ProviderBadge({ provider }: { provider: AiProviderName }) {
  return <span className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.08em] ring-1 ${PROVIDER_STYLE[provider]}`}>{provider}</span>;
}
