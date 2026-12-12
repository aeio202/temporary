import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Browser client with the anon key: read-only (RLS), used for Realtime on the staff dashboard. */
export const supabase: SupabaseClient | null =
  url && key && !url.includes("YOUR-PROJECT") ? createClient(url, key, { auth: { persistSession: false } }) : null;
