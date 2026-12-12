// Alerts, incidents and fan signals tabs (same content as the web /staff right panel).
import { useState } from "react";
import { FlatList, Pressable, View } from "react-native";
import { INCIDENT_TYPES, type Alert, type FanMessage, type Incident } from "../../../../../packages/shared/types.ts";
import { Btn, Card, Empty, Pill, Select, T } from "../../components/ui.tsx";
import { INCIDENT_META, INTENT_LABEL, TEAMS, ago, type StaffTask } from "../../lib/staff.ts";
import { C, SEV_COLOR } from "../../theme.ts";

function AssignResolve({ status, assignedTo, defaultTeam, onAssign, onResolve }: {
  status: string; assignedTo: string | null; defaultTeam: string; onAssign: (t: string) => void; onResolve: () => void;
}) {
  const [team, setTeam] = useState(assignedTo && TEAMS.includes(assignedTo) ? assignedTo : defaultTeam);
  if (status === "resolved") return <T size={12} color="#34d399">✓ Rezolvat{assignedTo ? ` · ${assignedTo}` : ""}</T>;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <Select style={{ flex: 1 }} title="Echipa" value={team} onChange={setTeam} options={TEAMS.map((x) => ({ value: x, label: x }))} />
      <Btn small kind={status === "assigned" ? "ghost" : "pink"} title={status === "assigned" ? "Reasignează" : "Asignează"} onPress={() => onAssign(team)} />
      <Btn small kind="green" title="Rezolvă" onPress={onResolve} />
    </View>
  );
}

export function AlertsTab({ alerts, zoneName, onFocusZone, onPatch }: {
  alerts: Alert[]; zoneName: (id: string | null) => string; onFocusZone: (id: string) => void;
  onPatch: (id: string, b: { status?: string; assigned_to?: string | null }) => void;
}) {
  return (
    <FlatList data={alerts} keyExtractor={(a) => a.id} contentContainerStyle={{ padding: 12, gap: 10 }}
      ListEmptyComponent={<Empty text="Nicio alertă. Motorul de semnale verifică zonele la fiecare 30 s." />}
      renderItem={({ item: a }) => {
        const ev = a.evidence;
        const defaultTeam = a.kind.includes("medical") ? "Echipa Medicală" : a.kind.includes("safety") ? "Securitate A" : a.kind.includes("transport") ? "Staff Transport" : a.zone_id === "arena" ? "Staff Arena" : "Staff Food Corner";
        return (
          <Card style={{ opacity: a.status === "resolved" ? 0.55 : 1, gap: 6 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Pill text={a.kind.replace(/_/g, " ").toUpperCase()} color="rgba(236,28,140,0.3)" fg={C.pinkSoft} />
              <Pressable onPress={() => a.zone_id && onFocusZone(a.zone_id)} style={{ flex: 1 }}>
                <T size={12} bold numberOfLines={1} style={{ textDecorationLine: "underline" }}>{zoneName(a.zone_id)} ↗</T>
              </Pressable>
              <T dim size={11}>{ago(a.created_at)}</T>
            </View>
            <T bold>{a.message}</T>
            {ev?.summary && <T dim size={12}>📊 {ev.summary}</T>}
            <View style={{ backgroundColor: C.night, borderRadius: 8, padding: 8 }}>
              <T size={12}><T dim size={12}>Acțiune sugerată: </T>{a.suggested_action}</T>
            </View>
            {a.assigned_to && a.status !== "resolved" && <T size={12} color="#fef08a">→ {a.assigned_to}</T>}
            <AssignResolve status={a.status} assignedTo={a.assigned_to ?? null} defaultTeam={defaultTeam}
              onAssign={(team) => onPatch(a.id, { status: "assigned", assigned_to: team })} onResolve={() => onPatch(a.id, { status: "resolved" })} />
          </Card>
        );
      }} />
  );
}

export function IncidentsTab({ incidents, zoneName, taskByIncident, onOpenChannel, onFocusPoint, onPatch }: {
  incidents: Incident[]; zoneName: (id: string | null) => string; taskByIncident: Map<string, StaffTask>;
  onOpenChannel: (id: string) => void; onFocusPoint: (p: { x: number; y: number }) => void;
  onPatch: (id: string, b: { status?: string; assigned_to?: string | null }) => void;
}) {
  const [status, setStatus] = useState<"active" | "all">("active");
  const [type, setType] = useState<string>("all");
  const shown = incidents.filter((i) => (status === "all" || i.status !== "resolved") && (type === "all" || i.type === type));
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", gap: 8, padding: 10, borderBottomWidth: 1, borderColor: C.line }}>
        <Select style={{ flex: 1 }} title="Status" value={status} onChange={setStatus} options={[{ value: "active", label: "Active" }, { value: "all", label: "Toate (și rezolvate)" }]} />
        <Select style={{ flex: 1 }} title="Tip" value={type} onChange={setType}
          options={[{ value: "all", label: "Toate tipurile" }, ...INCIDENT_TYPES.map((t) => ({ value: t, label: `${INCIDENT_META[t].icon} ${INCIDENT_META[t].label}` }))]} />
      </View>
      <FlatList data={shown} keyExtractor={(i) => i.id} contentContainerStyle={{ padding: 12, gap: 10 }}
        ListEmptyComponent={<Empty text="Niciun incident. Atinge harta (tab-ul Hartă) pentru a adăuga unul." />}
        renderItem={({ item: i }) => {
          const task = taskByIncident.get(i.id);
          const meta = INCIDENT_META[i.type] ?? INCIDENT_META.other;
          const defaultTeam = i.type === "medical" ? "Echipa Medicală" : i.type === "security" || i.type === "lost_person" ? "Securitate A" : i.type === "cleanliness" ? "Curățenie" : "Help Desk";
          return (
            <Card style={{ opacity: i.status === "resolved" ? 0.55 : 1, gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <T>{meta.icon}</T>
                <T bold size={13}>{meta.label}</T>
                <Pill text={`S${i.severity}`} color={SEV_COLOR[i.severity]} fg={C.night} />
                <T dim size={11}>{i.source === "fan_report" ? "raport fan" : i.source === "ai_alert" ? "AI" : "staff"}</T>
                <T dim size={11} style={{ marginLeft: "auto" }}>{ago(i.created_at)}</T>
              </View>
              <T>{i.description}</T>
              <T dim size={12}>📍 {zoneName(i.zone_id)}{i.assigned_to && i.status !== "resolved" ? ` · → ${i.assigned_to}` : ""}</T>
              {task && (
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <T dim size={12} style={{ flex: 1 }}>{task.status === "in_coada" ? "⏳ în coadă: nimeni liber" : `🤖 asignat automat (${task.id})`}</T>
                  {task.channel_id && <Btn small kind="ghost" title="💬 Chat" onPress={() => onOpenChannel(task.channel_id!)} />}
                </View>
              )}
              {i.x != null && i.y != null && i.status !== "resolved" && <Btn small kind="ghost" title="📍 Pe hartă" onPress={() => onFocusPoint({ x: i.x!, y: i.y! })} />}
              <AssignResolve status={i.status} assignedTo={i.assigned_to} defaultTeam={defaultTeam}
                onAssign={(team) => onPatch(i.id, { status: "assigned", assigned_to: team })} onResolve={() => onPatch(i.id, { status: "resolved" })} />
            </Card>
          );
        }} />
    </View>
  );
}

export function SignalsTab({ messages, zoneName }: { messages: FanMessage[]; zoneName: (id: string | null) => string }) {
  return (
    <FlatList data={messages.slice(0, 150)} keyExtractor={(m) => m.id} contentContainerStyle={{ padding: 12, gap: 6 }}
      ListHeaderComponent={<T dim size={12} style={{ marginBottom: 6 }}>Fiecare mesaj al unui fan e un senzor: intenție, urgență și zonă.</T>}
      ListEmptyComponent={<Empty text="Încă nu sunt mesaje de la fani." />}
      renderItem={({ item: m }) => (
        <View style={{ backgroundColor: C.night3, borderRadius: 10, padding: 10, gap: 4 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Pill text={INTENT_LABEL[m.intent ?? "other"] ?? String(m.intent)} color={m.urgency && m.urgency >= 2 ? "rgba(239,68,68,0.3)" : undefined} />
            <T dim size={11}>urg {m.urgency ?? "?"}</T>
            <T dim size={11} numberOfLines={1} style={{ flex: 1 }}>{zoneName(m.zone_id)}</T>
            <T dim size={11}>{ago(m.created_at)}</T>
          </View>
          <T size={13}>{m.text}</T>
        </View>
      )} />
  );
}
