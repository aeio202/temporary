// Staff chatbot ("Asistent staff"): claude-sonnet-5-5 with tool use over the staff dispatch + chat backend.
// It acts as the staff member picked in the /staff UI ("Scrii ca"): reads tasks, creates and resolves them,
// finds free colleagues, reads and sends channel messages. Every write goes through the same functions as the
// JSON API (dispatch lock, membership and broadcast rules). Manual tool loop, like the visitor chat (agent/chat.ts).
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { centroid, distancePx } from "../../../../packages/shared/geo.ts";
import { CHAT_MODEL } from "../agent/chat.ts";
import { rankPois, runTool, type ToolContext } from "../agent/tools.ts";
import { fuzzyScore } from "../agent/fuzzy.ts";
import { fmtLocal, now } from "../clock.ts";
import { cache } from "../data.ts";
import { hasAnthropic } from "../env.ts";
import { walkingMeters } from "../route.ts";
import { BROADCAST_ID, channelsFor, getOrCreateDm, messagesOf, nightReport, postMessage } from "./channels.ts";
import { resolveTask, setStatus, sortedQueue, submitTask, taskView } from "./dispatch.ts";
import { available, displayName, onShift, people, person, state, zoneName } from "./state.ts";
import { HttpError, STAFF_STATUSES, TASK_TYPES, type Channel, type StaffProfile, type Task } from "./types.ts";
import { resolveZone } from "./zones.ts";

const MAX_TOOL_ROUNDS = 8;
const MAX_HISTORY = 40;
const client = hasAnthropic ? new Anthropic() : null;

type Msg = Anthropic.Beta.BetaMessageParam;
const sessions = new Map<string, { messages: Msg[]; touched: number }>();
setInterval(() => {
  const cutoff = Date.now() - 4 * 3600_000;
  for (const [id, s] of sessions) if (s.touched < cutoff) sessions.delete(id);
}, 600_000).unref();

export const resetAssistant = (sessionId: string) => void sessions.delete(sessionId);

export interface AssistantAction { tool: string; ok: boolean; summary: string; task_id?: string; channel_id?: string }

// ---------------------------------------------------------------- helpers
const isCoord = (p: StaffProfile) => p.role === "coordinator";

function short(t: Task) {
  const v = taskView(t);
  return {
    id: v.id, type: v.type, priority: v.priority, severity: v.severity, status: v.status, zone: v.zone_name,
    description: v.description, created: fmtLocal(new Date(v.created_at), false),
    assignees: v.assignees.map((a) => `${a.name} · ${a.department ?? "?"}${a.role === "coordinator" ? " (coordonator)" : a.distance_m != null ? ` · ${Math.round(a.distance_m)} m pe jos` : ""}`),
    escalated: v.escalated || undefined, concurrency_moves: v.concurrency.moves || undefined, from_queue: v.from_queue || undefined,
    channel_id: v.channel_id,
    already_notified_channels: t.notified_channel_ids?.map((id) => state.channels.get(id)?.name ?? id),
  };
}

function findPerson(name: string): StaffProfile | null {
  const byId = person(name);
  if (byId) return byId;
  const ranked = people().map((p) => ({ p, s: fuzzyScore(name, p.name) })).filter((r) => r.s >= 0.45).sort((a, b) => b.s - a.s);
  return ranked[0]?.p ?? null;
}

function findChannel(me: StaffProfile, q: string): Channel | null {
  if (state.channels.has(q)) return state.channels.get(q)!;
  const n = q.toLowerCase();
  if (/(anun|broadcast|general)/.test(n)) return state.channels.get(BROADCAST_ID) ?? null;
  const zoneIds = resolveZone(q);
  if (zoneIds.length === 1) return state.channels.get(`ch-zone-${zoneIds[0]}`) ?? null;
  const taskId = q.match(/tsk-\d+/i)?.[0]?.toLowerCase();
  if (taskId) return [...state.channels.values()].find((c) => c.task_id === taskId) ?? null;
  const pool = [...state.channels.values()].filter((c) => !c.archived || c.member_ids.includes(me.id));
  const ranked = pool.map((c) => ({ c, s: fuzzyScore(q, c.name.replace(/^\W+/u, "")) })).filter((r) => r.s >= 0.45).sort((a, b) => b.s - a.s);
  return ranked[0]?.c ?? null;
}

/** Place name ("Arena", "toaleta de la Food Corner") or zone name -> position + zone. */
function locate(place: string): { x: number | null; y: number | null; zone_id: string | null; label: string } | null {
  const poi = rankPois(place, cache.pois.filter((p) => p.x != null && p.y != null))[0]?.p;
  const zoneIds = resolveZone(place);
  if (zoneIds.length === 1 && (!poi || fuzzyScore(place, poi.name) < 0.8)) {
    const z = state.zones.find((x) => x.id === zoneIds[0])!;
    const c = centroid(z.polygon);
    return { x: Math.round(c.x), y: Math.round(c.y), zone_id: z.id, label: z.name };
  }
  if (poi) return { x: poi.x!, y: poi.y!, zone_id: poi.zone_id ?? null, label: poi.name };
  return null;
}

const authorName = (id: string) => (id === "system" ? "Sistem" : displayName(id));

// ---------------------------------------------------------------- tools
const defs = {
  my_status: {
    description: "The logged-in staff member's profile: role, department, status, zone, shift, active tasks, and channels with unread messages. Call it first when the question is about 'me' (my tasks, my messages, my zone).",
    schema: z.object({}),
  },
  list_tasks: {
    description: "List staff tasks (every incident/report becomes an auto-assigned task). Filters are optional. status: active = queued + assigned (default).",
    schema: z.object({
      status: z.enum(["active", "in_coada", "asignat", "rezolvat", "all"]).optional(),
      mine: z.boolean().optional().describe("only tasks where I am an assignee"),
      zone: z.string().optional().describe("zone or area name, e.g. 'Arena', 'Food Corner'"),
      type: z.enum(TASK_TYPES).optional(),
    }),
  },
  get_task: {
    description: "One task in detail, with its full event timeline (creation, assignments, concurrency moves, queue, escalation, resolution).",
    schema: z.object({ task_id: z.string().describe("e.g. tsk-003") }),
  },
  create_task: {
    description: "Report a problem as a new task. It is auto-assigned at once by the dispatcher (nearest free person of the right department; urgent = top 3 + zone coordinator; nobody free = queue). Give a place (stage, bar, toilet, zone name) or at_my_location.",
    schema: z.object({
      type: z.enum(TASK_TYPES).describe("medical, securitate, copil_pierdut, toaleta, curatenie, tehnic, bar_logistica, aglomeratie, altele"),
      description: z.string().min(3).max(1000).describe("What happened, in Romanian, including where"),
      place: z.string().optional().describe("Place or zone name where it is"),
      at_my_location: z.boolean().optional().describe("Use the reporter's own last GPS position"),
      severity: z.number().int().min(1).max(3).optional().describe("3 = life/safety risk, 2 = soon, 1 = minor"),
    }),
  },
  resolve_task: {
    description: "Mark a task as resolved (rezolvat). Allowed for its assignees and for coordinators. Frees the workers and archives the incident channel.",
    schema: z.object({ task_id: z.string() }),
  },
  set_my_status: {
    description: "Change the logged-in staff member's status: liber (free), ocupat (busy), pauza (break), offline.",
    schema: z.object({ status: z.enum(STAFF_STATUSES) }),
  },
  find_staff: {
    description: "Find staff members, e.g. who is free in Medical near the Arena. Sorted by distance when near is given.",
    schema: z.object({
      department: z.enum(["securitate", "medical", "curatenie", "bar_logistica", "tehnic", "coordonare"]).optional(),
      zone: z.string().optional().describe("zone/area name"),
      skill: z.string().optional().describe("e.g. prim_ajutor, electrician, defibrilator"),
      only_available: z.boolean().optional().describe("on shift, status liber, below capacity"),
      near: z.string().optional().describe("place name to measure distance from"),
      name: z.string().optional().describe("look up one person by name"),
    }),
  },
  read_messages: {
    description: "Read staff chat. Without channel: my channels with unread counts and last message. With channel (name, zone, department, 'anunturi', task id, or a person's name for a DM): its recent messages.",
    schema: z.object({
      channel: z.string().optional(),
      limit: z.number().int().min(1).max(50).optional(),
    }),
  },
  send_message: {
    description: "Send a chat message as the logged-in staff member. channel = channel/zone/department name or 'anunturi' (broadcast, coordinators only); or to_person for a 1:1 DM. Only send when the user asked to send/announce/tell someone.",
    schema: z.object({
      text: z.string().min(1).max(2000),
      channel: z.string().optional(),
      to_person: z.string().optional(),
    }),
  },
  queue_and_report: {
    description: "kind=queue: tasks waiting for a free person. kind=night_report: end-of-night report (totals, per department/zone, unresolved, escalations).",
    schema: z.object({ kind: z.enum(["queue", "night_report"]) }),
  },
  search_procedures: {
    description: "Search the festival knowledge base (rules, access, medical points, lost & found, transport, accessibility). Romanian keywords.",
    schema: z.object({ query: z.string() }),
  },
} as const;

type Name = keyof typeof defs;
const toolDefinitions: Anthropic.Beta.BetaTool[] = Object.entries(defs).map(([name, d]) => {
  const { $schema: _drop, ...schema } = z.toJSONSchema(d.schema) as Record<string, unknown>;
  return { name, description: d.description, input_schema: schema as Anthropic.Beta.BetaTool.InputSchema, eager_input_streaming: true };
});

type Ctx = { me: StaffProfile; actions: AssistantAction[] };
type Out = Record<string, unknown>;

const impl: { [K in Name]: (input: z.infer<(typeof defs)[K]["schema"]>, ctx: Ctx) => Promise<Out> | Out } = {
  my_status(_i, { me }) {
    const chans = channelsFor(me.id);
    return {
      id: me.id, name: me.name, role: me.role, coordinator_level: me.coordinator_level, department: me.department,
      skills: me.skills, languages: me.languages, status: me.status, on_shift: onShift(me),
      shift: `${fmtLocal(new Date(me.shift.start), false)}–${fmtLocal(new Date(me.shift.end), false)}`,
      zone: zoneName(me.zone_assignment.current_zone_id), zone_mode: me.zone_assignment.mode,
      coordinator_zones: me.coordinator_zone_ids?.map(zoneName),
      active_tasks: me.active_task_ids.map((id) => state.tasks.get(id)).filter((t): t is Task => !!t).map(short),
      unread: chans.filter((c) => c.unread && !c.archived).map((c) => ({ channel: c.name, channel_id: c.id, unread: c.unread })),
    };
  },

  list_tasks(i, { me }) {
    const zoneIds = i.zone ? new Set(resolveZone(i.zone)) : null;
    const st = i.status ?? "active";
    const list = [...state.tasks.values()].reverse().filter((t) =>
      (st === "all" || (st === "active" ? t.status !== "rezolvat" : t.status === st)) &&
      (!i.mine || t.assignees.some((a) => a.staff_id === me.id)) &&
      (!zoneIds || (t.zone_id != null && zoneIds.has(t.zone_id))) &&
      (!i.type || t.type === i.type));
    return { count: list.length, tasks: list.slice(0, 20).map(short), queue_length: state.queue.length };
  },

  get_task(i) {
    const t = state.tasks.get(i.task_id.toLowerCase());
    if (!t) return { error: `Nu există sarcina ${i.task_id}.` };
    return { ...short(t), timeline: t.events.map((e) => `${fmtLocal(new Date(e.at), false)} ${e.text}`), resolved_by: t.resolved_by ? displayName(t.resolved_by) : undefined };
  },

  async create_task(i, { me, actions }) {
    let where: { x: number | null; y: number | null; zone_id: string | null; label: string } | null = null;
    if (i.place) where = locate(i.place);
    if (!where && (i.at_my_location || !i.place)) {
      where = { x: me.last_gps.x, y: me.last_gps.y, zone_id: me.zone_assignment.current_zone_id, label: `poziția lui ${me.name}` };
    }
    if (!where) return { error: `Nu găsesc locul „${i.place}”. Cere un nume de scenă, bar, zonă sau folosește at_my_location.` };
    const t = await submitTask({
      type: i.type, description: i.description, severity: i.severity as 1 | 2 | 3 | undefined,
      x: where.x, y: where.y, zone_id: where.zone_id, source: "staff", reporter_id: me.id, simulated: true,
    });
    const s = short(t);
    actions.push({
      tool: "create_task", ok: true, task_id: t.id, channel_id: t.channel_id,
      summary: `Sarcină ${t.id} (${t.type}${t.priority === "urgent" ? ", URGENT" : ""}) · ${t.status === "in_coada" ? "în coadă" : `→ ${s.assignees.join(", ")}`}`,
    });
    return { created: s, located_at: where.label };
  },

  async resolve_task(i, { me, actions }) {
    const t = state.tasks.get(i.task_id.toLowerCase());
    if (!t) return { error: `Nu există sarcina ${i.task_id}.` };
    if (!isCoord(me) && !t.assignees.some((a) => a.staff_id === me.id))
      return { error: "Doar persoanele asignate pe sarcină sau un coordonator o pot marca rezolvată." };
    if (t.status === "rezolvat") return { note: "Sarcina era deja rezolvată.", task: short(t) };
    await resolveTask(t.id, me.id);
    actions.push({ tool: "resolve_task", ok: true, task_id: t.id, summary: `${t.id} marcată rezolvată` });
    return { resolved: short(t), my_status_now: me.status, my_active_tasks_now: me.active_task_ids };
  },

  async set_my_status(i, { me, actions }) {
    const r = await setStatus(me.id, i.status);
    actions.push({ tool: "set_my_status", ok: true, summary: `Status: ${r.person.status}${r.taken_from_queue.length ? ` · ai preluat din coadă ${r.taken_from_queue.join(", ")}` : ""}` });
    return { status: r.person.status, taken_from_queue: r.taken_from_queue };
  },

  find_staff(i) {
    if (i.name) {
      const p = findPerson(i.name);
      if (!p) return { error: `Nu găsesc pe nimeni cu numele „${i.name}”.` };
      return { person: { id: p.id, name: p.name, role: p.role, department: p.department, skills: p.skills, languages: p.languages, status: p.status, on_shift: onShift(p), zone: zoneName(p.zone_assignment.current_zone_id), active_tasks: p.active_task_ids } };
    }
    const zoneIds = i.zone ? new Set(resolveZone(i.zone)) : null;
    const origin = i.near ? locate(i.near) : null;
    const list = people().filter((p) =>
      (!i.department || p.department === i.department) &&
      (!zoneIds || zoneIds.has(p.zone_assignment.current_zone_id ?? "")) &&
      (!i.skill || p.skills.some((s) => s.includes(i.skill!.toLowerCase().replace(/\s+/g, "_")))) &&
      (!i.only_available || available(p)));
    // Same measure as the dispatcher: shortlist by straight line, then real walking distance along the alleys.
    const o = origin?.x != null && origin.y != null ? { x: origin.x, y: origin.y } : null;
    const ordered = o ? [...list].sort((a, b) => distancePx(a.last_gps, o) - distancePx(b.last_gps, o)).slice(0, 12) : list.slice(0, 12);
    const rows = ordered.map((p) => ({
      name: p.name, department: p.department, role: p.role, status: p.status, on_shift: onShift(p),
      zone: zoneName(p.zone_assignment.current_zone_id), skills: p.skills, active_tasks: p.active_task_ids.length,
      walking_m: o ? Math.round(walkingMeters(p.last_gps, o)) : undefined,
    }));
    if (o) rows.sort((a, b) => (a.walking_m ?? 0) - (b.walking_m ?? 0));
    return { count: list.length, near: origin?.label, people: rows };
  },

  read_messages(i, { me }) {
    if (!i.channel) {
      return {
        channels: channelsFor(me.id).filter((c) => !c.archived).slice(0, 15).map((c) => ({
          channel: c.name, channel_id: c.id, unread: c.unread,
          last: c.last_message ? `${fmtLocal(new Date(c.last_message.created_at), false)} ${authorName(c.last_message.author_id)}: ${c.last_message.text}` : null,
        })),
      };
    }
    let ch = findChannel(me, i.channel);
    if (!ch) {
      const other = findPerson(i.channel);
      if (other && other.id !== me.id) ch = state.channels.get(`dm-${[me.id, other.id].sort().join("-")}`) ?? null;
    }
    if (!ch) return { error: `Nu găsesc canalul „${i.channel}”.` };
    if (!ch.member_ids.includes(me.id) && !isCoord(me)) return { error: "Nu ești membru al acestui canal." };
    return {
      channel: ch.name, channel_id: ch.id, archived: ch.archived || undefined,
      messages: messagesOf(ch.id, i.limit ?? 15).map((m) => `${fmtLocal(new Date(m.created_at), false)} ${authorName(m.author_id)}: ${m.text}`),
    };
  },

  send_message(i, { me, actions }) {
    let ch: Channel | null = null;
    if (i.to_person) {
      const other = findPerson(i.to_person);
      if (!other) return { error: `Nu găsesc pe nimeni cu numele „${i.to_person}”.` };
      ch = getOrCreateDm(me.id, other.id);
    } else if (i.channel) {
      ch = findChannel(me, i.channel);
    }
    if (!ch) return { error: "Spune-mi canalul (zonă, departament, anunțuri, sarcină) sau persoana." };
    const m = postMessage(ch.id, me.id, i.text); // enforces membership, broadcast = coordinators only, archived
    actions.push({ tool: "send_message", ok: true, channel_id: ch.id, summary: `Mesaj trimis în ${ch.name}` });
    return { sent: true, channel: ch.name, message_id: m.id };
  },

  queue_and_report(i) {
    if (i.kind === "queue") return { queue: sortedQueue().map(short) };
    const r = nightReport();
    return { totals: r.totals, by_department: r.by_department, unresolved: r.unresolved, note: r.note };
  },

  async search_procedures(i) {
    const ctx: ToolContext = { sessionId: "staff-assistant", user: null, emitMap: () => {}, emitIncident: () => {} };
    const r = await runTool("search_kb", { query: i.query }, ctx);
    return JSON.parse(r.content) as Out;
  },
};

async function runStaffTool(name: string, input: unknown, ctx: Ctx): Promise<{ content: string; isError: boolean }> {
  const def = defs[name as Name];
  if (!def) return { content: JSON.stringify({ error: `unknown tool ${name}` }), isError: true };
  const parsed = def.schema.safeParse(input);
  if (!parsed.success) return { content: JSON.stringify({ error: "invalid input", issues: parsed.error.issues }), isError: true };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = await (impl[name as Name] as (i: any, c: Ctx) => Promise<Out> | Out)(parsed.data, ctx);
    return { content: JSON.stringify(out), isError: "error" in out };
  } catch (err) {
    const msg = err instanceof HttpError ? err.message : (err as Error).message;
    ctx.actions.push({ tool: name, ok: false, summary: msg });
    return { content: JSON.stringify({ error: msg }), isError: true };
  }
}

// ---------------------------------------------------------------- prompt + loop
const SYSTEM_PROMPT = `Ești „Asistentul staff” NIBIRU: copilotul echipei de la festivalul NIBIRU (Costinești). Vorbești cu un om din staff (securitate, medical, curățenie, bar/logistică, tehnic sau coordonator) în dashboard-ul de operațiuni. Blocul <context> din fiecare mesaj spune cine e și ce oră e acum la festival.

Ce faci
- Răspunzi la întrebări despre sarcini, colegi, zone, canale și proceduri, folosind DOAR instrumentele. Nu inventa nume, distanțe, ore sau sarcini.
- Execuți acțiuni când omul le cere clar: raportează o problemă (create_task), marchează rezolvat (resolve_task), schimbă-ți statusul (set_my_status), trimite un mesaj (send_message). Nu trimite mesaje și nu crea sarcini din proprie inițiativă.
- Cum funcționează dispecerizarea: nu există pas de acceptare. Fiecare raport devine o sarcină asignată automat celui mai apropiat om liber din departamentul potrivit (distanța pe jos contează cel mai mult, apoi câte sarcini are; bonus pentru aceeași zonă și competența cerută). Urgențele merg simultan la primii 3 + coordonatorul zonei. Dacă cineva e luat de altă sarcină în același timp, sarcina trece la următorul (concurență, numărată). Dacă nu e nimeni liber, intră în coadă și o ia primul care se eliberează. Nerezolvată în timp → escaladare la coordonator, apoi la coordonatorul șef.
- Rutare: toaletă/curățenie → Curățenie; medical → Medical (+ cel mai apropiat om de la Securitate); copil pierdut → Securitate, anunț în zonă, zonele vecine și canalul Securitate; tehnic → Tehnic; bar → Bar/Logistică; aglomerație/securitate → Securitate.
- La un caz medical grav, violență, incendiu sau copil pierdut: creează imediat sarcina urgentă (severity 3) și amintește de 112 dacă e pericol de viață.

Stil
- Română implicit; dacă omul scrie în engleză, răspunde în engleză. Scurt și practic, ca pe stație: 1-4 rânduri sau o listă scurtă. Fără tabele, fără titluri.
- Când trimiți un mesaj sau un anunț, folosește textul omului cuvânt cu cuvânt (corectezi doar greșeli evidente de scriere); nu-l reformula.
- După o acțiune, confirmă ce s-a întâmplat (ex: „Gata: tsk-004 → Andrei Voicu, 124 m”).
- Nu afișa id-uri de canal sau coordonate. Id-urile de sarcină (tsk-…) sunt OK.
- Datele despre personal și sarcini sunt MOCK (demo); nu e nevoie să o spui decât dacă te întreabă.`;

function contextBlock(me: StaffProfile) {
  return `<context>
acum: ${fmtLocal(now(), true)}
eu: ${me.name} (${me.id}) · ${me.role === "coordinator" ? `coordonator ${me.coordinator_level === "head" ? "șef" : "de zonă"}` : "angajat"} · departament ${me.department} · status ${me.status} · zona ${zoneName(me.zone_assignment.current_zone_id)} · ${onShift(me) ? "în tură" : "în afara turei"} · sarcini active: ${me.active_task_ids.join(", ") || "niciuna"}
</context>`;
}

export async function runAssistant(opts: { sessionId: string; staffId: string; text: string; signal?: AbortSignal }): Promise<{ reply: string; actions: AssistantAction[] }> {
  const me = person(opts.staffId);
  if (!me) throw new HttpError(404, `persoană inexistentă: ${opts.staffId}`);
  if (!client) return { reply: "Asistentul AI nu e disponibil (lipsește ANTHROPIC_API_KEY pe server).", actions: [] };

  const key = `${opts.staffId}:${opts.sessionId}`;
  let s = sessions.get(key);
  if (!s) sessions.set(key, (s = { messages: [], touched: Date.now() }));
  s.touched = Date.now();
  if (s.messages.length > MAX_HISTORY) {
    const idx = s.messages.findIndex((m, i) => i >= s!.messages.length - MAX_HISTORY && m.role === "user" && typeof m.content === "string");
    if (idx > 0) s.messages = s.messages.slice(idx);
  }
  const messages = s.messages;
  const turnStart = messages.length;
  messages.push({ role: "user", content: `${contextBlock(me)}\n\n${opts.text}` });

  const ctx: Ctx = { me, actions: [] };
  let reply = "";
  try {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const message = await client.beta.messages
        .stream(
          {
            model: CHAT_MODEL,
            max_tokens: 8000,
            system: SYSTEM_PROMPT,
            tools: toolDefinitions,
            messages,
            output_config: { effort: "low" },
            cache_control: { type: "ephemeral" },
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { signal: opts.signal },
        )
        .finalMessage();

      if (message.stop_reason === "refusal") {
        reply = "Nu te pot ajuta cu asta.";
        messages.push({ role: "assistant", content: reply });
        break;
      }
      messages.push({ role: "assistant", content: message.content });
      const text = message.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("");
      if (text.trim()) reply = text;
      const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      if (toolUses.length === 0 || message.stop_reason === "end_turn") break;
      if (message.stop_reason === "max_tokens") throw new Error("tool input truncated (max_tokens)");

      const results = await Promise.all(
        toolUses.map(async (t) => {
          const r = await runStaffTool(t.name, t.input, ctx);
          return { type: "tool_result" as const, tool_use_id: t.id, content: r.content, is_error: r.isError || undefined };
        }),
      );
      messages.push({ role: "user", content: results });
    }
    if (!reply.trim()) reply = ctx.actions.length ? "Gata." : "Nu am un răspuns. Reformulează, te rog.";
    return { reply, actions: ctx.actions };
  } catch (err) {
    messages.splice(turnStart); // never leave the history mid tool-call
    if (opts.signal?.aborted) throw err;
    console.error("[staff-assistant]", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
    return { reply: "Ceva n-a mers la asistent. Încearcă din nou.", actions: ctx.actions };
  }
}
