import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? "";
const rawKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? "";

const validUrl = /^https?:\/\/.+/.test(rawUrl);

function buildClient(): SupabaseClient | null {
  if (!validUrl || !rawKey) return null;
  try {
    return createClient(rawUrl, rawKey);
  } catch {
    return null;
  }
}

export const supabase: SupabaseClient | null = buildClient();
export const isSupabaseConfigured = supabase !== null;
