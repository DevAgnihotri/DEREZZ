import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import Link from "@/components/router-link";
import { CapacityForm } from "@/components/capacity/capacity-form";
import ContextNotFound from "../not-found";
import { getStrategicContext } from "@/lib/strategic-context/api-client";
import { isContextId, type StrategicContext } from "@/lib/strategic-context/types";

export default function CapacityPage() {
  const { contextId = "" } = useParams();
  const [context,setContext]=useState<StrategicContext|null>(null);
  const [message,setMessage]=useState<string|null>(null);
  const [missing,setMissing]=useState(!isContextId(contextId));
  useEffect(()=>{ if(!isContextId(contextId)) return; void getStrategicContext(contextId).then(r=>{if(r.ok)setContext(r.data); else if(r.kind==="not_found")setMissing(true); else setMessage(r.message);}); },[contextId]);
  if(missing) return <ContextNotFound />;
  if(message) return <Heading title="We couldn't load this context." intro={message} />;
  if(!context) return <p className="text-muted">Loading…</p>;
  if(context.status!=="confirmed") return <><Heading title="Confirm your context first." intro="The capacity check uses your confirmed weekly hours. This context is still a draft."/><Link href={`/intake/${context.id}`} className="mt-8 inline-flex items-center justify-center rounded-full border border-ink/20 px-6 py-3 text-sm font-medium text-ink transition-colors hover:border-ink/50">Review and confirm the draft</Link></>;
  return <><Heading title="Does a new commitment fit this week?" intro={`Using your confirmed capacity of ${context.details.weekly_capacity_hours} hours a week. List what you have already committed to, then the new work you are considering.`}/><p className="mt-4 inline-flex rounded-full bg-surface/70 px-3 py-1.5 text-sm text-slate ring-1 ring-charcoal/[0.06]">Your goal: {context.details.primary_goal}</p><div className="mt-10"><CapacityForm contextId={context.id} contextVersion={context.version}/></div><Link href={`/intake/${context.id}`} className="mt-12 inline-block text-sm text-muted underline underline-offset-4 hover:text-ink">Back to the confirmed context</Link></>;
}
function Heading({title,intro}:{title:string;intro:string}){return <div className="max-w-2xl"><p className="kicker text-electric-ink">Capacity check · no AI</p><h1 className="mt-3 text-4xl font-bold leading-[1.05] tracking-[-0.022em] text-charcoal sm:text-5xl">{title}</h1><p className="mt-4 text-lg leading-relaxed text-slate">{intro}</p></div>;}
