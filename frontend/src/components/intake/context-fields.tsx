import type { ReactNode } from "react";

import { CARD_BY_NAME, SETUP_STEPS, type SetupCard } from "@/lib/strategic-context/cards";
import {
  STAGES,
  STAGE_HINTS,
  STAGE_LABELS,
  type FieldErrors,
  type FieldName,
  type FormValues,
} from "@/lib/strategic-context/types";
import { capitalizeField } from "@/lib/text";

const inputClass =
  "mt-2.5 block w-full rounded-2xl border bg-surface/70 px-4 py-3 text-lg font-medium tracking-[-0.015em] text-charcoal transition-[border-color,box-shadow,background-color] duration-200 placeholder:font-normal placeholder:text-quiet/60 hover:border-charcoal/25 focus:border-electric focus:bg-surface focus:shadow-[0_0_0_5px_rgba(255,255,255,0.15)] focus:outline-none focus-visible:outline-none disabled:opacity-60";

function borderFor(error: string | undefined) {
  return error ? "border-error" : "border-charcoal/10";
}

const legendClass = "font-display text-2xl font-bold tracking-[-0.015em] text-charcoal";
const sectionClass = "rounded-[28px] bg-surface/80 p-6 ring-1 ring-charcoal/[0.06] backdrop-blur-xl sm:p-8";

type FieldProps = {
  name: FieldName;
  error?: string;
  children: (describedBy: string | undefined) => ReactNode;
};

/** One question, asked in the setup card's own words. */
function Field({ name, error, children }: FieldProps) {
  const { label, hint, optional } = CARD_BY_NAME[name];
  const hintId = hint ? `${name}-hint` : undefined;
  const errorId = error ? `${name}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={name} className="flex items-baseline justify-between gap-3 text-[15px] font-semibold tracking-[-0.01em] text-charcoal">
        {label}
        {optional ? <span className="text-xs font-medium text-quiet">Optional</span> : null}
      </label>
      {hint ? (
        <p id={hintId} className="mt-1 text-sm text-quiet">
          {hint}
        </p>
      ) : null}
      {children(describedBy)}
      {error ? (
        <p id={errorId} className="mt-1.5 text-sm font-medium text-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type ContextFieldsProps = {
  values: FormValues;
  errors: FieldErrors;
};

/**
 * The strategic context inputs, shared by the intake form and the draft editor, grouped
 * by the same four steps as setup, with each step's optional extras (the goal's deadline,
 * other goals, what is ruled out) beside it. The browser only checks
 * that required fields are filled; every other rule is the API's.
 */
export function ContextFields({ values, errors }: ContextFieldsProps) {
  const common = (name: FieldName, describedBy: string | undefined) => ({
    id: name,
    name,
    defaultValue: values[name],
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": describedBy,
    className: `${inputClass} ${borderFor(errors[name])}`,
  });

  const control = (card: SetupCard) => {
    const { name } = card;
    if (card.kind === "stage") return <StageField key={name} value={values.stage} error={errors.stage} />;
    const required = !card.optional;
    return (
      <Field key={name} name={name} error={errors[name]}>
        {(d) =>
          card.kind === "long" ? (
            <textarea
              rows={name === "putting_off" || name === "product_description" ? 2 : 3}
              required={required}
              onChange={(e) => capitalizeField(e.currentTarget)}
              {...common(name, d)}
            />
          ) : card.kind === "number" ? (
            <input type="number" inputMode="numeric" step={1} required={required} {...common(name, d)} />
          ) : card.kind === "date" ? (
            <input type="date" {...common(name, d)} />
          ) : (
            <input
              type="text"
              required={required}
              autoComplete={name === "company_name" ? "organization" : undefined}
              onChange={(e) => capitalizeField(e.currentTarget)}
              {...common(name, d)}
            />
          )
        }
      </Field>
    );
  };

  return (
    <div className="space-y-6">
      {SETUP_STEPS.map((step) => {
        const cards = [...step.cards, ...(step.later ?? [])];
        return (
          <div key={step.title} className={sectionClass}>
            <fieldset className="space-y-6">
              <legend className={legendClass}>{step.title}</legend>
              {cards.map(control)}
            </fieldset>
          </div>
        );
      })}
    </div>
  );
}

function StageField({ value, error }: { value: string; error?: string }) {
  return (
    <fieldset aria-describedby={error ? "stage-error" : undefined} data-invalid={error ? "true" : undefined}>
      <legend className="text-[15px] font-semibold tracking-[-0.01em] text-charcoal">{CARD_BY_NAME.stage.label}</legend>
      {/* Radios, not a <select>: React resets the form after an action, and a reset
          <select> loses the choice, while radios restore their defaultChecked. */}
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {STAGES.map((stage, index) => (
          <label
            key={stage}
            className={`flex cursor-pointer items-start gap-2.5 rounded-2xl border bg-surface/70 px-3 py-2.5 text-sm font-semibold text-charcoal transition-colors hover:border-charcoal/30 has-[:checked]:border-electric has-[:checked]:bg-electric-soft/70 ${borderFor(error)}`}
          >
            <input
              type="radio"
              name="stage"
              value={stage}
              required
              defaultChecked={value === stage}
              id={index === 0 ? "stage" : undefined}
              className="mt-0.5 accent-electric"
            />
            <span>
              {STAGE_LABELS[stage]}
              <span className="block text-xs font-normal text-quiet">{STAGE_HINTS[stage]}</span>
            </span>
          </label>
        ))}
      </div>
      {error ? (
        <p id="stage-error" className="mt-1.5 text-sm font-medium text-error">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
