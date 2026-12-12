// Scripted demo timeline (~3 min at 1x). Runs inside the server so the hidden /staff?demo=1 panel can control it.
//   0s    calm baseline: background fan messages spread across zones (Saturday 22:30)
//   35s   spike: "unde e apa / e foarte cald" around Food Corner        -> water alert
//   85s   fan report: "cineva leșinat lângă Arena"                      -> medical incident (sev 3) + alert
//   110s  festival clock jumps to 02:45
//   115s  surge of "ultimul autobuz" questions from all over the resort  -> transport surge alert at the bus stop
// Simulated rows are flagged `simulated = true` so Reset can remove them.
import type { Intent, Zone } from "../../../../packages/shared/types.ts";
import { pointInPolygon } from "../../../../packages/shared/geo.ts";
import { cache } from "../data.ts";
import { db } from "../db.ts";
import { setDemoClock } from "../clock.ts";
import { recordFanMessage } from "../classify.ts";
import { insertIncident, memory } from "../store.ts";
import { alertsMemory, runSignals } from "../signals/engine.ts";

type Ev =
  | { t: number; kind: "msg"; text: string; zone: string; hint: { intent: Intent; urgency: number } }
  | { t: number; kind: "incident"; text: string; zone: string }
  | { t: number; kind: "clock"; iso: string }
  | { t: number; kind: "signals" }
  | { t: number; kind: "phase"; label: string };

const SAT_2230 = "2026-07-18T22:30:00+03:00";
const SUN_0245 = "2026-07-19T02:45:00+03:00";
export const DURATION = 180;

const BASELINE: [string, Intent][] = [
  ["cine canta acum pe arena?", "schedule"], ["la ce ora e Delia?", "schedule"], ["ce urmeaza dupa alan walker", "schedule"],
  ["when does Afrojack play?", "schedule"], ["e cineva la the fool acum?", "schedule"], ["program central stage diseara", "schedule"],
  ["unde gasesc pizza?", "food"], ["vreau o shaorma unde e", "food"], ["any vegan food here?", "food"], ["cel mai bun burger pe aici?", "food"],
  ["cum ajung la roata panoramica", "directions"], ["unde e help deskul", "directions"], ["where is the central stage", "directions"], ["unde e tiroliana", "directions"],
  ["unde e un bar fara coada", "drink"], ["cat costa o bere", "tickets_payment"], ["where can i get a cocktail", "drink"],
  ["unde e wc ul cel mai aproape", "toilet"], ["cum incarc bratara", "tickets_payment"], ["unde e top-up", "tickets_payment"],
  ["pot plati cu cardul?", "tickets_payment"], ["unde las rucsacul", "info"], ["e voie cu power bank?", "info"],
  ["pana la ce ora e deschis?", "info"], ["mersi frate", "smalltalk"], ["salut :)", "smalltalk"], ["esti tare bot 😂", "smalltalk"],
];
const WATER: [string, Intent, number][] = [
  ["unde e apa??", "water", 1], ["mor de sete unde gasesc apa", "water", 1], ["e foarte cald aici, aveti apa gratis?", "water", 1],
  ["unde e punctul de apa", "water", 0], ["nu mai e apa la bar", "water", 1], ["apaaa va rog", "water", 1],
  ["is there free water anywhere?", "water", 0], ["it's so hot, where can i refill my bottle", "water", 1],
  ["frate e cuptor aici, apa unde?", "water", 1], ["cineva stie unde e apa potabila", "water", 0], ["nu gasesc apa nicaieri", "water", 1],
  ["unde dau de o sticla de apa", "water", 0], ["water??", "water", 0], ["e prea cald, unde e umbra si apa", "water", 1],
  ["coada la apa e imensa", "queue", 1], ["prietena mea nu se simte bine de la caldura, unde e apa", "water", 2],
  ["e o caldura de nu se poate", "water", 1], ["unde pot umple sticla?", "water", 0], ["mai aveti apa la food corner?", "water", 1],
  ["so hot, need water asap", "water", 1], ["apa rece unde gasesc??", "water", 0], ["la bar s-a terminat apa plata", "water", 1],
];
const BUS: [string, Intent, number][] = [
  ["cand pleaca ultimul autobuz spre constanta?", "transport", 1], ["ultimu autobuz la ce ora e", "transport", 1],
  ["mai prind autobuzul de 3?", "transport", 1], ["unde e statia de autobuz", "transport", 0], ["last bus to constanta?", "transport", 1],
  ["what time is the last bus", "transport", 1], ["e coada mare la autobuz?", "queue", 1], ["cat fac pana la statie de la arena", "transport", 0],
  ["mai sunt curse dupa 3?", "transport", 1], ["am pierdut autobuzul, ce fac", "transport", 2], ["taxi sau autobuz spre constanta?", "transport", 0],
  ["autobuzu de 3:30 mai e?", "transport", 1], ["how do i get to the bus station", "transport", 0], ["frate cand e ultima cursa", "transport", 1],
  ["statie autobuz unde?? urgent", "transport", 1], ["mai e loc in autobuz?", "transport", 1], ["is the train still running to constanta?", "transport", 0],
  ["cum ajung la gara", "transport", 0], ["ultimul bus spre mangalia?", "transport", 1], ["se umple autobuzul? sa plec acum?", "transport", 1],
  ["bus to constanta tonight?", "transport", 0], ["unde se iau taxiuri", "transport", 0], ["e lume multa la statie?", "crowd", 1], ["mai merge autobuzul la 3 si jumatate?", "transport", 1],
];
const MEDICAL = "cineva a lesinat langa arena!! e jos pe jos si nu raspunde, ajutor";
const MEDICAL_FOLLOW: [string, Intent, number][] = [
  ["e un baiat cazut jos langa scena, chemati pe cineva", "medical", 3],
  ["someone fainted near the arena stage", "medical", 3],
];

// Deterministic PRNG so the demo looks the same every run.
function rng(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildTimeline(): Ev[] {
  const r = rng(42);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const ev: Ev[] = [
    { t: 0, kind: "clock", iso: SAT_2230 },
    { t: 0, kind: "phase", label: "Calm: trafic normal de mesaje" },
  ];
  const baseZones = ["arena", "food-corner", "promenada-nord", "piateta", "berarie-parc", "central-stage", "hype-acces-est", "parcul-planetelor", "fashion-street", "promenada-est"];
  for (let t = 1; t < DURATION - 10; t += 4 + r() * 4) {
    const [text, intent] = pick(BASELINE);
    ev.push({ t, kind: "msg", text, zone: pick(baseZones), hint: { intent, urgency: 0 } });
  }
  ev.push({ t: 35, kind: "phase", label: "Spike: apă / căldură la Food Corner" });
  WATER.forEach(([text, intent, urgency], i) => ev.push({ t: 36 + i * 1.4 + r(), kind: "msg", text, zone: i % 5 === 4 ? "fashion-street" : "food-corner", hint: { intent, urgency } }));
  ev.push({ t: 70, kind: "signals" });
  ev.push({ t: 84, kind: "phase", label: "Raport fan: cineva leșinat lângă Arena" });
  ev.push({ t: 85, kind: "incident", text: MEDICAL, zone: "arena" });
  MEDICAL_FOLLOW.forEach(([text, intent, urgency], i) => ev.push({ t: 88 + i * 3, kind: "msg", text, zone: "arena", hint: { intent, urgency } }));
  ev.push({ t: 96, kind: "signals" });
  ev.push({ t: 110, kind: "clock", iso: SUN_0245 });
  ev.push({ t: 110, kind: "phase", label: "02:45 — val de întrebări despre ultimul autobuz" });
  const busZones = ["arena", "arena", "central-stage", "food-corner", "piateta", "promenada-nord", "parcare-autobuz", "hype-acces-est"];
  BUS.forEach(([text, intent, urgency], i) => ev.push({ t: 112 + i * 1.6 + r(), kind: "msg", text, zone: busZones[i % busZones.length], hint: { intent, urgency } }));
  ev.push({ t: 155, kind: "signals" });
  ev.push({ t: 165, kind: "phase", label: "Final: echipa răspunde la alerte" });
  return ev.sort((a, b) => a.t - b.t);
}

function randomPointIn(zone: Zone | undefined, r: () => number) {
  if (!zone || zone.polygon.length < 3) return null;
  const xs = zone.polygon.map((p) => p[0]);
  const ys = zone.polygon.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (let i = 0; i < 50; i++) {
    const x = Math.round(x0 + r() * (x1 - x0));
    const y = Math.round(y0 + r() * (y1 - y0));
    if (pointInPolygon(x, y, zone.polygon)) return { x, y };
  }
  return { x: Math.round((x0 + x1) / 2), y: Math.round((y0 + y1) / 2) };
}

// ---------- runner ----------
type State = "idle" | "running" | "paused" | "done";
const sim = {
  state: "idle" as State,
  t: 0,
  speed: 1,
  timeline: [] as Ev[],
  next: 0,
  phase: "",
  timer: null as ReturnType<typeof setInterval> | null,
  rand: rng(7),
  errors: 0,
};

export function status() {
  const msgs = sim.timeline.filter((e) => e.kind === "msg");
  return {
    state: sim.state,
    t: Math.round(sim.t),
    duration: DURATION,
    speed: sim.speed,
    phase: sim.phase,
    fired: sim.timeline.slice(0, sim.next).filter((e) => e.kind === "msg").length,
    total_messages: msgs.length,
    errors: sim.errors,
  };
}

function fire(e: Ev) {
  const zone = "zone" in e ? cache.zones.find((z) => z.id === e.zone) : undefined;
  const fail = (err: unknown) => { sim.errors++; console.error("[sim]", (err as Error).message ?? err); };
  switch (e.kind) {
    case "phase": sim.phase = e.label; console.log(`[sim] ${Math.round(sim.t)}s ${e.label}`); break;
    case "clock": setDemoClock(e.iso); break;
    case "signals": runSignals().catch(fail); break;
    case "msg":
      recordFanMessage({ sessionId: `sim-${Math.floor(sim.rand() * 1e6)}`, text: e.text, user: randomPointIn(zone, sim.rand), simulated: true, hint: e.hint }).catch(fail);
      break;
    case "incident": {
      const p = randomPointIn(zone, sim.rand);
      insertIncident({ type: "medical", description: e.text, x: p?.x, y: p?.y, severity: 3, source: "fan_report", simulated: true }).catch(fail);
      recordFanMessage({ sessionId: "sim-medical", text: e.text, user: p, simulated: true, hint: { intent: "medical", urgency: 3 } }).catch(fail);
      break;
    }
  }
}

function tick() {
  if (sim.state !== "running") return;
  sim.t += 0.25 * sim.speed;
  while (sim.next < sim.timeline.length && sim.timeline[sim.next].t <= sim.t) fire(sim.timeline[sim.next++]);
  if (sim.t >= DURATION) {
    sim.state = "done";
    sim.phase = "Gata";
    stopTimer();
  }
}
function stopTimer() { if (sim.timer) clearInterval(sim.timer); sim.timer = null; }

export function start(speed?: number) {
  if (speed) setSpeed(speed);
  if (sim.state === "paused") return resume();
  stopTimer();
  Object.assign(sim, { state: "running", t: 0, next: 0, timeline: buildTimeline(), rand: rng(7), errors: 0, phase: "" });
  sim.timer = setInterval(tick, 250);
  return status();
}
export function pause() { if (sim.state === "running") sim.state = "paused"; return status(); }
export function resume() {
  if (sim.state === "paused") { sim.state = "running"; sim.timer ??= setInterval(tick, 250); }
  return status();
}
export function setSpeed(s: number) { sim.speed = Math.max(0.25, Math.min(8, s)); return status(); }

/** Stops the run and deletes simulated rows (or everything with all=true). Resets the clock to Saturday 22:30. */
export async function reset(all = false) {
  stopTimer();
  Object.assign(sim, { state: "idle", t: 0, next: 0, phase: "", timeline: [] });
  setDemoClock(SAT_2230);
  if (db) {
    for (const table of ["alerts", "incidents", "fan_messages"]) {
      const q = db.from(table).delete();
      const r = all ? await q.not("id", "is", null) : await q.eq("simulated", true);
      if (r.error) throw r.error;
    }
  } else {
    const keep = <T extends { simulated?: boolean }>(xs: T[]) => (all ? [] : xs.filter((x) => !x.simulated));
    memory.fan_messages.splice(0, Infinity, ...keep(memory.fan_messages as (typeof memory.fan_messages[number] & { simulated?: boolean })[]));
    memory.incidents.splice(0, Infinity, ...keep(memory.incidents as (typeof memory.incidents[number] & { simulated?: boolean })[]));
    alertsMemory.splice(0, Infinity, ...keep(alertsMemory as (typeof alertsMemory[number] & { simulated?: boolean })[]));
  }
  return status();
}
