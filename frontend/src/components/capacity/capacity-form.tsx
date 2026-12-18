import { useRef, useState, type FormEvent } from "react";

import { assessCapacityAction, type CapacityState } from "@/app/intake/[contextId]/capacity/actions";
import { FormAlert } from "@/components/intake/form-alert";
import { useFocusFirstInvalid } from "@/components/intake/use-focus-first-invalid";
import { EMPTY_CAPACITY_VALUES, existingField, type CapacityFieldErrors } from "@/lib/capacity/form";
import {
  commitmentLabels,
  DESCRIPTION_LABEL,
  HOURS_LABEL,
  resultAnnouncement,
  STALE_ANNOUNCEMENT,
} from "@/lib/capacity/present";

import { AssessmentResult } from "./assessment-result";

const initialState: CapacityState = { values: null, fieldErrors: {}, message: null, assessment: null, run: 0 };

const inputClass =
  "block w-full rounded-xl border bg-surface/80 px-4 py-3 text-base font-medium text-charcoal transition-[border-color,box-shadow] placeholder:font-normal placeholder:text-quiet/60 hover:border-charcoal/25 focus:border-electric focus:shadow-[0_0_0_4px_rgba(255,255,255,0.14)] focus:outline-none focus-visible:outline-none";
const border = (error: string | undefined) => (error ? "border-error" : "border-charcoal/10");
const card = "rounded-[28px] bg-surface/75 p-6 ring-1 ring-charcoal/[0.06] backdrop-blur-xl sm:p-8";

function ErrorText({ id, error }: { id: string; error: string | undefined }) {
  if (!error) return null;
  return (
    <p id={`${id}-error`} className="mt-1 text-sm font-medium text-error">
      {error}
    </p>
  );
}

/**
 * One description + hours pair. Each input has a visible label; its accessible name adds
 * the row ("Existing commitment 2: …") so every field is unique out of context, too.
 * The browser checks nothing: every rule is the API's.
 */
function CommitmentRow({
  descriptionName,
  hoursName,
  row,
  values,
  errors,
  showLabels = true,
}: {
  descriptionName: string;
  hoursName: string;
  row: number | "proposal";
  /** Visible labels on the first row only; later rows keep them for screen readers. */
  showLabels?: boolean;
  values: { description: string; hours: string };
  errors: CapacityFieldErrors;
}) {
  const dError = errors[descriptionName];
  const hError = errors[hoursName];
  const labels = commitmentLabels(row);
  const labelClass = showLabels ? "mb-1.5 block text-sm font-medium text-slate" : "sr-only";
  return (
    <fieldset className="grid grid-cols-[1fr_7rem] gap-x-3">
      <legend className="sr-only">{labels.group}</legend>
      <div>
        <label htmlFor={descriptionName} className={labelClass}>
          <span className="sr-only">{labels.group}: </span>
          {DESCRIPTION_LABEL}
        </label>
        <input
          id={descriptionName}
          name={descriptionName}
          type="text"
          defaultValue={values.description}
          aria-invalid={dError ? true : undefined}
          aria-describedby={dError ? `${descriptionName}-error` : undefined}
          className={`${inputClass} ${border(dError)}`}
        />
        <ErrorText id={descriptionName} error={dError} />
      </div>
      <div>
        <label htmlFor={hoursName} className={labelClass}>
          <span className="sr-only">{labels.group}: </span>
          {HOURS_LABEL}
        </label>
        <input
          id={hoursName}
          name={hoursName}
          type="text"
          inputMode="decimal"
          defaultValue={values.hours}
          aria-invalid={hError ? true : undefined}
          aria-describedby={hError ? `${hoursName}-error` : undefined}
          className={`${inputClass} ${border(hError)}`}
        />
        <ErrorText id={hoursName} error={hError} />
      </div>
    </fieldset>
  );
}

export function CapacityForm({ contextId, contextVersion }: { contextId: string; contextVersion: number }) {
  const [state, setState] = useState(initialState);
  const [pending, setPending] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(formRef, state);
  const values = state.values ?? EMPTY_CAPACITY_VALUES;
  const errors = state.fieldErrors;

  // A result describes the inputs it was computed from. Once the founder edits any
  // input, mark it out of date until the next check; a new result clears the mark.
  const [stale, setStale] = useState(false);
  const [shownState, setShownState] = useState(state);
  if (shownState !== state) {
    setShownState(state);
    setStale(false);
  }
  const markStale = () => {
    if (state.assessment && !stale) setStale(true);
  };

  // Always in the page, so screen readers announce changes to it. A no-break space on
  // alternate runs makes a repeated identical result count as a change.
  const announcement = !state.assessment
    ? ""
    : stale
      ? STALE_ANNOUNCEMENT
      : `${resultAnnouncement(state.assessment)}${state.run % 2 ? "\u00a0" : ""}`;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)] lg:items-start">
      <form
        ref={formRef}
        onSubmit={async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setPending(true); setState(await assessCapacityAction(contextId, contextVersion, state, new FormData(event.currentTarget))); setPending(false); }}
        onInput={markStale}
        className="space-y-6"
        aria-describedby="capacity-status"
      >
        <div className={card}>
          <label htmlFor="week" className="text-lg font-semibold tracking-[-0.02em] text-charcoal">
            Week to check
          </label>
          <p id="week-hint" className="mt-1 text-sm text-quiet">
            An ISO week, for example 2026-W49. Every commitment below is planned for this week.
          </p>
          <input
            id="week"
            name="week"
            type="week"
            required
            defaultValue={values.week}
            aria-invalid={errors.week ? true : undefined}
            aria-describedby={["week-hint", errors.week ? "week-error" : ""].filter(Boolean).join(" ")}
            className={`mt-2 max-w-xs ${inputClass} ${border(errors.week)}`}
          />
          <ErrorText id="week" error={errors.week} />
        </div>

        <fieldset className={`${card} space-y-3`}>
          <legend className="sr-only">Already committed this week</legend>
          <p aria-hidden className="text-lg font-semibold tracking-[-0.02em] text-charcoal">
            Already committed this week
          </p>
          <p className="text-sm text-quiet">
            Up to {values.existing.length} items. Leave hours blank if you have no estimate; leave a row
            empty to skip it. Hours are in quarter steps, for example 1.5 or 2.25.
          </p>
          {values.existing.map((row, i) => (
            <CommitmentRow
              key={i}
              row={i}
              descriptionName={existingField("description", i)}
              hoursName={existingField("hours", i)}
              values={row}
              errors={errors}
              showLabels={i === 0}
            />
          ))}
        </fieldset>

        <fieldset className={`${card} space-y-3 shadow-[0_0_0_1.5px_rgba(255,255,255,0.55),0_24px_48px_-32px_rgba(255,255,255,0.6)] ring-0`}>
          <legend className="sr-only">The new commitment you are considering</legend>
          <p aria-hidden className="text-lg font-semibold tracking-[-0.02em] text-charcoal">
            The new commitment you are considering
          </p>
          <CommitmentRow
            row="proposal"
            descriptionName="proposal_description"
            hoursName="proposal_hours"
            values={values.proposal}
            errors={errors}
          />
        </fieldset>

        <div id="capacity-status" className="space-y-4">
          <FormAlert message={state.message} />
          <button
            type="submit"
            disabled={pending}
            className="inline-flex w-full items-center justify-center rounded-full bg-white px-7 py-3.5 text-[13px] caps text-black shadow-[0_14px_30px_-16px_rgba(23,25,35,0.8)] transition-colors hover:bg-neutral-200 hover:text-black disabled:opacity-60 sm:w-auto"
          >
            {pending ? "Checking…" : "Check capacity"}
          </button>
          <p className="text-sm text-quiet">
            This only calculates. Nothing is saved and none of your commitments are changed.
          </p>
        </div>
      </form>
      <p role="status" className="sr-only">
        {announcement}
      </p>
      <div className="lg:sticky lg:top-24">
        {state.assessment ? (
          <AssessmentResult assessment={state.assessment} stale={stale} />
        ) : (
          <div className="rounded-[28px] border border-dashed border-charcoal/15 p-8 text-center">
            <p className="text-lg font-semibold tracking-[-0.02em] text-charcoal">Your answer shows here.</p>
            <p className="mt-1 text-sm text-quiet">Plain arithmetic on your own numbers. No AI.</p>
          </div>
        )}
      </div>
    </div>
  );
}
