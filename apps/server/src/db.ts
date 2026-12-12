import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { env, hasSupabase } from "./env.ts";

/** Service-role client (server only). Null when Supabase isn't configured — callers must handle it. */
export const db: SupabaseClient | null = hasSupabase
  ? createClient(env.supabaseUrl, env.supabaseServiceKey, { auth: { persistSession: false } })
  : null;

export function requireDb(): SupabaseClient {
  if (!db) throw new Error("Supabase is not configured (set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env)");
  return db;
}
