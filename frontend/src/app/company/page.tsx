import { useEffect, useState } from "react";
import Link from "@/components/router-link";

import { useAuth, type CompanyProfile } from "@/components/auth/auth-context";
import {
  clearActivities,
  readActivities,
  removeActivity,
  type CompanyActivity,
} from "@/lib/company-activity";
import { Eyebrow, Icon } from "@/components/demo/ui";
import { SiteShell } from "@/components/home/shell";
import { DotField } from "@/components/visual/dot-field";
import { Depth, Tilt } from "@/components/visual/tilt";

interface SavedTask {
  id: string;
  title: string;
  hours: string;
  pile: "this_week" | "later" | "drop";
  note?: string;
  must?: boolean;
}

const PILE_BADGE: Record<SavedTask["pile"], { label: string; cls: string }> = {
  this_week: { label: "This week", cls: "bg-go/20 text-go" },
  later: { label: "Later", cls: "bg-sun/20 text-sun" },
  drop: { label: "Drop", cls: "bg-cut/20 text-cut" },
};

function loadTasksFor(contextId: string | null | undefined): SavedTask[] {
  if (!contextId) return [];
  try {
    const raw = window.localStorage.getItem(`DEREZZ.tasks.${contextId}`);
    return raw ? (JSON.parse(raw) as SavedTask[]) : [];
  } catch {
    return [];
  }
}

export default function CompanyDashboardPage() {
  const { company, companies, setActiveCompany, deleteCompany } = useAuth();
  const [tasks, setTasks] = useState<SavedTask[]>(() => loadTasksFor(company?.context_id));
  const [activities, setActivities] = useState<CompanyActivity[]>(readActivities);

  useEffect(() => {
    setTasks(loadTasksFor(company?.context_id));
  }, [company?.context_id]);

  const removeTask = (id: string) => {
    if (!company?.context_id) return;
    const next = tasks.filter((t) => t.id !== id);
    setTasks(next);
    try {
      window.localStorage.setItem(`DEREZZ.tasks.${company.context_id}`, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const clearTasks = () => {
    if (!company?.context_id) return;
    setTasks([]);
    try {
      window.localStorage.removeItem(`DEREZZ.tasks.${company.context_id}`);
    } catch {
      // ignore
    }
  };

  const handleSelectCompany = (c: CompanyProfile) => {
    setActiveCompany(c);
    setTasks(loadTasksFor(c.context_id));
  };

  return (
    <SiteShell>
      <section className="relative overflow-hidden px-5 py-14 sm:py-20">
        <div className="pointer-events-none absolute inset-0 opacity-20">
          <DotField shape="torus" cell={7} size={0.9} speed={0.4} glow={0} className="h-full w-full" />
        </div>

        <div className="relative mx-auto max-w-[1320px] space-y-8">
          <div className="grid items-center gap-10 rounded-[36px] bg-surface/85 p-7 ring-1 ring-white/10 backdrop-blur-xl sm:p-12 lg:grid-cols-[1.25fr_0.75fr]">
            <div>
              <Eyebrow>Company Dashboard</Eyebrow>
              <h1 className="mt-4 font-display text-[clamp(2.4rem,5vw,4rem)] font-bold leading-[0.96] tracking-[-0.02em] text-white">
                {company ? company.company_name : "No company yet."}
              </h1>
              <p className="mt-4 max-w-xl text-base text-white/65">
                {company
                  ? company.goal || "Your saved company context, weekly hours, and task history."
                  : "Set up your first company to lock in your goal, weekly hours, and Monday Sort tasks."}
              </p>

              <div className="mt-6 flex flex-wrap gap-3">
                {company?.context_id ? (
                  <>
                    <Link
                      href={`/intake/${company.context_id}`}
                      className="inline-flex items-center gap-2 rounded-full bg-white px-5 py-2.5 text-xs font-semibold text-black transition hover:bg-neutral-200"
                    >
                      Open All Set
                      <Icon name="arrow" className="size-4" />
                    </Link>
                    <Link
                      href={`/week/${company.context_id}`}
                      className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
                    >
                      Plan Week (Monday Sort)
                    </Link>
                  </>
                ) : null}
                <Link
                  href="/intake?new=1"
                  className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-5 py-2.5 text-xs font-medium text-white/80 transition hover:bg-white/10"
                >
                  <Icon name="plus" className="size-3.5" />
                  Add new company
                </Link>
              </div>
            </div>

            <div className="relative h-60 w-full overflow-hidden rounded-3xl bg-raised ring-1 ring-white/10 sm:h-72">
              <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
              <DotField shape="torus" cell={6} size={0.85} speed={0.55} glow={0} className="h-full w-full" />
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
            {/* Saved Companies List */}
            <Tilt className="h-full" rounded="rounded-[32px]" max={5}>
              <div className="h-full rounded-[32px] bg-surface p-6 ring-1 ring-white/10 sm:p-8">
                <Depth z={20}>
                  <div className="flex items-center justify-between border-b border-white/10 pb-4">
                    <h2 className="font-display text-xl font-semibold text-white">
                      Your Companies ({companies.length})
                    </h2>
                  </div>
                </Depth>

                {companies.length === 0 ? (
                  <p className="mt-5 text-sm text-white/55">
                    No saved companies yet. Click &ldquo;Add new company&rdquo; above to get started.
                  </p>
                ) : (
                  <ul className="mt-5 space-y-3">
                    {companies.map((c) => {
                      const active = company?.company_name === c.company_name;
                      return (
                        <li
                          key={c.company_name}
                          className={`rounded-2xl border p-4 transition ${
                            active
                              ? "border-go/40 bg-go/[0.06]"
                              : "border-white/10 bg-black/40 hover:border-white/25"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <button
                              type="button"
                              onClick={() => handleSelectCompany(c)}
                              className="min-w-0 text-left"
                            >
                              <p className="font-semibold text-white">{c.company_name}</p>
                              <p className="mt-1 text-xs text-white/60">{c.goal || "No goal set"}</p>
                              <p className="mt-1 text-[11px] text-white/45">
                                {c.current_state ? `${c.current_state} · ` : ""}
                                {c.weekly_hours}h / week
                              </p>
                            </button>
                            <div className="flex shrink-0 items-center gap-2">
                              {active ? (
                                <span className="rounded-full bg-go/15 px-3 py-1 text-[11px] font-semibold text-go">
                                  Active
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSelectCompany(c)}
                                  className="rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-black hover:bg-neutral-200"
                                >
                                  Switch
                                </button>
                              )}
                              {c.context_id ? (
                                <Link
                                  href={`/intake/${c.context_id}`}
                                  onClick={() => handleSelectCompany(c)}
                                  className="rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium text-white hover:bg-white/20"
                                >
                                  Open
                                </Link>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => void deleteCompany(c.company_name)}
                                className="rounded-full bg-cut/15 px-3 py-1 text-[11px] font-medium text-cut hover:bg-cut/25"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </Tilt>

            {/* Saved Tasks History */}
            <Tilt className="h-full" rounded="rounded-[32px]" max={5}>
              <div className="h-full rounded-[32px] bg-surface p-6 ring-1 ring-white/10 sm:p-8">
                <Depth z={20}>
                  <div className="flex items-center justify-between border-b border-white/10 pb-4">
                    <div>
                      <h2 className="font-display text-xl font-semibold text-white">
                        Saved Tasks ({tasks.length})
                      </h2>
                      <p className="mt-0.5 text-xs text-white/50">
                        Tasks from your Monday Sort for {company?.company_name || "this company"}
                      </p>
                    </div>
                    {tasks.length > 0 ? (
                      <button
                        type="button"
                        onClick={clearTasks}
                        className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-white/70 hover:border-cut/40 hover:text-cut"
                      >
                        Clear all
                      </button>
                    ) : null}
                  </div>
                </Depth>

                {tasks.length === 0 ? (
                  <div className="mt-6 rounded-2xl border border-white/10 bg-black/40 p-6 text-center text-xs text-white/55">
                    <p>No saved tasks yet for this company.</p>
                    {company?.context_id ? (
                      <Link
                        href={`/week/${company.context_id}`}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-semibold text-black hover:bg-neutral-200"
                      >
                        Add tasks in Monday Sort
                        <Icon name="arrow" className="size-3.5" />
                      </Link>
                    ) : null}
                  </div>
                ) : (
                  <ul className="mt-5 space-y-2.5">
                    {tasks.map((t) => {
                      const badge = PILE_BADGE[t.pile] ?? PILE_BADGE.this_week;
                      return (
                        <li
                          key={t.id}
                          className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/45 px-4 py-3 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-medium text-white">{t.title}</span>
                              <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${badge.cls}`}>
                                {badge.label}
                              </span>
                              <span className="font-mono text-[11px] text-white/50">{t.hours}h</span>
                            </div>
                            {t.note ? <p className="mt-1 text-white/55">{t.note}</p> : null}
                          </div>
                          <button
                            type="button"
                            onClick={() => removeTask(t.id)}
                            className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-white/70 hover:bg-cut/20 hover:text-cut"
                          >
                            Remove
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            </Tilt>
          </div>

          {/* All Pulled Activities (Scope Cutter, PRD Generator, Monday Sort) */}
          <div className="rounded-[32px] bg-surface p-6 ring-1 ring-white/10 sm:p-8">
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-white">
                  Activity Log ({activities.length})
                </h2>
                <p className="mt-0.5 text-xs text-white/50">
                  All Scope Cutter, PRD Generator, and Monday Sort actions you&apos;ve run
                </p>
              </div>
              {activities.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    clearActivities();
                    setActivities([]);
                  }}
                  className="rounded-full border border-white/15 px-3 py-1 text-[11px] text-white/70 hover:border-cut/40 hover:text-cut"
                >
                  Clear all
                </button>
              ) : null}
            </div>

            {activities.length === 0 ? (
              <p className="mt-5 text-xs text-white/55">
                No activities logged yet. Run Monday Sort, Scope Cutter, or PRD Generator to see them tracked here.
              </p>
            ) : (
              <ul className="mt-5 space-y-2.5">
                {activities.map((act) => (
                  <li
                    key={act.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/45 px-4 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white/80">
                          {act.kind}
                        </span>
                        <span className="font-semibold text-white">{act.title}</span>
                        {act.companyName ? (
                          <span className="text-[11px] text-white/45">· {act.companyName}</span>
                        ) : null}
                      </div>
                      <p className="mt-1 text-white/65">{act.summary}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActivities(removeActivity(act.id))}
                      className="shrink-0 rounded-full bg-white/10 px-2.5 py-1 text-[11px] text-white/70 hover:bg-cut/20 hover:text-cut"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
