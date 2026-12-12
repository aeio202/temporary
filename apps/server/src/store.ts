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
  /** Staff id, or "fan:<session>" for fan reports (joins the incident channel). */
  reporter_id?: string | null;
}): Promise<Incident> {
  const inc = await createIncidentRow(input);
  // Every new incident becomes a staff task that is auto-assigned (staff/dispatch.ts). Fire-and-forget:
  // dispatch never blocks or fails the report. Dynamic import avoids an import cycle (dispatch -> store).
  import("./staff/dispatch.ts")
    .then((d) => d.dispatchFromIncident({ ...inc, simulated: input.simulated ?? false }, input.reporter_id))
    .catch((err) => console.error("[staff] dispatch from incident failed:", (err as Error).message ?? err));
  return inc;
}

/** Update an incident row (status / assignee) in Supabase or memory. Used by the staff dispatcher. */
export async function updateIncident(id: string, patch: { status?: Incident["status"]; assigned_to?: string | null }) {
  const t = new Date().toISOString();
  const update: Record<string, unknown> = { ...patch, updated_at: t };
  if (patch.status === "assigned") update.assigned_at = t;
  if (patch.status === "resolved") update.resolved_at = t;
  if (db) {
    const r = await db.from("incidents").update(update).eq("id", id);
    if (r.error) throw r.error;
    return;
  }
  const inc = memory.incidents.find((i) => i.id === id);
  if (inc) Object.assign(inc, update);
}

async function createIncidentRow(input: Parameters<typeof insertIncident>[0]): Promise<Incident> {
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
