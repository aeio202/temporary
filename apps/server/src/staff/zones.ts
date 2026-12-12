// Staff zone logic: effective zone (manual or GPS), zone history, zone-channel moves, zone adjacency and aliases.
import { normalize, zoneForPoint } from "../../../../packages/shared/geo.ts";
import { now } from "../clock.ts";
import { moveZoneMember } from "./channels.ts";
import { person, scheduleSnapshot, state } from "./state.ts";
import { HttpError, type StaffProfile, type ZoneHistoryEntry } from "./types.ts";

/** Two zones are neighbours when their polygons come closer than this (min vertex-to-edge distance, image px). */
export const ADJACENCY_PX = 60;

export function effectiveZone(p: StaffProfile): string | null {
  if (p.zone_assignment.mode === "manual" && p.zone_assignment.manual_zone_id) return p.zone_assignment.manual_zone_id;
  return zoneForPoint(p.last_gps.x, p.last_gps.y, state.zones)?.id ?? null;
}

/** Recompute the effective zone; when it changed: close the open history entry, open a new one, move channels. */
function refreshZone(p: StaffProfile, source: ZoneHistoryEntry["source"], by: string | null) {
  const before = p.zone_assignment.current_zone_id;
  const after = effectiveZone(p);
  if (after === before) return false;
  const at = now().toISOString();
  const open = p.zone_history.findLast((h) => h.to === null);
  if (open) open.to = at;
  p.zone_history.push({ zone_id: after, from: at, to: null, source, by });
  p.zone_assignment.current_zone_id = after;
  moveZoneMember(p.id, before, after);
  scheduleSnapshot();
  return true;
}

export function updateGps(staffId: string, x: number, y: number) {
  const p = person(staffId);
  if (!p) throw new HttpError(404, `persoană inexistentă: ${staffId}`);
  p.last_gps = { x: Math.round(x), y: Math.round(y), at: now().toISOString() };
  const changed = refreshZone(p, "gps", null);
  return { person: p, zone_changed: changed };
}

/** Manual assignment by a coordinator; zoneId null = back to location (GPS) mode. */
export function assignZone(staffId: string, zoneId: string | null, by: string | null) {
  const p = person(staffId);
  if (!p) throw new HttpError(404, `persoană inexistentă: ${staffId}`);
  if (by) {
    const c = person(by);
    if (!c) throw new HttpError(404, `persoană inexistentă: ${by}`);
    if (c.role !== "coordinator") throw new HttpError(403, "Doar un coordonator poate repartiza oameni pe zone.");
  }
  if (zoneId && !state.zones.some((z) => z.id === zoneId)) throw new HttpError(400, `zonă inexistentă: ${zoneId}`);
  p.zone_assignment.mode = zoneId ? "manual" : "location";
  p.zone_assignment.manual_zone_id = zoneId;
  const changed = refreshZone(p, zoneId ? "manual" : "gps", by);
  return { person: p, zone_changed: changed };
}

// ---------- adjacency ----------
type Pt = [number, number];
function pointSegment(p: Pt, a: Pt, b: Pt): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}
function polyDistance(A: Pt[], B: Pt[]): number {
  let d = Infinity;
  for (const [P, Q] of [[A, B], [B, A]] as const)
    for (const v of P) for (let i = 0; i < Q.length; i++) d = Math.min(d, pointSegment(v, Q[i], Q[(i + 1) % Q.length]));
  return d;
}

let adjacency = new Map<string, string[]>();
export function computeAdjacency() {
  adjacency = new Map(state.zones.map((z) => [z.id, [] as string[]]));
  for (const a of state.zones)
    for (const b of state.zones)
      if (a.id < b.id && polyDistance(a.polygon, b.polygon) < ADJACENCY_PX) {
        adjacency.get(a.id)!.push(b.id);
        adjacency.get(b.id)!.push(a.id);
      }
}
export const neighbourZones = (id: string): string[] => adjacency.get(id) ?? [];
export const adjacencyMap = () => Object.fromEntries(adjacency);

// ---------- aliases ----------
/** Zone ids for a name the team uses ("Main Stage", "porți", "baruri") or a zone id / zone name. */
export function resolveZone(name: string): string[] {
  const n = normalize(name);
  const byId = state.zones.find((z) => z.id === name || normalize(z.name) === n);
  if (byId) return [byId.id];
  const hit = Object.entries(state.aliases).find(([k]) => normalize(k) === n);
  return hit ? hit[1].filter((id) => state.zones.some((z) => z.id === id)) : [];
}
