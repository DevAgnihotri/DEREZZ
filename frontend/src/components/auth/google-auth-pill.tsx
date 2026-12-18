import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "@/components/auth/auth-context";

export function GoogleAuthPill() {
  const { user, loading, company, companies, setActiveCompany, signOut, saveCompany } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [companyName, setCompanyName] = useState(company?.company_name ?? "");
  const [goal, setGoal] = useState(company?.goal ?? "");
  const [currentState, setCurrentState] = useState(company?.current_state ?? "");
  const [weeklyHours, setWeeklyHours] = useState(company?.weekly_hours ?? 15);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState(false);

  const handleOpen = () => {
    setCompanyName(company?.company_name ?? "");
    setGoal(company?.goal ?? "");
    setCurrentState(company?.current_state ?? "");
    setWeeklyHours(company?.weekly_hours ?? 15);
    setSavedMsg(false);
    setOpen((v) => !v);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    await saveCompany({
      company_name: companyName.trim(),
      goal: goal.trim(),
      current_state: currentState.trim(),
      weekly_hours: Number(weeklyHours) || 15,
    });
    setSaving(false);
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 2000);
  };

  if (loading) {
    return (
      <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/50">
        Checking...
      </span>
    );
  }

  if (!user) {
    return (
      <Link
        to="/intake"
        className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white shadow-[0_0_20px_rgba(255,255,255,0.08)] transition hover:border-white/40 hover:bg-white/15"
      >
        <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
        Sign in
      </Link>
    );
  }

  const displayName = company?.company_name || user.email || "Founder";

  return (
    <div className="relative">
      <button
        type="button"
        onClick={handleOpen}
        className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1.5 text-xs font-medium text-emerald-100 shadow-[0_0_20px_rgba(52,211,153,0.15)] transition hover:border-emerald-400/50 hover:bg-emerald-400/15"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        <span className="max-w-[140px] truncate">{displayName}</span>
      </button>

      {open && (
        <div className="absolute right-0 top-11 z-50 w-80 rounded-2xl border border-white/15 bg-black/95 p-4 text-xs text-white shadow-[0_0_50px_rgba(52,211,153,0.12)] backdrop-blur-xl">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="min-w-0">
              <p className="truncate font-medium text-white">{company?.company_name || "Signed in"}</p>
              <p className="truncate text-[11px] text-white/50">{user.email}</p>
            </div>
            <button
              type="button"
              onClick={() => void signOut()}
              className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] text-white/70 transition hover:border-white/30 hover:text-white"
            >
              Sign out
            </button>
          </div>

          {companies.length > 1 ? (
            <div className="mt-3 border-b border-white/10 pb-3">
              <p className="text-[11px] font-medium uppercase tracking-wider text-white/50">
                Switch company
              </p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {companies.map((c) => {
                  const active = company?.company_name === c.company_name;
                  return (
                    <button
                      key={c.company_name}
                      type="button"
                      onClick={() => {
                        setActiveCompany(c);
                        setOpen(false);
                        if (c.context_id) navigate(`/intake/${c.context_id}`);
                      }}
                      className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                        active
                          ? "bg-emerald-400/20 text-emerald-200 ring-1 ring-emerald-400/40"
                          : "bg-white/10 text-white/75 hover:bg-white/20 hover:text-white"
                      }`}
                    >
                      {c.company_name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <form onSubmit={(e) => void handleSave(e)} className="mt-3 space-y-2.5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-white/50">
              Company Info (Supabase)
            </p>
            <input
              type="text"
              placeholder="Company name (e.g. Pawtrail)"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
            />
            <input
              type="text"
              placeholder="One goal (e.g. 20 paying walkers)"
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
            />
            <input
              type="text"
              placeholder="Where you are today"
              value={currentState}
              onChange={(e) => setCurrentState(e.target.value)}
              className="w-full rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/40 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <label className="text-white/60">Weekly focused hours</label>
              <input
                type="number"
                min={1}
                max={100}
                value={weeklyHours}
                onChange={(e) => setWeeklyHours(Number(e.target.value))}
                className="w-20 rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-right text-xs text-white focus:border-white/40 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={saving}
              className="w-full rounded-lg bg-white px-3 py-1.5 text-xs font-medium text-black transition hover:bg-white/90 disabled:opacity-50"
            >
              {saving ? "Saving..." : savedMsg ? "Saved to Supabase ✓" : "Save Company Info"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
