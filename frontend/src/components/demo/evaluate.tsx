import { REVIEWERS, type ReviewerRole } from "@/lib/review/present";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useRouter } from "@/lib/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { AgentIcon } from "@/components/agents/agents";
import { AGENT_FOCUS, AGENT_ROLES, HOURS, SAMPLE_INITIATIVE, type InitiativeValues } from "@/lib/demo/scenario";
import { FIELD_ORDER, validateInitiative, type InitiativeErrors, type InitiativeField } from "@/lib/demo/simulate";

import { useDemo } from "./demo-state";
import { btnPrimary, card, DemoLabel, EASE, Eyebrow, field, FIELD_LABELS, Icon, surface } from "./ui";
import { capitalizeField } from "@/lib/text";

const EMPTY: InitiativeValues = { title: "", description: "", whyNow: "", benefit: "", effort: "", evidence: "" };

/** Time each sample reviewer takes to "check in" after submitting: staging, not work. */
const STEP_MS = 380;

export function Evaluate() {
  const router = useRouter();
  const reduce = useReducedMotion();
  const { initiative, submitInitiative } = useDemo();
  const [values, setValues] = useState<InitiativeValues>(initiative ?? EMPTY);
  const [errors, setErrors] = useState<InitiativeErrors>({});
  const [step, setStep] = useState<number | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const timers = useRef<number[]>([]);

  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);

  const set = (key: InitiativeField, value: string) => {
    setValues((v) => ({ ...v, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const found = validateInitiative(values);
    setErrors(found);
    const first = FIELD_ORDER.find((k) => found[k]);
    if (first) {
      formRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
      return;
    }
    const clean = Object.fromEntries(FIELD_ORDER.map((k) => [k, values[k].trim()])) as InitiativeValues;
    const ms = reduce ? 0 : STEP_MS;
    setStep(0);
    AGENT_ROLES.forEach((_, i) => timers.current.push(window.setTimeout(() => setStep(i + 1), ms * (i + 1))));
    timers.current.push(
      window.setTimeout(() => {
        submitInitiative(clean);
        router.push("/demo/review");
      }, ms * (AGENT_ROLES.length + 1)),
    );
  };

  const invalid = (key: InitiativeField) => (errors[key] ? { "aria-invalid": true, "aria-describedby": `ev-${key}-error` } : {});
  const errorText = (key: InitiativeField) => (
    <AnimatePresence>
      {errors[key] ? (
        <motion.p
          id={`ev-${key}-error`}
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="mt-2 text-sm font-medium text-cut"
        >
          {errors[key]}
        </motion.p>
      ) : null}
    </AnimatePresence>
  );

  const row = (key: InitiativeField, control: ReactNode, hint?: string) => (
    <div>
      <label htmlFor={`ev-${key}`} className="flex items-baseline justify-between gap-3 text-sm font-semibold">
        {FIELD_LABELS[key]}
        {hint ? <span className="text-xs font-normal text-quiet">{hint}</span> : null}
      </label>
      <div className="mt-2">{control}</div>
      {errorText(key)}
    </div>
  );

  const textarea = (key: InitiativeField, rows: number, placeholder: string) => (
    <textarea
      id={`ev-${key}`}
      name={key}
      rows={rows}
      value={values[key]}
      onChange={(e) => set(key, capitalizeField(e.target))}
      placeholder={placeholder}
      className={`${field} resize-none [field-sizing:content] min-h-20`}
      {...invalid(key)}
    />
  );

  const hasErrors = FIELD_ORDER.some((k) => errors[k]);
  const busy = step !== null;
  const effort = values.effort.trim();

  return (
    <div className="mx-auto w-full max-w-6xl px-5 pb-24 pt-28 sm:pt-32">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE }}>
        <Eyebrow>Step 2 · Evaluate an initiative</Eyebrow>
        <h1 className="mt-4 max-w-3xl text-[clamp(2.5rem,6vw,4.5rem)] font-bold leading-[0.98] tracking-[-0.012em]">
          What’s competing <span className="font-display font-bold tracking-[-0.02em] text-electric-ink">for your week?</span>
        </h1>
      </motion.div>

      <div className="mt-10 grid grid-cols-1 items-start gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.8, ease: EASE, delay: 0.1 }}
          className={`${surface} p-6 sm:p-8`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-bold tracking-tight">Initiative details</h2>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setValues({ ...SAMPLE_INITIATIVE });
                setErrors({});
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-sun px-3.5 py-1.5 text-xs font-semibold text-black transition-transform disabled:opacity-50"
            >
              <Icon name="spark" className="size-3.5" />
              Use sample initiative
            </button>
          </div>

          <form ref={formRef} onSubmit={onSubmit} noValidate className="mt-6 space-y-5">
            {hasErrors ? (
              <p role="alert" className="flex items-start gap-2 rounded-2xl bg-cut-soft px-4 py-3 text-sm font-medium text-cut">
                <Icon name="info" className="mt-px size-4 shrink-0" />
                Some details are missing. Everything you typed is kept.
              </p>
            ) : null}

            {row(
              "title",
              <input
                id="ev-title"
                name="title"
                value={values.title}
                onChange={(e) => set("title", capitalizeField(e.target))}
                placeholder="e.g. Backend migration"
                className={field}
                {...invalid("title")}
              />,
            )}
            {row("description", textarea("description", 2, "The work, in a sentence or two."))}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              {row("whyNow", textarea("whyNow", 3, "What makes this urgent?"))}
              {row("benefit", textarea("benefit", 3, "The result you expect."))}
            </div>
            {row(
              "effort",
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="One hour less"
                  onClick={() => set("effort", String(Math.max(1, Math.floor(Number(effort) || 1) - 1)))}
                  className="grid size-12 shrink-0 place-items-center rounded-2xl border border-rule bg-surface text-slate transition-colors hover:border-charcoal/30 hover:text-charcoal"
                >
                  <Icon name="minus" />
                </button>
                <input
                  id="ev-effort"
                  name="effort"
                  inputMode="decimal"
                  value={values.effort}
                  onChange={(e) => set("effort", e.target.value)}
                  placeholder="10"
                  className={`${field} w-28 text-center font-mono tabular-nums`}
                  {...invalid("effort")}
                />
                <button
                  type="button"
                  aria-label="One hour more"
                  onClick={() => set("effort", String(Math.min(80, Math.floor(Number(effort) || 0) + 1)))}
                  className="grid size-12 shrink-0 place-items-center rounded-2xl border border-rule bg-surface text-slate transition-colors hover:border-charcoal/30 hover:text-charcoal"
                >
                  <Icon name="plus" />
                </button>
                <span className="ml-1 text-sm text-quiet">{HOURS.remaining} h free this week</span>
              </div>,
            )}
            {row("evidence", textarea("evidence", 2, "Data, user quotes, incidents. Leave blank if you have none yet."), "Optional")}

            <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
              {busy ? "Preparing the sample review…" : "Get a recommendation"}
              {busy ? null : <Icon name="arrow" className="size-4 transition-transform duration-300 group-hover:translate-x-1" />}
            </button>
          </form>
        </motion.div>

        <div className="space-y-4 lg:sticky lg:top-28">
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: EASE, delay: 0.2 }}
            className={`${card} overflow-hidden bg-raised p-6 text-white`}
          >
            <div aria-hidden className="absolute -right-12 -top-12 size-44 rounded-full bg-electric/50 blur-3xl" />
            <p className="relative text-sm font-semibold text-white/60">Preview</p>
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.p
                key={values.title.trim() ? "t" : "empty"}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                className="relative mt-3 break-words font-display text-2xl font-bold tracking-[-0.015em]"
              >
                {values.title.trim() || "Untitled initiative"}
              </motion.p>
            </AnimatePresence>
            <p className="relative mt-2 line-clamp-3 break-words text-sm text-white/70">
              {values.description.trim() || "Its description will appear here as you type."}
            </p>
            <div className="relative mt-6 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-white/10 px-3 py-1.5 font-mono">
                {effort ? `${effort} h requested` : "— h requested"}
              </span>
              <span className="rounded-full bg-sun px-3 py-1.5 font-mono text-black">{HOURS.remaining} h free</span>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: EASE, delay: 0.3 }}
            className={`${surface} p-6`}
          >
            <div className="flex items-center justify-between gap-3">
              <h2 className="kicker font-sans">Who reviews it</h2>
              <DemoLabel>Scripted</DemoLabel>
            </div>
            <ol className="mt-4 space-y-2" aria-live="polite">
              {AGENT_ROLES.map((role, i) => {
                const done = step !== null && step > i;
                return (
                  <li key={role} className="flex items-center gap-3 rounded-xl px-1 py-1.5">
                    <motion.span
                      animate={done ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                      transition={{ duration: 0.4 }}
                      className="relative shrink-0"
                    >
                      <AgentIcon role={role.toLowerCase() as ReviewerRole} className="size-9 rounded-lg" />
                      {done ? (
                        <span className="absolute -bottom-1 -right-1 grid size-4 place-items-center rounded-full bg-go text-black ring-2 ring-white">
                          <Icon name="check" className="size-2.5" />
                        </span>
                      ) : null}
                    </motion.span>
                    <span className="min-w-0 text-sm">
                      <span className="font-semibold">
                        {REVIEWERS[role.toLowerCase() as ReviewerRole].name} ({role})
                      </span>
                      <span className="text-quiet"> · {AGENT_FOCUS[role]}</span>
                      {done ? <span className="sr-only"> (ready)</span> : null}
                    </span>
                  </li>
                );
              })}
            </ol>
            <p className="mt-4 text-xs leading-relaxed text-quiet">
              No model is called. The review is pre-written for the sample initiative; if you change the details, the review says which ones it did not consider.
            </p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
