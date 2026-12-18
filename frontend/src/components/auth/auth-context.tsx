import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { Session, User } from "@supabase/supabase-js";

import { isSupabaseConfigured, supabase } from "@/lib/supabase";

export interface CompanyProfile {
  company_name: string;
  goal: string;
  current_state: string;
  weekly_hours: number;
  context_id?: string | null;
}

const LOCAL_COMPANY_KEY = "DEREZZ.company-profile";
const LOCAL_COMPANIES_KEY = "DEREZZ.companies-list";

interface AuthResult {
  error: string | null;
  needsConfirmation?: boolean;
}

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isConfigured: boolean;
  company: CompanyProfile | null;
  companies: CompanyProfile[];
  setActiveCompany: (profile: CompanyProfile) => void;
  signInWithEmail: (email: string, password: string) => Promise<AuthResult>;
  signUpWithEmail: (email: string, password: string) => Promise<AuthResult>;
  signOut: () => Promise<void>;
  saveCompany: (profile: CompanyProfile) => Promise<void>;
  deleteCompany: (companyName: string) => Promise<void>;
  refreshCompany: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readLocalCompanies(): CompanyProfile[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_COMPANIES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as CompanyProfile[];
    }
    const single = window.localStorage.getItem(LOCAL_COMPANY_KEY);
    if (single) {
      const parsedSingle = JSON.parse(single);
      if (parsedSingle && typeof parsedSingle === "object") {
        return [parsedSingle as CompanyProfile];
      }
    }
    return [];
  } catch {
    return [];
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [companies, setCompanies] = useState<CompanyProfile[]>(readLocalCompanies);
  const [company, setCompany] = useState<CompanyProfile | null>(() => readLocalCompanies()[0] ?? null);

  const persistLocal = (list: CompanyProfile[], active: CompanyProfile | null) => {
    try {
      window.localStorage.setItem(LOCAL_COMPANIES_KEY, JSON.stringify(list));
      if (active) window.localStorage.setItem(LOCAL_COMPANY_KEY, JSON.stringify(active));
    } catch {
      // ignore storage errors
    }
  };

  const refreshCompany = useCallback(async () => {
    if (!supabase || !user) return;
    const { data, error } = await supabase
      .from("companies")
      .select("company_name, goal, current_state, weekly_hours, context_id")
      .eq("user_id", user.id)
      .order("updated_at", { ascending: false });
    if (!error && data && data.length > 0) {
      setCompanies(data);
      setCompany(data[0]);
      persistLocal(data, data[0]);
    }
  }, [user]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session ?? null);
      setUser(data.session?.user ?? null);
      setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setUser(nextSession?.user ?? null);
      setLoading(false);
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (user) {
      void refreshCompany();
    }
  }, [user, refreshCompany]);

  const setActiveCompany = useCallback((profile: CompanyProfile) => {
    setCompany(profile);
    try {
      window.localStorage.setItem(LOCAL_COMPANY_KEY, JSON.stringify(profile));
    } catch {
      // ignore
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { error: "Supabase is not configured in frontend/.env." };
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    return { error: error ? error.message : null };
  }, []);

  const signUpWithEmail = useCallback(async (email: string, password: string): Promise<AuthResult> => {
    if (!supabase) return { error: "Supabase is not configured in frontend/.env." };
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) return { error: error.message };
    return { error: null, needsConfirmation: !data.session };
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setUser(null);
    setSession(null);
  }, []);

  const saveCompany = useCallback(
    async (profile: CompanyProfile) => {
      if (!profile.company_name.trim()) return;
      setCompany(profile);
      setCompanies((prev) => {
        const filtered = prev.filter(
          (c) => c.company_name.toLowerCase() !== profile.company_name.toLowerCase(),
        );
        const next = [profile, ...filtered];
        persistLocal(next, profile);
        return next;
      });
      if (!supabase || !user) return;
      await supabase.from("companies").upsert(
        {
          user_id: user.id,
          company_name: profile.company_name,
          goal: profile.goal,
          current_state: profile.current_state,
          weekly_hours: profile.weekly_hours,
          context_id: profile.context_id ?? null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,company_name" },
      );
    },
    [user],
  );

  const deleteCompany = useCallback(
    async (companyName: string) => {
      setCompanies((prev) => {
        const next = prev.filter((c) => c.company_name.toLowerCase() !== companyName.toLowerCase());
        const nextActive = next[0] ?? null;
        setCompany(nextActive);
        persistLocal(next, nextActive);
        return next;
      });
      if (!supabase || !user) return;
      await supabase
        .from("companies")
        .delete()
        .eq("user_id", user.id)
        .eq("company_name", companyName);
    },
    [user],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        loading,
        isConfigured: isSupabaseConfigured,
        company,
        companies,
        setActiveCompany,
        signInWithEmail,
        signUpWithEmail,
        signOut,
        saveCompany,
        deleteCompany,
        refreshCompany,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
