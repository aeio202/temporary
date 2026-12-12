// Staff dashboard for phones: KPIs, bottom tabs (Hartă, Alerte, Incidente, Sarcini, Chat, Semnale).
// Same data and actions as the web /staff page.
import { useEffect, useMemo, useRef, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as SecureStore from "expo-secure-store";
import { MapWebView, type MapWebViewHandle } from "../components/MapWebView.tsx";
import { Btn, Select, T } from "../components/ui.tsx";
import { STATUS_LABEL, staffApi, useMyChannels, useOps, useStaffOps, type StaffStatus, type StaffTask } from "../lib/staff.ts";
import { C } from "../theme.ts";
import { ChatTab } from "./staff/ChatTab.tsx";
import { AlertsTab, IncidentsTab, SignalsTab } from "./staff/Lists.tsx";
import { OpsTab } from "./staff/OpsTab.tsx";
import { TasksTab } from "./staff/TasksTab.tsx";

type Tab = "map" | "alerts" | "incidents" | "tasks" | "chat" | "signals";
const WINDOW_MIN = 5;
const ME_KEY = "nibiru.staff.me";

export function Staff({ onHome }: { onHome: () => void }) {
  const insets = useSafeAreaInsets();
  const ops = useOps();
  const staff = useStaffOps();
  const [me, setMeState] = useState("stf-001");
  useEffect(() => { SecureStore.getItemAsync(ME_KEY).then((v) => { if (v) setMeState(v); }).catch(() => {}); }, []);
  const setMe = (id: string) => { setMeState(id); setOpenChannel(null); void SecureStore.setItemAsync(ME_KEY, id).catch(() => {}); };
  const myChannels = useMyChannels(me);
  const [tab, setTab] = useState<Tab>("map");
  const [openChannel, setOpenChannel] = useState<string | null>(null);
  const mapRef = useRef<MapWebViewHandle>(null);
  const [cameras, setCameras] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(id); }, []);

  const zoneName = (id: string | null) => ops.zones.find((z) => z.id === id)?.name ?? "—";
  const openIncidents = ops.incidents.filter((i) => i.status !== "resolved");
  const activeAlerts = ops.alerts.filter((a) => a.status !== "resolved");
  const responded = ops.incidents.filter((i) => i.assigned_at || i.resolved_at);
  const avgResponse = responded.length
    ? responded.reduce((sum, i) => sum + (Date.parse((i.assigned_at ?? i.resolved_at)!) - Date.parse(i.created_at)), 0) / responded.length / 60_000
    : null;
  const perMin = ops.messages.filter((m) => Date.now() - Date.parse(m.created_at) < WINDOW_MIN * 60_000).length / WINDOW_MIN;
  const unread = myChannels.channels.reduce((n, c) => n + (c.archived ? 0 : c.unread ?? 0), 0);
  const activeTasks = (staff.ops?.tasks ?? []).filter((t) => t.status !== "rezolvat").length;
  const taskByIncident = useMemo(() => new Map((staff.ops?.tasks ?? []).filter((t) => t.incident_id).map((t) => [t.incident_id!, t] as [string, StaffTask])), [staff.ops]);
  const clock = ops.serverNow ? new Date(ops.serverNow.demo + (Date.now() - ops.serverNow.real) + 3 * 3600_000) : null;
  const meP = staff.ops?.people.find((p) => p.id === me);

  const goChannel = (id: string) => { setOpenChannel(id); setTab("chat"); };
  const focusPoint = (p: { x: number; y: number }) => { setTab("map"); mapRef.current?.send({ type: "focusPoint", x: p.x, y: p.y }); };
  const focusZone = (id: string) => { setTab("map"); mapRef.current?.send({ type: "focusZone", id }); };

  const tabs: { id: Tab; icon: string; label: string; badge?: number }[] = [
    { id: "map", icon: "🗺️", label: "Hartă" },
    { id: "alerts", icon: "📡", label: "Alerte", badge: activeAlerts.length },
    { id: "incidents", icon: "🚨", label: "Incidente", badge: openIncidents.length },
    { id: "tasks", icon: "📋", label: "Sarcini", badge: activeTasks },
    { id: "chat", icon: "💬", label: "Chat", badge: unread },
    { id: "signals", icon: "📈", label: "Semnale" },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: C.night }}>
      {/* Header */}
      <View style={{ paddingTop: insets.top + 6, backgroundColor: C.night2, borderBottomWidth: 1, borderColor: C.line }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingBottom: 6 }}>
          <Pressable onPress={onHome} style={{ backgroundColor: C.night3, borderRadius: 999, width: 34, height: 34, alignItems: "center", justifyContent: "center" }}><T bold>←</T></Pressable>
          <View style={{ flex: 1 }}>
            <T bold size={17}>NIBIRU <T bold size={17} color={C.pink}>Ops</T></T>
            <T dim size={10} style={{ letterSpacing: 1.5 }}>LIVE COPILOT · STAFF</T>
          </View>
          <Pressable onPress={() => setCameras(true)} style={{ backgroundColor: C.night3, borderRadius: 10, paddingHorizontal: 8, paddingVertical: 6 }}>
            <T bold size={12}>📹 Camere</T>
          </Pressable>
          <View style={{ alignItems: "flex-end" }}>
            <T bold size={16}>{clock ? `${String(clock.getUTCHours()).padStart(2, "0")}:${String(clock.getUTCMinutes()).padStart(2, "0")}` : "--:--"}</T>
            <T size={10} color={ops.online === false ? C.red : ops.online ? "#34d399" : C.yellow}>● {ops.online === false ? "Server offline" : ops.online ? "Live (4 s)" : "Conectare…"}</T>
          </View>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 12, paddingBottom: 8 }}>
          <Kpi label="Incidente deschise" value={String(openIncidents.length)} accent={openIncidents.some((i) => i.severity === 3) ? C.red : undefined} />
          <Kpi label="Alerte active" value={String(activeAlerts.length)} accent={activeAlerts.length ? C.pink : undefined} />
          <Kpi label="Sarcini active" value={String(activeTasks)} />
          <Kpi label="Timp mediu răspuns" value={avgResponse == null ? "—" : `${avgResponse.toFixed(1)} min`} />
          <Kpi label={`Mesaje / min (${WINDOW_MIN} min)`} value={perMin.toFixed(1)} />
        </ScrollView>
        {(tab === "tasks" || tab === "chat") && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingBottom: 8 }}>
            <T dim size={12}>Scrii ca</T>
            <Select style={{ flex: 1 }} title="Scrii ca" value={me} onChange={setMe}
              options={(staff.ops?.people ?? []).map((p) => ({
                value: p.id, group: staff.ops?.departments.find((d) => d.id === p.department)?.name ?? p.department,
                label: `${p.name}${p.role === "coordinator" ? (p.coordinator_level === "head" ? " · coordonator șef" : " · coordonator zonă") : ""}${p.on_shift ? "" : " (în afara turei)"}`,
              }))} />
            {meP && (
              <Select style={{ width: 100 }} title="Statusul tău" value={meP.status} onChange={(v: StaffStatus) => { void staffApi.setStatus(meP.id, v).then(staff.reload).catch(() => {}); }}
                options={(Object.keys(STATUS_LABEL) as StaffStatus[]).map((st) => ({ value: st, label: STATUS_LABEL[st] }))} />
            )}
          </View>
        )}
      </View>

      {/* Body: the map stays mounted (keeps the WebView), the other tabs render on demand */}
      <View style={{ flex: 1 }}>
        <View style={{ flex: 1, display: tab === "map" ? "flex" : "none" }}>
          <OpsTab ref={mapRef} zones={ops.zones} onCreate={async (b) => { await ops.createIncident(b); staff.reload(); }} />
        </View>
        {tab === "alerts" && <AlertsTab alerts={ops.alerts} zoneName={zoneName} onFocusZone={focusZone} onPatch={(id, b) => void ops.patchAlert(id, b).catch(() => {})} />}
        {tab === "incidents" && (
          <IncidentsTab incidents={ops.incidents} zoneName={zoneName} taskByIncident={taskByIncident} onOpenChannel={goChannel} onFocusPoint={focusPoint}
            onPatch={(id, b) => void ops.patchIncident(id, b).then(staff.reload).catch(() => {})} />
        )}
        {tab === "tasks" && <TasksTab ops={staff.ops} me={me} onOpenChannel={goChannel} onFocusPoint={focusPoint} onChanged={staff.reload} />}
        {tab === "chat" && <ChatTab ops={staff.ops} me={me} channels={myChannels.channels} open={openChannel} setOpen={setOpenChannel} reloadChannels={myChannels.reload} />}
        {tab === "signals" && <SignalsTab messages={ops.messages} zoneName={zoneName} />}
      </View>

      {/* CCTV planner (coverage, blind zones, crowd heatmap; simulated): the web page in a WebView */}
      <Modal visible={cameras} animationType="slide" onRequestClose={() => setCameras(false)}>
        <View style={{ flex: 1, backgroundColor: C.night, paddingTop: insets.top, paddingBottom: insets.bottom }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, padding: 8 }}>
            <T bold style={{ flex: 1 }}>📹 Camere CCTV (simulat)</T>
            <Btn small kind="ghost" title="Închide" onPress={() => setCameras(false)} />
          </View>
          {cameras && <MapWebView path="/staff/cameras" onLeave={() => setCameras(false)} />}
        </View>
      </Modal>

      {/* Bottom tabs */}
      <View style={{ flexDirection: "row", borderTopWidth: 1, borderColor: C.line, backgroundColor: C.night2, paddingBottom: Math.max(insets.bottom, 6), paddingTop: 6 }}>
        {tabs.map((tb) => (
          <Pressable key={tb.id} onPress={() => setTab(tb.id)} style={{ flex: 1, alignItems: "center", gap: 1 }}>
            <View>
              <T size={18} style={{ opacity: tab === tb.id ? 1 : 0.55 }}>{tb.icon}</T>
              {!!tb.badge && (
                <View style={{ position: "absolute", top: -4, right: -12, backgroundColor: C.pink, borderRadius: 999, minWidth: 16, paddingHorizontal: 4, alignItems: "center" }}>
                  <T bold size={10}>{tb.badge > 99 ? "99+" : tb.badge}</T>
                </View>
              )}
            </View>
            <T size={10} bold={tab === tb.id} color={tab === tb.id ? C.pinkSoft : C.dim}>{tb.label}</T>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Kpi({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <View style={{ backgroundColor: C.night3, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 6, minWidth: 104 }}>
      <T dim size={10}>{label}</T>
      <T bold size={17} color={accent}>{value}</T>
    </View>
  );
}
