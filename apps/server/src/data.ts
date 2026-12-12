// In-memory cache of the (small, mostly static) reference data: POIs, zones, events.
// Source of truth: Supabase when configured, otherwise data/*.json (so the fan app works offline).
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { EventItem, Poi, Zone } from "../../../packages/shared/types.ts";
import { zoneForPoint } from "../../../packages/shared/geo.ts";
import { DATA_DIR } from "./env.ts";
import { db } from "./db.ts";

export const files = {
  pois: path.join(DATA_DIR, "pois.json"),
  zones: path.join(DATA_DIR, "zones.json"),
  events: path.join(DATA_DIR, "events.json"),
  kbDir: path.join(DATA_DIR, "kb"),
};

export const cache = {
  pois: [] as Poi[],
  zones: [] as Zone[],
  events: [] as EventItem[],
  source: "none" as "supabase" | "files" | "none",
  loadedAt: 0,
};

export async function readJson<T>(file: string, fallback: T): Promise<T> {
  if (!existsSync(file)) return fallback;
  return JSON.parse(await readFile(file, "utf8")) as T;
}

export async function writeJson(file: string, data: unknown) {
  await writeFile(file, JSON.stringify(data, null, 2) + "\n", "utf8");
}

/** Assigns zone_id to every placed POI from the zone polygons. */
export function withZones(pois: Poi[], zones: Zone[]): Poi[] {
  return pois.map((p) => ({
    ...p,
    zone_id: p.x != null && p.y != null ? (zoneForPoint(p.x, p.y, zones)?.id ?? null) : null,
  }));
}

export async function loadFromFiles() {
  const zones = await readJson<Zone[]>(files.zones, []);
  const pois = withZones(await readJson<Poi[]>(files.pois, []), zones);
  const events = (await readJson<EventItem[]>(files.events, [])).sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  return { zones, pois, events };
}

export async function reloadCache() {
  if (db) {
    try {
      const [z, p, e] = await Promise.all([
        db.from("zones").select("*"),
        db.from("pois").select("*"),
        db.from("events").select("*").order("starts_at"),
      ]);
      if (z.error || p.error || e.error) throw z.error || p.error || e.error;
      if ((p.data?.length ?? 0) > 0) {
        cache.zones = z.data as Zone[];
        cache.pois = p.data as Poi[];
        cache.events = e.data as EventItem[];
        cache.source = "supabase";
        cache.loadedAt = Date.now();
        return;
      }
      console.warn("[data] Supabase has no POIs yet (run `npm run seed`) — using data/*.json");
    } catch (err) {
      console.warn("[data] Supabase load failed, falling back to files:", (err as Error).message);
    }
  }
  const f = await loadFromFiles();
  Object.assign(cache, f, { source: "files", loadedAt: Date.now() });
}

export const poiById = (id: string) => cache.pois.find((p) => p.id === id) ?? null;
export const zoneById = (id: string | null | undefined) => (id ? (cache.zones.find((z) => z.id === id) ?? null) : null);
