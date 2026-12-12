// Live info for a major location's diorama card: program, crowd level, nearby facilities, route from the user.
import { Router } from "express";
import { z } from "zod";
import type { FanMessage, Incident, PoiCategory } from "../../../../packages/shared/types.ts";
import { locationById, type LocationInfo } from "../../../../packages/shared/locations.ts";
import { zonePressure } from "../../../../packages/shared/pressure.ts";
import { cache, poiById, zoneById } from "../data.ts";
import { db } from "../db.ts";
import { env } from "../env.ts";
import { fmtLocal, now } from "../clock.ts";
import { memory } from "../store.ts";
import { walkingMeters, walkingRoute } from "../route.ts";

export const locationsRouter = Router();

const CROWD_WINDOW_MIN = 5;
const NEARBY: PoiCategory[] = ["facility_toilet", "facility_bar", "facility_water", "facility_medical"];

async function zoneInputs(zoneId: string): Promise<{ messages: FanMessage[]; incidents: Incident[] }> {
  const since = new Date(Date.now() - CROWD_WINDOW_MIN * 60_000).toISOString();
  if (db) {
    const [m, i] = await Promise.all([
      db.from("fan_messages").select("*").eq("zone_id", zoneId).gte("created_at", since),
      db.from("incidents").select("*").eq("zone_id", zoneId).neq("status", "resolved"),
    ]);
    if (m.error || i.error) throw m.error || i.error;
    return { messages: m.data as FanMessage[], incidents: i.data as Incident[] };
  }
  return {
    messages: memory.fan_messages.filter((x) => x.zone_id === zoneId && x.created_at >= since),
    incidents: memory.incidents.filter((x) => x.zone_id === zoneId && x.status !== "resolved"),
  };
}

const setOut = (e: { artist: string; title: string; starts_at: string; ends_at: string }) => ({
  artist: e.artist,
  title: e.title,
  start: fmtLocal(e.starts_at),
  end: fmtLocal(e.ends_at),
});

locationsRouter.get("/locations/:id", async (req, res) => {
  const loc = locationById(req.params.id);
  const poi = loc ? poiById(loc.poiId) : null;
  if (!loc || !poi || poi.x == null || poi.y == null) return void res.status(404).json({ error: "unknown location" });
  const q = z.object({ x: z.coerce.number().optional(), y: z.coerce.number().optional() }).parse(req.query);
  const user = q.x != null && q.y != null ? { x: q.x, y: q.y } : null;
  const at = { x: poi.x, y: poi.y };

  // Program on the festival clock
  const t = now().getTime();
  const sets = cache.events.filter((e) => loc.eventVenueIds.includes(e.venue_poi_id));
  const nowSets = sets.filter((e) => Date.parse(e.starts_at) <= t && Date.parse(e.ends_at) > t);
  // "Urmează" = the rest of tonight (next 6 h), not tomorrow's line-up
  const nextSets = sets
    .filter((e) => Date.parse(e.starts_at) > t && Date.parse(e.starts_at) < t + 6 * 3600_000)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    .slice(0, 3);

  // Crowd level from the zone's live signals (same pressure formula as the staff heat map)
  const zoneId = poi.zone_id;
  const inputs = zoneId ? await zoneInputs(zoneId) : { messages: [], incidents: [] };
  const p = zoneId ? zonePressure(zoneId, inputs.messages, inputs.incidents) : null;
  const score = p?.score ?? 0;

  // Nearest facilities of each kind, by walking distance from the location
  const nearby = NEARBY.flatMap((cat) => {
    const best = cache.pois
      .filter((x) => x.category === cat && x.x != null && x.y != null)
      .map((x) => ({ x, d: walkingMeters(at, { x: x.x!, y: x.y! }) }))
      .sort((a, b) => a.d - b.d)[0];
    return best ? [{ id: best.x.id, name: best.x.name, category: cat, x: best.x.x!, y: best.x.y!, distance_m: best.d }] : [];
  });

  const r = user ? walkingRoute(user, at) : null;
  const info: LocationInfo = {
    id: loc.id,
    name: poi.name,
    zone: zoneById(zoneId)?.name ?? null,
    poi: { id: poi.id, name: poi.name, category: poi.category, legend_number: poi.legend_number, x: poi.x, y: poi.y },
    distance_m: r ? Math.round(r.lengthPx * env.pxToM) : null,
    route: r ? { points: r.points.map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number]), distance_m: Math.round(r.lengthPx * env.pxToM) } : null,
    now: nowSets.map(setOut),
    next: nextSets.map(setOut),
    clock: fmtLocal(now(), true),
    crowd: {
      score: Math.round(score * 100) / 100,
      level: score < 0.3 ? "calm" : score < 0.65 ? "moderate" : "busy",
      messages: p?.messages ?? 0,
      incidents: p?.openIncidents ?? 0,
    },
    nearby,
  };
  res.json(info);
});
