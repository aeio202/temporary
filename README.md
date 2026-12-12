# NIBIRU Live Copilot

AI ops dashboard for the **staff** of the NIBIRU resort and festival in Costinești (HACKSTAGE 2026 · Live & Festivals).
Live at **https://beacon.andreitutea.com** (behind a login) and as an Expo app for phones (`apps/mobile`).

- **Live map** on the official NIBIRU 2026 map, 2D or 3D with the official buildings: crowd pressure per zone, AI alerts,
  open incidents, where every staff member is and who is walking to which task.
- **AI alerts:** fan messages are sensors. Each one is classified (intent, zone, urgency); spikes per zone raise alerts
  with explainable evidence and a suggested action.
- **Auto-assigned tasks:** every incident goes to the nearest free person of the right department (walking distance,
  skills, workload), with concurrency handling, a queue and escalation to the coordinators.
- **Staff chat + AI assistant:** zone / department / incident channels, broadcasts with "Am citit" receipts, DMs, and an
  assistant (claude-sonnet-5-5) that answers and acts: reports problems, resolves tasks, finds free colleagues, announces.
- **CCTV layer (simulated):** camera coverage, blind zones, camera-down simulation and a crowd-density heatmap on the map.

The fan app (`/app`: visitor chat + fan map) was removed on 12 Dec 2026; the staff side has its own assistant.

```
apps/web             Next.js 16 (App Router) + TS + Tailwind v4 + react-leaflet + three.js
apps/server          Node + Express 5 + TS, runs .ts directly (Node type stripping)
apps/mobile          Expo SDK 58 / React Native 0.88 staff app (standalone, not in the npm workspaces)
packages/shared      types, geometry, zone pressure, A* routing, UI strings, cameras/ (CCTV planner + heatmap)
supabase/migrations  SQL schema (tables, FTS search_kb(), RLS, Realtime)
data/                pois, zones, events, kb/*.md, walkgrid.bin, staff/ (mock staff), cameras/ (simulated CCTV plan)
agents/              Claude Managed Agent definition (nibiru-visitor) that uses the MCP endpoint
scripts/             dev runner, walk-grid builder, mock schedule / staff generators, cameras/ (plan + heatmap)
docs/                ARCHITECTURE.md (design decisions), DEMO.md (golden path), PLAN-camera-analytics.md (live CV plan)
```

## Pages

| path | what |
|---|---|
| `/` | the staff ops dashboard · `/?demo=1` adds the hidden simulator panel · `/?tab=cameras` opens the CCTV tab |
| `/embed/ops` | the ops map (with the CCTV layer) for the mobile app's WebView |
| `/map3d` | standalone 3D map test with a route picker |
| `/api/mcp` | MCP endpoint for external agents (Bearer `MCP_TOKEN`) |

Old links keep working: `/staff` and `/staff/cameras` redirect to `/` (`/?tab=cameras`).

**The dashboard.** Header with KPIs (open incidents, active alerts, average response time, messages/min, top intents) and
the festival clock. The map toolbar switches **2D / 3D** and the **📹 Camere CCTV** layer. Right panel tabs:
**Chat** (default: channels + the 🤖 AI assistant, "Scrii ca" picks who you are) · **Alerte** · **Incidente** ·
**Sarcini** · **Camere** · **Semnale**. Click on the map = new incident (with the CCTV grid shown: the cell's details).

## Setup

1. **Node >= 22.18** (Node's built-in TypeScript type stripping; tested on Node 24). Python 3 + Pillow + numpy only for the map scripts.
2. `npm install`
3. **Supabase:** create a project, open the SQL editor and run `supabase/migrations/*.sql` (or `supabase db push` with the CLI).
   Project Settings → API: copy the URL, the `anon` key and the `service_role` key.
4. `cp .env.example .env` (single file at the repo root, read by both apps) and fill in:
   - `ANTHROPIC_API_KEY` (server only)
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server only)
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (browser, read-only via RLS)
   - optional `MCP_TOKEN` (protects `/api/mcp`)
5. `npm run seed` loads zones, POIs, events and the KB into Supabase.
6. `npm run dev` starts the server on :8787 and the web app on <http://localhost:5173> (Next rewrites `/api` to the server).

Without Supabase the dashboard works from `data/*.json` (writes go to server memory, the dashboard polls instead of
Realtime). Without an Anthropic key, classification runs on keyword rules, alert copy on templates, and the staff
assistant is off.

## Scripts

| command | what |
|---|---|
| `npm run dev` | server + web in watch mode |
| `npm run typecheck` / `npm run build` | typecheck both, `next build` the web app |
| `npm run seed` | upsert `data/` into Supabase (idempotent) |
| `npm run simulate` | start the scripted demo timeline on the running server (`-- --speed 2 --reset`) |
| `npm run staff:demo` | staff dispatch scenarios a–i (in memory, demo clock, assertions) |
| `npm run cameras:build` | rebuild the simulated CCTV plan (`data/cameras/`) from the official map geometry |
| `npm run cameras:snapshot` | rebuild the crowd snapshot for the heatmap, then check it |
| `npm run cameras:import` | re-import the official map geometry (`data/cameras/official-map.json`) |
| `npm run visitor:agent -w @nibiru/server` | talk to the hosted visitor agent (needs `NIBIRU_AGENT_ID` / `NIBIRU_ENV_ID` / `NIBIRU_VAULT_ID`) |
| `python scripts/build-walkgrid.py` | rebuild `data/walkgrid.bin` from the map image (`--preview out.png --route x1,y1,x2,y2`) |
| `python scripts/gen-events.py` / `gen-staff.py` | regenerate the mock schedule / mock staff |

## Mobile app (Expo)

`apps/mobile` is the dashboard for phones: login (the site's credentials), then Staff with bottom tabs Hartă · Alerte ·
Incidente · Sarcini · Chat · Semnale. The map tab is `/embed/ops` in a WebView (with **📹 Camere** and a **📊 Panou**
drawer). Run it with `cd apps/mobile && npm install && npx expo start`, then scan the QR code with Expo Go
(`--tunnel` if the phone is on another network). Details in `apps/mobile/README.md`.

## Deploy (current: one VPS)

- Ubuntu 24.04 VPS, code in `/opt/beacon` (clone of `main`), `.env` next to it (root only).
- **pm2** runs `beacon-api` (Express, :8787) and `beacon-web` (`next start`, 127.0.0.1:5173), restarted on boot.
- **nginx** serves `beacon.andreitutea.com` with Let's Encrypt HTTPS (auto-renew) and:
  - HTTP Basic auth on the whole site (credentials shared privately), **except `/api/mcp`**, which checks the
    `MCP_TOKEN` bearer itself;
  - rate limits per IP: AI chat endpoints (`/api/chat`, `/api/staff/assistant`) 10/min, staff chat posts 30/min,
    everything else 20 req/s;
  - gzip for proxied JSON / JS / CSS (the CCTV plan files shrink ~10×); dotfiles blocked.
- **ufw** allows only 22 / 80 / 443 (8787 stays private). **fail2ban** bans an IP for 1 h after 5 failed logins in
  10 min, on the website and on SSH.
- Update: `ssh root@<vps> "cd /opt/beacon && git pull && npm ci && npm run build && pm2 restart all"`.

The repo also has a Netlify (`netlify.toml`, web) + Railway (server) setup; it was never used.

## Demo

`docs/DEMO.md` has the golden-path checklist. Open `/?demo=1` for the simulator panel (start / pause / reset / speed /
clock), or run `npm run simulate -- --speed 2 --reset` against a running server.

## Status and known limits

- Supabase migration run and seeded (12 zones / 182 POIs / 48 events / 36 KB chunks); RLS and Realtime verified.
- **Mock / simulated data** (labelled in the UI): line-up and set times, bus times, prices, some procedures (`[MOCK]` in
  `data/kb/*.md`), the 51 staff members, the CCTV plan and its crowd snapshot, the simulator's fan traffic.
- Staff chat, tasks and assistant history live in the API server's memory: a restart (or a deploy) clears them.
- POI positions are estimates; fix one by editing `x`/`y` (image pixels) in `data/pois.json`, then `npm run seed`.
- The 3D view is heavy on low-end phones (official buildings + shadows).
- `/map3d` and the demo endpoints have no extra auth beyond the site login.
- **Rotate the Anthropic and Supabase service-role keys and the VPS root password** after the hackathon: they were
  shared in a chat transcript. `.env` is gitignored and was never committed.

## The map

The base map is the official NIBIRU 2026 map from nibiru.net/harta, saved as `apps/web/public/map/nibiru-map-2026.webp`
(3840×2016). Leaflet uses `CRS.Simple`; POIs and zones are image pixels `x,y` (origin top-left), converted to `[-y, x]`.
Distances are walking distances along the route grid × `PX_TO_M` (0.338 m/px).

The 3D view (`apps/web/src/components/Map3D.tsx`) drapes the same image on the ground and adds the **official buildings,
planets and trees** at their real footprint and height (`data/cameras/scene.json`, imported from the official map's
geometry; `components/officialBuildings3D.ts`). Cubes guessed from the image colours are only the fallback.
Map data © NIBIRU; background © OpenStreetMap contributors (ODbL), as in the official widget.

## Next feature (planned)

Live AI crowd analytics from real camera feeds: see `docs/PLAN-camera-analytics.md`. Today's CCTV layer is a simulated
plan and snapshot; the live CV pipeline is not implemented.
