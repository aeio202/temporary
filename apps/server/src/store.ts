// Writes for the live tables. Supabase when configured; otherwise an in-memory fallback so the
// fan app keeps working offline (the dashboard needs Supabase Realtime).
import { randomUUID } from "node:crypto";
import type { FanMessage, Incident, IncidentSource, IncidentType } from "../../../packages/shared/types.ts";
import { zoneForPoint } from "../../../packages/shared/geo.ts";
import { db } from "./db.ts";
import { cache } from "./data.ts";

export const memory = { fan_messages: [] as FanMessage[], incidents: [] as Incident[] };

export const zoneAt = (x: number | null | undefined, y: number | null | undefined) =>
  x != null && y != null ? (zoneForPoint(x, y, cache.zones)?.id ?? null) : null;

export async function insertIncident(input: {
  type: IncidentType;
  description: string;
  x?: number | null;
  y?: number | null;
  severity?: 1 | 2 | 3;
  source: IncidentSource;
  simulated?: boolean;
}): Promise<Incident> {
  const row = {
    type: input.type,
    description: input.description.slice(0, 1000),
    x: input.x ?? null,
    y: input.y ?? null,
    zone_id: zoneAt(input.x, input.y),
    severity: input.severity ?? 2,
    status: "open" as const,
    source: input.source,
    simulated: input.simulated ?? false,
  };
  if (db) {
    const r = await db.from("incidents").insert(row).select().single();
    if (r.error) throw r.error;
    return r.data as Incident;
  }
  const inc: Incident = { ...row, id: randomUUID(), assigned_to: null, created_at: new Date().toISOString() };
  memory.incidents.unshift(inc);
  return inc;
}

export async function insertFanMessage(row: Omit<FanMessage, "id" | "created_at"> & { simulated?: boolean; created_at?: string }) {
  if (db) {
    const r = await db.from("fan_messages").insert(row).select("id").single();
    if (r.error) throw r.error;
    return r.data.id as string;
  }
  const id = randomUUID();
  memory.fan_messages.unshift({ ...row, id, created_at: row.created_at ?? new Date().toISOString() });
  memory.fan_messages.length = Math.min(memory.fan_messages.length, 2000);
  return id;
}
