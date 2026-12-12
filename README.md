# NIBIRU Live Copilot

AI ops layer for the NIBIRU resort (HACKSTAGE 2026 · Live & Festivals), for the **staff**:

- **Staff dashboard** (`/`, desktop + the Expo app in `apps/mobile`): live map (2D / 3D with the official buildings) with
  incidents, crowd pressure per zone, AI alerts, auto-assigned tasks, staff chat + AI assistant, and the **CCTV layer**
  (simulated camera plan: coverage, blind zones, camera-down simulation, crowd density heatmap).
- **Signals:** fan messages (from the simulator, or external agents through the MCP endpoint's tools) are classified
  (intent, zone, urgency); spikes per zone raise alerts for the ops team.
- The fan app (`/app`, visitor chat + fan map) was removed on 12 Dec: the staff side has its own AI assistant.

```
apps/web             Next.js 16 (App Router) + TS + Tailwind v4 + react-leaflet + three.js (3D test)   (Netlify)
apps/server          Node + Express 5 + TS, runs .ts directly (Node type stripping)                    (Railway)
packages/shared      types, geometry, zone pressure, A* routing (plain TS, imported by relative path)
supabase/migrations  SQL schema (tables, FTS search_kb(), RLS, Realtime)
data/                pois.json, zones.json, events.json, kb/*.md (seed sources), walkgrid.bin (routing grid)
scripts/             dev runner, map stitcher, walk-grid builder, mock schedule generator
docs/                ARCHITECTURE.md (design decisions), DEMO.md (golden path), PLAN-camera-analytics.md (next feature, plan only)
```

## Status (handoff)

**Done and verified locally**
- All 9 build phases, plus: Vite replaced by Next.js 16, walking routes along the alleys, experimental 3D map
  (category filter bar with names, place-name labels), ← home buttons on `/app`, `/staff`, `/map3d`. The `/admin/pois` editor was removed.
- Live chat agent (`claude-sonnet-5-5`) with the real API key: parallel tool calls, streaming through the Next `/api` rewrite, map cards with routes.
- Haiku classification call works; keyword fallbacks for chat, classification and alert copy.
- Staff dashboard, signal engine and the full 3-minute simulator (verified with the in-memory store and polling).

**Not yet verified / open items**
1. ~~Supabase migration not run~~ **Done (12 Dec):** migration run, `npm run seed` loaded 12 zones / 182 POIs / 48 events / 36 KB chunks.
   Verified against the real project: `search_kb()` full-text ranking, anon read allowed / anon write refused (RLS), Realtime
   (fan_messages, incidents, alerts) on the anon key, and the full simulator (76/76 messages, 3 alerts with Haiku-written copy).
2. **POI positions** are estimates from the screenshots. To fix one, edit its `x`/`y` (image pixels) in `data/pois.json`, then run `npm run seed`.
3. **Deploy** (Netlify + Railway) is configured but has never been run.
4. **3D view** is a test: tested on desktop Chrome only, not on phones (shadows + ~10k instanced meshes may be heavy).
5. Chat latency: ~7–8 s to the first tool call with `effort: "low"`; worth watching on stage.
6. **Rotate the Anthropic and Supabase service-role keys** after the hackathon: they were shared in a chat transcript. `.env` is gitignored and was never committed.

## Setup

1. **Node >= 22.18** (Node's built-in TypeScript type stripping; tested on Node 24). Python 3 + Pillow + numpy only for the map scripts.
2. `npm install`
3. **Supabase:** create a project, open the SQL editor and run `supabase/migrations/*.sql` (or `supabase db push` with the CLI).
   Project Settings → API: copy the URL, the `anon` key and the `service_role` key.
4. `cp .env.example .env` (single file at the repo root, read by both apps) and fill in:
   - `ANTHROPIC_API_KEY` (server only)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server only)
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (browser, read-only via RLS)
5. `npm run seed` loads zones, POIs, events and the KB into Supabase.
6. `npm run dev` starts the server on :8787 and the web app on :5173 (Next rewrites `/api` to the server).

Pages at <http://localhost:5173>:

| path | what |
|---|---|
| `/` | the staff ops dashboard · `/?demo=1` adds the hidden simulator panel · `/?tab=cameras` opens the CCTV layer (old `/staff` links redirect here) |
| `/embed/ops` | the ops map (with the CCTV layer) for the mobile app's WebView |
| `/map3d` | standalone 3D map test with a route picker |

Without Supabase the dashboard works from `data/*.json` (writes go to server memory). Without an Anthropic key classification runs on keyword rules and the staff assistant is off.

## Scripts

| command | what |
|---|---|
| `npm run dev` | server + web in watch mode |
| `npm run typecheck` / `npm run build` | typecheck both, `next build` the web app (`apps/web/.next`) |
| `npm run seed` | upsert `data/` into Supabase (idempotent) |
| `npm run simulate` | start the scripted demo timeline on the running server (`-- --speed 2 --reset`) |
| `python scripts/build-walkgrid.py` | rebuild `data/walkgrid.bin` from the map image (`--preview out.png --route x1,y1,x2,y2` to check routes) |
| `python scripts/gen-events.py` | regenerate the mock schedule `data/events.json` |
| `python scripts/gen-staff.py` | regenerate the mock staff `data/staff/{coordinators,employees}.json` |
| `npm run staff:demo` | staff chat + task dispatch scenarios (in memory, demo clock, assertions); API in `docs/ARCHITECTURE.md` → "Staff chat & dispatch" |

## CCTV planner and the official 3D buildings
`/staff/cameras` (link **📹 Camere** on `/staff` and in the mobile app): a SIMULATED camera plan on the official map:
coverage, blind zones, camera-down simulation and the crowd density heatmap. Data in `data/cameras/`, code in
`packages/shared/cameras/`; `npm run cameras:build` rebuilds the plan, `npm run cameras:snapshot` the heatmap (with checks).
The official map geometry (`data/cameras/scene.json`) also gives every 3D map its buildings, planets and trees at their
real size (`apps/web/src/components/officialBuildings3D.ts`); the cubes guessed from the map image are only the fallback.

## Mobile app (Expo)
`apps/mobile`: the whole site as a phone app (fan + staff), Expo SDK 58. `cd apps/mobile && npm install && npx expo start`, then scan the QR code with Expo Go. Details in `apps/mobile/README.md`.

## Deploy

- **Railway (server):** root = repo, start command `npm run start`; set the server env vars and `CORS_ORIGINS=https://<your-site>.netlify.app`.
  The signal engine and simulator need this long-running process (that's why the API isn't Next serverless routes).
- **Netlify (web):** `netlify.toml` builds `apps/web` (Next.js is detected automatically). Set `NEXT_PUBLIC_SUPABASE_*` and either
  `NEXT_PUBLIC_API_URL=https://<railway-app>.up.railway.app` (browser calls Railway directly, CORS) or `API_PROXY_TARGET` (same-origin `/api` via the rewrite).

## Demo

`docs/DEMO.md` has the golden-path checklist. Open `/?demo=1` for the simulator panel (start / pause / reset / speed / clock),
or run `npm run simulate -- --speed 2 --reset` against a running server.

## Resilience and known limits

- **Offline fallback:** with no `ANTHROPIC_API_KEY`, or if the API call fails mid-demo, the chat answers through a keyword router over the
  same tools (same map cards, same incident reports). Classification falls back to keyword rules, and alert copy to templates.
- **No Supabase:** the fan app reads `data/*.json` and keeps messages, incidents and alerts in server memory; the dashboard polls instead of using Realtime.
- **No auth on `/map3d` and the demo endpoints.** Fine for a hackathon; don't share those URLs. Fan message text is readable with the anon key (RLS `select` for the dashboard).
- Chat history lives in server memory per session (lost on restart).
- Routes come from the map image's colours, so a few go along the street outside the tree line (e.g. Str. Emil Costinescu on the east side).

## The map

The base map is the official NIBIRU 2026 map from nibiru.net/harta (v2), saved as
`apps/web/public/map/nibiru-map-2026.webp` (3840×2016). Leaflet uses `CRS.Simple`; POIs and zones are stored as image
pixels `x,y` (origin top-left) and converted to `[-y, x]` for Leaflet. `assets/` keeps the old app screenshots for reference only.
Distances are walking distances along the route grid × `PX_TO_M` (default 0.338 m/px, rough).

The 3D view (`apps/web/src/components/Map3D.tsx`) is generated from the same image: the map is draped on the ground,
pink/purple stall areas are extruded into buildings and tree areas into instanced trees. It is not the official OMNIS 3D model.
By default it highlights only the route and the destination chosen in the chat; a filter bar (icon + name, RO/EN) shows
other categories, and place names appear as labels (overlapping or far-away labels are hidden; zoom in for more).

## Next feature (planned)

AI crowd analytics from camera feeds: see `docs/PLAN-camera-analytics.md` (Option C, decisions log in §0). Not implemented;
waiting for the footage hand-over.
