// Runtime state of the staff backend (in memory). Seeds: data/staff/*.json (MOCK, "simulated": true).
// A debounced snapshot is written to data/staff/runtime-state.json (gitignored) for debugging; it is never read back.
import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import type { Zone } from "../../../../packages/shared/types.ts";
import { DATA_DIR } from "../env.ts";
import { now } from "../clock.ts";
import type { Channel, Department, Message, RoutingRule, StaffProfile, Task, TaskType } from "./types.ts";

export const STAFF_DIR = path.join(DATA_DIR, "staff");
const readJson = <T>(file: string): T => JSON.parse(readFileSync(path.join(STAFF_DIR, file), "utf8")) as T;

export const state = {
  zones: [] as Zone[],
  departments: [] as Department[],
  rules: {} as Record<TaskType, RoutingRule>,
  aliases: {} as Record<string, string[]>,
  people: new Map<string, StaffProfile>(),
  tasks: new Map<string, Task>(),
  channels: new Map<string, Channel>(),
  messages: [] as Message[],
  /** Queued task ids; order is recomputed on read (urgent first, then oldest). */
  queue: [] as string[],
  seq: { task: 0, msg: 0 },
  loadedAt: "",
};

/** (Re)load every seed file and wipe runtime state. Channels are rebuilt by channels.ts (initChannels). */
export function loadSeeds() {
  state.zones = JSON.parse(readFileSync(path.join(DATA_DIR, "zones.json"), "utf8")) as Zone[];
  state.departments = readJson<Department[]>("departments.json");
  const rules = readJson<Record<string, RoutingRule | string>>("routing-rules.json");
  delete rules._note;
  state.rules = rules as Record<TaskType, RoutingRule>;
  const aliases = readJson<Record<string, string[] | string>>("zone-aliases.json");
  delete aliases._note;
  state.aliases = aliases as Record<string, string[]>;
  const people = [
    ...readJson<StaffProfile[]>("coordinators.json"),
    ...readJson<StaffProfile[]>("employees.json"),
  ];
  state.people = new Map(people.map((p) => [p.id, { ...p, version: 0, last_task_id: null, active_task_ids: [] }]));
  state.tasks.clear();
  state.channels.clear();
  state.messages = [];
  state.queue = [];
  state.seq = { task: 0, msg: 0 };
  state.loadedAt = now().toISOString();
}

// ---------- people helpers ----------
export const person = (id: string) => state.people.get(id);
export const people = () => [...state.people.values()];
export const coordinators = () => people().filter((p) => p.role === "coordinator");
export const headCoordinator = () => coordinators().find((p) => p.coordinator_level === "head") ?? coordinators()[0];

/** The zone coordinator owning `zoneId`; the head coordinator when the zone is unknown or unowned. */
export function zoneCoordinator(zoneId: string | null | undefined): StaffProfile | undefined {
  if (zoneId) {
    const c = coordinators().find((p) => p.coordinator_level !== "head" && p.coordinator_zone_ids?.includes(zoneId));
    if (c) return c;
  }
  return headCoordinator();
}

export function onShift(p: StaffProfile, at: Date = now()): boolean {
  const t = at.getTime();
  return Date.parse(p.shift.start) <= t && t < Date.parse(p.shift.end) && p.status !== "offline";
}

/** Active worker tasks (coordinator roles on a task don't count against capacity). */
export const activeCount = (p: StaffProfile) => p.active_task_ids.length;

/** Free to take a task right now: on shift, status liber (not pauza/offline/ocupat) and below capacity. */
export const available = (p: StaffProfile, at: Date = now()) =>
  onShift(p, at) && p.status === "liber" && activeCount(p) < p.capacity;

export const displayName = (id: string) => (id.startsWith("fan:") ? "Fan (raport din aplicație)" : (person(id)?.name ?? id));
export const zoneName = (id: string | null | undefined) => (id ? (state.zones.find((z) => z.id === id)?.name ?? id) : "zonă necunoscută");

// ---------- snapshot ----------
let snapTimer: NodeJS.Timeout | null = null;
export function scheduleSnapshot() {
  if (process.env.STAFF_SNAPSHOT === "0" || snapTimer) return;
  snapTimer = setTimeout(() => {
    snapTimer = null;
    const snap = {
      note: "Runtime snapshot of the staff backend (MOCK data, debug only, never read back).",
      at: now().toISOString(),
      people: people(),
      tasks: [...state.tasks.values()],
      channels: [...state.channels.values()],
      messages: state.messages.slice(-2000),
      queue: state.queue,
    };
    writeFile(path.join(STAFF_DIR, "runtime-state.json"), JSON.stringify(snap, null, 1)).catch((e) =>
      console.warn("[staff] snapshot write failed:", (e as Error).message),
    );
  }, 2000);
  snapTimer.unref();
}
