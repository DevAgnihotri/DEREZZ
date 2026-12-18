import { useRef, useState, type FormEvent } from "react";

import {
  confirmDraftAction,
  saveDraftAction,
  type ConfirmState,
  type FormState,
} from "@/app/intake/actions";
import { Icon } from "@/components/demo/ui";
import { formValuesFromDetails, type StrategicContext } from "@/lib/strategic-context/types";

import { CheckSavedDraft } from "./check-saved-draft";
import { ContextFields } from "./context-fields";
import { ContextSummary, formatUtc } from "./context-summary";
import { FormAlert } from "./form-alert";
import { useFocusFirstInvalid } from "./use-focus-first-invalid";

const initialFormState: FormState = { message: null, fieldErrors: {}, values: null, outcomeUnknown: false };
const initialConfirmState: ConfirmState = { message: null, outcomeUnknown: false };

/**
 * Review, edit and confirm a draft. The page re-mounts this component (keyed by
 * version) after every save, so the summary and the confirm button always refer to
 * the version the API holds. Confirmation is blocked while the editor has unsaved
 * edits, so the founder can only confirm what the summary shows.
 */
export function DraftWorkspace({ context, onRefresh }: { context: StrategicContext; onRefresh: () => Promise<void> }) {
  const [dirty, setDirty] = useState(false);
  // Changing the key re-mounts the editor with the saved values and no error state.
  const [editorKey, setEditorKey] = useState(0);
  const [confirmState, setConfirmState] = useState(initialConfirmState);
  const [confirming, setConfirming] = useState(false);

  function discard() {
    setEditorKey((key) => key + 1);
    setDirty(false);
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:items-start lg:gap-10">
      <section aria-labelledby="summary-title" className="space-y-5 lg:sticky lg:top-24">
        <div className="rounded-[28px] bg-surface p-6 shadow-[0_1px_0_rgba(23,25,35,0.04),0_30px_60px_-36px_rgba(23,25,35,0.35)] ring-1 ring-charcoal/[0.06] sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="summary-title" className="text-3xl font-bold tracking-[-0.02em] text-charcoal">
              Your draft
            </h2>
            <p className="rounded-full bg-shell px-3 py-1 text-sm font-semibold text-quiet">
              Version {context.version} · saved {formatUtc(context.updated_at)}
            </p>
          </div>
          <p className="mt-2 text-slate">Exactly what will be confirmed. Check every line.</p>
          <div className="mt-4">
            <ContextSummary details={context.details} />
          </div>
        </div>

        <form
          onSubmit={async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setConfirming(true); const next = await confirmDraftAction(context.id, context.version, confirmState, new FormData(event.currentTarget)); setConfirmState(next); setConfirming(false); if (next.confirmed) await onRefresh(); }}
          aria-labelledby="confirm-title"
          className="relative space-y-4 overflow-hidden rounded-[28px] bg-[#07090b] p-6 text-white sm:p-8"
        >
          <div aria-hidden className="absolute -right-16 -top-20 size-56 rounded-full bg-white/[0.08] blur-[70px]" />
          <h2 id="confirm-title" className="relative text-3xl font-bold tracking-[-0.02em]">
            Confirm
          </h2>
          <label className="relative flex items-start gap-3 text-[15px] font-medium text-white/85">
            <input
              type="checkbox"
              name="acknowledge"
              value="yes"
              required
              disabled={dirty}
              className="mt-0.5 size-5 accent-electric"
            />
            <span>
              I have reviewed version {context.version} of this strategic context and confirm it
              reflects my company today.
            </span>
          </label>
          {dirty ? (
            <p className="relative text-sm font-medium text-sun">
              You have unsaved edits. Save or discard them before confirming.
            </p>
          ) : null}
          <FormAlert message={confirmState.message} />
          {confirmState.outcomeUnknown ? (
            <CheckSavedDraft contextId={context.id} version={context.version} subject="confirmation" />
          ) : null}
          <button
            type="submit"
            disabled={dirty || confirming}
            className="relative inline-flex w-full items-center justify-center gap-2 rounded-full bg-electric px-6 py-4 text-[13px] caps text-black shadow-[0_18px_40px_-14px_rgba(255,255,255,0.8)] transition-colors hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {confirming ? "Confirming…" : "Confirm strategic context"}
          </button>
          <p className="relative flex items-center gap-1.5 text-xs text-white/50">
            <Icon name="lock" className="size-3.5" /> Final once confirmed. It can no longer be edited.
          </p>
        </form>
      </section>

      <DraftEditor
        key={editorKey}
        context={context}
        dirty={dirty}
        onEdit={() => setDirty(true)}
        onDiscard={discard}
        onSaved={onRefresh}
      />
    </div>
  );
}

type DraftEditorProps = {
  context: StrategicContext;
  dirty: boolean;
  onEdit: () => void;
  onDiscard: () => void;
  onSaved: () => Promise<void>;
};

function DraftEditor({ context, dirty, onEdit, onDiscard, onSaved }: DraftEditorProps) {
  const [state, setState] = useState(initialFormState);
  const [saving, setSaving] = useState(false);
  // After a failed save, keep what the founder typed instead of the saved values.
  const values = state.values ?? formValuesFromDetails(context.details);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(formRef, state);

  return (
    <section aria-labelledby="edit-title">
      <h2 id="edit-title" className="text-3xl font-bold tracking-[-0.02em] text-charcoal">
        Edit the draft
      </h2>
      <p className="mt-2 text-slate">Fix anything that&apos;s off, then save. Saving makes a new version.</p>
      <form ref={formRef} onSubmit={async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setSaving(true); const next = await saveDraftAction(context.id, context.version, state, new FormData(event.currentTarget)); setState(next); setSaving(false); if (next.saved) await onSaved(); }} onChange={onEdit} className="mt-6 space-y-6">
        <ContextFields values={values} errors={state.fieldErrors} />
        <div className="space-y-4">
          <FormAlert message={state.message} />
          {state.outcomeUnknown ? (
            <CheckSavedDraft contextId={context.id} version={context.version} subject="changes" />
          ) : null}
          <div className="flex flex-col gap-3 sm:flex-row">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center rounded-full bg-white px-7 py-3.5 text-[13px] caps text-black transition-colors hover:bg-neutral-200 hover:text-black disabled:opacity-60"
            >
              {saving ? "Saving…" : "Save changes"}
            </button>
            <button
              type="button"
              onClick={onDiscard}
              disabled={saving || !dirty}
              className="inline-flex items-center justify-center rounded-full border-2 border-charcoal/15 bg-surface px-7 py-3.5 text-[13px] caps text-charcoal transition-colors hover:border-charcoal/50 disabled:opacity-50"
            >
              Discard edits
            </button>
          </div>
        </div>
      </form>
    </section>
  );
}
