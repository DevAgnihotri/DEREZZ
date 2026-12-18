import { useEffect, useState } from "react";

export interface ProviderOption {
  id: string;
  provider: string;
  model: string;
}

interface FeatureProviderSelectProps {
  featureKey: "scope-cutter" | "prd-generator";
  value: string;
  onChange: (providerId: string) => void;
}

export function FeatureProviderSelect({
  featureKey,
  value,
  onChange,
}: FeatureProviderSelectProps) {
  const [options, setOptions] = useState<ProviderOption[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    fetch("/ai/catalog")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { default_option?: string | null; options?: ProviderOption[] } | null) => {
        if (!mounted || !data) return;
        const list = data.options ?? [];
        setOptions(list);
        const storageKey = `DEREZZ.provider.${featureKey}`;
        const saved = window.localStorage.getItem(storageKey);
        if (saved && list.some((p) => p.id === saved)) {
          onChange(saved);
        } else if (data.default_option) {
          onChange(data.default_option);
        } else if (list[0]) {
          onChange(list[0].id);
        }
      })
      .catch(() => {
        // ignore
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });
    return () => {
      mounted = false;
    };
  }, [featureKey, onChange]);

  const handleSelect = (next: string) => {
    window.localStorage.setItem(`DEREZZ.provider.${featureKey}`, next);
    onChange(next);
  };

  if (loading) {
    return (
      <span className="rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-white/40">
        Loading AI...
      </span>
    );
  }

  if (options.length === 0) {
    return (
      <span className="rounded-lg border border-amber-400/30 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-200">
        No AI key in .env
      </span>
    );
  }

  return (
    <label className="inline-flex items-center gap-2 text-xs text-white/60">
      <span>AI for this tool:</span>
      <select
        value={value}
        onChange={(e) => handleSelect(e.target.value)}
        className="rounded-lg border border-white/20 bg-black px-2.5 py-1 text-xs text-white focus:border-white/40 focus:outline-none"
      >
        {options.map((opt) => (
          <option key={opt.id} value={opt.id}>
            {opt.provider} · {opt.model}
          </option>
        ))}
      </select>
    </label>
  );
}
