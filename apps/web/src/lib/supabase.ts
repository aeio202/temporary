import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Literal process.env.NEXT_PUBLIC_* accesses so Next inlines them at build time.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** Browser client with the anon key: read-only (RLS), used for Realtime on the staff dashboard. */
export const supabase: SupabaseClient | null =
  url && key && !url.includes("YOUR-PROJECT") ? createClient(url, key, { auth: { persistSession: false } }) : null;
