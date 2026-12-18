export interface CompanyActivity {
  id: string;
  kind: "scope-cutter" | "prd-generator" | "monday-sort";
  title: string;
  summary: string;
  companyName?: string;
  createdAt: string;
}

const KEY = "DEREZZ.company-activities";

export function readActivities(): CompanyActivity[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CompanyActivity[]) : [];
  } catch {
    return [];
  }
}

export function logActivity(entry: Omit<CompanyActivity, "id" | "createdAt">): void {
  try {
    const next: CompanyActivity = {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      createdAt: new Date().toISOString(),
    };
    const prev = readActivities();
    window.localStorage.setItem(KEY, JSON.stringify([next, ...prev].slice(0, 50)));
  } catch {
    // ignore storage errors
  }
}

export function removeActivity(id: string): CompanyActivity[] {
  const next = readActivities().filter((a) => a.id !== id);
  try {
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function clearActivities(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
