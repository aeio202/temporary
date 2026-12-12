// POI placement + zone drawing backend. Edits data/*.json (source of truth in git), then optionally syncs to Supabase.
// No auth: hackathon demo, keep /admin off the public URL you show.
import { Router } from "express";
import { z } from "zod";
import { POI_CATEGORIES, type Poi, type Zone } from "../../../../packages/shared/types.ts";
import { cache, files, readJson, reloadCache, writeJson } from "../data.ts";
import { syncZonesAndPois } from "../sync.ts";
import { db } from "../db.ts";
import { env } from "../env.ts";
import { walkingRoute } from "../route.ts";

const PoiSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(POI_CATEGORIES),
  legend_number: z.string().nullable(),
  x: z.number().nullable(),
  y: z.number().nullable(),
  zone_id: z.string().nullable().optional().default(null),
  description: z.string().nullable(),
  tags: z.array(z.string()),
});
const ZoneSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  polygon: z.array(z.tuple([z.number(), z.number()])),
  capacity_estimate: z.number().nullable(),
});

export const adminRouter = Router();

// Public reads (fan app + dashboard use the cache).
adminRouter.get("/pois", (_req, res) => void res.json(cache.pois));
adminRouter.get("/zones", (_req, res) => void res.json(cache.zones));

// Walking route between two image-pixel points: /api/route?from=x,y&to=x,y
adminRouter.get("/route", (req, res) => {
  const pt = z.string().regex(/^\d+(\.\d+)?,\d+(\.\d+)?$/).transform((s) => { const [x, y] = s.split(",").map(Number); return { x, y }; });
  const q = z.object({ from: pt, to: pt }).parse(req.query);
  const r = walkingRoute(q.from, q.to);
  res.json(r ? { points: r.points.map(([x, y]) => [Math.round(x), Math.round(y)]), distance_m: Math.round(r.lengthPx * env.pxToM) } : null);
});

// Editor reads the files directly (what's in git), not Supabase.
adminRouter.get("/admin/data", async (_req, res) => {
  res.json({
    pois: await readJson<Poi[]>(files.pois, []),
    zones: await readJson<Zone[]>(files.zones, []),
    supabase: Boolean(db),
  });
});

adminRouter.put("/admin/pois", async (req, res) => {
  const pois = z.array(PoiSchema).parse(req.body);
  await writeJson(files.pois, pois.map((p) => ({ ...p, zone_id: null })));
  if (cache.source !== "supabase") await reloadCache();
  res.json({ ok: true, count: pois.length });
});

adminRouter.put("/admin/zones", async (req, res) => {
  const zones = z.array(ZoneSchema).parse(req.body);
  await writeJson(files.zones, zones);
  if (cache.source !== "supabase") await reloadCache();
  res.json({ ok: true, count: zones.length });
});

adminRouter.post("/admin/sync", async (_req, res) => {
  const zones = await readJson<Zone[]>(files.zones, []);
  const pois = await readJson<Poi[]>(files.pois, []);
  const result = await syncZonesAndPois(zones, pois);
  await reloadCache();
  res.json({ ok: true, ...result, source: cache.source });
});
