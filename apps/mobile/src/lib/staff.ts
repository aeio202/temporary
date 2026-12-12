// Staff data for the app: same endpoints and polling as the web /staff page (apps/web/src/lib/useOpsData.ts and
// staffChat.ts), with the app's authenticated api(). Polling only: no Supabase client in the app.
import { useCallback, useEffect, useRef, useState } from "react";
import type { Alert, FanMessage, Incident, Zone } from "../../../../packages/shared/types.ts";
import { api } from "./api.ts";

// ---------------------------------------------------------------- types (mirror apps/server/src/staff/types.ts views)
export type DeptId = "securitate" | "medical" | "curatenie" | "bar_logistica" | "tehnic" | "coordonare";
export type StaffStatus = "liber" | "ocupat" | "pauza" | "offline";

export interface StaffPerson {
  id: string;
  name: string;
  role: "coordinator" | "employee";
  coordinator_level?: "head" | "zone";
  department: DeptId;
  skills: string[];
  status: StaffStatus;
  capacity: number;
  active_task_ids: string[];
  last_gps: { x: number; y: number; at: string };
  zone_name: string;
  on_shift: boolean;
  available: boolean;
}
export interface StaffTask {
  id: string;
  incident_id?: string;
  type: string;
  priority: "urgent" | "normal";
  severity: 1 | 2 | 3;
  description: string;
  x: number | null;
  y: number | null;
  zone_name: string;
  status: "in_coada" | "asignat" | "rezolvat";
  assignees: { staff_id: string; name: string; department: DeptId | null; role: "worker" | "coordinator"; distance_m: number | null; reason: string }[];
  concurrency: { conflicted: boolean; moves: number };
  escalated: boolean;
  escalation_level: 0 | 1 | 2;
  from_queue?: boolean;
  channel_id?: string;
  created_at: string;
}
export interface StaffMessage { id: string; channel_id: string; author_id: string; text: string; created_at: string; kind: "text" | "system"; read_by: Record<string, string> }
export interface StaffChannel {
  id: string;
  kind: "broadcast" | "zone" | "department" | "incident" | "dm";
  name: string;
  task_id?: string;
  member_ids: string[];
  archived: boolean;
  created_at: string;
  unread?: number;
  last_message?: StaffMessage | null;
}
export interface StaffOps {
  now: string;
  departments: { id: DeptId; name: string; icon: string }[];
  people: StaffPerson[];
  tasks: StaffTask[];
  queue: string[];
}
export interface AssistantAction { tool: string; ok: boolean; summary: string; task_id?: string; channel_id?: string }

export const DEPT_COLOR: Record<DeptId, string> = {
  securitate: "#60a5fa", medical: "#f87171", curatenie: "#34d399", bar_logistica: "#fbbf24", tehnic: "#a78bfa", coordonare: "#ec1c8c",
};
export const TASK_META: Record<string, { icon: string; label: string }> = {
  medical: { icon: "🚑", label: "Medical" }, securitate: { icon: "🛡️", label: "Securitate" }, copil_pierdut: { icon: "🧒", label: "Copil pierdut" },
  toaleta: { icon: "🚻", label: "Toaletă" }, curatenie: { icon: "🧹", label: "Curățenie" }, tehnic: { icon: "🔧", label: "Tehnic" },
  bar_logistica: { icon: "🍺", label: "Bar / logistică" }, aglomeratie: { icon: "👥", label: "Aglomerație" }, altele: { icon: "❗", label: "Altele" },
};
export const INCIDENT_META: Record<string, { icon: string; label: string }> = {
  medical: { icon: "🚑", label: "Medical" }, security: { icon: "🛡️", label: "Securitate" }, crowd: { icon: "👥", label: "Aglomerație" },
  lost_person: { icon: "🧒", label: "Persoană pierdută" }, technical: { icon: "🔧", label: "Tehnic" }, cleanliness: { icon: "🧹", label: "Curățenie" },
  other: { icon: "❗", label: "Altele" },
};
export const INTENT_LABEL: Record<string, string> = {
  water: "apă", toilet: "toalete", queue: "cozi", crowd: "aglomerație", safety: "siguranță", medical: "medical", transport: "transport",
  schedule: "program", directions: "direcții", food: "mâncare", drink: "băuturi", lost_found: "pierdute", tickets_payment: "bilete/plată",
  info: "info", complaint: "plângeri", smalltalk: "small talk", other: "altele",
};
export const TEAMS = ["Echipa Medicală", "Securitate A", "Securitate B", "Staff Arena", "Staff Food Corner", "Staff Transport", "Curățenie", "Help Desk"];
export const STATUS_LABEL: Record<StaffStatus, string> = { liber: "liber", ocupat: "ocupat", pauza: "pauză", offline: "offline" };

export const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`;
};
export const clockTime = (iso: string) => {
  const d = new Date(iso);
  // Europe/Bucharest without Intl timeZone support on every engine: UTC+2/+3 (summer festival -> +3).
  const local = new Date(d.getTime() + 3 * 3600_000);
  return `${String(local.getUTCHours()).padStart(2, "0")}:${String(local.getUTCMinutes()).padStart(2, "0")}`;
};

// ---------------------------------------------------------------- polling
function usePoll(fn: () => Promise<void>, ms: number, deps: unknown[]) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let alive = true;
    const run = () => { if (alive) ref.current().catch(() => {}); };
    run();
    const id = setInterval(run, ms);
    return () => { alive = false; clearInterval(id); };
  }, deps); // eslint-disable-line react-hooks/exhaustive-deps
}

/** Incidents, AI alerts and fan messages (GET /api/staff/state) every 4 s, plus the zones once. */
export function useOps() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [messages, setMessages] = useState<FanMessage[]>([]);
  const [serverNow, setServerNow] = useState<{ demo: number; real: number } | null>(null);
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => { api<Zone[]>("/api/zones").then(setZones).catch(() => {}); }, []);
  const load = useCallback(async () => {
    try {
      const s = await api<{ incidents: Incident[]; alerts: Alert[]; fan_messages: FanMessage[]; now: string }>("/api/staff/state");
      setIncidents(s.incidents);
      setAlerts(s.alerts);
      setMessages(s.fan_messages);
      setServerNow({ demo: Date.parse(s.now), real: Date.now() });
      setOnline(true);
    } catch {
      setOnline(false);
    }
  }, []);
  usePoll(load, 4000, []);
  const patchIncident = useCallback(async (id: string, body: { status?: string; assigned_to?: string | null }) => {
    await api(`/api/incidents/${id}`, { method: "PATCH", json: body });
    await load();
  }, [load]);
  const patchAlert = useCallback(async (id: string, body: { status?: string; assigned_to?: string | null }) => {
    await api(`/api/alerts/${id}`, { method: "PATCH", json: body });
    await load();
  }, [load]);
  const createIncident = useCallback(async (body: { type: string; description: string; x: number; y: number; severity: number }) => {
    await api("/api/incidents", { method: "POST", json: body });
    await load();
  }, [load]);
  return { zones, incidents, alerts, messages, serverNow, online, reload: load, patchIncident, patchAlert, createIncident };
}

export function useStaffOps() {
  const [ops, setOps] = useState<StaffOps | null>(null);
  const load = useCallback(async () => setOps(await api<StaffOps>("/api/staff/ops")), []);
  usePoll(load, 4000, []);
  return { ops, reload: load };
}

export function useMyChannels(me: string) {
  const [channels, setChannels] = useState<StaffChannel[]>([]);
  const load = useCallback(async () => setChannels(await api<StaffChannel[]>(`/api/staff/channels?staff_id=${encodeURIComponent(me)}`)), [me]);
  usePoll(load, 3000, [me]);
  return { channels, reload: load };
}

/** Messages of one channel every 2 s; marks it read when "me" is a member (not the broadcast: explicit "Am citit"). */
export function useChannelMessages(channelId: string, me: string, autoRead: boolean) {
  const [messages, setMessages] = useState<StaffMessage[]>([]);
  const [channel, setChannel] = useState<StaffChannel | null>(null);
  const load = useCallback(async () => {
    const r = await api<{ channel: StaffChannel; messages: StaffMessage[] }>(`/api/staff/channels/${encodeURIComponent(channelId)}/messages?limit=300`);
    setMessages(r.messages);
    setChannel(r.channel);
    if (autoRead && r.channel.member_ids.includes(me) && r.messages.some((m) => m.author_id !== me && !m.read_by[me])) {
      await api(`/api/staff/channels/${encodeURIComponent(channelId)}/read`, { method: "POST", json: { staff_id: me } }).catch(() => {});
    }
  }, [channelId, me, autoRead]);
  usePoll(load, 2000, [channelId, me, autoRead]);
  return { messages, channel, reload: load };
}

export const staffApi = {
  post: (channelId: string, author_id: string, text: string) =>
    api<StaffMessage>(`/api/staff/channels/${encodeURIComponent(channelId)}/messages`, { method: "POST", json: { author_id, text } }),
  ack: (messageId: string, staff_id: string) => api(`/api/staff/messages/${encodeURIComponent(messageId)}/read`, { method: "POST", json: { staff_id } }),
  dm: (a: string, b: string) => api<StaffChannel>("/api/staff/dm", { method: "POST", json: { a, b } }),
  resolve: (taskId: string, by: string) => api(`/api/staff/tasks/${encodeURIComponent(taskId)}`, { method: "PATCH", json: { status: "rezolvat", by } }),
  setStatus: (staffId: string, status: StaffStatus) => api(`/api/staff/people/${encodeURIComponent(staffId)}/status`, { method: "PATCH", json: { status } }),
  assistant: (staff_id: string, session_id: string, message: string) =>
    api<{ reply: string; actions: AssistantAction[] }>("/api/staff/assistant", { method: "POST", json: { staff_id, session_id, message } }),
  assistantReset: (staff_id: string, session_id: string) => api("/api/staff/assistant/reset", { method: "POST", json: { staff_id, session_id } }),
};
