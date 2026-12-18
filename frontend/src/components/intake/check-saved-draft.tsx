import { useRouter } from "@/lib/navigation";
import { useState, useTransition } from "react";

import { checkDraftAction } from "@/app/intake/actions";

type Props = {
  contextId: string;
  /** The version this page was showing when the uncertain write was sent. */
  version: number;
  subject: "changes" | "confirmation";
};

type Finding = { text: string; changed: boolean };

/**
 * Shown after a save or confirmation whose outcome is unknown (for example a timeout).
 * It asks the API for the draft's current version and status without re-rendering the
 * page, so whatever the founder typed stays in the form. Showing the latest version is
 * a separate, deliberate step.
 */
export function CheckSavedDraft({ contextId, version, subject }: Props) {
  const router = useRouter();
  const [checking, startTransition] = useTransition();
  const [finding, setFinding] = useState<Finding | null>(null);

  function describe(draft: { version: number; status: "draft" | "confirmed" }): Finding {
    if (draft.status === "confirmed") {
      return subject === "confirmation"
        ? { text: "Your confirmation was recorded.", changed: true }
        : { text: "This draft has been confirmed and can no longer be edited.", changed: true };
    }
    // The same version only shows what the API holds at this moment: a write that timed
    // out may still be completing. Repeating it is safe either way, because it carries
    // the old version and the API refuses it (409) if the first attempt landed.
    if (draft.version === version) {
      return subject === "changes"
        ? {
            text: `The saved draft is still at version ${version}, so your changes are not in it yet. A save that timed out may still be completing, so check again in a moment. Saving again is safe: if the first save went through, the second is refused rather than applied twice.`,
            changed: false,
          }
        : {
            text: `The draft is still unconfirmed at version ${version}. A confirmation that timed out may still be completing, so check again in a moment. Confirming again is safe: if the first attempt went through, the second is refused.`,
            changed: false,
          };
    }
    return subject === "changes"
      ? {
          text: `The saved draft is now version ${draft.version}. Show it to see whether it contains your changes.`,
          changed: true,
        }
      : {
          text: `The draft changed to version ${draft.version} in the meantime and is not confirmed. Review the latest version before confirming.`,
          changed: true,
        };
  }

  function check() {
    startTransition(async () => {
      const draft = await checkDraftAction(contextId);
      setFinding(draft.ok ? describe(draft) : { text: draft.message, changed: false });
    });
  }

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={check}
        disabled={checking}
        className="inline-flex items-center justify-center rounded-full border border-ink/20 px-5 py-2 text-sm font-medium text-ink transition-colors hover:border-ink/50 disabled:opacity-60"
      >
        {checking ? "Checking…" : "Check the saved draft"}
      </button>
      {finding ? (
        <p role="status" className="text-sm text-ink-soft">
          {finding.text}
        </p>
      ) : null}
      {finding?.changed ? (
        <button
          type="button"
          onClick={() => router.refresh()}
          className="inline-flex items-center justify-center rounded-full bg-ink px-5 py-2 text-sm font-medium text-paper transition-colors hover:bg-ink-soft"
        >
          Show the latest version
        </button>
      ) : null}
    </div>
  );
}
