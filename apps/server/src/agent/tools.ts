// Agent tools: structured lookups over POIs / schedule (exact answers) + light RAG over the KB.
// Each tool has a zod schema (validated server-side) that is also sent to the model as JSON Schema.
import type Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { INCIDENT_TYPES, POI_CATEGORIES, type EventItem, type MapCard, type Poi } from "../../../../packages/shared/types.ts";
import { distancePx, normalize } from "../../../../packages/shared/geo.ts";
import { cache, poiById, zoneById } from "../data.ts";
import { env } from "../env.ts";
import { fmtLocal, now } from "../clock.ts";
import { db } from "../db.ts";
import { loadKbChunks } from "../sync.ts";
import { insertIncident } from "../store.ts";
import { walkingMeters, walkingRoute } from "../route.ts";
import { fuzzyScore } from "./fuzzy.ts";

export interface ToolContext {
  sessionId: string;
  user: { x: number; y: number } | null;
  emitMap: (card: MapCard) => void;
  emitIncident: (id: string) => void;
}

// ---------- helpers ----------
const WALK_M_PER_MIN = 75;

function poiOut(p: Poi, user: ToolContext["user"]) {
  // Walking distance along the alleys (A* on the walk grid), not the straight line.
  const d = user && p.x != null && p.y != null ? walkingMeters(user, { x: p.x, y: p.y }) : null;
  return {
    id: p.id,
    name: p.name,
    category: p.category,
    legend: p.legend_number,
    zone: zoneById(p.zone_id)?.name ?? null,
    on_map: p.x != null,
    ...(d != null ? { distance_m: d, walk_min: Math.max(1, Math.round(d / WALK_M_PER_MIN)) } : {}),
    ...(p.description ? { description: p.description } : {}),
  };
}

function eventOut(e: EventItem, t: Date) {
  const s = new Date(e.starts_at);
  const en = new Date(e.ends_at);
  const status = en <= t ? "terminat" : s <= t ? "ACUM" : "urmează";
  return {
    id: e.id,
    artist: e.artist,
    title: e.title,
    venue: poiById(e.venue_poi_id)?.name ?? e.venue_poi_id,
    venue_poi_id: e.venue_poi_id,
    day: fmtLocal(s, true).split(",")[0],
    start: fmtLocal(s, true),
    end: fmtLocal(en),
    genre: e.genre,
    status,
  };
}

/** Accepts ISO datetimes or "HH:MM" (interpreted on the current festival night). */
function parseWhen(v: string | undefined, base: Date): Date | null {
  if (!v) return null;
  const hm = v.match(/^(\d{1,2})[:.](\d{2})$/);
  if (hm) {
    const night = nightStart(base);
    const h = Number(hm[1]);
    const d = new Date(night.getTime() + ((h < 12 ? h + 24 : h) - 18) * 3600_000 + Number(hm[2]) * 60_000);
    return d;
  }
  const withTz = /[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v}+03:00`;
  const t = Date.parse(withTz);
  return Number.isNaN(t) ? null : new Date(t);
}

/** 18:00 Bucharest of the festival night containing `t` (nights run 18:00 → 06:00). */
function nightStart(t: Date): Date {
  const local = new Date(t.getTime() + 3 * 3600_000); // UTC+3 in summer
  const day = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()));
  if (local.getUTCHours() < 12) day.setUTCDate(day.getUTCDate() - 1);
  return new Date(day.getTime() + (18 - 3) * 3600_000);
}

export function rankPois(query: string, pool: Poi[]) {
  return pool
    .map((p) => ({
      p,
      s: Math.max(
        fuzzyScore(query, p.name),
        p.legend_number && query.trim().toLowerCase() === p.legend_number.toLowerCase() ? 0.85 : 0,
        fuzzyScore(query, p.tags.join(" ")) * 0.85,
        p.description ? fuzzyScore(query, p.description) * 0.5 : 0,
      ),
    }))
    .filter((r) => r.s >= 0.35)
    .sort((a, b) => b.s - a.s);
}

function needLocation() {
  return { error: "user_location_unknown", hint: "Cere utilizatorului să-și seteze poziția cu butonul „Sunt aici” (tap pe hartă sau un preset)." };
}

let kbCache: Awaited<ReturnType<typeof loadKbChunks>> | null = null;
async function searchKbLocal(query: string, k: number) {
  // Mirrors the SQL search_kb(): OR of 5-char prefix terms, title weighted higher.
  kbCache ??= await loadKbChunks();
  const terms = [...new Set(normalize(query).split(" ").filter((w) => w.length >= 3).map((w) => w.slice(0, 5)))];
  const count = (text: string) => normalize(text).split(" ").filter((w) => terms.some((t) => w.startsWith(t))).length;
  return kbCache
    .map((c) => ({ c, s: count(c.title) * 2 + count(c.content) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map(({ c }) => ({ source: c.source, title: c.title, content: c.content }));
}

// ---------- tool definitions ----------
const xy = { x: z.number().optional().describe("Image-pixel x; omit to use the user's position"), y: z.number().optional() };

// Exported so the MCP server (src/mcp.ts) exposes the same tools without duplicating schemas.
export const defs = {
  search_events: {
    description:
      "Search the festival schedule (artists, sets, shows). Use for any question about when/where someone plays or what's on later/tonight/tomorrow. Times are returned in local time (Europe/Bucharest). Never state a time that is not in a tool result.",
    schema: z.object({
      query: z.string().optional().describe("Free text: artist, genre, show name"),
      artist: z.string().optional(),
      venue: z.string().optional().describe("Venue name, e.g. Arena, Central Stage, Berăria, The Fool"),
      from: z.string().optional().describe("ISO datetime or HH:MM (current night)"),
      to: z.string().optional().describe("ISO datetime or HH:MM (current night)"),
    }),
  },
  whats_on_now: {
    description: "What is playing right now and what starts in the next 90 minutes, across all venues. Uses the festival clock.",
    schema: z.object({ at: z.string().optional().describe("Optional ISO datetime to check instead of now") }),
  },
  get_poi: {
    description: "Find a specific place by name (fuzzy, diacritics-insensitive, typo tolerant), e.g. 'Arena', 'Berăria', 'help desk', 'gara'. Returns matches with distance from the user when known.",
    schema: z.object({ name: z.string() }),
  },
  find_nearest: {
    description:
      "Nearest places of a category to the user (or to x,y). Categories: " + POI_CATEGORIES.join(", ") +
      ". Use for toilets, bars, water, medical, ATM/top-up, lockers, info, entrances, transport. Returns distance in metres and walking minutes.",
    schema: z.object({
      category: z.enum(POI_CATEGORIES),
      ...xy,
      limit: z.number().int().min(1).max(5).optional(),
    }),
  },
  search_pois: {
    description: "Search places by what they offer (name + tags), e.g. 'pizza', 'cafea', 'burger', 'sport', 'copii', 'vin'. Optional category filter. Sorted by relevance, then distance.",
    schema: z.object({ query: z.string(), category: z.enum(POI_CATEGORIES).optional() }),
  },
  search_kb: {
    description: "Search the knowledge base for free-text info: opening hours, access & tickets, transport (bus/train schedules, parking), rules & forbidden items, lockers, payment & prices, lost & found, medical, accessibility, families. Use for any policy/practical question. It is keyword search (Romanian content): pass 2-5 Romanian keywords, e.g. 'obiecte interzise', 'autobuz Constanța ultima cursă', 'locker preț'. If nothing relevant comes back, retry once with synonyms.",
    schema: z.object({ query: z.string().describe("Romanian keywords") }),
  },
  show_on_map: {
    description: "Show places on the user's map as an inline card (target highlighted, user position, dashed line, distance). Call this after you identified the place(s) for any where/how-to-get-there question.",
    schema: z.object({
      poi_ids: z.array(z.string()).min(1).max(5),
      user_xy: z.object({ x: z.number(), y: z.number() }).optional(),
    }),
  },
  report_incident: {
    description:
      "File a report to the NIBIRU staff (medical, security, crowd, lost_person, technical, cleanliness, other). Use when the user reports a problem or an emergency. Location defaults to the user's position.",
    schema: z.object({
      type: z.enum(INCIDENT_TYPES),
      description: z.string().describe("What happened, in the user's words plus useful details (where, how many people)"),
      severity: z.number().int().min(1).max(3).optional().describe("3 = life/safety risk, 2 = needs staff soon, 1 = minor"),
      ...xy,
    }),
  },
} as const;

type Defs = typeof defs;
export type ToolName = keyof Defs;

export const toolDefinitions: Anthropic.Beta.BetaTool[] = Object.entries(defs).map(([name, d]) => {
  const { $schema: _drop, ...schema } = z.toJSONSchema(d.schema) as Record<string, unknown>;
  return {
    name,
    description: d.description,
    input_schema: schema as Anthropic.Beta.BetaTool.InputSchema,
    eager_input_streaming: true,
  };
});

// ---------- implementations ----------
type Result = Record<string, unknown>;

const impl: { [K in ToolName]: (input: z.infer<Defs[K]["schema"]>, ctx: ToolContext) => Promise<Result> | Result } = {
  search_events(input) {
    const t = now();
    const from = parseWhen(input.from, t);
    const to = parseWhen(input.to, t);
    const venuePois = input.venue ? rankPois(input.venue, cache.pois.filter((p) => ["venue", "music_spot", "experience"].includes(p.category))) : [];
    const venueIds = new Set(venuePois.slice(0, 2).map((r) => r.p.id));
    const q = input.query ?? input.artist;
    let list = cache.events.filter((e) => {
      if (venueIds.size && !venueIds.has(e.venue_poi_id)) return false;
      if (from && new Date(e.ends_at) <= from) return false;
      if (to && new Date(e.starts_at) >= to) return false;
      return true;
    });
    if (q) {
      list = list
        .map((e) => ({ e, s: Math.max(fuzzyScore(q, e.artist), fuzzyScore(q, e.title), e.genre ? fuzzyScore(q, e.genre) * 0.8 : 0) }))
        .filter((r) => r.s >= 0.5)
        .sort((a, b) => b.s - a.s || a.e.starts_at.localeCompare(b.e.starts_at))
        .map((r) => r.e);
    } else if (!from && !to) {
      list = list.filter((e) => new Date(e.ends_at) > t); // default: upcoming
    }
    return {
      now: fmtLocal(t, true),
      count: list.length,
      events: list.slice(0, 12).map((e) => eventOut(e, t)),
      ...(list.length === 0 ? { note: "Nimic găsit în program. Nu inventa ore." } : {}),
    };
  },

  whats_on_now(input) {
    const t = (input.at && parseWhen(input.at, now())) || now();
    const current = cache.events.filter((e) => new Date(e.starts_at) <= t && new Date(e.ends_at) > t);
    const soon = cache.events.filter((e) => {
      const s = new Date(e.starts_at).getTime();
      return s > t.getTime() && s <= t.getTime() + 90 * 60_000;
    });
    return { now: fmtLocal(t, true), playing_now: current.map((e) => eventOut(e, t)), starting_soon: soon.map((e) => eventOut(e, t)) };
  },

  get_poi(input, ctx) {
    const ranked = rankPois(input.name, cache.pois).slice(0, 3);
    return ranked.length ? { matches: ranked.map((r) => poiOut(r.p, ctx.user)) } : { matches: [], note: "Niciun loc cu numele ăsta." };
  },

  find_nearest(input, ctx) {
    const origin = input.x != null && input.y != null ? { x: input.x, y: input.y } : ctx.user;
    if (!origin) return needLocation();
    const list = cache.pois
      .filter((p) => p.category === input.category && p.x != null && p.y != null)
      .map((p) => ({ p, d: distancePx(origin, { x: p.x!, y: p.y! }) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 6) // straight-line shortlist, then re-rank by real walking distance
      .map(({ p }) => ({ p, w: walkingMeters(origin, { x: p.x!, y: p.y! }) }))
      .sort((a, b) => a.w - b.w)
      .slice(0, input.limit ?? 3)
      .map(({ p }) => poiOut(p, origin));
    return list.length ? { from: origin, results: list } : { results: [], note: "Nu există astfel de locuri pe hartă." };
  },

  search_pois(input, ctx) {
    const pool = input.category ? cache.pois.filter((p) => p.category === input.category) : cache.pois;
    const ranked = rankPois(input.query, pool);
    const top = ranked.filter((r) => r.s >= ranked[0]?.s - 0.15).slice(0, 8);
    if (ctx.user) {
      top.sort((a, b) => {
        const da = a.p.x != null ? distancePx(ctx.user!, { x: a.p.x, y: a.p.y! }) : 1e9;
        const db_ = b.p.x != null ? distancePx(ctx.user!, { x: b.p.x, y: b.p.y! }) : 1e9;
        return da - db_;
      });
    }
    return { results: top.map((r) => poiOut(r.p, ctx.user)) };
  },

  async search_kb(input) {
    if (db) {
      const r = await db.rpc("search_kb", { q: input.query, k: 4 });
      if (!r.error && r.data?.length) {
        return { results: (r.data as { source: string; title: string; content: string }[]).map(({ source, title, content }) => ({ source, title, content })) };
      }
      if (r.error) console.warn("[search_kb] rpc failed, using local search:", r.error.message);
    }
    return { results: await searchKbLocal(input.query, 4) };
  },

  show_on_map(input, ctx) {
    const user = input.user_xy ?? ctx.user;
    const pois = input.poi_ids
      .map((id) => poiById(id))
      .filter((p): p is Poi => !!p && p.x != null && p.y != null)
      .map((p) => ({
        id: p.id,
        name: p.name,
        category: p.category,
        x: p.x!,
        y: p.y!,
        distance_m: user ? walkingMeters(user, { x: p.x!, y: p.y! }) : null,
      }));
    if (!pois.length) return { error: "Niciun POI valid/plasat pe hartă pentru id-urile date." };
    const r = user ? walkingRoute(user, pois[0]) : null;
    const route = r ? { points: r.points.map(([x, y]) => [Math.round(x), Math.round(y)] as [number, number]), distance_m: Math.round(r.lengthPx * env.pxToM) } : null;
    ctx.emitMap({ pois, user, route });
    return { shown: pois.map((p) => p.name) };
  },

  async report_incident(input, ctx) {
    const x = input.x ?? ctx.user?.x ?? null;
    const y = input.y ?? ctx.user?.y ?? null;
    const defaultSeverity = { medical: 3, security: 3, lost_person: 3, crowd: 2, technical: 1, cleanliness: 1, other: 1 } as const;
    const inc = await insertIncident({
      type: input.type,
      description: input.description,
      x,
      y,
      severity: (input.severity ?? defaultSeverity[input.type]) as 1 | 2 | 3,
      source: "fan_report",
      reporter_id: `fan:${ctx.sessionId}`,
    });
    ctx.emitIncident(inc.id);
    return {
      ok: true,
      incident_id: inc.id,
      zone: zoneById(inc.zone_id)?.name ?? null,
      location_known: x != null,
      note: db ? "Raport trimis echipei NIBIRU." : "Raport salvat local (Supabase neconfigurat).",
    };
  },
};

/** Validates input with zod and runs the tool. Errors are returned as tool results (is_error). */
export async function runTool(name: string, input: unknown, ctx: ToolContext): Promise<{ content: string; isError: boolean }> {
  const def = defs[name as ToolName];
  if (!def) return { content: JSON.stringify({ error: `unknown tool ${name}` }), isError: true };
  const parsed = def.schema.safeParse(input);
  if (!parsed.success) return { content: JSON.stringify({ error: "invalid input", issues: parsed.error.issues }), isError: true };
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const out = await (impl[name as ToolName] as (i: any, c: ToolContext) => Promise<Result> | Result)(parsed.data, ctx);
    return { content: JSON.stringify(out), isError: false };
  } catch (err) {
    console.error(`[tool ${name}]`, err);
    return { content: JSON.stringify({ error: (err as Error).message }), isError: true };
  }
}
