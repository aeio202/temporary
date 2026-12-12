// Staff dashboard API. Initial state + mutations; live updates come from Supabase Realtime
// (or polling this endpoint when Realtime isn't configured).
import { Router } from "express";
import { z } from "zod";
import { INCIDENT_TYPES, type Alert, type FanMessage, type Incident } from "../../../../packages/shared/types.ts";
import { db } from "../db.ts";
import { insertIncident, memory } from "../store.ts";
import { alertsMemory } from "../signals/engine.ts";
import { now } from "../clock.ts";
import { resolveTaskByIncident } from "../staff/dispatch.ts";

export const staffRouter = Router();

const sinceIso = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

staffRouter.get("/staff/state", async (_req, res) => {
  if (db) {
    const [inc, al, msgs] = await Promise.all([
      db.from("incidents").select("*").or(`status.neq.resolved,updated_at.gte.${sinceIso(120)}`).order("created_at", { ascending: false }).limit(200),
      db.from("alerts").select("*").or(`status.neq.resolved,updated_at.gte.${sinceIso(120)}`).order("created_at", { ascending: false }).limit(100),
      db.from("fan_messages").select("*").gte("created_at", sinceIso(30)).order("created_at", { ascending: false }).limit(1000),
    ]);
    const err = inc.error || al.error || msgs.error;
    if (err) throw err;
    return void res.json({ incidents: inc.data, alerts: al.data, fan_messages: msgs.data, now: now().toISOString(), source: "supabase" });
  }
  const cutoff = Date.now() - 30 * 60_000;
  res.json({
    incidents: memory.incidents.slice(0, 200),
    alerts: alertsMemory.slice(0, 100),
    fan_messages: memory.fan_messages.filter((m) => Date.parse(m.created_at) >= cutoff),
    now: now().toISOString(),
    source: "memory",
  });
});

staffRouter.post("/incidents", async (req, res) => {
  const body = z
    .object({
      type: z.enum(INCIDENT_TYPES),
      description: z.string().trim().min(1).max(1000),
      x: z.number().nullable().optional(),
      y: z.number().nullable().optional(),
      severity: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
    })
    .parse(req.body);
  const inc = await insertIncident({ ...body, source: "staff" });
  res.json(inc);
});

const Patch = z.object({ status: z.enum(["open", "assigned", "resolved"]).optional(), assigned_to: z.string().max(100).nullable().optional() });

staffRouter.patch("/incidents/:id", async (req, res) => {
  const p = Patch.parse(req.body);
  const t = new Date().toISOString();
  const update: Partial<Incident> & Record<string, unknown> = { ...p, updated_at: t };
  if (p.status === "assigned") update.assigned_at = t;
  if (p.status === "resolved") update.resolved_at = t;
  if (db) {
    const r = await db.from("incidents").update(update).eq("id", req.params.id).select().single();
    if (r.error) throw r.error;
    if (p.status === "resolved") await resolveTaskByIncident(req.params.id, null);
    return void res.json(r.data);
  }
  const inc = memory.incidents.find((i) => i.id === req.params.id);
  if (!inc) return void res.status(404).json({ error: "not found" });
  Object.assign(inc, update);
  if (p.status === "resolved") await resolveTaskByIncident(inc.id, null);
  res.json(inc);
});

staffRouter.patch("/alerts/:id", async (req, res) => {
  const p = Patch.parse(req.body);
  const update = { ...p, updated_at: new Date().toISOString() };
  if (db) {
    const r = await db.from("alerts").update(update).eq("id", req.params.id).select().single();
    if (r.error) throw r.error;
    return void res.json(r.data);
  }
  const a = alertsMemory.find((x) => x.id === req.params.id);
  if (!a) return void res.status(404).json({ error: "not found" });
  Object.assign(a, update);
  res.json(a);
});

export type StaffState = { incidents: Incident[]; alerts: Alert[]; fan_messages: FanMessage[]; now: string; source: string };
