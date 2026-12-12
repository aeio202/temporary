// Staff chat + task dispatch UI for /staff: the "Sarcini" and "Chat" tabs and the staff layer on the ops map.
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import { CircleMarker, Polyline, Tooltip } from "react-leaflet";
import { toLatLng } from "../lib/map.ts";
import { RichText } from "./RichText.tsx";
import {
  DEPT_COLOR, STATUS_LABEL, TASK_META, clockTime, staffApi, useChannelMessages, useStaffAssistant,
  type StaffChannel, type StaffOps, type StaffPerson, type StaffTask,
} from "../lib/staffChat.ts";

const KIND_ORDER: StaffChannel["kind"][] = ["broadcast", "incident", "zone", "department", "dm"];
const KIND_LABEL: Record<StaffChannel["kind"], string> = {
  broadcast: "Anunțuri", incident: "Incidente", zone: "Zone", department: "Departamente", dm: "Mesaje directe",
};
const TASK_STATUS: Record<StaffTask["status"], { label: string; cls: string }> = {
  in_coada: { label: "în coadă", cls: "bg-yellow-400/20 text-yellow-200" },
  asignat: { label: "asignat", cls: "bg-pink/25 text-pink-soft" },
  rezolvat: { label: "rezolvat", cls: "bg-emerald-500/20 text-emerald-300" },
};

export function authorName(id: string, byId: Map<string, StaffPerson>) {
  if (id === "system") return "Sistem";
  if (id.startsWith("fan:")) return "Fan (raport)";
  return byId.get(id)?.name ?? id;
}

// ---------------------------------------------------------------- identity
export function IdentityPicker({ ops, me, setMe }: { ops: StaffOps | null; me: string; setMe: (id: string) => void }) {
  const people = ops?.people ?? [];
  const p = people.find((x) => x.id === me);
  return (
    <div className="flex items-center gap-2 border-b border-white/10 px-3 py-2 text-xs">
      <span className="text-white/50">Scrii ca</span>
      <select value={me} onChange={(e) => setMe(e.target.value)} className="min-w-0 flex-1 rounded-lg bg-night px-2 py-1">
        {ops?.departments.map((d) => (
          <optgroup key={d.id} label={`${d.icon} ${d.name}`}>
            {people.filter((x) => x.department === d.id).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}{x.role === "coordinator" ? (x.coordinator_level === "head" ? " · coordonator șef" : " · coordonator zonă") : ""}{x.on_shift ? "" : " (în afara turei)"}
              </option>
            ))}
          </optgroup>
        ))}
        {!ops && <option value={me}>{me}</option>}
      </select>
      {p && (
        <select value={p.status} onChange={(e) => staffApi.setStatus(p.id, e.target.value as StaffPerson["status"]).catch(() => {})}
          title="Statusul tău" className="rounded-lg bg-night px-2 py-1">
          {(Object.keys(STATUS_LABEL) as StaffPerson["status"][]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- tasks
export function TasksPanel({ ops, me, onOpenChannel, onFocus }: {
  ops: StaffOps | null;
  me: string;
  onOpenChannel: (id: string) => void;
  onFocus: (p: { x: number; y: number }) => void;
}) {
  const [show, setShow] = useState<"active" | "all">("active");
  const [busy, setBusy] = useState<string | null>(null);
  if (!ops) return <p className="p-4 text-center text-white/50">Se încarcă echipa…</p>;
  const tasks = ops.tasks.filter((t) => show === "all" || t.status !== "rezolvat");
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid grid-cols-3 gap-1.5 border-b border-white/10 p-2 text-[11px]">
        {ops.departments.filter((d) => d.id !== "coordonare").map((d) => {
          const m = ops.people.filter((p) => p.department === d.id && p.on_shift);
          const free = m.filter((p) => p.available).length;
          return (
            <div key={d.id} className="rounded-lg bg-night-3 px-2 py-1" title={`${free} liberi din ${m.length} în tură`}>
              <span style={{ color: DEPT_COLOR[d.id] }}>●</span> {d.name}
              <span className={`ml-1 font-semibold ${free === 0 ? "text-red-400" : ""}`}>{free}/{m.length}</span>
            </div>
          );
        })}
        <div className="rounded-lg bg-night-3 px-2 py-1">⏳ Coadă <span className={`font-semibold ${ops.queue.length ? "text-yellow-300" : ""}`}>{ops.queue.length}</span></div>
      </div>
      <div className="flex items-center gap-2 border-b border-white/10 p-2 text-xs">
        <select value={show} onChange={(e) => setShow(e.target.value as "active" | "all")} className="rounded-lg bg-night px-2 py-1">
          <option value="active">Active</option>
          <option value="all">Toate (inclusiv rezolvate)</option>
        </select>
        <span className="ml-auto text-white/40">Asignare automată · personal MOCK</span>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {tasks.length === 0 && (
          <p className="rounded-xl border border-dashed border-white/15 p-4 text-center text-white/50">
            Nicio sarcină. Fiecare incident nou (click pe hartă, raport de la fan, simulator) devine o sarcină asignată automat.
          </p>
        )}
        {tasks.map((t) => {
          const meta = TASK_META[t.type] ?? TASK_META.altele;
          const st = TASK_STATUS[t.status];
          return (
            <div key={t.id} className={`rounded-xl border p-3 ${t.status === "rezolvat" ? "border-white/5 bg-night/50 opacity-60" : t.priority === "urgent" ? "border-red-500/50 bg-red-500/10" : "border-white/10 bg-night-3"}`}>
              <div className="mb-1 flex flex-wrap items-center gap-1.5 text-xs">
                <span>{meta.icon}</span>
                <span className="font-semibold">{meta.label}</span>
                {t.priority === "urgent" && <span className="rounded bg-red-500 px-1.5 font-bold">URGENT</span>}
                <span className={`rounded px-1.5 ${st.cls}`}>{st.label}</span>
                <span className="ml-auto text-white/50">{t.id} · {clockTime(t.created_at)}</span>
              </div>
              <p className="leading-snug">{t.description}</p>
              <p className="mt-1 text-xs text-white/50">📍 {t.zone_name}</p>
              {t.assignees.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {t.assignees.map((a) => (
                    <span key={a.staff_id} title={a.reason} className="rounded-full bg-night px-2 py-0.5 text-[11px]">
                      <span style={{ color: a.department ? DEPT_COLOR[a.department] : undefined }}>●</span> {a.name}
                      {a.role === "coordinator" ? " · coord." : a.distance_m != null ? ` · ${Math.round(a.distance_m)} m` : ""}
                    </span>
                  ))}
                </div>
              )}
              {(t.concurrency.conflicted || t.escalated || t.from_queue) && (
                <div className="mt-1.5 flex flex-wrap gap-1 text-[11px]">
                  {t.concurrency.conflicted && <span className="rounded bg-orange-500/20 px-1.5 text-orange-200">⚡ concurență ×{t.concurrency.moves}</span>}
                  {t.escalated && <span className="rounded bg-red-500/20 px-1.5 text-red-200">⏫ escaladat (nivel {t.escalation_level})</span>}
                  {t.from_queue && <span className="rounded bg-yellow-400/20 px-1.5 text-yellow-200">⏳ preluat din coadă</span>}
                </div>
              )}
              <div className="mt-2 flex gap-2 text-xs">
                {t.channel_id && <button onClick={() => onOpenChannel(t.channel_id!)} className="rounded-lg bg-white/10 px-3 py-1 font-semibold">💬 Canal</button>}
                {t.x != null && t.y != null && <button onClick={() => onFocus({ x: t.x!, y: t.y! })} className="rounded-lg bg-white/10 px-3 py-1">📍 Hartă</button>}
                {t.status !== "rezolvat" && (
                  <button disabled={busy === t.id} onClick={async () => { setBusy(t.id); await staffApi.resolve(t.id, me).catch(() => {}); setBusy(null); }}
                    className="ml-auto rounded-lg bg-emerald-600 px-3 py-1 font-semibold disabled:opacity-50">Rezolvă</button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- chat
export function ChatPanel({ ops, me, channels, open, setOpen, reloadChannels }: {
  ops: StaffOps | null;
  me: string;
  channels: StaffChannel[];
  open: string | null;
  setOpen: (id: string | null) => void;
  reloadChannels: () => void;
}) {
  const byId = useMemo(() => new Map((ops?.people ?? []).map((p) => [p.id, p])), [ops]);
  if (open === ASSISTANT_ID) return <AssistantView me={me} meP={byId.get(me)} onBack={() => setOpen(null)} onOpenChannel={setOpen} />;
  if (open) return <ChannelView id={open} known={channels.find((c) => c.id === open) ?? null} me={me} byId={byId} onBack={() => { setOpen(null); reloadChannels(); }} />;
  return <ChannelList channels={channels} me={me} ops={ops} onOpen={setOpen} />;
}

function ChannelList({ channels, me, ops, onOpen }: { channels: StaffChannel[]; me: string; ops: StaffOps | null; onOpen: (id: string) => void }) {
  const [dmWith, setDmWith] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const byId = useMemo(() => new Map((ops?.people ?? []).map((p) => [p.id, p])), [ops]);
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex gap-2 border-b border-white/10 p-2 text-xs">
        <select value={dmWith} onChange={(e) => setDmWith(e.target.value)} className="min-w-0 flex-1 rounded-lg bg-night px-2 py-1">
          <option value="">Mesaj direct către…</option>
          {(ops?.people ?? []).filter((p) => p.id !== me).map((p) => <option key={p.id} value={p.id}>{p.name} · {p.department}</option>)}
        </select>
        <button disabled={!dmWith} onClick={async () => { const c = await staffApi.dm(me, dmWith).catch(() => null); if (c) { setDmWith(""); onOpen(c.id); } }}
          className="rounded-lg bg-pink px-3 py-1 font-semibold disabled:opacity-40">Deschide</button>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        <button onClick={() => onOpen(ASSISTANT_ID)} className="mb-2 flex w-full items-center gap-3 rounded-xl border border-pink/40 bg-pink/10 px-3 py-2 text-left hover:bg-pink/20">
          <span className="text-xl">🤖</span>
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">Asistent staff (AI)</span>
            <span className="block truncate text-[11px] text-white/55">Întreabă de sarcini, colegi liberi, mesaje · raportează, rezolvă, anunță</span>
          </span>
        </button>
        {channels.length === 0 && <p className="p-4 text-center text-white/50">Niciun canal pentru această persoană.</p>}
        {KIND_ORDER.map((kind) => {
          const list = channels.filter((c) => c.kind === kind && (showArchived || !c.archived));
          const archived = channels.filter((c) => c.kind === kind && c.archived).length;
          if (!list.length && !archived) return null;
          return (
            <div key={kind} className="mb-2">
              <p className="flex items-center px-1 pb-1 text-[11px] uppercase tracking-widest text-white/40">
                {KIND_LABEL[kind]}
                {kind === "incident" && archived > 0 && (
                  <button onClick={() => setShowArchived(!showArchived)} className="ml-auto normal-case tracking-normal text-white/50 underline decoration-dotted">
                    {showArchived ? "ascunde arhivate" : `+${archived} arhivate`}
                  </button>
                )}
              </p>
              {list.map((c) => (
                <button key={c.id} onClick={() => onOpen(c.id)} className={`mb-1 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-white/5 ${c.archived ? "opacity-50" : ""}`}>
                  <div className="min-w-0 flex-1">
                    <p className={`truncate ${c.unread ? "font-semibold" : ""}`}>{c.name}</p>
                    {c.last_message && (
                      <p className="truncate text-[11px] text-white/45">
                        {c.last_message.kind === "system" ? "" : `${authorName(c.last_message.author_id, byId)}: `}{c.last_message.text}
                      </p>
                    )}
                  </div>
                  {c.last_message && <span className="text-[10px] text-white/40">{clockTime(c.last_message.created_at)}</span>}
                  {!!c.unread && <span className="rounded-full bg-pink px-1.5 text-[11px] font-bold">{c.unread}</span>}
                </button>
              ))}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ChannelView({ id, known, me, byId, onBack }: { id: string; known: StaffChannel | null; me: string; byId: Map<string, StaffPerson>; onBack: () => void }) {
  const isBroadcast = id === "ch-broadcast" || known?.kind === "broadcast";
  const { messages, channel, reload } = useChannelMessages(id, me, !isBroadcast);
  const ch: StaffChannel = channel ?? known ?? { id, kind: "dm", name: "…", member_ids: [], archived: false, created_at: "" };
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [messages.length, ch.id]);

  const meP = byId.get(me);
  const canWrite = !ch.archived && ch.member_ids.includes(me) && (!isBroadcast || meP?.role === "coordinator");
  const onShift = [...byId.values()].filter((p) => p.on_shift).length;
  const members = ch.member_ids.map((id) => byId.get(id)?.name).filter(Boolean);

  const send = async () => {
    const t = text.trim();
    if (!t) return;
    setSending(true);
    setErr(null);
    try {
      await staffApi.post(ch.id, me, t);
      setText("");
      await reload();
    } catch (e) {
      setErr((e as Error).message);
    }
    setSending(false);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-white/10 px-2 py-2">
        <button onClick={onBack} className="rounded-lg px-2 py-1 hover:bg-white/10" aria-label="Înapoi">←</button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">{ch.name}</p>
          <p className="truncate text-[11px] text-white/45" title={members.join(", ")}>
            {ch.archived ? "arhivat · " : ""}{members.length} membri{members.length ? `: ${members.slice(0, 4).join(", ")}${members.length > 4 ? "…" : ""}` : ""}
          </p>
        </div>
      </div>
      <div className="flex-1 space-y-1.5 overflow-y-auto p-3">
        {messages.length === 0 && <p className="p-4 text-center text-white/40">Niciun mesaj încă.</p>}
        {messages.map((m) => {
          if (m.kind === "system") {
            return <p key={m.id} className="px-2 text-center text-[11px] text-white/45">{clockTime(m.created_at)} · {m.text}</p>;
          }
          const mine = m.author_id === me;
          const author = byId.get(m.author_id);
          const reads = Object.keys(m.read_by).filter((id) => id !== m.author_id).length;
          return (
            <div key={m.id} className={`flex ${mine ? "justify-end" : ""}`}>
              <div className={`max-w-[85%] rounded-2xl px-3 py-1.5 ${mine ? "rounded-br-sm bg-pink/80" : "rounded-bl-sm bg-night-3"}`}>
                {!mine && (
                  <p className="text-[11px] font-semibold" style={{ color: author ? DEPT_COLOR[author.department] : undefined }}>
                    {authorName(m.author_id, byId)}{author?.role === "coordinator" ? " · coord." : ""}
                  </p>
                )}
                <p className="whitespace-pre-wrap break-words">{m.text}</p>
                <p className="mt-0.5 flex items-center gap-2 text-[10px] text-white/55">
                  <span>{clockTime(m.created_at)}</span>
                  {isBroadcast && <span>✓ citit de {reads}/{Math.max(0, onShift - 1)}</span>}
                  {isBroadcast && !mine && !m.read_by[me] && (
                    <button onClick={async () => { await staffApi.ack(m.id, me).catch(() => {}); reload(); }} className="rounded bg-white/15 px-1.5 py-0.5 font-semibold text-white">
                      Am citit
                    </button>
                  )}
                </p>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      {err && <p className="px-3 text-xs text-red-400">{err}</p>}
      {canWrite ? (
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex gap-2 border-t border-white/10 p-2">
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder={`Mesaj în ${ch.name}`}
            className="min-w-0 flex-1 rounded-lg bg-night px-3 py-1.5" />
          <button disabled={sending || !text.trim()} className="rounded-lg bg-pink px-3 py-1.5 font-semibold disabled:opacity-40">Trimite</button>
        </form>
      ) : (
        <p className="border-t border-white/10 p-2 text-center text-xs text-white/45">
          {ch.archived ? "Canal arhivat: incidentul a fost rezolvat." : isBroadcast ? "Doar coordonatorii pot scrie anunțuri." : channel ? "Doar citire: nu ești membru al acestui canal." : "Se încarcă…"}
        </p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- map layer
/** Staff dots (colour = department) and dashed lines from each worker to their active task. */
export function StaffLayer({ ops }: { ops: StaffOps }) {
  const pos = new Map(ops.people.map((p) => [p.id, p.last_gps]));
  return (
    <>
      {ops.tasks.filter((t) => t.status === "asignat" && t.x != null && t.y != null).map((t) => (
        <Fragment key={t.id}>
          {t.assignees.filter((a) => a.role === "worker").map((a) => {
            const g = pos.get(a.staff_id);
            return g ? <Polyline key={a.staff_id} positions={[toLatLng(g.x, g.y), toLatLng(t.x!, t.y!)]} interactive={false}
              pathOptions={{ color: a.department ? DEPT_COLOR[a.department] : "#fff", weight: 2, dashArray: "6 6", opacity: 0.9 }} /> : null;
          })}
        </Fragment>
      ))}
      {ops.people.filter((p) => p.on_shift).map((p) => (
        <CircleMarker key={p.id} center={toLatLng(p.last_gps.x, p.last_gps.y)} radius={p.role === "coordinator" ? 7 : 5}
          pathOptions={{
            color: p.status === "ocupat" ? "#14051f" : "#ffffff", weight: p.status === "ocupat" ? 3 : 2,
            fillColor: DEPT_COLOR[p.department], fillOpacity: p.status === "pauza" || p.status === "offline" ? 0.3 : 0.95,
          }}>
          <Tooltip direction="top" offset={L.point(0, -6)}>
            <b>{p.name}</b> · {p.department}{p.role === "coordinator" ? " (coordonator)" : ""}<br />
            {STATUS_LABEL[p.status]} · {p.zone_name}{p.active_task_ids.length ? ` · ${p.active_task_ids.join(", ")}` : ""}
          </Tooltip>
        </CircleMarker>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- staff chatbot (AI)
export const ASSISTANT_ID = "__assistant__";

const SUGGEST_COORD = ["Ce sarcini active avem?", "Cine e liber la Medical lângă Arena?", "Raportează: toaletă înfundată la Food Corner", "Ce e în coadă?", "Raportul de noapte, pe scurt"];
const SUGGEST_EMP = ["Ce sarcini am?", "Am mesaje necitite?", "Am rezolvat sarcina", "Intru în pauză", "Raportează: cineva a leșinat lângă mine"];

function AssistantView({ me, meP, onBack, onOpenChannel }: { me: string; meP?: StaffPerson; onBack: () => void; onOpenChannel: (id: string) => void }) {
  const { entries, busy, send, reset } = useStaffAssistant(me);
  const [text, setText] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => { bottom.current?.scrollIntoView({ block: "end" }); }, [entries.length, busy]);
  const suggestions = meP?.role === "coordinator" ? SUGGEST_COORD : SUGGEST_EMP;
  const submit = (t: string) => { setText(""); void send(t); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-white/10 px-2 py-2">
        <button onClick={onBack} className="rounded-lg px-2 py-1 hover:bg-white/10" aria-label="Înapoi">←</button>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold">🤖 Asistent staff (AI)</p>
          <p className="truncate text-[11px] text-white/45">Acționează ca {meP?.name ?? me} · sarcinile și mesajele sunt reale în dashboard</p>
        </div>
        {entries.length > 0 && <button onClick={reset} className="rounded-lg px-2 py-1 text-xs text-white/60 hover:bg-white/10">Conversație nouă</button>}
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto p-3">
        {entries.length === 0 && (
          <div className="space-y-2 text-center">
            <p className="text-white/50">Întreabă orice despre tură, sarcini și echipă, sau cere-i să facă ceva.</p>
            <div className="flex flex-wrap justify-center gap-1.5">
              {suggestions.map((q) => (
                <button key={q} onClick={() => submit(q)} className="rounded-full bg-night-3 px-3 py-1 text-xs hover:bg-white/10">{q}</button>
              ))}
            </div>
          </div>
        )}
        {entries.map((e, i) => (
          <div key={i} className={`flex ${e.role === "user" ? "justify-end" : ""}`}>
            <div className={`max-w-[88%] rounded-2xl px-3 py-1.5 ${e.role === "user" ? "rounded-br-sm bg-pink/80" : e.error ? "rounded-bl-sm bg-red-500/20 text-red-200" : "rounded-bl-sm bg-night-3"}`}>
              {e.role === "assistant" ? <RichText text={e.text} /> : <p className="whitespace-pre-wrap break-words">{e.text}</p>}
              {!!e.actions?.length && (
                <div className="mt-1.5 space-y-1">
                  {e.actions.map((a, j) => (
                    <div key={j} className={`flex items-center gap-2 rounded-lg px-2 py-1 text-[11px] ${a.ok ? "bg-emerald-500/15 text-emerald-200" : "bg-red-500/15 text-red-200"}`}>
                      <span>{a.ok ? "✓" : "✗"}</span>
                      <span className="min-w-0 flex-1">{a.summary}</span>
                      {a.channel_id && <button onClick={() => onOpenChannel(a.channel_id!)} className="rounded bg-white/15 px-1.5 py-0.5 font-semibold text-white">💬</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-white/50">Asistentul lucrează…</p>}
        <div ref={bottom} />
      </div>
      <form onSubmit={(e) => { e.preventDefault(); submit(text); }} className="flex gap-2 border-t border-white/10 p-2">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} placeholder="Ex: cine e liber la Securitate lângă Poarta 1?"
          className="min-w-0 flex-1 rounded-lg bg-night px-3 py-1.5" />
        <button disabled={busy || !text.trim()} className="rounded-lg bg-pink px-3 py-1.5 font-semibold disabled:opacity-40">Trimite</button>
      </form>
    </div>
  );
}
