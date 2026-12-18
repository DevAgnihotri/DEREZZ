import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "react-router-dom";
import Link from "@/components/router-link";
import ContextNotFound from "@/app/intake/[contextId]/not-found";

import { useAiRoutes } from "@/components/ai-routing-board";
import { btnSecondary, Icon } from "@/components/demo/ui";
import { MondaySort } from "@/components/week/monday-sort";
import type { AiCatalog } from "@/lib/ai-routing";
import { getAiCatalog, getStrategicContext } from "@/lib/strategic-context/api-client";
import { isContextId, type StrategicContext } from "@/lib/strategic-context/types";

export default function WeekPage() {
  const {contextId=""}=useParams(); const [context,setContext]=useState<StrategicContext|null>(null); const [catalog,setCatalog]=useState<AiCatalog|null>(null); const [message,setMessage]=useState<string|null>(null); const [missing,setMissing]=useState(!isContextId(contextId));
  useEffect(()=>{if(!isContextId(contextId))return;void Promise.all([getStrategicContext(contextId),getAiCatalog()]).then(([r,a])=>{if(!r.ok){if(r.kind==="not_found")setMissing(true);else setMessage(r.message);return;}setContext(r.data);if(a.ok)setCatalog(a.data);});},[contextId]);
  const { routes: aiRoutes } = useAiRoutes(catalog);
  if(missing)return <ContextNotFound/>; if(message)return <Heading title="We couldn't load your setup." intro={message}/>; if(!context)return <Heading title="Loading…" intro="Loading your confirmed setup."/>;
  if(context.status!=="confirmed")return <Heading title="Confirm your setup first." intro="The Monday Sort plans your week against your confirmed goal and weekly hours. This setup is still a draft."><Link href={`/intake/${context.id}`} className={`${btnSecondary} mt-8`}>Check and confirm my setup</Link></Heading>;
  const d = context.details;
  return (
    <>
      <Heading title="Too much to do? Let's find a week that fits." visual>
        <ul className="mt-6 flex flex-wrap items-center gap-2" aria-label="Where tasks can go">
          <li className="inline-flex items-center gap-1.5 rounded-full bg-go px-3.5 py-1.5 text-sm font-bold text-black"><Icon name="calendar" className="size-3.5"/> This week</li>
          <li className="inline-flex items-center gap-1.5 rounded-full bg-sun px-3.5 py-1.5 text-sm font-bold text-black"><Icon name="clock" className="size-3.5"/> Later</li>
          <li className="inline-flex items-center gap-1.5 rounded-full bg-cut px-3.5 py-1.5 text-sm font-bold text-black"><Icon name="x" className="size-3.5"/> Drop</li>
          <li className="ml-1 text-white/60">You decide.</li>
        </ul>
        <div className="mt-8 flex flex-wrap items-center gap-2 text-sm">
          <dl className="contents">
            <Fact label="Your goal" icon="target">{d.primary_goal}</Fact>
            <Fact label="Hours this week" icon="clock">{d.weekly_capacity_hours} h</Fact>
          </dl>
          <Link href={`/intake/${context.id}`} className="ml-1 text-sm text-white/70 underline underline-offset-4 hover:text-white">Change these</Link>
        </div>
      </Heading>
      <MondaySort
        contextId={context.id}
        contextVersion={context.version}
        capacityHours={d.weekly_capacity_hours}
        aiCatalog={catalog}
        aiRoutes={aiRoutes}
        aiConfigured={catalog ? catalog.options.length > 0 : null}
        goal={d.primary_goal}
        puttingOff={d.putting_off}
      />
    </>
  );
}

function Fact({ label, icon, children }: { label: string; icon: "target" | "clock"; children: ReactNode }) {
  return (
    // dt and dd stay direct children of the group, so the description list is valid.
    <div className="grid grid-cols-[auto_1fr] items-center gap-x-3 rounded-2xl bg-white/[0.07] py-2.5 pl-3 pr-5 ring-1 ring-white/10 backdrop-blur">
      <span aria-hidden className="row-span-2 grid size-8 place-items-center rounded-xl bg-electric/15">
        <Icon name={icon} className="size-4 text-electric" />
      </span>
      <dt className="text-xs font-medium text-white/60">{label}</dt>
      <dd className="font-semibold text-white">{children}</dd>
    </div>
  );
}

/** The page title over the site's dot scene, which sits top right on this page. */
function Heading({
  title,
  intro,
  children,
  visual = false,
}: {
  title: string;
  intro?: string;
  children?: ReactNode;
  /** Leave room on the right for the dot scene's week (decorative; the page's own box shows the data). */
  visual?: boolean;
}) {
  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pt-24 sm:px-8 sm:pt-32">
      <section className="relative py-6 text-white sm:py-10">
        <p className="kicker text-white/50">Monday Sort</p>
        <h1 className={`mt-3 max-w-4xl ${visual ? "lg:max-w-[62%]" : ""} text-[clamp(2.4rem,5vw,4.4rem)] font-semibold leading-[1.02] tracking-[-0.035em]`}>{title}</h1>
        {intro ? <p className="mt-4 max-w-2xl text-lg leading-relaxed text-white/60">{intro}</p> : null}
        {children}
      </section>
    </div>
  );
}
