# Architecture

```
 Staff dashboard (web "/" + Expo app apps/mobile)         External agents (MCP, hosted visitor agent)
   |   apps/web: Next.js 16, client-rendered views            |  POST /api/mcp (Bearer MCP_TOKEN)
   |   (Leaflet 2D, three.js 3D, /embed/ops for the app)      |
   |   polling /api/staff/*, /api/cameras/*                   |
   |   Supabase Realtime (incidents, alerts, fan_messages)    |
   v                                                          v
 +------------------------------ apps/server (Express) ------------------------------+
 | Staff assistant  claude-sonnet-5-5, tool use over dispatch + chat (staff/assistant)|
 | Dispatch         auto-assignment, concurrency, queue, escalation (staff/dispatch)  |
 | Staff chat       channels, DMs, broadcast receipts, night report (staff/channels)  |
 | Shared tools     search_events, whats_on_now, get_poi, find_nearest, search_pois,  |
 |                  search_kb, report_incident (agent/tools.ts: MCP + assistant)      |
 | Classifier       claude-haiku-5-5 -> fan_messages(intent, urgency, zone)          |
 | Signal engine    every 30 s, 5-min window: rules -> Haiku copy -> alerts           |
 | CCTV plan        data/cameras/*.json served by /api/cameras/:name (simulated)      |
 | Routing          A* on a walk grid derived from the map image                      |
 | Demo simulator   scripted timeline (fan messages, incidents, clock)                |
 +---------------------------------------+-------------------------------------------+
                                         v
                  Supabase Postgres: zones, pois, events, kb_chunks,
                                     fan_messages, incidents, alerts
```

The fan app (`/app`) and its visitor chat (`POST /api/chat`) were removed on 12 Dec 2026. The tool design below was
built for that chat; the same tools now serve the MCP endpoint and the staff assistant's procedure lookups.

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

1. A fan message arrives (today from the demo simulator; the fan chat that produced them was removed) and Haiku
   classifies it into `{intent, urgency 0-3, lang}` (`recordFanMessage` in `classify.ts`). The zone comes from the
   sender's map position (point-in-polygon), not from the LLM.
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
- Staff assistant: `claude-sonnet-5-5`, manual streaming tool loop (`apps/server/src/staff/assistant.ts`),
  `effort: "low"`, server-side refusal fallback (`fallbacks: "default"`), prompt caching, per-session history in
  server memory. Tool inputs are zod-validated.
- Classification and alert copy: `claude-haiku-5-5`, structured output (zod), thinking off, `effort: "low"`. Without a
  key: keyword rules and templates.

## Map
`CRS.Simple` + the official NIBIRU 2026 map (`apps/web/public/map/nibiru-map-2026.webp`, 3840×2016) as an
`ImageOverlay`. Coordinates are image pixels and nothing is geo-referenced (deliberate: 24 h, simulated positions).
POI positions are estimates, corrected by editing `data/pois.json` (zones: `data/zones.json`) and `npm run seed`.

### Walking routes
`scripts/build-walkgrid.py` classifies the map image into a 6-px grid (`data/walkgrid.bin`, 640×336): beige alleys and
grey plazas = walkway (cost 1), lawns = walkable but costly (cost 4), stalls / trees / water / labels = blocked. Only the
largest connected region is kept, so endpoints never snap into isolated pockets; the rail crossing is forced open.
`packages/shared/route.ts` runs A* (octile heuristic, no corner cutting) and then line-of-sight smoothing, which takes
2–11 ms per route. Dispatch and the staff assistant use these walking distances.

### 3D view
`apps/web/src/components/Map3D.tsx` (three.js, lazy-loaded) drapes the same map image on a ground plane and adds the
**official buildings, planets and trees** at their real footprint and height: `data/cameras/scene.json` (imported from
the official map's geometry), extruded by `components/officialBuildings3D.ts`. The cubes it used to guess from the image
colours are only the fallback when that file can't be loaded. Map3D takes an `overlay` hook (the CCTV layer uses it) and
`official` / `procedural` switches.

## Staff chat & dispatch

JSON API under `/api/staff/*` (`apps/server/src/routes/staffchat.ts`). UI on the dashboard `/` (`apps/web/src/components/StaffChat.tsx`,
`apps/web/src/lib/staffChat.ts`, polling every 2–4 s): **Sarcini** tab (auto-assigned tasks, assignees with walking distance,
concurrency / escalation / queue badges, resolve), **Chat** tab (pick who you write as; channels with unread counts, DMs,
broadcast "Am citit" receipts; non-members can read any channel), staff dots on the map (colour = department) with dashed
lines from each worker to their task, and a "Chat incident" link on every incident card.
Runtime state lives in server memory (`apps/server/src/staff/`), seeded from MOCK files in `data/staff/`
(`coordinators.json`, `employees.json` from `python scripts/gen-staff.py`, plus `departments.json`, `routing-rules.json`,
`zone-aliases.json`). No Supabase tables; a debounced debug snapshot goes to `data/staff/runtime-state.json` (gitignored,
never read back). `POST /api/staff/reset` reloads the seeds. `npm run staff:demo` runs every scenario below with assertions.

**People and zones.** 1 head coordinator + 4 zone coordinators (each of the 12 map zones has exactly one) and 46 employees.
Effective zone = `manual_zone_id` when a coordinator pinned the person, otherwise `zoneForPoint(last_gps)`. When it
changes, the open `zone_history` entry is closed, a new one is opened and the person auto-leaves/joins the zone channels.
Zone adjacency is computed once from the polygons (min vertex-to-edge distance < 60 px).

**Channels.** `broadcast` (one; only coordinators post, everyone acknowledges with "Am citit"; receipts list who has *not*
read among on-shift staff), `zone` (one per zone, membership = on-shift staff whose effective zone it is + the zone's
coordinator + the head), `department` (one per department), `incident` (one per task, created on its first assignee:
reporter incl. `fan:<session>`, assignees, zone coordinator; every event is a system message; archived on resolve), `dm`
(1:1 plus the `coordonatori` group). `GET /api/staff/report/night` turns the incident channels into the end-of-night report.

### Routing (`data/staff/routing-rules.json`)

| task type | pool | extras |
|---|---|---|
| `toaleta`, `curatenie` | curatenie | |
| `medical` (always urgent) | medical, skill `prim_ajutor` required | + nearest 1 securitate |
| `copil_pierdut` (always urgent) | securitate, bonus `comunicare_copii` | system message in the zone channel, the neighbour zone channels and the securitate channel |
| `securitate`, `aglomeratie` | securitate | |
| `tehnic` | tehnic, bonus `electrician` | |
| `bar_logistica` | bar_logistica | |
| `altele` | the zone coordinator (then the head) | |

Incidents map as medical→medical, security→securitate, crowd→aglomeratie, lost_person→copil_pierdut,
technical→tehnic, cleanliness→curatenie (→toaleta when the text mentions toilets), other→altele. Severity 3 or an
always-urgent type → `urgent`. **Every `insertIncident`** (MCP `report_incident`, `POST /api/incidents`, simulator)
creates a task fire-and-forget; the incident's `status` / `assigned_to` (assignee names) are kept in sync.

### Assignment (no accept step)
Eligible = on shift at `now()`, status `liber`, active tasks < capacity, right department/skills. Shortlist the 10
nearest by straight line, then score with the real walking distance (lower is better, constants `SCORE` in `dispatch.ts`):

```
score = walking_m × 1.0 + active_tasks × 80 − (same zone ? 60 : 0) − (has a required/bonus skill ? 50 : 0)
```

Normal → the best 1. Urgent → the top 3 at once, plus the zone coordinator as a `coordinator` assignee (doesn't count
against capacity). A worker becomes `ocupat` when active tasks reach capacity.

### Concurrency
- **One critical section**: `withDispatchLock(fn)` is a promise-chain mutex. Every read+write of staff/task state
  (dispatch, resolve, status, GPS, escalation, queue drain) runs inside it, so async DB writes can't interleave.
- **Batches**: reports arriving within `STAFF_BATCH_MS` (300 ms), plus anything pending when the lock is acquired, are
  dispatched together (`POST /api/staff/tasks/batch` forces one batch). Phase 1 scores candidates for every task
  against the same state; phase 2 goes in rank order (urgent, then severity, then `created_at`).
- **Optimistic check**: each staff record has a `version` (bumped on every assignment/release). A task takes a
  candidate only if the version is unchanged and they are still free. Otherwise it's a **concurrency move**:
  `concurrency.conflicted = true`, `moves++`, `lost_to += {staff_id, winning_task_id, at}`, the list is recomputed and
  the task tries the next best person.

### Queue and escalation
- No eligible person left → `in_coada` (priority queue: urgent first, then oldest). Whenever someone becomes free
  (task resolved, break over, shift start detected by the 15 s ticker), they take the first queued task they're eligible
  for within `STAFF_QUEUE_MAX_M` (600 m walking; no limit for urgent). Marked `from_queue`.
- Resolving (`PATCH /api/staff/tasks/:id {status:"rezolvat"}`, or resolving the linked incident) frees every worker,
  archives the incident channel and drains the queue for the freed people.
- The 15 s ticker escalates tasks not resolved within `STAFF_ESCALATE_MIN` (10 min; urgent 5): `escalated = true`, the
  zone coordinator is added (the head coordinator if the zone coordinator is already on it); one more period → head
  coordinator. Each escalation is a system message in the incident channel and in the `coordonatori` group.

### Staff chatbot ("Asistent staff")
`POST /api/staff/assistant {staff_id, session_id, message}` → `{reply, actions[]}` (`apps/server/src/staff/assistant.ts`;
UI pinned at the top of the **Chat** tab, the dashboard's default tab). claude-sonnet-5-5 with tool use, acting as the person picked in
"Scrii ca": `my_status`, `list_tasks`, `get_task`, `create_task` (place/zone name → position, then the normal
dispatcher), `resolve_task` (assignees or coordinators only), `set_my_status`, `find_staff` (walking distance, like the
dispatcher), `read_messages`, `send_message` (membership and broadcast rules enforced by `postMessage`),
`queue_and_report`, `search_procedures` (the KB). Writes go through the same functions as the JSON API, so they take
the dispatch lock. History is in memory per `staff_id:session_id` (4 h idle TTL); the browser keeps its copy in
sessionStorage.

## MCP endpoint for external agents

`POST /api/mcp` (also `/mcp` on the Express port; apps/server/src/mcp.ts) is a stateless Streamable HTTP MCP server so other people's agents
(Claude Managed Agents, the Agent SDK, Claude apps) can use NIBIRU data. It exposes the shared tools
from `src/agent/tools.ts` (same schemas and implementations): `search_events`, `whats_on_now`, `get_poi`,
`find_nearest`, `search_pois`, `search_kb`, `report_incident`. `show_on_map` is left out (it drives our own map UI).
MCP callers have no user position, so location-based tools take image-pixel `x, y`.
If `MCP_TOKEN` is set, clients must send `Authorization: Bearer <MCP_TOKEN>`; otherwise the endpoint is open,
and `report_incident` from it creates real (fan_report) incidents.

On production the site is behind Basic auth; nginx exempts `/api/mcp` and the app checks the bearer token itself.
`agents/nibiru-visitor/` defines a hosted Claude Managed Agent (visitor assistant) that uses this endpoint
(`npm run visitor:agent -w @nibiru/server` to talk to it).

## CCTV layer (simulated)

All cameras, positions and people counts are **simulated**. Code: `packages/shared/cameras/` (grid over the festival
contour, mount points from the official map, FOV projection with obstacle shadows, homography, greedy max-coverage
placement, per-cell owner + backups, blind zones, camera-down simulation, crowd heatmap raster). Data:
`data/cameras/` (`config.json`, generated `cameras.json`, `grid.json`, `coverage_report.json`, `scene.json`,
`snapshot.json`), served by `GET /api/cameras/:name` (read from disk on each request).

UI: `apps/web/src/components/CamerasLayer.tsx` turns the planner into a dashboard layer:
- `useCameras(enabled)` holds all state; the ~3 MB of plan files load the first time the layer is switched on.
- `<CamerasLayers2D>` (inside the ops map), `<CamerasToolbar>` (heatmap, fields of view, blind zones, grid
  owner / quality / count, suggestions, obstacles, mount points; frustums in 3D), `<CamerasLegend>`, `<CamerasPanel>`
  (KPIs + tabs Camere / Aglomerație / Zone oarbe / Sugestii / Date, "⚡ Pică una" and per-camera switches).
- 3D: `cams.overlay` (`components/Cameras3D.ts`) draws the official buildings, cameras, frustums, blind zones and the
  heatmap inside Map3D.
- Same layer on the dashboard ("📹 Camere CCTV" + the Camere tab) and on `/embed/ops` for the app (drawer panel).

Crowd heatmap: density per 5×5 m cell (`densitate_celule_m2`); colour classes in pers/m² from `config.json →
aglomeratie` (lime < 1, green 1–2, yellow 2–3.5, orange 3.5–5 = watch, red ≥ 5 = crowding risk). Hotspots are groups of
red cells. A camera that is down loses its data (gap in the heatmap). `npm run cameras:snapshot` regenerates and checks
the 22:30 headliner scenario.

## Planned: live camera sensor
Real AI crowd analytics from camera feeds (density, speed, bottleneck alerts into this signal engine) is planned in
`docs/PLAN-camera-analytics.md`. The CCTV layer above is its simulated groundwork; no live CV runs yet.
