import { useState, type FormEvent, type ReactNode } from "react";

import { useAuth } from "@/components/auth/auth-context";
import { SiteShell } from "@/components/home/shell";
import { DotField } from "@/components/visual/dot-field";

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading, isConfigured, signInWithEmail, signUpWithEmail } = useAuth();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (loading) {
    return (
      <SiteShell>
        <div className="flex min-h-[70vh] items-center justify-center px-5">
          <div className="flex items-center gap-3 rounded-full border border-white/15 bg-surface px-5 py-2.5 text-sm text-white/70">
            <span className="size-2 animate-pulse rounded-full bg-sky-400 shadow-[0_0_12px_#38bdf8]" />
            Checking your session...
          </div>
        </div>
      </SiteShell>
    );
  }

  if (user) {
    return <>{children}</>;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSubmitting(true);

    const res =
      mode === "signin"
        ? await signInWithEmail(email.trim(), password)
        : await signUpWithEmail(email.trim(), password);

    setSubmitting(false);
    if (res.error) {
      setError(res.error);
    } else if (res.needsConfirmation) {
      setNotice("Account created! Check your email to confirm, then sign in.");
    }
  };

  return (
    <SiteShell>
      <section className="relative flex min-h-[calc(100svh-140px)] items-center justify-center overflow-hidden px-5 py-16">
        <div className="pointer-events-none absolute inset-0 opacity-35">
          <DotField shape="torus" cell={7} size={1} speed={0.45} className="h-full w-full" />
        </div>

        <div className="relative z-10 grid w-full max-w-4xl items-center gap-8 rounded-[36px] bg-surface/90 p-8 ring-1 ring-white/10 backdrop-blur-2xl sm:p-12 lg:grid-cols-[1.1fr_0.9fr]">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.18em] text-sky-300 ring-1 ring-white/15">
              Founder Access
            </span>
            <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              {mode === "signin" ? "Sign in to continue." : "Create your founder account."}
            </h1>
            <p className="mt-2 text-sm text-white/60">
              Sign in with your email to save your company context in Supabase and unlock Setup, Monday Sort, Scope Cutter, and Instant PRD Generator.
            </p>

            {!isConfigured && (
              <div className="mt-4 rounded-2xl border border-amber-400/30 bg-amber-400/10 p-3.5 text-xs text-amber-200">
                Add <code className="text-white">VITE_SUPABASE_URL</code> and{" "}
                <code className="text-white">VITE_SUPABASE_ANON_KEY</code> to{" "}
                <code className="text-white">frontend/.env</code> to connect Supabase Auth.
              </div>
            )}

            <div className="mt-6 inline-flex rounded-full border border-white/15 bg-black/50 p-1 text-xs">
              <button
                type="button"
                onClick={() => {
                  setMode("signin");
                  setError(null);
                  setNotice(null);
                }}
                className={`rounded-full px-4 py-1.5 font-medium transition ${
                  mode === "signin" ? "bg-white text-black" : "text-white/65 hover:text-white"
                }`}
              >
                Sign in
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("signup");
                  setError(null);
                  setNotice(null);
                }}
                className={`rounded-full px-4 py-1.5 font-medium transition ${
                  mode === "signup" ? "bg-white text-black" : "text-white/65 hover:text-white"
                }`}
              >
                Create account
              </button>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-3.5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/70">Email</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="founder@company.com"
                  className="w-full rounded-2xl border border-white/15 bg-black/60 px-4 py-3 text-sm text-white placeholder:text-white/35 focus:border-sky-400/60 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-medium text-white/70">Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-2xl border border-white/15 bg-black/60 px-4 py-3 text-sm text-white placeholder:text-white/35 focus:border-sky-400/60 focus:outline-none"
                />
              </div>

              {error && (
                <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
                  {error}
                </p>
              )}
              {notice && (
                <p className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 px-3.5 py-2 text-xs text-emerald-200">
                  {notice}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting || !isConfigured}
                className="w-full rounded-2xl bg-white px-5 py-3.5 text-xs font-semibold uppercase tracking-wider text-black shadow-[0_0_30px_rgba(255,255,255,0.2)] transition hover:bg-sky-100 disabled:opacity-40"
              >
                {submitting
                  ? "Please wait..."
                  : mode === "signin"
                    ? "Sign in with Email"
                    : "Create Account"}
              </button>
            </form>
          </div>

          <div className="relative hidden h-72 w-full overflow-hidden rounded-3xl bg-raised ring-1 ring-white/10 lg:block">
            <div className="absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1.2px)] bg-[length:7px_7px]" aria-hidden />
            <DotField shape="octa" cell={6} size={0.85} speed={0.55} glow={0} className="h-full w-full" />
          </div>
        </div>
      </section>
    </SiteShell>
  );
}
