// Staff chat channels: broadcast (coordinators post, everyone acknowledges), zone (automatic from the effective zone),
// department, incident (one per task, created on first assignee) and dm (1:1 + the "coordonatori" group).
import { now } from "../clock.ts";
import { HttpError, WORK_DEPARTMENTS, type Channel, type Message, type Task } from "./types.ts";
import { coordinators, displayName, headCoordinator, onShift, people, person, scheduleSnapshot, state, zoneCoordinator, zoneName } from "./state.ts";

export const SYSTEM = "system";
export const BROADCAST_ID = "ch-broadcast";
export const COORD_GROUP_ID = "dm-coordonatori";
export const zoneChannelId = (zoneId: string) => `ch-zone-${zoneId}`;
export const deptChannelId = (dept: string) => `ch-dept-${dept}`;
export const incidentChannelId = (taskId: string) => `ch-inc-${taskId}`;

const iso = () => now().toISOString();

function addChannel(c: Omit<Channel, "archived" | "created_at">): Channel {
  const ch: Channel = { ...c, archived: false, created_at: iso() };
  state.channels.set(ch.id, ch);
  return ch;
}

export function channel(id: string): Channel {
  const c = state.channels.get(id);
  if (!c) throw new HttpError(404, `canal inexistent: ${id}`);
  return c;
}

/** Build the fixed channels from the seeds (after loadSeeds). */
export function initChannels() {
  const all = people().map((p) => p.id);
  addChannel({ id: BROADCAST_ID, kind: "broadcast", name: "📣 Anunțuri (coordonatori)", member_ids: all });
  for (const z of state.zones) addChannel({ id: zoneChannelId(z.id), kind: "zone", name: `📍 ${z.name}`, zone_id: z.id, member_ids: [] });
  for (const d of WORK_DEPARTMENTS) {
    const dep = state.departments.find((x) => x.id === d);
    addChannel({
      id: deptChannelId(d), kind: "department", name: `${dep?.icon ?? ""} ${dep?.name ?? d}`.trim(), department: d,
      member_ids: people().filter((p) => p.department === d).map((p) => p.id),
    });
  }
  addChannel({ id: COORD_GROUP_ID, kind: "dm", name: "🎧 Coordonatori", member_ids: coordinators().map((p) => p.id) });
  syncZoneMembership(true);
}

// ---------- messages ----------
export function postMessage(channelId: string, authorId: string, text: string, kind: Message["kind"] = "text"): Message {
  const ch = channel(channelId);
  if (kind === "text") {
    const author = person(authorId);
    if (!author) throw new HttpError(404, `persoană inexistentă: ${authorId}`);
    if (ch.kind === "broadcast" && author.role !== "coordinator")
      throw new HttpError(403, "Doar coordonatorii pot scrie pe canalul de anunțuri.");
    if (!ch.member_ids.includes(authorId)) throw new HttpError(403, "Nu ești membru al acestui canal.");
    if (ch.archived) throw new HttpError(409, "Canalul este arhivat (incident rezolvat).");
  }
  const m: Message = {
    id: `msg-${String(++state.seq.msg).padStart(5, "0")}`,
    channel_id: channelId,
    author_id: authorId,
    text,
    created_at: iso(),
    kind,
    read_by: kind === "text" ? { [authorId]: iso() } : {},
  };
  state.messages.push(m);
  scheduleSnapshot();
  return m;
}

export const system = (channelId: string, text: string) => postMessage(channelId, SYSTEM, text, "system");

export function markRead(messageId: string, staffId: string): Message {
  const m = state.messages.find((x) => x.id === messageId);
  if (!m) throw new HttpError(404, `mesaj inexistent: ${messageId}`);
  if (!person(staffId)) throw new HttpError(404, `persoană inexistentă: ${staffId}`);
  if (!channel(m.channel_id).member_ids.includes(staffId)) throw new HttpError(403, "Nu ești membru al acestui canal.");
  m.read_by[staffId] ??= iso();
  scheduleSnapshot();
  return m;
}

export function markChannelRead(channelId: string, staffId: string): number {
  let n = 0;
  for (const m of state.messages) if (m.channel_id === channelId && !m.read_by[staffId]) { m.read_by[staffId] = iso(); n++; }
  return n;
}

export const messagesOf = (channelId: string, limit = 200) => {
  channel(channelId);
  return state.messages.filter((m) => m.channel_id === channelId).slice(-limit);
};

export function channelsFor(staffId: string) {
  if (!person(staffId)) throw new HttpError(404, `persoană inexistentă: ${staffId}`);
  return [...state.channels.values()]
    .filter((c) => c.member_ids.includes(staffId))
    .map((c) => {
      const msgs = state.messages.filter((m) => m.channel_id === c.id);
      return {
        ...c,
        unread: msgs.filter((m) => m.author_id !== staffId && !m.read_by[staffId]).length,
        last_message: msgs.at(-1) ?? null,
      };
    })
    .sort((a, b) => (b.last_message?.created_at ?? b.created_at).localeCompare(a.last_message?.created_at ?? a.created_at));
}

// ---------- membership ----------
function addMembers(ch: Channel, ids: string[]) {
  for (const id of ids) if (!ch.member_ids.includes(id)) ch.member_ids.push(id);
}

/** Expected members of a zone channel: on-shift staff whose effective zone is this one, plus its coordinators. */
function zoneMembers(zoneId: string): string[] {
  const at = now();
  const ids = people().filter((p) => onShift(p, at) && p.zone_assignment.current_zone_id === zoneId).map((p) => p.id);
  for (const c of [zoneCoordinator(zoneId), headCoordinator()]) if (c && !ids.includes(c.id)) ids.push(c.id);
  return ids;
}

/** Recompute every zone channel (shift starts/ends, status changes). Posts join/leave system messages unless silent. */
export function syncZoneMembership(silent = false) {
  for (const z of state.zones) {
    const ch = state.channels.get(zoneChannelId(z.id));
    if (!ch) continue;
    const want = zoneMembers(z.id);
    const joined = want.filter((id) => !ch.member_ids.includes(id));
    const left = ch.member_ids.filter((id) => !want.includes(id));
    if (!joined.length && !left.length) continue;
    ch.member_ids = want;
    if (silent) continue;
    for (const id of joined) system(ch.id, `${displayName(id)} a intrat în canal (tură / zonă).`);
    for (const id of left) system(ch.id, `${displayName(id)} a ieșit din canal.`);
  }
}

/** Auto-leave the old zone channel, auto-join the new one (called by zones.ts when the effective zone changes). */
export function moveZoneMember(staffId: string, from: string | null, to: string | null) {
  const p = person(staffId);
  if (!p) return;
  const keep = (zoneId: string) => p.role === "coordinator" && (p.coordinator_level === "head" || p.coordinator_zone_ids?.includes(zoneId));
  if (from) {
    const ch = state.channels.get(zoneChannelId(from));
    if (ch && ch.member_ids.includes(staffId) && !keep(from)) {
      ch.member_ids = ch.member_ids.filter((id) => id !== staffId);
      system(ch.id, `${p.name} a plecat spre ${zoneName(to)}.`);
    }
  }
  if (to && onShift(p)) {
    const ch = state.channels.get(zoneChannelId(to));
    if (ch && !ch.member_ids.includes(staffId)) {
      ch.member_ids.push(staffId);
      system(ch.id, `${p.name} a intrat în zonă (${zoneName(to)}).`);
    }
  }
}

// ---------- incident channels ----------
export function ensureIncidentChannel(task: Task, memberIds: string[]): Channel {
  const id = incidentChannelId(task.id);
  let ch = state.channels.get(id);
  if (!ch) {
    ch = addChannel({
      id, kind: "incident", name: `🚨 ${task.id} · ${task.type} · ${zoneName(task.zone_id)}`,
      zone_id: task.zone_id ?? undefined, task_id: task.id, member_ids: [],
    });
    task.channel_id = id;
    // Backfill what happened before the channel existed (created, queued, conflicts).
    for (const e of task.events) state.messages.push({
      id: `msg-${String(++state.seq.msg).padStart(5, "0")}`, channel_id: id, author_id: SYSTEM, text: e.text, created_at: e.at, kind: "system", read_by: {},
    });
  }
  addMembers(ch, memberIds);
  return ch;
}

export function archiveChannel(id: string) {
  const ch = state.channels.get(id);
  if (!ch || ch.archived) return;
  ch.archived = true;
  ch.archived_at = iso();
}

// ---------- dm ----------
export function getOrCreateDm(a: string, b: string): Channel {
  if (a === b) throw new HttpError(400, "Un DM are nevoie de două persoane diferite.");
  const pa = person(a), pb = person(b);
  if (!pa || !pb) throw new HttpError(404, "persoană inexistentă");
  const [x, y] = [a, b].sort();
  const id = `dm-${x}-${y}`;
  return state.channels.get(id) ?? addChannel({ id, kind: "dm", name: `${pa.name} ↔ ${pb.name}`, member_ids: [x, y] });
}

// ---------- broadcast receipts ----------
export function broadcastReceipts() {
  const at = now();
  const onShiftIds = people().filter((p) => onShift(p, at)).map((p) => p.id);
  return state.messages
    .filter((m) => m.channel_id === BROADCAST_ID && m.kind === "text")
    .map((m) => {
      const read = Object.entries(m.read_by)
        .filter(([id]) => id !== m.author_id)
        .map(([id, readAt]) => ({ staff_id: id, name: displayName(id), at: readAt }));
      const notRead = onShiftIds.filter((id) => id !== m.author_id && !m.read_by[id]).map((id) => ({ staff_id: id, name: displayName(id) }));
      return {
        message_id: m.id, author_id: m.author_id, author: displayName(m.author_id), text: m.text, created_at: m.created_at,
        read_count: read.length, not_read_count: notRead.length, read, not_read: notRead,
      };
    });
}

// ---------- end-of-night report ----------
const secs = (a?: string, b?: string) => (a && b ? Math.round((Date.parse(b) - Date.parse(a)) / 1000) : null);
const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x != null);
  return v.length ? Math.round(v.reduce((s, x) => s + x, 0) / v.length) : null;
};

export function nightReport() {
  const tasks = [...state.tasks.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
  const rows = tasks.map((t) => {
    const ch = t.channel_id ? state.channels.get(t.channel_id) : undefined;
    const timeline = ch
      ? state.messages.filter((m) => m.channel_id === ch.id && m.kind === "system").map((m) => ({ at: m.created_at, text: m.text }))
      : t.events;
    const firstWorker = t.assignees.filter((a) => a.role === "worker").map((a) => a.assigned_at).sort()[0];
    return {
      task_id: t.id,
      incident_id: t.incident_id ?? null,
      type: t.type,
      department: state.rules[t.type]?.department ?? null,
      zone_id: t.zone_id,
      zone: zoneName(t.zone_id),
      priority: t.priority,
      severity: t.severity,
      status: t.status,
      channel_id: t.channel_id ?? null,
      channel_archived: ch?.archived ?? false,
      assignees: t.assignees.map((a) => ({ ...a, name: displayName(a.staff_id) })),
      time_to_assign_s: secs(t.created_at, firstWorker),
      time_to_resolve_s: secs(t.created_at, t.resolved_at),
      concurrency_moves: t.concurrency.moves,
      conflicted: t.concurrency.conflicted,
      escalated: t.escalated,
      from_queue: t.from_queue ?? false,
      timeline,
    };
  });
  const group = (key: (r: (typeof rows)[number]) => string) => {
    const out: Record<string, { total: number; resolved: number; open: number; urgent: number; escalated: number; concurrency_moves: number; avg_time_to_assign_s: number | null; avg_time_to_resolve_s: number | null }> = {};
    const buckets = new Map<string, typeof rows>();
    for (const r of rows) buckets.set(key(r), [...(buckets.get(key(r)) ?? []), r]);
    for (const [k, rs] of buckets) out[k] = {
      total: rs.length,
      resolved: rs.filter((r) => r.status === "rezolvat").length,
      open: rs.filter((r) => r.status !== "rezolvat").length,
      urgent: rs.filter((r) => r.priority === "urgent").length,
      escalated: rs.filter((r) => r.escalated).length,
      concurrency_moves: rs.reduce((s, r) => s + r.concurrency_moves, 0),
      avg_time_to_assign_s: avg(rs.map((r) => r.time_to_assign_s)),
      avg_time_to_resolve_s: avg(rs.map((r) => r.time_to_resolve_s)),
    };
    return out;
  };
  return {
    note: "Raport de final de noapte (date MOCK / simulate).",
    generated_at: iso(),
    totals: {
      tasks: rows.length,
      resolved: rows.filter((r) => r.status === "rezolvat").length,
      unresolved: rows.filter((r) => r.status !== "rezolvat").length,
      escalated: rows.filter((r) => r.escalated).length,
      conflicted: rows.filter((r) => r.conflicted).length,
      concurrency_moves: rows.reduce((s, r) => s + r.concurrency_moves, 0),
      avg_time_to_assign_s: avg(rows.map((r) => r.time_to_assign_s)),
      avg_time_to_resolve_s: avg(rows.map((r) => r.time_to_resolve_s)),
    },
    by_department: group((r) => r.department ?? "necunoscut"),
    by_zone: group((r) => r.zone_id ?? "necunoscut"),
    unresolved: rows.filter((r) => r.status !== "rezolvat").map((r) => ({ task_id: r.task_id, type: r.type, zone: r.zone, priority: r.priority, status: r.status, escalated: r.escalated })),
    tasks: rows,
  };
}
