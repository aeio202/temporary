import { useCallback, useEffect, useRef, useState } from "react";
import type { Alert, FanMessage, Incident, Zone } from "../../../../packages/shared/types.ts";
import { api } from "./api.ts";
import { supabase } from "./supabase.ts";

interface StaffState { incidents: Incident[]; alerts: Alert[]; fan_messages: FanMessage[]; now: string; source: string }
type Row = { id: string };

const KEEP_MESSAGES_MIN = 30;

function upsert<T extends Row>(list: T[], row: T, sortKey: keyof T = "created_at" as keyof T): T[] {
  const i = list.findIndex((x) => x.id === row.id);
  const next = i >= 0 ? list.map((x) => (x.id === row.id ? { ...x, ...row } : x)) : [row, ...list];
  return next.sort((a, b) => String(b[sortKey]).localeCompare(String(a[sortKey])));
}

/** Live ops data: initial load from the server, then Supabase Realtime (or polling as fallback). */
export function useOpsData() {
  const [zones, setZones] = useState<Zone[]>([]);
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [messages, setMessages] = useState<FanMessage[]>([]);
  const [mode, setMode] = useState<"connecting" | "realtime" | "polling" | "offline">("connecting");
  const [serverNow, setServerNow] = useState<{ demo: number; real: number } | null>(null);
  const flash = useRef(new Set<string>());
  const [, force] = useState(0);

  const load = useCallback(async () => {
    try {
      const s = await api<StaffState>("/api/staff/state");
      setIncidents(s.incidents);
      setAlerts(s.alerts);
      setMessages(s.fan_messages);
      setServerNow({ demo: Date.parse(s.now), real: Date.now() });
      setMode((m) => (m === "offline" ? (supabase ? "realtime" : "polling") : m));
      return true;
    } catch {
      setMode("offline");
      return false;
    }
  }, []);

  useEffect(() => {
    api<Zone[]>("/api/zones").then(setZones).catch(() => {});
  }, []);

  useEffect(() => {
    let poll: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;
    const markNew = (id: string) => {
      flash.current.add(id);
      setTimeout(() => { flash.current.delete(id); force((n) => n + 1); }, 6000);
    };

    load().then((ok) => {
      if (cancelled) return;
      if (!supabase) {
        setMode(ok ? "polling" : "offline");
        poll = setInterval(load, 4000);
      }
    });
    if (!supabase) return () => { cancelled = true; if (poll) clearInterval(poll); };

    const ch = supabase
      .channel("ops")
      .on("postgres_changes", { event: "*", schema: "public", table: "incidents" }, (p) => {
        if (p.eventType === "DELETE") return setIncidents((xs) => xs.filter((x) => x.id !== (p.old as Row).id));
        const row = p.new as Incident;
        if (p.eventType === "INSERT") markNew(row.id);
        setIncidents((xs) => upsert(xs, row));
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "alerts" }, (p) => {
        if (p.eventType === "DELETE") return setAlerts((xs) => xs.filter((x) => x.id !== (p.old as Row).id));
        const row = p.new as Alert;
        if (p.eventType === "INSERT") markNew(row.id);
        setAlerts((xs) => upsert(xs, row));
      })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "fan_messages" }, (p) => {
        const row = p.new as FanMessage;
        setMessages((xs) => {
          const cutoff = Date.now() - KEEP_MESSAGES_MIN * 60_000;
          return [row, ...xs.filter((x) => Date.parse(x.created_at) >= cutoff)].slice(0, 2000);
        });
      })
      .subscribe((status) => {
        if (status === "SUBSCRIBED") { setMode("realtime"); load(); }
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          setMode("polling");
          poll ??= setInterval(load, 4000);
        }
      });
    return () => { cancelled = true; if (poll) clearInterval(poll); supabase?.removeChannel(ch); };
  }, [load]);

  const patchIncident = useCallback(async (id: string, body: { status?: string; assigned_to?: string | null }) => {
    const row = await api<Incident>(`/api/incidents/${id}`, { method: "PATCH", json: body });
    setIncidents((xs) => upsert(xs, row));
  }, []);
  const patchAlert = useCallback(async (id: string, body: { status?: string; assigned_to?: string | null }) => {
    const row = await api<Alert>(`/api/alerts/${id}`, { method: "PATCH", json: body });
    setAlerts((xs) => upsert(xs, row));
  }, []);
  const createIncident = useCallback(async (body: { type: string; description: string; x: number; y: number; severity: number }) => {
    const row = await api<Incident>("/api/incidents", { method: "POST", json: body });
    setIncidents((xs) => upsert(xs, row));
  }, []);

  return { zones, incidents, alerts, messages, mode, serverNow, isNew: (id: string) => flash.current.has(id), patchIncident, patchAlert, createIncident, reload: load };
}
