import { resultRows } from "@/lib/capacity/present";
import type { CapacityAssessment } from "@/lib/capacity/types";

/** Display only: every number here was computed by the API. Text is rendered as text. */

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <h3 className="kicker font-sans text-charcoal">{title}</h3>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate">
        {items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    </section>
  );
}

export function AssessmentResult({ assessment, stale }: { assessment: CapacityAssessment; stale: boolean }) {
  const f = assessment.figures;
  const rows = resultRows(assessment);

  // Announcements come from the form's persistent status region, which is always in
  // the page; a live region that appears together with its content is often missed.
  return (
    <section
      aria-labelledby="result-heading"
      aria-describedby={stale ? "result-stale" : undefined}
      className={`rounded-[28px] bg-surface/80 p-6 ring-1 backdrop-blur-xl sm:p-8 ${stale ? "ring-charcoal/30" : "ring-charcoal/[0.06]"}`}
    >
      {stale ? (
        <p
          id="result-stale"
          className="mb-5 rounded-xl border border-ink/20 bg-paper-2 px-4 py-3 text-sm font-medium text-ink"
        >
          Out of date: you changed the inputs. These figures describe the previous inputs. Check
          capacity again to update them.
        </p>
      ) : null}
      <div className={stale ? "opacity-60" : undefined}>
      <p className="text-sm font-medium text-quiet">
        Week {assessment.week} · context version {assessment.context.version} · {f.completeness} information
      </p>
      <h2 id="result-heading" className="mt-2 text-3xl font-bold tracking-[-0.02em] text-charcoal">
        {stale ? "Capacity facts (out of date)" : "Capacity facts"}
      </h2>
      <dl className="mt-6 divide-y divide-charcoal/[0.06] text-[15px]">
        {rows.map(({ label, value }) => (
          <div key={label} className="flex justify-between gap-6 py-2.5">
            <dt className="text-slate">{label}</dt>
            <dd className="text-right font-mono font-semibold text-charcoal">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-8 space-y-6">
        <List title="How this was worked out" items={assessment.explanation} />
        <List
          title="No estimate given"
          items={assessment.unestimated.map((id) => {
            const c = [...assessment.existing, assessment.proposal].find((x) => x.id === id);
            return c ? c.description : id;
          })}
        />
        <List title="Assumptions" items={assessment.assumptions} />
        <List title="Not assessed here" items={assessment.not_assessed} />
      </div>

      <p className="mt-8 rounded-2xl bg-shell/70 px-4 py-3 text-sm text-slate">
        These are facts from your own numbers, not a recommendation. No DO / DEFER / DROP verdict is
        made, nothing was saved, and your commitments were not changed. What to do is your decision.
      </p>
      </div>
    </section>
  );
}
