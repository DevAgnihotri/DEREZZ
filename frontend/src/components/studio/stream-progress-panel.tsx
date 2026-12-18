interface StreamProgressPanelProps {
  status: string;
  done: string[];
  remaining: string[];
  active: boolean;
}

export function StreamProgressPanel({
  status,
  done,
  remaining,
  active,
}: StreamProgressPanelProps) {
  if (!active && done.length === 0 && remaining.length === 0) return null;

  return (
    <div className="rounded-2xl border border-white/15 bg-white/[0.03] p-4 backdrop-blur-md">
      <div className="flex items-center gap-2.5">
        <span
          className={`h-2 w-2 rounded-full ${
            active ? "animate-pulse bg-sky-400 shadow-[0_0_10px_#38bdf8]" : "bg-emerald-400"
          }`}
        />
        <p className="text-sm font-medium text-white">{status || "Working..."}</p>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-300/80">
            What is done
          </p>
          <ul className="mt-1.5 space-y-1 text-xs text-white/80">
            {done.length === 0 ? (
              <li className="text-white/40">Starting...</li>
            ) : (
              done.map((step) => (
                <li key={step} className="flex items-center gap-1.5">
                  <span className="text-emerald-400">✓</span>
                  <span>{step}</span>
                </li>
              ))
            )}
          </ul>
        </div>

        <div>
          <p className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            What remains
          </p>
          <ul className="mt-1.5 space-y-1 text-xs text-white/55">
            {remaining.length === 0 ? (
              <li className="text-emerald-300/80">Nothing — all steps complete</li>
            ) : (
              remaining.map((step) => (
                <li key={step} className="flex items-center gap-1.5">
                  <span className="text-white/30">○</span>
                  <span>{step}</span>
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </div>
  );
}
