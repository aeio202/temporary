// Offline fallback: deterministic keyword router over the same tools, used when there is no API key
// or the Anthropic API fails. Keeps the demo alive on bad wifi. Not as smart, but grounded.
import type { ChatStreamEvent } from "../../../../packages/shared/types.ts";
import { normalize } from "../../../../packages/shared/geo.ts";
import { runTool, type ToolContext } from "./tools.ts";

type Emit = (e: ChatStreamEvent) => void;
const has = (t: string, ...words: string[]) => words.some((w) => t.includes(w));

async function call<T>(name: string, input: unknown, ctx: ToolContext, emit: Emit): Promise<T> {
  emit({ type: "tool", name });
  return JSON.parse((await runTool(name, input, ctx)).content) as T;
}

interface PoiRes { id: string; name: string; distance_m?: number; walk_min?: number; on_map?: boolean }
interface EvRes { artist: string; title: string; venue: string; start: string; end: string; status: string }

export async function fallbackAnswer(text: string, ctx: ToolContext, lang: "ro" | "en", emit: Emit) {
  const t = normalize(text);
  const en = lang === "en";
  const say = (s: string) => emit({ type: "text", text: s });
  const dist = (p: PoiRes) => (p.distance_m != null ? ` (${p.distance_m} m, ~${p.walk_min} min)` : "");
  const nearest = async (category: string, label: string) => {
    const r = await call<{ results?: PoiRes[]; error?: string }>("find_nearest", { category }, ctx, emit);
    if (r.error) return say(en ? `Tap "I'm here" so I can find the nearest ${label}.` : `Apasă „Sunt aici” ca să găsesc ${label} cel mai apropiat.`);
    const top = r.results?.[0];
    if (!top) return say(en ? "I couldn't find one on the map." : "Nu am găsit pe hartă.");
    say(en ? `Nearest ${label}: **${top.name}**${dist(top)}.` : `Cel mai aproape: **${top.name}**${dist(top)}.`);
    await runTool("show_on_map", { poi_ids: [top.id] }, ctx);
  };

  // Emergencies / reports first.
  if (has(t, "lesin", "lesinat", "inconstient", "sange", "ranit", "bataie", "cearta", "copil pierdut", "pierdut copil", "raportez", "report", "fainted", "fight", "injured", "urgenta", "emergency")) {
    const type = has(t, "bataie", "cearta", "fight", "siguranta", "safety") ? "security"
      : has(t, "copil", "child") ? "lost_person"
      : has(t, "aglomer", "imping", "crowd") ? "crowd"
      : has(t, "murdar", "curat", "dirty", "toalet") ? "cleanliness"
      : "medical";
    const severe = ["medical", "security", "lost_person"].includes(type);
    if (severe) say(en ? "📞 If someone is in danger, **call 112 now**. " : "📞 Dacă e în pericol cineva, **sună acum la 112**. ");
    await call("report_incident", { type, description: text }, ctx, emit);
    say(en ? "I've alerted the NIBIRU team with your location." : "Am anunțat echipa NIBIRU cu locația ta.");
    if (type === "medical") await nearest("facility_medical", en ? "medical point" : "punctul medical");
    return;
  }
  if (has(t, "toalet", "wc", "baie", "toilet", "restroom", "pishu")) return nearest("facility_toilet", en ? "toilet" : "toaleta");
  if (has(t, "apa", "water", "sete", "thirsty", "cald", "hot")) return nearest("facility_water", en ? "water point" : "punctul de apă");
  if (has(t, "medic", "doctor", "prim ajutor", "first aid")) return nearest("facility_medical", en ? "medical point" : "punctul medical");
  if (has(t, "atm", "bancomat", "cash", "top up", "topup")) return nearest("facility_atm", "ATM / top-up");
  if (has(t, "autobuz", "bus", "tren", "train", "gara", "transport", "constanta")) {
    const kb = await call<{ results: { title: string; content: string }[] }>("search_kb", { query: "autobuz Constanța ultima cursă" }, ctx, emit);
    const bus = kb.results.find((r) => /autobuz/i.test(r.title));
    if (bus) say((en ? "From the knowledge base: " : "") + bus.content.replace(/\[(MOCK|REAL)\]\s*/g, "").split("\n").join(" ").slice(0, 400));
    await runTool("show_on_map", { poi_ids: ["transport-bus"] }, ctx);
    return;
  }
  if (has(t, "acum", "now", "canta", "concert", "program", "line up", "lineup", "cine")) {
    const r = await call<{ now: string; playing_now: EvRes[]; starting_soon: EvRes[] }>("whats_on_now", {}, ctx, emit);
    const lines = r.playing_now.map((e) => `- **${e.artist}** · ${e.venue} (→ ${e.end})`);
    const soon = r.starting_soon.slice(0, 3).map((e) => `- ${e.start.split(", ").pop()} **${e.artist}** · ${e.venue}`);
    say((en ? `Now (${r.now}):\n` : `Acum (${r.now}):\n`) + (lines.join("\n") || (en ? "- nothing on stage" : "- nimic pe scenă")));
    if (soon.length) say((en ? "\n\nComing up:\n" : "\n\nUrmează:\n") + soon.join("\n"));
    return;
  }
  if (has(t, "foame", "mancare", "manca", "pizza", "burger", "food", "hungry", "cafea", "coffee", "desert")) {
    const q = has(t, "pizza") ? "pizza" : has(t, "burger") ? "burger" : has(t, "cafea", "coffee") ? "cafea" : has(t, "desert") ? "desert" : "mancare";
    const r = await call<{ results: PoiRes[] }>("search_pois", { query: q }, ctx, emit);
    const top = r.results.filter((p) => p.on_map !== false).slice(0, 3);
    say((en ? "Close to you:\n" : "Aproape de tine:\n") + top.map((p) => `- **${p.name}**${dist(p)}`).join("\n"));
    if (top.length) await runTool("show_on_map", { poi_ids: top.map((p) => p.id) }, ctx);
    return;
  }
  // Generic: KB, then a named place.
  const place = await call<{ matches: PoiRes[] }>("get_poi", { name: text }, ctx, emit);
  if (place.matches?.[0]) {
    say(`**${place.matches[0].name}**${dist(place.matches[0])}`);
    await runTool("show_on_map", { poi_ids: [place.matches[0].id] }, ctx);
    return;
  }
  const kb = await call<{ results: { title: string; content: string }[] }>("search_kb", { query: text }, ctx, emit);
  if (kb.results[0]) return say(kb.results[0].content.replace(/\[(MOCK|REAL)\]\s*/g, "").slice(0, 450));
  say(en ? "I'm not sure. The Help Desk on the East promenade can help." : "Nu știu sigur. Te ajută cei de la Help Desk, pe Promenada Est.");
}
