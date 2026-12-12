// npm run seed — upserts data/zones.json, pois.json, events.json and data/kb/*.md into Supabase.
// Idempotent: re-run after editing the files. Does not touch fan_messages / incidents / alerts.
import { hasSupabase } from "../env.ts";
import { loadKbChunks, syncAll } from "../sync.ts";

if (!hasSupabase) {
  const chunks = await loadKbChunks();
  console.error("Supabase is not configured: set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env");
  console.error(`(dry run: ${chunks.length} KB chunks parsed from data/kb)`);
  process.exit(1);
}

try {
  const r = await syncAll();
  console.log(`Seeded: ${r.zones} zones, ${r.pois} POIs, ${r.events} events, ${r.kb_chunks} KB chunks`);
} catch (err) {
  const e = err as { message?: string; code?: string; hint?: string };
  console.error("Seed failed:", e.message ?? err, e.code ?? "", e.hint ?? "");
  console.error("Did you run supabase/migrations/*.sql in the Supabase SQL editor first?");
  process.exit(1);
}
