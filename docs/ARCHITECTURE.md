# Architecture

```
 Fan (mobile web /app)                      Staff (desktop /staff)
   |        apps/web: Next.js 16, client-rendered views (Leaflet / three.js)
   |  POST /api/chat (SSE stream)              ^  Supabase Realtime (incidents, alerts, fan_messages)
   |  (Next rewrites /api -> Express)          |  (polling /api/staff/state when Realtime is unavailable)
   v                                           |
 +------------------------- apps/server (Express) --------------------------+
 | Chat agent    claude-sonnet-5-5, tool use, streaming                      |
 |   tools: search_events, whats_on_now, get_poi, find_nearest,              |
 |          search_pois, search_kb, show_on_map, report_incident             |
 | Classifier    claude-haiku-5-5 -> fan_messages(intent, urgency, zone)     |
 | Signal engine every 30 s, 5-min window: rules -> Haiku copy -> alerts     |
 | Routing       A* on a walk grid derived from the map image                |
 | Demo simulator (scripted timeline)                                        |
 +-------------------------------------+------------------------------------+
                                       v
                Supabase Postgres: zones, pois, events, kb_chunks,
                                   fan_messages, incidents, alerts
```

## Decision: tool use over structured data, light RAG only for free text

Most fan questions are **exact lookups**: "când cântă X?", "cea mai apropiată toaletă", "ce e acum pe Arena?".
Vector search is bad at these. Embeddings blur "Arena" and "Central Stage", can't compute "nearest to where I'm standing",
and will happily return a set time from the wrong day. So the agent answers them by **calling tools over structured data**:

| question | tool | data |
|---|---|---|
| when does X play / what's on now | `search_events`, `whats_on_now` | `events` + demo clock |
| where is X | `get_poi` (fuzzy, diacritics-insensitive) | `pois` |
| nearest toilet / bar / medical point | `find_nearest` (straight-line shortlist, re-ranked by walking distance) | `pois` + user position + walk grid |
| who sells pizza / coffee | `search_pois` (name + tags) | `pois` |
| rules, transport, prices, lockers… | `search_kb` | `kb_chunks` |
| show it on the map | `show_on_map` (map card + walking route) | `pois` + walk grid |
| report a problem | `report_incident` | writes `incidents` (`source = fan_report`) |

Only genuinely free-text knowledge (FAQ, rules, transport, prices, accessibility) goes through retrieval. That corpus is
small (a few dozen chunks), so we use **Postgres full-text search** (`tsvector` + `unaccent`, prefix terms OR-ed together,
words truncated to 5 characters as cheap Romanian stemming) through the `search_kb()` SQL function. No embeddings, no extra
infrastructure, fully explainable. `pgvector` is the upgrade path if the KB grows or paraphrase recall becomes a problem.

What this buys us for the pitch: answers are **grounded** (the system prompt forbids inventing times; the agent must call a
tool), **cheap** (small tool results instead of stuffed context) and **auditable** (every answer traces back to a row).

## Fan messages are sensors

1. A fan sends a message. The agent answers (streaming) **and**, asynchronously, Haiku classifies it into
   `{intent, urgency 0-3, lang}`. The zone comes from the user's map position (point-in-polygon), not from the LLM.
2. The row lands in `fan_messages`, and Realtime pushes it to the staff dashboard (messages/min, top intents, zone heat).
3. Every 30 s the signal engine aggregates per zone over a sliding 5-minute window using deterministic thresholds:
   water, toilet, queue, crowd, safety and medical intent counts, fan-reported incidents, and spikes against the zone's
   baseline. Rules decide *whether* to alert, so alerts are explainable and testable.
4. Haiku only writes the human copy (Romanian message + suggested action). A partial unique index enforces one open alert
   per (zone, kind). While an alert is open, its evidence is refreshed each run (no new LLM call).

### Signal rules (`apps/server/src/signals/engine.ts`, window = `SIGNAL_WINDOW_MIN`, default 5 min)

| kind | fires when (per zone, inside the window) |
|---|---|
| `water` | ≥ 6 messages with intent `water` (thirst, heat) |
| `toilet` | ≥ 6 `toilet` |
| `queue` | ≥ 5 `queue` |
| `crowd` | ≥ 4 `crowd` |
| `safety` | ≥ 3 `safety` |
| `medical` | ≥ 2 `medical`, **or** any fan-reported medical incident with severity 3 |
| `fan_reports` | ≥ 2 fan-reported incidents in the zone |
| `spike` | ≥ 15 messages **and** ≥ 3× the zone's own baseline (previous 30 min) |
| `transport_surge` | ≥ 10 `transport` messages resort-wide → crowding *predicted* at the bus stop zone |

The suggested action names the calmest large zone (lowest live pressure) as the place to pull staff from. If Haiku is
unavailable, deterministic templates produce the same structure.

Zone pressure (heat map) = `1 − exp(−w/12)`, where `w` sums intent weights (crowd/safety/medical 3, water/queue 1.5,
toilet 1 …) × (1 + 0.5·urgency) over the window, plus 2.5 × severity per open incident (`packages/shared/pressure.ts`).

### Model settings
- Chat: `claude-sonnet-5-5`, manual streaming tool loop (`apps/server/src/agent/chat.ts`), `effort: "low"`, server-side
  refusal fallback (`fallbacks: "default"`), prompt caching, per-session history in server memory. Tool inputs are zod-validated.
- Classification and alert copy: `claude-haiku-5-5`, structured output (zod), thinking off, `effort: "low"`.
- Offline fallback: a keyword router over the same tools (`agent/fallback.ts`) answers when there is no key or the API fails.

## Map
`CRS.Simple` + the stitched official 2D map as an `ImageOverlay`. Coordinates are image pixels and nothing is
geo-referenced (deliberate: 24 h, simulated positions). POI positions were estimated from the screenshots and are
corrected by editing `data/pois.json` (zones: `data/zones.json`) and re-running `npm run seed`.

### Walking routes
`scripts/build-walkgrid.py` classifies the map image into a 4-px grid (`data/walkgrid.bin`, 603×340): beige alleys and
grey plazas = walkway (cost 1), lawns = walkable but costly (cost 4), stalls / trees / water / labels = blocked. Only the
largest connected region is kept, so endpoints never snap into isolated pockets; the rail crossing is forced open.
`packages/shared/route.ts` runs A* (octile heuristic, no corner cutting) and then line-of-sight smoothing, which takes
2–11 ms per route. The server attaches the route to every map card, and all quoted distances are walking distances.

### 3D view (experimental)
`apps/web/src/components/Map3D.tsx` (three.js, lazy-loaded) drapes the same map image on a ground plane and derives the
3D layer from its colours: pink/purple stall areas become instanced boxes (taller near the stages), dark-green tree
areas become instanced low-poly trees. Pins, the route tube and the user marker use the same pixel coordinates
(`x − W/2, y − H/2` in world units). It is procedural, not the official OMNIS model.

Only the chat's destination (pink tag) and the route are highlighted by default. The `FILTERS` list in `Map3D.tsx`
defines a top filter bar (icon + RO/EN name); each filter toggles a hidden `THREE.Group` of pins, so switching is instant.
Place names are HTML tags drawn by three's `CSS2DRenderer`, decluttered every few frames (nearest first, overlapping
or > 1500 units away hidden).

## Planned: camera sensor
AI crowd analytics from camera feeds (density, speed, bottleneck alerts into this signal engine) is planned in
`docs/PLAN-camera-analytics.md`. Nothing of it is implemented yet.
