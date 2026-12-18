import { useEffect, useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import Link from "@/components/router-link";
import ContextNotFound from "@/app/intake/[contextId]/not-found";

import { AiRoutingBoard, useAiRoutes } from "@/components/ai-routing-board";
import { btnSecondary, Eyebrow } from "@/components/demo/ui";
import { ReviewFlow } from "@/components/review/review-flow";
import { weekChoices } from "@/lib/review/form";
import { isFromMonday } from "@/lib/review/prefill";
import { reviewIdFrom } from "@/lib/review/session";
import type { AiCatalog } from "@/lib/ai-routing";
import type { ReviewSession } from "@/lib/review/types";
import { getAiCatalog, getReviewSession, getStrategicContext } from "@/lib/strategic-context/api-client";
import { isContextId, type StrategicContext } from "@/lib/strategic-context/types";

export default function ReviewPage() {
  const { contextId = "" } = useParams();
  const [search] = useSearchParams();
  const query = Object.fromEntries(search.entries());
  const fromMonday = isFromMonday(query);
  const reviewId = reviewIdFrom(query);
  const [context,setContext]=useState<StrategicContext|null>(null);
  const [catalog,setCatalog]=useState<AiCatalog|null>(null);
  const [initialSession,setInitialSession]=useState<ReviewSession|null>(null);
  const [message,setMessage]=useState<string|null>(null);
  const [missing,setMissing]=useState(!isContextId(contextId));
  useEffect(()=>{ if(!isContextId(contextId)) return; void Promise.all([getStrategicContext(contextId),getAiCatalog(),reviewId?getReviewSession(contextId,reviewId):Promise.resolve(null)]).then(([result,a,restored])=>{ if(!result.ok){if(result.kind==="not_found")setMissing(true);else setMessage(result.message);return;} setContext(result.data); if(a.ok)setCatalog(a.data); if(restored?.ok)setInitialSession(restored.data); }); },[contextId,reviewId]);
  const { routes: aiRoutes, setRoute, applyPreset } = useAiRoutes(catalog);
  if(missing) return <ContextNotFound/>;
  if(message) return <Heading title="We couldn't load this context." intro={message}/>;
  if(!context) return <Heading title="Loading…" intro="Loading your confirmed strategic context."/>;
  if(context.status!=="confirmed") return <Heading title="Confirm your context first." intro="The review weighs a proposal against your confirmed goal and weekly hours. This context is still a draft."><Link href={`/intake/${context.id}`} className={`${btnSecondary} mt-8`}>Review and confirm the draft</Link></Heading>;
  const d=context.details;
  return (
    <>
      <Heading
        title="Is this new idea worth your time right now?"
        intro="Your AI team checks it against your week and your goal. DO, DEFER or DROP. You decide."
      >
        <dl className="mt-6 flex flex-wrap gap-2 text-sm">
          <Fact label="Your main goal">{d.primary_goal}</Fact>
          <Fact label="Hours you have each week">{d.weekly_capacity_hours}</Fact>
        </dl>
        {catalog ? (
          <AiRoutingBoard catalog={catalog} routes={aiRoutes} onRouteChange={setRoute} onPreset={applyPreset} />
        ) : null}
      </Heading>
      <ReviewFlow
        contextId={context.id}
        contextVersion={context.version}
        weeks={weekChoices(new Date())}
        capacityHours={d.weekly_capacity_hours}
        aiCatalog={catalog}
        aiRoutes={aiRoutes}
        aiConfigured={catalog ? catalog.options.length > 0 : null}
        fromMonday={fromMonday}
        initialSession={initialSession && initialSession.review.context.version === context.version ? initialSession : null}
        restoreMissing={reviewId !== null && !initialSession}
      />
      <div className="mx-auto w-full max-w-3xl px-5 pb-16 sm:px-8">
        <Link href={`/intake/${context.id}`} className="text-sm text-quiet underline underline-offset-4 hover:text-charcoal">
          Back to your goal and hours
        </Link>
      </div>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-baseline gap-2 rounded-full border border-rule bg-surface px-3.5 py-1.5">
      <dt className="text-sm font-semibold text-quiet">{label}</dt>
      <dd className="font-medium text-charcoal">{children}</dd>
    </div>
  );
}

function Heading({ title, intro, children }: { title: string; intro: string; children?: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-3xl px-5 pt-32 sm:px-8 sm:pt-36">
      <Eyebrow>AI second opinion</Eyebrow>
      <h1 className="mt-3 text-4xl font-bold leading-[1.02] tracking-tight text-charcoal sm:text-6xl">{title}</h1>
      <p className="mt-4 max-w-2xl text-lg leading-relaxed text-slate">{intro}</p>
      {children}
    </div>
  );
}
