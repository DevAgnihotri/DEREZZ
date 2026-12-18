import { useEffect, type RefObject } from "react";

// Text inputs carry aria-invalid; the stage radios are marked on their fieldset.
const FIRST_INVALID = '[aria-invalid="true"], fieldset[data-invalid="true"] input';

/**
 * After a submission comes back with field errors, move focus to the first invalid
 * field (in page order) so keyboard and screen-reader users land on it. Runs only when
 * a new result arrives; values and error text are untouched.
 */
export function useFocusFirstInvalid(
  formRef: RefObject<HTMLFormElement | null>,
  state: { fieldErrors: Readonly<Record<string, string | undefined>> },
): void {
  useEffect(() => {
    if (Object.keys(state.fieldErrors).length === 0) return;
    formRef.current?.querySelector<HTMLElement>(FIRST_INVALID)?.focus();
  }, [formRef, state]);
}
