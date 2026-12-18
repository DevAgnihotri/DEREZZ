import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Link from "@/components/router-link";
import ContextNotFound from "./not-found";
import { ContextSummary, formatUtc } from "@/components/intake/context-summary";
import { useAuth, type CompanyProfile } from "@/components/auth/auth-context";
import { Icon, type IconName } from "@/components/demo/ui";
import { DraftWorkspace } from "@/components/intake/draft-workspace";
import { modelWithProvider } from "@/lib/review/present";
import {
  confirmStrategicContext,
  createStrategicContext,
  getAiStatus,
  getStrategicContext,
} from "@/lib/strategic-context/api-client";
import { detailsFromFormValues } from "@/lib/strategic-context/form-data";
import { EMPTY_FORM_VALUES, isContextId, type StrategicContext } from "@/lib/strategic-context/types";

export default function ContextPage() {
  const { contextId = "" } = useParams();
  const { saveCompany } = useAuth();
  const [context, setContext] = useState<StrategicContext | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [missing, setMissing] = useState(!isContextId(contextId));
  const [model, setModel] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!isContextId(contextId)) { setMissing(true); return; }
    const result = await getStrategicContext(contextId);
    if (!result.ok) { if (result.kind === "not_found") setMissing(true); else setMessage(result.message); return; }
    setContext(result.data); setMessage(null);
    if (result.data.status === "confirmed") {
      void saveCompany({
        company_name: result.data.details.company_name,
        goal: result.data.details.primary_goal,
        current_state: result.data.details.goal_baseline,
        weekly_hours: result.data.details.weekly_capacity_hours,
        context_id: result.data.id,
      });
      const ai = await getAiStatus();
      setModel(ai.ok && ai.data.model ? modelWithProvider(ai.data.model, ai.data.provider) : null);
    }
  }, [contextId, saveCompany]);
  useEffect(() => { void load(); }, [load]);
  if (missing) return <ContextNotFound />;
  if (message) return <Unavailable message={message} />;
  if (!context) return <p className="text-muted">Loading…</p>;
  return context.status === "confirmed" ? <Confirmed context={context} model={model} /> : <><Heading step="Step 2 of 2 · Review and confirm" title="Is this right?" intro="Check it, fix it, confirm it. Your AI agents only use what you confirm." /><div className="mt-10"><DraftWorkspace key={context.version} context={context} onRefresh={load} /></div></>;
}

function Heading({ step, title, intro }: { step: string; title: string; intro: string }) {
  return (
    <div className="max-w-3xl">
      <p className="kicker text-electric-ink">{step}</p>
      <h1 className="mt-3 text-[clamp(2.6rem,5.4vw,4.4rem)] font-bold leading-[0.98] tracking-[-0.012em] text-charcoal">{title}</h1>
      <p className="mt-4 text-xl leading-relaxed text-slate">{intro}</p>
    </div>
  );
}

function Confirmed({ context, model }: { context: StrategicContext; model: string | null }) {
  const { companies, setActiveCompany, saveCompany } = useAuth();
  const navigate = useNavigate();
  const [switching, setSwitching] = useState<string | null>(null);

  const handleSwitch = async (c: CompanyProfile) => {
    setSwitching(c.company_name);
    setActiveCompany(c);
    if (c.context_id) {
      const existing = await getStrategicContext(c.context_id);
      if (existing.ok) {
        setSwitching(null);
        navigate(`/intake/${c.context_id}`);
        return;
      }
    }
    const created = await createStrategicContext(
      detailsFromFormValues({
        ...EMPTY_FORM_VALUES,
        company_name: c.company_name,
        product_description: c.goal || c.company_name,
        stage: "pre_seed",
        team_size: "1",
        primary_goal: c.goal || "Ship MVP",
        goal_baseline: c.current_state || "Getting started",
        putting_off: "Non-essential features",
        weekly_capacity_hours: String(c.weekly_hours || 15),
      }),
    );
    if (created.ok) {
      await confirmStrategicContext(created.data.id, created.data.version);
      await saveCompany({ ...c, context_id: created.data.id });
      setSwitching(null);
      navigate(`/intake/${created.data.id}`);
      return;
    }
    setSwitching(null);
    navigate("/intake?new=1");
  };

  return (
    <>
      <Heading
        step="All set"
        title="You're set up. What's competing for your time?"
        intro="Your goal and hours are locked in. Start with your week."
      />
      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <div className="order-2 rounded-[28px] bg-surface/80 p-6 shadow-[0_1px_0_rgba(23,25,35,0.04),0_30px_60px_-36px_rgba(23,25,35,0.35)] ring-1 ring-charcoal/[0.06] backdrop-blur-xl sm:p-8 lg:order-1">
          <p className="inline-flex items-center gap-1.5 rounded-full bg-go-soft px-3 py-1 text-sm font-semibold text-go">
            <Icon name="check" className="size-3.5" />
            Confirmed {context.confirmed_at ? formatUtc(context.confirmed_at) : ""} · version {context.version}
          </p>
          <div className="mt-4">
            <ContextSummary details={context.details} />
          </div>
        </div>
        <div className="relative isolate order-1 space-y-3 lg:order-2">
          {/* A soft colour field for the glass to sit on; it stays inside its box on phones. */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 -z-10 rounded-[28px] bg-[radial-gradient(circle_at_90%_0%,rgba(255,255,255,0.08),transparent_45%),radial-gradient(circle_at_10%_100%,rgba(255,255,255,0.08),transparent_45%)]"
          />
          <NextStep href={`/week/${context.id}`} icon="calendar" title="Plan my week (Monday Sort)" body="Pour it all in. 4 AI agents help you cut it down." primary />
          <NextStep
            href={`/review/${context.id}`}
            icon="spark"
            title="Check a new idea before it takes your week"
            body={`TRON, CLU, RINZLER and QUORRA say DO, DEFER or DROP${model ? `, on ${model}` : ""}.`}
          />
          <NextStep href={`/intake/${context.id}/capacity`} icon="clock" title="Just check my hours (no AI)" body="Does one more thing fit?" />
          <NextStep href="/company" icon="users" title="Open Company Dashboard" body="View saved companies, tasks, and activity log." />
          <NextStep href="/intake?new=1" icon="plus" title="Set up another company" body="Start again with new answers." />

          {companies.length > 0 ? (
            <div className="rounded-[22px] bg-surface/75 p-4 ring-1 ring-white/10">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
                Your companies ({companies.length})
              </p>
              <ul className="mt-2.5 space-y-2">
                {companies.map((c) => {
                  const isCurrent = c.context_id === context.id || c.company_name === context.details.company_name;
                  return (
                    <li
                      key={c.company_name}
                      className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs ${
                        isCurrent ? "bg-go/10 ring-1 ring-go/30" : "bg-white/5"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-white">{c.company_name}</p>
                        <p className="truncate text-[11px] text-white/55">{c.goal || `${c.weekly_hours}h/week`}</p>
                      </div>
                      {isCurrent ? (
                        <span className="shrink-0 text-[11px] font-semibold text-go">Active</span>
                      ) : (
                        <button
                          type="button"
                          disabled={switching === c.company_name}
                          onClick={() => void handleSwitch(c)}
                          className="shrink-0 rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-black hover:bg-neutral-200 disabled:opacity-50"
                        >
                          {switching === c.company_name ? "Opening..." : "Switch"}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

function NextStep({ href, icon, title, body, primary = false }: { href: string; icon: IconName; title: string; body: string; primary?: boolean }) {
  // Glass cards: the first step is marked by a green edge and glow, not a solid fill.
  return (
    <Link
      href={href}
      className={`group flex items-center gap-4 rounded-[22px] p-4 pr-5 text-charcoal backdrop-blur-xl transition-[box-shadow,background-color] ${
        primary
          ? "bg-surface/55 shadow-[0_0_0_1.5px_rgba(255,255,255,0.7),0_0_0_6px_rgba(255,255,255,0.10),0_22px_44px_-26px_rgba(255,255,255,0.75)] hover:bg-surface/75"
          : "bg-surface/50 shadow-[0_0_0_1px_rgba(23,25,35,0.07),0_16px_32px_-28px_rgba(23,25,35,0.4)] hover:bg-surface/75 hover:shadow-[0_0_0_1px_rgba(23,25,35,0.18),0_16px_32px_-28px_rgba(23,25,35,0.4)]"
      }`}
    >
      <span
        className={`grid size-11 shrink-0 place-items-center rounded-2xl ring-1 ${
          primary ? "bg-electric/15 text-electric-ink ring-electric/35" : "bg-surface/70 text-slate ring-charcoal/[0.07]"
        }`}
      >
        <Icon name={icon} className="size-[18px]" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold tracking-[-0.02em]">{title}</span>
        <span className="block text-sm text-quiet">{body}</span>
      </span>
      <Icon name="arrow" className={`size-5 shrink-0 transition-transform group-hover:translate-x-1 ${primary ? "text-electric-ink" : "text-quiet"}`} />
    </Link>
  );
}

function Unavailable({ message }: { message: string }) {
  return (
    <div className="max-w-2xl">
      <Heading step="Founder intake" title="We couldn't load this strategic context." intro={message} />
      <p className="mt-6 text-sm text-muted">
        This error did not change your strategic context.
      </p>
    </div>
  );
}
