// Signal engine: fan messages are sensors.
// Every SIGNAL_INTERVAL_SEC we aggregate fan_messages + fan-reported incidents per zone over a sliding window,
// apply deterministic, explainable rules, and raise at most one open alert per (zone, kind).
// Haiku only writes the human copy (Romanian message + suggested action); templates are the fallback.
import { randomUUID } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import type { Alert, AlertEvidence, FanMessage, Incident, Zone } from "../../../../packages/shared/types.ts";
import { zonePressure } from "../../../../packages/shared/pressure.ts";
import { cache } from "../data.ts";
import { db } from "../db.ts";
import { env, hasAnthropic } from "../env.ts";
import { memory } from "../store.ts";
import { CLASSIFIER_MODEL } from "../classify.ts";

/** Alerts when Supabase isn't configured. */
export const alertsMemory: Alert[] = [];

/** Thresholds per window (default 5 min). Tuned for the demo; documented in docs/ARCHITECTURE.md. */
export const RULES = {
  water: { intents: ["water"], min: 6, label: "întrebări despre apă / căldură" },
  toilet: { intents: ["toilet"], min: 6, label: "întrebări despre toalete" },
  queue: { intents: ["queue"], min: 5, label: "plângeri despre cozi" },
  crowd: { intents: ["crowd"], min: 4, label: "mesaje despre aglomerație" },
  safety: { intents: ["safety"], min: 3, label: "mesaje despre siguranță" },
  medical: { intents: ["medical"], min: 2, label: "mesaje despre probleme medicale" },
} as const;
const TRANSPORT_SURGE_MIN = 10; // resort-wide transport questions -> crowding predicted at the bus stop
const BUS_ZONE = "parcare-autobuz";
const SPIKE = { min: 15, factor: 3 };
const FAN_REPORTS_MIN = 2;
const BASELINE_MIN = 30;

type Kind = keyof typeof RULES | "transport_surge" | "spike" | "fan_reports";
interface Trigger { zone: Zone; kind: Kind; count: number; evidence: AlertEvidence; simulated: boolean }

const client = hasAnthropic ? new Anthropic() : null;
let running = false;
let lastRun: { at: string; triggers: number; created: number } | null = null;
export const engineStatus = () => ({ lastRun, intervalSec: env.signalIntervalSec, windowMin: env.signalWindowMin });

async function loadInputs(windowMin: number) {
  const since = new Date(Date.now() - (windowMin + BASELINE_MIN) * 60_000).toISOString();
  if (db) {
    const [m, i, a] = await Promise.all([
      db.from("fan_messages").select("id,intent,urgency,zone_id,created_at,simulated,text").gte("created_at", since).limit(5000),
      db.from("incidents").select("*").neq("status", "resolved"),
      db.from("alerts").select("*").neq("status", "resolved"),
    ]);
    const err = m.error || i.error || a.error;
    if (err) throw err;
    return { messages: m.data as (FanMessage & { simulated: boolean })[], incidents: i.data as (Incident & { simulated?: boolean })[], openAlerts: a.data as Alert[] };
  }
  const cutoff = Date.parse(since);
  return {
    messages: memory.fan_messages.filter((x) => Date.parse(x.created_at) >= cutoff) as (FanMessage & { simulated: boolean })[],
    incidents: memory.incidents.filter((x) => x.status !== "resolved"),
    openAlerts: alertsMemory.filter((x) => x.status !== "resolved"),
  };
}

function evaluate(zones: Zone[], messages: (FanMessage & { simulated: boolean })[], incidents: Incident[], windowMin: number): Trigger[] {
  const now = Date.now();
  const winStart = now - windowMin * 60_000;
  const inWin = messages.filter((m) => Date.parse(m.created_at) >= winStart);
  const before = messages.filter((m) => Date.parse(m.created_at) < winStart);
  const triggers: Trigger[] = [];
  const simIncidents = new Set(incidents.filter((i) => (i as Incident & { simulated?: boolean }).simulated).map((i) => i.id));
  const mk = (zone: Zone, kind: Kind, msgs: typeof inWin, extra: Partial<AlertEvidence> & { summary: string }): Trigger => {
    const counts: Record<string, number> = {};
    for (const m of msgs) counts[m.intent ?? "other"] = (counts[m.intent ?? "other"] ?? 0) + 1;
    return {
      zone, kind, count: msgs.length,
      simulated:
        (msgs.length > 0 && msgs.filter((m) => m.simulated).length >= msgs.length / 2) ||
        (extra.incident_ids ?? []).some((id) => simIncidents.has(id)),
      evidence: { window_min: windowMin, counts, message_ids: msgs.slice(0, 50).map((m) => m.id), ...extra },
    };
  };

  for (const zone of zones) {
    const zm = inWin.filter((m) => m.zone_id === zone.id);
    for (const [kind, rule] of Object.entries(RULES) as [keyof typeof RULES, (typeof RULES)[keyof typeof RULES]][]) {
      const hits = zm.filter((m) => (rule.intents as readonly string[]).includes(m.intent ?? ""));
      if (hits.length >= rule.min) triggers.push(mk(zone, kind, hits, { summary: `${hits.length} ${rule.label} din ${zone.name} în ${windowMin} min` }));
    }
    // Fan-reported incidents in this zone (recent, still open).
    const reports = incidents.filter((i) => i.zone_id === zone.id && i.source === "fan_report" && Date.parse(i.created_at) >= winStart);
    const severeMedical = reports.filter((i) => i.type === "medical" && i.severity >= 3);
    if (severeMedical.length && !triggers.some((t) => t.zone.id === zone.id && t.kind === "medical")) {
      triggers.push(mk(zone, "medical", zm.filter((m) => m.intent === "medical"), {
        incident_ids: severeMedical.map((i) => i.id),
        summary: `${severeMedical.length} raport(e) medicale grave de la fani în ${zone.name}`,
      }));
    } else if (reports.length >= FAN_REPORTS_MIN) {
      triggers.push(mk(zone, "fan_reports", [], { incident_ids: reports.map((i) => i.id), summary: `${reports.length} rapoarte de la fani în ${zone.name} în ${windowMin} min` }));
    }
    // Spike vs. this zone's own baseline (avg messages per window over the previous 30 min).
    const baseline = (before.filter((m) => m.zone_id === zone.id).length / BASELINE_MIN) * windowMin;
    if (zm.length >= SPIKE.min && zm.length >= SPIKE.factor * Math.max(1, baseline) && !triggers.some((t) => t.zone.id === zone.id)) {
      triggers.push(mk(zone, "spike", zm, { baseline: Math.round(baseline * 10) / 10, summary: `${zm.length} mesaje din ${zone.name} în ${windowMin} min (normal ~${Math.round(baseline)})` }));
    }
  }

  // Resort-wide transport surge -> predicted crowd at the bus stop.
  const transport = inWin.filter((m) => m.intent === "transport");
  const bus = zones.find((z) => z.id === BUS_ZONE);
  if (bus && transport.length >= TRANSPORT_SURGE_MIN) {
    const stop = cache.pois.find((p) => p.id === "transport-bus");
    triggers.push(mk(bus, "transport_surge", transport, {
      summary: `${transport.length} întrebări despre autobuz/transport în ${windowMin} min (din tot resortul)`,
      ...(stop?.x != null && stop.y != null ? { anchor: { x: stop.x, y: stop.y } } : {}),
    }));
  }
  return triggers;
}

// ---------- copy ----------
const Copy = z.object({ message: z.string(), suggested_action: z.string() });

function calmestZone(excludeId: string, pressure: Record<string, number>) {
  return cache.zones
    .filter((z) => z.id !== excludeId && z.id !== BUS_ZONE && (z.capacity_estimate ?? 0) >= 2000)
    .sort((a, b) => (pressure[a.id] ?? 0) - (pressure[b.id] ?? 0))[0];
}

function templateCopy(t: Trigger, pressure: Record<string, number>): z.infer<typeof Copy> {
  const from = calmestZone(t.zone.id, pressure)?.name ?? "zona cea mai liniștită";
  const n = Math.min(6, Math.max(2, Math.ceil(t.count / 6)));
  const z = t.zone.name;
  switch (t.kind) {
    case "water": return { message: `Cerere mare de apă în ${z}: ${t.count} mesaje despre apă/căldură.`, suggested_action: `Trimite ${n} oameni de la ${from} cu baxuri de apă în ${z}; verifică punctul de apă potabilă.` };
    case "toilet": return { message: `Presiune pe toalete în ${z}: ${t.count} mesaje.`, suggested_action: `Trimite echipa de curățenie la toaletele din ${z} și semnalizează toaletele alternative.` };
    case "queue": return { message: `Cozi mari raportate în ${z} (${t.count} plângeri).`, suggested_action: `Mută ${n} oameni de la ${from} la barurile/punctele din ${z} pentru a deschide case suplimentare.` };
    case "crowd": return { message: `Aglomerație în creștere în ${z}: ${t.count} mesaje despre îmbulzeală.`, suggested_action: `Trimite ${n} agenți de securitate de la ${from} în ${z} pentru dirijarea fluxului.` };
    case "safety": return { message: `Semnale de siguranță în ${z}: ${t.count} mesaje despre conflicte/furturi.`, suggested_action: `Trimite o patrulă de securitate în ${z} și anunță MAI.` };
    case "medical": return { message: `Urgență medicală raportată în ${z}.`, suggested_action: `Trimite imediat echipa medicală în ${z}; un om de la securitate să facă loc.` };
    case "transport_surge": return { message: `Val de întrebări despre ultimul autobuz: ${t.count} în ${t.evidence.window_min} min. Coadă mare estimată la stație.`, suggested_action: `Trimite ${Math.max(3, n)} oameni de la ${from} la Stația de autobuz pentru organizarea cozii; cere o cursă suplimentară.` };
    case "fan_reports": return { message: `Mai multe rapoarte de la fani în ${z}.`, suggested_action: `Trimite un coordonator în ${z} să verifice situația.` };
    default: return { message: `Activitate neobișnuită în ${z}: ${t.count} mesaje în ${t.evidence.window_min} min.`, suggested_action: `Trimite un coordonator de la ${from} să verifice ${z}.` };
  }
}

async function writeCopy(t: Trigger, pressure: Record<string, number>) {
  const fallback = templateCopy(t, pressure);
  if (!client) return fallback;
  const calm = cache.zones
    .map((z) => `${z.name}: presiune ${Math.round((pressure[z.id] ?? 0) * 100)}%`)
    .join("; ");
  try {
    const res = await client.messages.parse({
      model: CLASSIFIER_MODEL,
      max_tokens: 400,
      thinking: { type: "disabled" },
      output_config: { effort: "low", format: zodOutputFormat(Copy) },
      system:
        "Ești dispecerul AI al echipei de operațiuni NIBIRU (resort de divertisment, Costinești). Scrii în română, scurt și concret, pentru un dashboard. " +
        "message: ce se întâmplă, cu cifre (max 120 caractere). suggested_action: o acțiune concretă cu câți oameni, de unde (zona cea mai liniștită) și unde, ce fac (max 140 caractere). " +
        "Exemplu: „Trimite 3 oameni de la Arena la Stația de autobuz, coadă estimată 20+ min”. Fără emoji, fără ghilimele.",
      messages: [{
        role: "user",
        content: `Tip alertă: ${t.kind}\nZonă: ${t.zone.name}\nDovezi: ${t.evidence.summary}\nNumărători pe intenții: ${JSON.stringify(t.evidence.counts)}\nPresiune pe zone acum: ${calm}\nPropunere implicită (poți îmbunătăți): ${fallback.suggested_action}`,
      }],
    });
    if (res.parsed_output?.message && res.parsed_output.suggested_action) return res.parsed_output;
  } catch (err) {
    console.warn("[signals] Haiku copy failed, using template:", (err as Error).message);
  }
  return fallback;
}

// ---------- run ----------
export async function runSignals(): Promise<{ triggers: number; created: number; updated: number }> {
  if (running) return { triggers: 0, created: 0, updated: 0 };
  running = true;
  try {
    const windowMin = env.signalWindowMin;
    const { messages, incidents, openAlerts } = await loadInputs(windowMin);
    const zones = cache.zones;
    const recent = messages.filter((m) => Date.parse(m.created_at) >= Date.now() - windowMin * 60_000);
    const pressure = Object.fromEntries(zones.map((z) => [z.id, zonePressure(z.id, recent, incidents).score]));
    const triggers = evaluate(zones, messages, incidents, windowMin);
    let created = 0;
    let updated = 0;

    for (const t of triggers) {
      const existing = openAlerts.find((a) => a.zone_id === t.zone.id && a.kind === t.kind);
      if (existing) {
        // Keep the evidence fresh on the open alert (no new LLM call).
        const prev = existing.evidence?.message_ids?.length ?? 0;
        if (t.count > prev || (t.evidence.incident_ids?.length ?? 0) > (existing.evidence?.incident_ids?.length ?? 0)) {
          const update = { evidence: t.evidence, updated_at: new Date().toISOString() };
          if (db) await db.from("alerts").update(update).eq("id", existing.id);
          else Object.assign(existing, update);
          updated++;
        }
        continue;
      }
      const copy = await writeCopy(t, pressure);
      const row = { zone_id: t.zone.id, kind: t.kind, message: copy.message, suggested_action: copy.suggested_action, evidence: t.evidence, status: "open" as const, simulated: t.simulated };
      if (db) {
        const r = await db.from("alerts").insert(row);
        if (r.error && r.error.code !== "23505") throw r.error; // 23505 = already open (unique index): fine
        if (!r.error) created++;
      } else {
        alertsMemory.unshift({ ...row, id: randomUUID(), created_at: new Date().toISOString(), assigned_to: null });
        created++;
      }
      console.log(`[signals] ALERT ${t.kind} @ ${t.zone.id}: ${copy.message}`);
    }
    lastRun = { at: new Date().toISOString(), triggers: triggers.length, created };
    return { triggers: triggers.length, created, updated };
  } finally {
    running = false;
  }
}

export function startSignalEngine() {
  const tick = () => runSignals().catch((err) => console.error("[signals] run failed:", (err as Error).message ?? err));
  setTimeout(tick, 3000);
  setInterval(tick, env.signalIntervalSec * 1000).unref();
  console.log(`[signals] every ${env.signalIntervalSec}s, window ${env.signalWindowMin} min`);
}
