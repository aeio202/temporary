// Staff chat + task dispatch API (JSON; UI in apps/web/src/components/StaffChat.tsx on /staff). Runtime state is in memory (staff/state.ts).
import { Router, type NextFunction, type Request, type Response } from "express";
import { z, ZodError } from "zod";
import { now } from "../clock.ts";
import {
  BROADCAST_ID, broadcastReceipts, channel, channelsFor, getOrCreateDm, markChannelRead, markRead, messagesOf, nightReport, postMessage,
} from "../staff/channels.ts";
import {
  BATCH_WINDOW_MS, ESCALATE_MIN, QUEUE_MAX_M, SCORE, initStaff, resetStaff, resolveTask, setStatus, sortedQueue, submitBatch, submitTask, taskView,
  withDispatchLock,
} from "../staff/dispatch.ts";
import { available, onShift, people, person, state, zoneName } from "../staff/state.ts";
import { HttpError, STAFF_STATUSES, TASK_TYPES, type StaffProfile } from "../staff/types.ts";
import { resetAssistant, runAssistant } from "../staff/assistant.ts";
import { adjacencyMap, assignZone, neighbourZones, resolveZone, updateGps } from "../staff/zones.ts";

export const staffChatRouter = Router();
staffChatRouter.use("/staff", (_req, _res, next) => { initStaff(); next(); });

const personView = (p: StaffProfile) => {
  const { version: _v, last_task_id: _l, ...rest } = p;
  return { ...rest, zone_name: zoneName(p.zone_assignment.current_zone_id), on_shift: onShift(p), available: available(p) };
};
const mustPerson = (id: string) => {
  const p = person(id);
  if (!p) throw new HttpError(404, `persoană inexistentă: ${id}`);
  return p;
};
const id = (req: Request) => String(req.params.id);
const qs = (v: unknown) => (typeof v === "string" && v ? v : undefined);

// ---------- people ----------
staffChatRouter.get("/staff/people", (req, res) => {
  const department = qs(req.query.department);
  const zone = qs(req.query.zone);
  const status = qs(req.query.status);
  const onShiftQ = qs(req.query.on_shift);
  const zoneIds = zone ? new Set([zone, ...resolveZone(zone)]) : null;
  const at = now();
  const list = people().filter((p) =>
    (!department || p.department === department) &&
    (!zoneIds || zoneIds.has(p.zone_assignment.current_zone_id ?? "")) &&
    (!status || p.status === status) &&
    (onShiftQ === undefined || String(onShift(p, at)) === onShiftQ));
  res.json({ count: list.length, people: list.map(personView) });
});

staffChatRouter.get("/staff/people/:id", (req, res) => {
  const p = mustPerson(id(req));
  res.json({ ...personView(p), active_tasks: p.active_task_ids.map((t) => state.tasks.get(t)).filter((t) => !!t).map(taskView) });
});

staffChatRouter.patch("/staff/people/:id/status", async (req, res) => {
  const { status } = z.object({ status: z.enum(STAFF_STATUSES) }).parse(req.body);
  const r = await setStatus(id(req), status);
  res.json({ person: personView(r.person), taken_from_queue: r.taken_from_queue });
});

staffChatRouter.post("/staff/people/:id/gps", async (req, res) => {
  const { x, y } = z.object({ x: z.number().min(0).max(3840), y: z.number().min(0).max(2016) }).parse(req.body);
  const r = await withDispatchLock(() => updateGps(id(req), x, y));
  res.json({ person: personView(r.person), zone_changed: r.zone_changed });
});

staffChatRouter.post("/staff/people/:id/zone", async (req, res) => {
  const body = z.object({ zone_id: z.string().min(1).nullable(), by: z.string().min(1).nullable().default(null) }).parse(req.body);
  // Accept team names too ("Main Stage", "Arena") when they map to exactly one zone.
  let zoneId = body.zone_id;
  if (zoneId && !state.zones.some((zn) => zn.id === zoneId)) {
    const ids = resolveZone(zoneId);
    if (ids.length !== 1) throw new HttpError(400, `zonă necunoscută sau ambiguă: ${zoneId}`);
    zoneId = ids[0];
  }
  const r = await withDispatchLock(() => assignZone(id(req), zoneId, body.by));
  res.json({ person: personView(r.person), zone_changed: r.zone_changed });
});

staffChatRouter.get("/staff/departments", (_req, res) => {
  const at = now();
  res.json(state.departments.map((d) => {
    const members = people().filter((p) => p.department === d.id);
    return { ...d, total: members.length, on_shift: members.filter((p) => onShift(p, at)).length, available: members.filter((p) => available(p, at)).length };
  }));
});

staffChatRouter.get("/staff/zones", (_req, res) => {
  res.json({
    zones: state.zones.map((zn) => ({ id: zn.id, name: zn.name, neighbours: neighbourZones(zn.id) })),
    aliases: state.aliases,
    adjacency: adjacencyMap(),
  });
});

// ---------- channels + messages ----------
staffChatRouter.get("/staff/channels", (req, res) => {
  const staffId = qs(req.query.staff_id);
  if (staffId) return void res.json(channelsFor(staffId));
  res.json([...state.channels.values()]);
});

staffChatRouter.get("/staff/channels/:id/messages", (req, res) => {
  const limit = z.coerce.number().int().min(1).max(1000).default(200).parse(req.query.limit ?? undefined);
  res.json({ channel: channel(id(req)), messages: messagesOf(id(req), limit) });
});

staffChatRouter.post("/staff/channels/:id/messages", (req, res) => {
  const { author_id, text } = z.object({ author_id: z.string().min(1), text: z.string().trim().min(1).max(2000) }).parse(req.body);
  res.status(201).json(postMessage(id(req), author_id, text));
});

staffChatRouter.post("/staff/channels/:id/read", (req, res) => {
  const { staff_id } = z.object({ staff_id: z.string().min(1) }).parse(req.body);
  channel(id(req));
  res.json({ marked: markChannelRead(id(req), staff_id) });
});

staffChatRouter.post("/staff/messages/:id/read", (req, res) => {
  const { staff_id } = z.object({ staff_id: z.string().min(1) }).parse(req.body);
  res.json(markRead(id(req), staff_id));
});

staffChatRouter.get("/staff/broadcast/receipts", (_req, res) => {
  res.json({ channel_id: BROADCAST_ID, messages: broadcastReceipts() });
});

staffChatRouter.post("/staff/dm", (req, res) => {
  const { a, b } = z.object({ a: z.string().min(1), b: z.string().min(1) }).parse(req.body);
  res.json(getOrCreateDm(a, b));
});

// ---------- tasks ----------
const TaskBody = z.object({
  type: z.enum(TASK_TYPES),
  description: z.string().trim().min(1).max(1000),
  x: z.number().min(0).max(3840).nullable().optional(),
  y: z.number().min(0).max(2016).nullable().optional(),
  zone_id: z.string().min(1).nullable().optional(),
  severity: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
  source: z.enum(["fan_report", "staff", "ai_alert"]).default("staff"),
  reporter_id: z.string().min(1).optional(),
  simulated: z.boolean().optional(),
});

staffChatRouter.get("/staff/tasks", (req, res) => {
  const status = qs(req.query.status);
  const list = [...state.tasks.values()].filter((t) => !status || t.status === status).reverse();
  res.json(list.map(taskView));
});

staffChatRouter.get("/staff/tasks/:id", (req, res) => {
  const t = state.tasks.get(id(req));
  if (!t) throw new HttpError(404, `sarcină inexistentă: ${id(req)}`);
  res.json(taskView(t));
});

staffChatRouter.post("/staff/tasks", async (req, res) => {
  res.status(201).json(taskView(await submitTask(TaskBody.parse(req.body))));
});

staffChatRouter.post("/staff/tasks/batch", async (req, res) => {
  const body = z.object({ tasks: z.array(TaskBody).min(1).max(50) }).or(z.array(TaskBody).min(1).max(50)).parse(req.body);
  const tasks = await submitBatch(Array.isArray(body) ? body : body.tasks);
  res.status(201).json(tasks.map(taskView));
});

staffChatRouter.patch("/staff/tasks/:id", async (req, res) => {
  const { by } = z.object({ status: z.literal("rezolvat"), by: z.string().min(1).nullable().default(null) }).parse(req.body);
  res.json(taskView(await resolveTask(id(req), by)));
});

staffChatRouter.get("/staff/queue", (_req, res) => {
  res.json({ max_distance_m: QUEUE_MAX_M, tasks: sortedQueue().map((t, i) => ({ position: i + 1, ...taskView(t) })) });
});

staffChatRouter.get("/staff/report/night", (_req, res) => void res.json(nightReport()));

// Snapshot for the /staff UI (/api/staff/state stays the dashboard's incidents/alerts endpoint).
staffChatRouter.get("/staff/ops", (_req, res) => {
  res.json({
    now: now().toISOString(),
    note: "Personal și sarcini MOCK (simulated: true).",
    config: { score: SCORE, batch_window_ms: BATCH_WINDOW_MS, escalate_min: ESCALATE_MIN, queue_max_m: QUEUE_MAX_M },
    departments: state.departments,
    zones: state.zones.map((zn) => ({ id: zn.id, name: zn.name, neighbours: neighbourZones(zn.id) })),
    people: people().map(personView),
    tasks: [...state.tasks.values()].reverse().map(taskView),
    queue: sortedQueue().map((t) => t.id),
    channels: [...state.channels.values()].map((c) => ({ ...c, message_count: state.messages.filter((m) => m.channel_id === c.id).length })),
  });
});

// ---------- staff chatbot (AI) ----------
staffChatRouter.post("/staff/assistant", async (req, res) => {
  const body = z.object({
    staff_id: z.string().min(1),
    session_id: z.string().min(4).max(100),
    message: z.string().trim().min(1).max(2000),
  }).parse(req.body);
  const abort = new AbortController();
  res.on("close", () => { if (!res.writableEnded) abort.abort(); });
  res.json(await runAssistant({ staffId: body.staff_id, sessionId: body.session_id, text: body.message, signal: abort.signal }));
});

staffChatRouter.post("/staff/assistant/reset", (req, res) => {
  const { staff_id, session_id } = z.object({ staff_id: z.string(), session_id: z.string() }).parse(req.body);
  resetAssistant(`${staff_id}:${session_id}`);
  res.json({ ok: true });
});

staffChatRouter.post("/staff/reset", async (_req, res) => {
  await resetStaff();
  res.json({ ok: true, people: state.people.size, channels: state.channels.size });
});

// HttpError -> its status; zod -> 400 (also handled globally, kept here so the router works standalone).
staffChatRouter.use((err: Error, _req: Request, res: Response, next: NextFunction) => {
  if (err instanceof HttpError) return void res.status(err.status).json({ error: err.message });
  if (err instanceof ZodError) return void res.status(400).json({ error: "invalid input", issues: err.issues });
  next(err);
});
