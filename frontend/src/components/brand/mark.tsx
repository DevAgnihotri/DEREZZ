/**
 * DEREZZ mark: a to-do list cut down to what matters. Three bars in the app's
 * pile colours: a long green one kept for This week, a shorter yellow one for Later, and
 * a short red one for Drop. Pure SVG, so it renders the same on the server and in the
 * favicon (src/app/icon.svg draws the same shapes).
 */
export function Mark({ className = "size-7", title }: { className?: string; title?: string }) {
  return (
    <svg viewBox="0 0 32 32" fill="none" className={className} role={title ? "img" : undefined} aria-hidden={title ? undefined : true}>
      {title ? <title>{title}</title> : null}
      <rect width="32" height="32" rx="8" fill="#0b0d10" />
      <rect x="7" y="8.5" width="18" height="4" rx="2" fill="#1ccf6a" />
      <rect x="7" y="14" width="12" height="4" rx="2" fill="#f9d66b" />
      <rect x="7" y="19.5" width="6" height="4" rx="2" fill="#e0442f" />
    </svg>
  );
}
