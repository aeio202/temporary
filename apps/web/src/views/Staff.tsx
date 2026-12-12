import { useEffect, useMemo, useState } from "react";
import L from "leaflet";
import { Marker, Polygon, Tooltip } from "react-leaflet";
import { INCIDENT_TYPES, type Alert, type Incident, type IncidentType, type Zone } from "../../../../packages/shared/types.ts";
import { centroid, pointInPolygon } from "../../../../packages/shared/geo.ts";
import { pressureColor, zonePressure } from "../../../../packages/shared/pressure.ts";
import { MapView } from "../components/MapView.tsx";
import { toLatLng } from "../lib/map.ts";
import { useOpsData } from "../lib/useOpsData.ts";
import { DemoPanel } from "../components/DemoPanel.tsx";
import { HomeButton } from "../components/HomeButton.tsx";
import { ChatPanel, IdentityPicker, StaffLayer, TasksPanel } from "../components/StaffChat.tsx";
import { useMyChannels, useStaffIdentity, useStaffOps, type StaffTask } from "../lib/staffChat.ts";

const WINDOW_MIN = 5;
const TYPE_META: Record<IncidentType, { icon: string; label: string }> = {
  medical: { icon: "🚑", label: "Medical" },
  security: { icon: "🛡️", label: "Securitate" },
  crowd: { icon: "👥", label: "Aglomerație" },
  lost_person: { icon: "🧒", label: "Persoană pierdută" },
  technical: { icon: "🔧", label: "Tehnic" },
  cleanliness: { icon: "🧹", label: "Curățenie" },
  other: { icon: "❗", label: "Altele" },
};
const SEV_COLOR = { 1: "#facc15", 2: "#fb923c", 3: "#ef4444" } as const;
const TEAMS = ["Echipa Medicală", "Securitate A", "Securitate B", "Staff Arena", "Staff Food Corner", "Staff Transport", "Curățenie", "Help Desk"];
const INTENT_LABEL: Record<string, string> = {
  water: "apă", toilet: "toalete", queue: "cozi", crowd: "aglomerație", safety: "siguranță", medical: "medical", transport: "transport",
  schedule: "program", directions: "direcții", food: "mâncare", drink: "băuturi", lost_found: "pierdute", tickets_payment: "bilete/plată",
  info: "info", complaint: "plângeri", smalltalk: "small talk", other: "altele",
};

const ago = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`;
};

function incidentIcon(i: Incident, isNew: boolean) {
  const c = SEV_COLOR[i.severity] ?? "#fb923c";
  return L.divIcon({
    className: "",
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    html: `<div style="position:relative;width:34px;height:34px">${isNew || i.severity === 3 ? `<div class="pulse-ring" style="position:absolute;inset:0;border-radius:9999px;background:${c}"></div>` : ""}<div style="position:absolute;inset:2px;border-radius:9999px;background:#14051f;border:3px solid ${c};display:flex;align-items:center;justify-content:center;font-size:15px;opacity:${i.status === "assigned" ? 0.75 : 1}">${TYPE_META[i.type].icon}</div></div>`,
  });
}

function alertIcon() {
  return L.divIcon({
    className: "",
    iconSize: [70, 70],
    iconAnchor: [35, 35],
    html: `<div style="position:relative;width:70px;height:70px;pointer-events:none"><div class="pulse-ring" style="position:absolute;inset:0;border-radius:9999px;border:4px solid #ec1c8c"></div><div class="pulse-ring" style="position:absolute;inset:0;border-radius:9999px;border:4px solid #ec1c8c;animation-delay:.8s"></div></div>`,
  });
}

export function Staff() {
  const ops = useOpsData();
  const demo = new URLSearchParams(window.location.search).has("demo");
  const [tab, setTab] = useState<"alerts" | "incidents" | "tasks" | "chat" | "signals">("alerts");
  const staff = useStaffOps();
  const [me, setMe] = useStaffIdentity();
  const myChannels = useMyChannels(me);
  const [openChannel, setOpenChannel] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);
  const [showStaff, setShowStaff] = useState(true);
  const unread = myChannels.channels.reduce((n, c) => n + (c.archived ? 0 : c.unread ?? 0), 0);
  const taskByIncident = useMemo(() => new Map((staff.ops?.tasks ?? []).filter((t) => t.incident_id).map((t) => [t.incident_id!, t])), [staff.ops]);
  const activeTasks = (staff.ops?.tasks ?? []).filter((t) => t.status !== "rezolvat").length;
  const goChannel = (id: string) => { setOpenChannel(id); setTab("chat"); };
  const focusOn = (p: { x: number; y: number }) => { setFocusZone(null); setFocusPoint(p); };
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [filter, setFilter] = useState<{ status: "active" | "all"; type: IncidentType | "all" }>({ status: "active", type: "all" });
  const [focusZone, setFocusZone] = useState<string | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(id); }, []);

  const recent = useMemo(() => ops.messages.filter((m) => Date.now() - Date.parse(m.created_at) < WINDOW_MIN * 60_000), [ops.messages, Math.floor(Date.now() / 5000)]); // eslint-disable-line react-hooks/exhaustive-deps
  const pressure = useMemo(() => Object.fromEntries(ops.zones.map((z) => [z.id, zonePressure(z.id, recent, ops.incidents)])), [ops.zones, recent, ops.incidents]);
  const zoneName = (id: string | null) => ops.zones.find((z) => z.id === id)?.name ?? "—";

  // KPIs
  const openIncidents = ops.incidents.filter((i) => i.status !== "resolved");
  const responded = ops.incidents.filter((i) => i.assigned_at || i.resolved_at);
  const avgResponse = responded.length
    ? responded.reduce((s, i) => s + (Date.parse((i.assigned_at ?? i.resolved_at)!) - Date.parse(i.created_at)), 0) / responded.length / 60_000
    : null;
  const perMin = recent.length / WINDOW_MIN;
  const topIntents = Object.entries(
    ops.messages.filter((m) => Date.now() - Date.parse(m.created_at) < 15 * 60_000 && m.intent && !["smalltalk", "other"].includes(m.intent))
      .reduce<Record<string, number>>((acc, m) => ((acc[m.intent!] = (acc[m.intent!] ?? 0) + 1), acc), {}),
  ).sort((a, b) => b[1] - a[1]).slice(0, 3);
  const activeAlerts = ops.alerts.filter((a) => a.status !== "resolved");
  const clock = ops.serverNow ? new Date(ops.serverNow.demo + (Date.now() - ops.serverNow.real)) : null;

  const incidentsShown = ops.incidents.filter((i) => (filter.status === "all" || i.status !== "resolved") && (filter.type === "all" || i.type === filter.type));

  return (
    <div className="flex h-full flex-col overflow-hidden bg-night text-sm">
      {/* Top bar + KPIs */}
      <header className="flex items-center gap-4 border-b border-white/10 bg-night-2 px-5 py-3">
        <HomeButton />
        <div className="leading-tight">
          <p className="text-lg font-bold">NIBIRU <span className="text-pink">Ops</span></p>
          <p className="text-[11px] uppercase tracking-widest text-white/50">Live Copilot · staff</p>
        </div>
        <div className="ml-4 grid min-w-0 flex-1 grid-cols-5 gap-3">
          <Kpi label="Incidente deschise" value={String(openIncidents.length)} accent={openIncidents.some((i) => i.severity === 3) ? "text-red-400" : undefined} />
          <Kpi label="Alerte active" value={String(activeAlerts.length)} accent={activeAlerts.length ? "text-pink" : undefined} />
          <Kpi label="Timp mediu răspuns" value={avgResponse == null ? "—" : `${avgResponse.toFixed(1)} min`} />
          <Kpi label={`Mesaje / min (${WINDOW_MIN} min)`} value={perMin.toFixed(1)} />
          <div className="rounded-xl bg-night-3 px-3 py-2">
            <p className="text-[11px] text-white/50">Top intenții (15 min)</p>
            <p className="truncate font-semibold">{topIntents.length ? topIntents.map(([k, v]) => `${INTENT_LABEL[k] ?? k} ${v}`).join(" · ") : "—"}</p>
          </div>
        </div>
        <div className="text-right">
          <p className="font-mono text-lg">{clock ? clock.toLocaleTimeString("ro-RO", { timeZone: "Europe/Bucharest", hour: "2-digit", minute: "2-digit" }) : "--:--"}</p>
          <p className={`text-[11px] ${ops.mode === "realtime" ? "text-emerald-400" : ops.mode === "offline" ? "text-red-400" : "text-yellow-300"}`}>
            ● {ops.mode === "realtime" ? "Realtime" : ops.mode === "polling" ? "Polling" : ops.mode === "offline" ? "Server offline" : "Conectare…"}
          </p>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Map */}
        <main className="relative min-w-0 flex-1">
          <MapView onMapClick={(p) => setDraft(p)} focusMaxZoom={0}
            focus={focusZone ? ops.zones.find((z) => z.id === focusZone)?.polygon.map(([x, y]) => ({ x, y }))
              : focusPoint ? [{ x: focusPoint.x - 160, y: focusPoint.y - 110 }, { x: focusPoint.x + 160, y: focusPoint.y + 110 }] : undefined}>
            {ops.zones.filter((z) => z.polygon.length >= 3).map((z) => {
              const p = pressure[z.id];
              return (
                <Polygon key={z.id} positions={z.polygon.map(([x, y]) => toLatLng(x, y))}
                  pathOptions={{ color: pressureColor(p?.score ?? 0), weight: focusZone === z.id ? 4 : 2, fillColor: pressureColor(p?.score ?? 0), fillOpacity: 0.12 + 0.45 * (p?.score ?? 0) }}>
                  <Tooltip sticky>
                    <b>{z.name}</b><br />
                    Presiune: {Math.round((p?.score ?? 0) * 100)}% · {p?.messages ?? 0} mesaje / {WINDOW_MIN} min · {p?.openIncidents ?? 0} incidente
                    {p && Object.keys(p.byIntent).length > 0 && <><br />{Object.entries(p.byIntent).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${INTENT_LABEL[k] ?? k} ${v}`).join(", ")}</>}
                  </Tooltip>
                </Polygon>
              );
            })}
            {activeAlerts.map((a) => {
              const z = ops.zones.find((zz) => zz.id === a.zone_id);
              if (!z || z.polygon.length < 3) return null;
              const c = a.evidence?.anchor ?? centroid(z.polygon);
              return <Marker key={a.id} position={toLatLng(c.x, c.y)} icon={alertIcon()} interactive={false} />;
            })}
            {openIncidents.filter((i) => i.x != null && i.y != null).map((i) => (
              <Marker key={i.id} position={toLatLng(i.x!, i.y!)} icon={incidentIcon(i, ops.isNew(i.id))} zIndexOffset={i.severity * 100}>
                <Tooltip direction="top" offset={[0, -14]}>
                  <b>{TYPE_META[i.type].label}</b> · sev {i.severity} · {i.status}<br />{i.description}
                </Tooltip>
              </Marker>
            ))}
            {showStaff && staff.ops && <StaffLayer ops={staff.ops} />}
            {draft && <Marker position={toLatLng(draft.x, draft.y)} icon={L.divIcon({ className: "", iconSize: [18, 18], iconAnchor: [9, 9], html: `<div style="width:18px;height:18px;border-radius:9999px;background:#fff;border:4px solid #ec1c8c"></div>` })} />}
          </MapView>
          <div className="pointer-events-none absolute bottom-3 left-3 z-[1000] rounded-xl bg-night/85 px-3 py-2 text-xs text-white/80">
            Click pe hartă = incident nou · culoarea zonei = presiune live ({WINDOW_MIN} min)
          </div>
          <label className="absolute bottom-3 right-3 z-[1000] flex cursor-pointer items-center gap-2 rounded-xl bg-night/85 px-3 py-2 text-xs text-white/80">
            <input type="checkbox" checked={showStaff} onChange={(e) => setShowStaff(e.target.checked)} />
            Personal pe hartă{staff.ops ? ` (${staff.ops.people.filter((p) => p.on_shift).length} în tură)` : ""}
          </label>
          {draft && <IncidentForm draft={draft} zoneName={zoneName} zones={ops.zones} onCancel={() => setDraft(null)} onCreate={async (b) => { await ops.createIncident({ ...b, ...draft }); setDraft(null); setTab("incidents"); }} />}
          {demo && <DemoPanel onChanged={ops.reload} />}
        </main>

        {/* Right panel */}
        <aside className="flex w-[440px] shrink-0 flex-col border-l border-white/10 bg-night-2">
          <div className="flex gap-1 border-b border-white/10 p-2">
            {([
              ["alerts", `Alerte (${activeAlerts.length})`],
              ["incidents", `Incidente (${openIncidents.length})`],
              ["tasks", `Sarcini (${activeTasks})`],
              ["chat", "Chat"],
              ["signals", "Semnale"],
            ] as const).map(([k, label]) => (
              <button key={k} onClick={() => setTab(k)} className={`relative flex-1 whitespace-nowrap rounded-lg px-1.5 py-1.5 text-xs font-medium ${tab === k ? "bg-pink" : "text-white/70 hover:bg-white/5"}`}>
                {label}
                {k === "chat" && unread > 0 && <span className="ml-1 rounded-full bg-white px-1.5 text-[10px] font-bold text-night">{unread}</span>}
              </button>
            ))}
          </div>

          {tab === "alerts" && (
            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {ops.alerts.length === 0 && <Empty text="Nicio alertă. Motorul de semnale verifică zonele la fiecare 30 s." />}
              {ops.alerts.map((a) => (
                <AlertCard key={a.id} a={a} zoneName={zoneName(a.zone_id)} isNew={ops.isNew(a.id)} onFocus={() => { setFocusPoint(null); setFocusZone(focusZone === a.zone_id ? null : a.zone_id); }}
                  onAssign={(team) => ops.patchAlert(a.id, { status: "assigned", assigned_to: team })} onResolve={() => ops.patchAlert(a.id, { status: "resolved" })} />
              ))}
            </div>
          )}

          {tab === "incidents" && (
            <>
              <div className="flex gap-2 border-b border-white/10 p-2">
                <select value={filter.status} onChange={(e) => setFilter({ ...filter, status: e.target.value as "active" | "all" })} className="flex-1 rounded-lg bg-night px-2 py-1">
                  <option value="active">Active</option>
                  <option value="all">Toate (inclusiv rezolvate)</option>
                </select>
                <select value={filter.type} onChange={(e) => setFilter({ ...filter, type: e.target.value as IncidentType | "all" })} className="flex-1 rounded-lg bg-night px-2 py-1">
                  <option value="all">Toate tipurile</option>
                  {INCIDENT_TYPES.map((t) => <option key={t} value={t}>{TYPE_META[t].icon} {TYPE_META[t].label}</option>)}
                </select>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {incidentsShown.length === 0 && <Empty text="Niciun incident. Click pe hartă pentru a adăuga unul." />}
                {incidentsShown.map((i) => (
                  <IncidentCard key={i.id} i={i} zoneName={zoneName(i.zone_id)} isNew={ops.isNew(i.id)} task={taskByIncident.get(i.id)} onOpenChannel={goChannel}
                    onAssign={(team) => ops.patchIncident(i.id, { status: "assigned", assigned_to: team })} onResolve={() => ops.patchIncident(i.id, { status: "resolved" })} />
                ))}
              </div>
            </>
          )}

          {(tab === "tasks" || tab === "chat") && <IdentityPicker ops={staff.ops} me={me} setMe={(id) => { setMe(id); setOpenChannel(null); }} />}
          {tab === "tasks" && <TasksPanel ops={staff.ops} me={me} onOpenChannel={goChannel} onFocus={focusOn} />}
          {tab === "chat" && (
            <ChatPanel ops={staff.ops} me={me} channels={myChannels.channels} open={openChannel} setOpen={setOpenChannel} reloadChannels={myChannels.reload} />
          )}
          {tab === "chat" && staff.error && <p className="px-3 pb-2 text-xs text-red-400">Serverul de staff nu răspunde: {staff.error}</p>}

          {tab === "signals" && (
            <div className="flex-1 overflow-y-auto p-3">
              <p className="mb-2 text-xs text-white/50">Fiecare mesaj al unui fan e un senzor: intenție, urgență și zonă (din poziția pe hartă).</p>
              {ops.messages.length === 0 && <Empty text="Încă nu sunt mesaje de la fani." />}
              <ul className="space-y-1.5">
                {ops.messages.slice(0, 150).map((m) => (
                  <li key={m.id} className="rounded-lg bg-night-3 px-3 py-2">
                    <div className="flex items-center gap-2 text-[11px] text-white/50">
                      <span className={`rounded px-1.5 py-0.5 font-semibold ${m.urgency && m.urgency >= 2 ? "bg-red-500/30 text-red-200" : "bg-white/10 text-white/80"}`}>{INTENT_LABEL[m.intent ?? "other"] ?? m.intent}</span>
                      <span>urg {m.urgency ?? "?"}</span>
                      <span className="truncate">{zoneName(m.zone_id)}</span>
                      <span className="ml-auto">{ago(m.created_at)}</span>
                    </div>
                    <p className="mt-0.5 text-white/90">{m.text}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function Kpi({ label, value, accent }: { label: string; value: string; accent?: string }) {
  return (
    <div className="rounded-xl bg-night-3 px-3 py-2">
      <p className="text-[11px] text-white/50">{label}</p>
      <p className={`text-xl font-bold ${accent ?? ""}`}>{value}</p>
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-white/15 p-4 text-center text-white/50">{text}</p>;
}

function AssignResolve({ status, assignedTo, defaultTeam, onAssign, onResolve }: { status: string; assignedTo: string | null; defaultTeam: string; onAssign: (t: string) => void; onResolve: () => void }) {
  const [team, setTeam] = useState(assignedTo ?? defaultTeam);
  if (status === "resolved") return <p className="text-xs text-emerald-400">✓ Rezolvat{assignedTo ? ` · ${assignedTo}` : ""}</p>;
  return (
    <div className="flex items-center gap-2">
      <select value={team} onChange={(e) => setTeam(e.target.value)} className="min-w-0 flex-1 rounded-lg bg-night px-2 py-1 text-xs">
        {TEAMS.map((t) => <option key={t}>{t}</option>)}
      </select>
      <button onClick={() => onAssign(team)} className={`rounded-lg px-3 py-1 text-xs font-semibold ${status === "assigned" ? "bg-white/10" : "bg-pink"}`}>
        {status === "assigned" ? "Reasignează" : "Asignează"}
      </button>
      <button onClick={onResolve} className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold">Rezolvă</button>
    </div>
  );
}

function AlertCard({ a, zoneName, isNew, onFocus, onAssign, onResolve }: { a: Alert; zoneName: string; isNew: boolean; onFocus: () => void; onAssign: (t: string) => void; onResolve: () => void }) {
  const ev = a.evidence ?? { counts: {}, window_min: WINDOW_MIN, message_ids: [] };
  const defaultTeam = a.kind.includes("medical") ? "Echipa Medicală" : a.kind.includes("safety") ? "Securitate A" : a.kind.includes("transport") ? "Staff Transport" : a.zone_id === "arena" ? "Staff Arena" : "Staff Food Corner";
  return (
    <div className={`rounded-xl border p-3 ${a.status === "resolved" ? "border-white/5 bg-night/50 opacity-60" : isNew ? "border-pink bg-pink/15" : "border-white/10 bg-night-3"}`}>
      <div className="mb-1 flex items-center gap-2">
        <span className="rounded bg-pink/30 px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-pink-soft">{a.kind.replace(/_/g, " ")}</span>
        <button onClick={onFocus} className="truncate text-xs font-semibold underline decoration-dotted">{zoneName}</button>
        <span className="ml-auto text-[11px] text-white/50">{ago(a.created_at)}</span>
      </div>
      <p className="font-semibold leading-snug">{a.message}</p>
      {ev.summary && <p className="mt-1 text-xs text-white/60">📊 {ev.summary}</p>}
      <p className="mt-1.5 rounded-lg bg-night/60 px-2 py-1.5 text-xs"><span className="text-white/50">Acțiune sugerată: </span>{a.suggested_action}</p>
      {a.assigned_to && a.status !== "resolved" && <p className="mt-1 text-xs text-yellow-200">→ {a.assigned_to}</p>}
      <div className="mt-2"><AssignResolve status={a.status} assignedTo={a.assigned_to ?? null} defaultTeam={defaultTeam} onAssign={onAssign} onResolve={onResolve} /></div>
    </div>
  );
}

function IncidentCard({ i, zoneName, isNew, task, onOpenChannel, onAssign, onResolve }: {
  i: Incident; zoneName: string; isNew: boolean; task?: StaffTask; onOpenChannel: (id: string) => void; onAssign: (t: string) => void; onResolve: () => void;
}) {
  const defaultTeam = i.type === "medical" ? "Echipa Medicală" : i.type === "security" || i.type === "lost_person" ? "Securitate A" : i.type === "cleanliness" ? "Curățenie" : "Help Desk";
  return (
    <div className={`rounded-xl border p-3 ${isNew ? "border-pink bg-pink/15" : "border-white/10 bg-night-3"} ${i.status === "resolved" ? "opacity-60" : ""}`}>
      <div className="mb-1 flex items-center gap-2 text-xs">
        <span>{TYPE_META[i.type].icon}</span>
        <span className="font-semibold">{TYPE_META[i.type].label}</span>
        <span className="rounded px-1.5 font-bold text-night" style={{ background: SEV_COLOR[i.severity] }}>S{i.severity}</span>
        <span className="text-white/50">{i.source === "fan_report" ? "raport fan" : i.source === "ai_alert" ? "AI" : "staff"}</span>
        <span className="ml-auto text-white/50">{ago(i.created_at)}</span>
      </div>
      <p className="leading-snug">{i.description}</p>
      <p className="mt-1 text-xs text-white/50">📍 {zoneName}{i.assigned_to && i.status !== "resolved" ? ` · → ${i.assigned_to}` : ""}</p>
      {task && (
        <p className="mt-1 flex items-center gap-2 text-xs">
          <span className="text-white/50">{task.status === "in_coada" ? "⏳ în coadă: nimeni liber" : `🤖 asignat automat (${task.id})`}</span>
          {task.channel_id && <button onClick={() => onOpenChannel(task.channel_id!)} className="ml-auto rounded-lg bg-white/10 px-2 py-0.5 font-semibold">💬 Chat incident</button>}
        </p>
      )}
      <div className="mt-2"><AssignResolve status={i.status} assignedTo={i.assigned_to} defaultTeam={defaultTeam} onAssign={onAssign} onResolve={onResolve} /></div>
    </div>
  );
}

function IncidentForm({ draft, zones, zoneName, onCancel, onCreate }: {
  draft: { x: number; y: number };
  zones: Zone[];
  zoneName: (id: string | null) => string;
  onCancel: () => void;
  onCreate: (b: { type: IncidentType; severity: number; description: string }) => Promise<void>;
}) {
  const [type, setType] = useState<IncidentType>("medical");
  const [severity, setSeverity] = useState(2);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const zone = zones.find((z) => z.polygon.length >= 3 && pointInPolygon(draft.x, draft.y, z.polygon));
  return (
    <div className="absolute right-3 top-3 z-[1000] w-80 space-y-2 rounded-2xl border border-white/10 bg-night-2/95 p-4 shadow-2xl">
      <p className="font-semibold">Incident nou · <span className="text-white/60">{zone ? zone.name : zoneName(null)}</span></p>
      <div className="grid grid-cols-4 gap-1">
        {INCIDENT_TYPES.map((t) => (
          <button key={t} onClick={() => setType(t)} title={TYPE_META[t].label}
            className={`rounded-lg py-1.5 text-lg ${type === t ? "bg-pink" : "bg-night-3"}`}>{TYPE_META[t].icon}</button>
        ))}
      </div>
      <p className="text-xs text-white/60">{TYPE_META[type].label}</p>
      <div className="flex gap-1">
        {[1, 2, 3].map((s) => (
          <button key={s} onClick={() => setSeverity(s)} className={`flex-1 rounded-lg py-1 font-semibold ${severity === s ? "text-night" : "bg-night-3"}`}
            style={severity === s ? { background: SEV_COLOR[s as 1 | 2 | 3] } : undefined}>Severitate {s}</button>
        ))}
      </div>
      <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} placeholder="Descriere (opțional)" className="w-full rounded-lg bg-night px-2 py-1.5" />
      {err && <p className="text-xs text-red-400">{err}</p>}
      <div className="flex gap-2">
        <button disabled={saving} onClick={async () => {
          setSaving(true);
          try { await onCreate({ type, severity, description: description.trim() || TYPE_META[type].label }); }
          catch (e) { setErr((e as Error).message); setSaving(false); }
        }} className="flex-1 rounded-lg bg-pink py-1.5 font-semibold disabled:opacity-50">Creează</button>
        <button onClick={onCancel} className="rounded-lg bg-night-3 px-3 py-1.5">Anulează</button>
      </div>
    </div>
  );
}

