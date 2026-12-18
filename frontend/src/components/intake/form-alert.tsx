/** A form-level message. `role="alert"` makes screen readers announce it on change. */
export function FormAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="rounded-xl border border-error/30 bg-error-soft px-4 py-3 text-sm font-medium text-error"
    >
      {message}
    </p>
  );
}
