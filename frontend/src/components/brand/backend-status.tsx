import { useEffect, useState } from "react";

type Status = "checking" | "live" | "offline";

const API_BASE = (import.meta.env.VITE_API_URL ?? "").replace(/\/+$/, "");

/** Compact pill showing whether the backend `/health` endpoint is reachable. */
export function BackendStatus() {
  const [status, setStatus] = useState<Status>("checking");

  useEffect(() => {
    let active = true;

    async function check() {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4000);
      try {
        const res = await fetch(`${API_BASE}/health`, { signal: controller.signal });
        if (active) setStatus(res.ok ? "live" : "offline");
      } catch {
        if (active) setStatus("offline");
      } finally {
        clearTimeout(timer);
      }
    }

    check();
    const interval = setInterval(check, 30_000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const styles: Record<Status, { dot: string; label: string; pill: string }> = {
    checking: {
      dot: "bg-charcoal/40 animate-pulse",
      label: "API…",
      pill: "border-charcoal/10 text-charcoal/60",
    },
    live: {
      dot: "bg-emerald-500",
      label: "API Live",
      pill: "border-emerald-500/25 bg-emerald-500/10 text-emerald-700",
    },
    offline: {
      dot: "bg-rose-500",
      label: "API Offline",
      pill: "border-rose-500/25 bg-rose-500/10 text-rose-700",
    },
  };

  const s = styles[status];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide ${s.pill}`}
      title={status === "live" ? "Backend is live" : status === "offline" ? "Backend is unreachable" : "Checking backend status"}
    >
      <span className={`size-1.5 rounded-full ${s.dot}`} />
      <span>{s.label}</span>
    </span>
  );
}
