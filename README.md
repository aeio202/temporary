# NIBIRU Live Copilot

AI layer for the NIBIRU resort app (HACKSTAGE 2026 · Live & Festivals). **One brain, two faces:**

- **Fan app** (`/app`, mobile web): chat assistant (RO/EN) that answers schedule, directions, food and transport questions, opens the map on the right POI, and takes problem reports.
- **Staff dashboard** (`/staff`, desktop): live map with incidents, crowd pressure per zone and AI alerts.
- **The pitch:** every fan message is a sensor. Messages are classified (intent, zone, urgency); spikes per zone raise alerts for the ops team.

```
apps/web             Next.js 16 (App Router) + TS + Tailwind + react-leaflet   (Netlify)
apps/server          Node + Express + TS, runs .ts directly         (Railway)
packages/shared      types + geometry shared by both (plain TS, relative imports)
supabase/migrations  SQL schema
data/                pois.json, zones.json, events.json, kb/*.md (seed sources)
scripts/             dev runner, map stitcher
```

## Setup

1. **Node >= 22.18** (uses Node's built-in TypeScript type stripping; tested on Node 24).
2. `npm install`
3. **Supabase:** create a project, open the SQL editor and run `supabase/migrations/*.sql` (or `supabase db push` with the CLI).
   Project Settings → API: copy the URL, the `anon` key and the `service_role` key.
4. `cp .env.example .env` and fill in:
   - `ANTHROPIC_API_KEY` (server only)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server only)
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (browser, read-only via RLS)
5. `npm run seed` loads zones, POIs, events and the KB into Supabase.
6. `npm run dev` starts the server on :8787 and the web app on :5173 (Next rewrites `/api` to the server).

Open <http://localhost:5173>: `/app` (fan), `/staff` (dashboard), `/staff?demo=1` (demo controls), `/admin/pois` (POI & zone editor).

Without Supabase the fan chat still works from `data/*.json` (writes go to server memory). Without an Anthropic key the chat runs on the offline keyword router and classification on keyword rules.

## Scripts

| command | what |
|---|---|
| `npm run dev` | server + web in watch mode |
| `npm run typecheck` / `npm run build` | typecheck both, `next build` the web app (`apps/web/.next`) |
| `npm run seed` | upsert `data/` into Supabase |
| `npm run simulate` | start the scripted demo timeline on the running server (`-- --speed 2`, `-- --reset`) |
| `python scripts/stitch-map.py` | rebuild the map image from the screenshots in `assets/` |

## Deploy

- **Railway (server):** root = repo, start command `npm run start`, set the server env vars and `CORS_ORIGINS=https://<your-site>.netlify.app`.
- **Netlify (web):** `netlify.toml` at the repo root builds `apps/web` from the root (so workspaces resolve). Netlify detects Next.js automatically. Set `NEXT_PUBLIC_API_URL=https://<railway-app>.up.railway.app` (or `API_PROXY_TARGET` to keep same-origin `/api` via the rewrite) and the `NEXT_PUBLIC_SUPABASE_*` vars.

## Demo

`docs/DEMO.md` has the golden-path checklist. Open `/staff?demo=1` for the hidden simulator panel (start / pause / reset / speed / clock),
or run `npm run simulate -- --speed 2 --reset` against a running server.

## Resilience and known limits

- **Offline fallback:** with no `ANTHROPIC_API_KEY`, or if the API call fails mid-demo, the chat answers through a keyword router over the
  same tools (same map cards, same incident reports). Classification falls back to keyword rules, and alert copy to templates.
- **No Supabase:** the fan app reads `data/*.json` and keeps messages/incidents/alerts in server memory; the dashboard polls instead of using Realtime.
- **No auth on `/admin` and the demo endpoints.** Fine for a hackathon; don't share the admin URL. Fan message text is readable with the anon key (RLS `select` for the dashboard).
- Chat history lives in server memory per session (lost on restart).

## The map

The official map only exists as app screenshots (`assets/`). `scripts/stitch-map.py` stitches them into
`apps/web/public/map/nibiru-map.png` (2414×1363). Leaflet uses `CRS.Simple`; POIs and zones are stored as image
pixels `x,y` (origin top-left) and converted to `[-y, x]` for Leaflet. Nothing is geo-referenced on purpose.
Distances use `PX_TO_M` (default 0.5 m/px, rough).
