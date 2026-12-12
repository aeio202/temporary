// Read-only reference data for the web app: POIs, zones, walking routes.
// (Positions and zones are edited in data/pois.json and data/zones.json, then `npm run seed`.)
import { Router } from "express";
import { z } from "zod";
import { cache } from "../data.ts";
import { env } from "../env.ts";
import { walkingRoute } from "../route.ts";

export const dataRouter = Router();

dataRouter.get("/pois", (_req, res) => void res.json(cache.pois));
dataRouter.get("/zones", (_req, res) => void res.json(cache.zones));
dataRouter.get("/events", (_req, res) => void res.json(cache.events)); // mock schedule (data/events.json)

// Walking route between two image-pixel points: /api/route?from=x,y&to=x,y
dataRouter.get("/route", (req, res) => {
  const pt = z.string().regex(/^\d+(\.\d+)?,\d+(\.\d+)?$/).transform((s) => { const [x, y] = s.split(",").map(Number); return { x, y }; });
  const q = z.object({ from: pt, to: pt }).parse(req.query);
  const r = walkingRoute(q.from, q.to);
  res.json(r ? { points: r.points.map(([x, y]) => [Math.round(x), Math.round(y)]), distance_m: Math.round(r.lengthPx * env.pxToM) } : null);
});
