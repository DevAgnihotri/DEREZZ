import Link from "@/components/router-link";

export default function ContextNotFound() {
  return (
    <div className="max-w-2xl">
      <p className="text-sm font-semibold text-muted">
        Founder intake
      </p>
      <h1 className="mt-3 font-display font-bold text-4xl leading-[1.05] text-ink sm:text-5xl">
        This strategic context doesn&apos;t exist.
      </h1>
      <p className="mt-4 text-lg leading-relaxed text-ink-soft">
        The link may be wrong, or the server was reset. There are no accounts yet, so a setup
        can only be reached through its own link.
      </p>
      <Link
        href="/intake?new=1"
        className="mt-8 inline-flex items-center justify-center rounded-full bg-ink px-6 py-3 text-sm font-medium text-paper transition-colors hover:bg-ink-soft"
      >
        Start a new intake
      </Link>
    </div>
  );
}
