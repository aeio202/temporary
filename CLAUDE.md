# Conventions (NIBIRU Live Copilot)

Hackathon demo, 24h. Prefer fewer, working features. Keep the app runnable after every change.
The product is the **staff** dashboard (`/`, plus the Expo app). The fan app (`/app`) and its chat were removed on 12 Dec 2026.

## Stack (don't change without asking the team)
- npm workspaces: `apps/web` (Next.js 16 App Router + React 19 + TS + Tailwind v4 + react-leaflet), `apps/server` (Express 5 + TS).
- Supabase (Postgres + Realtime). Anthropic via `@anthropic-ai/sdk`: `claude-sonnet-5-5` staff assistant, `claude-haiku-5-5` classification and alert copy.
- `apps/mobile`: Expo SDK 58 app (React Native 0.88), **standalone** (not in the npm workspaces: own `node_modules`, own React). Native staff screens + the ops map in a WebView (`/embed/ops`). Deps: expo, react-native-webview, expo-secure-store, react-native-safe-area-context, expo-constants. See `apps/mobile/README.md`.
- Approved extra dependencies: `three` (+ `@types/three`) for the 3D view, `@turf/turf` (CCTV planner), `@modelcontextprotocol/sdk` (MCP endpoint).
- Approved for the planned camera feature, **offline Python scripts only** (`scripts/cv/`): opencv-python, numpy, torch, ultralytics, DM-Count weights. See `docs/PLAN-camera-analytics.md` (decisions log §0) before working on cameras.
- **Ask before adding dependencies.** No dotenv (`process.loadEnvFile`), no tsx (Node runs `.ts` directly).

## Code rules
- Web pages live in `apps/web/src/views/*` (not `src/pages`: that name is reserved by Next). Routes in `src/app/**/page.tsx` load them with `next/dynamic` + `ssr: false` (Leaflet needs `window`).
- In the browser, `/api/*` is same-origin: Next rewrites it to the Express server (`API_PROXY_TARGET`, default :8787). Set `NEXT_PUBLIC_API_URL` to call a remote server directly.
- Server TS must be *erasable* (Node type stripping): no `enum`, no namespaces, no parameter properties; use `import type`; **relative imports end in `.ts`**.
- Shared code lives in `packages/shared/*.ts` and is imported by relative path from both apps.
- Walking routes: `packages/shared/route.ts` (A*) over `data/walkgrid.bin`. Rebuild the grid with `python scripts/build-walkgrid.py` whenever the map image changes.
- 3D view (`apps/web/src/components/Map3D.tsx`, three.js): keep it lazy-loaded (`React.lazy`) so three.js never lands in the main bundle. Buildings come from `data/cameras/scene.json` (official geometry).
- CCTV layer: `apps/web/src/components/CamerasLayer.tsx` (+ `packages/shared/cameras/`). Everything in it is simulated: keep the "simulat" labels.
- Coordinates are **image pixels** `{x, y}` on `apps/web/public/map/nibiru-map-2026.webp` (official map 2026, 3840×2016), origin top-left. Convert to Leaflet with `toLatLng` (`[-y, x]`). Zones are `[[x,y],...]`.
- Secrets: `ANTHROPIC_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are server-only. The browser only gets `NEXT_PUBLIC_*` vars (anon key, read-only via RLS). All writes go through the server API.
- Times are `timestamptz`; display in `Europe/Bucharest`. "Now" for schedule logic comes from `apps/server/src/clock.ts` (demo clock, overridable).
- UI copy is Romanian first (`packages/shared/strings.ts`, `apps/web/src/lib/i18n.ts`).
- Mock data must be labelled as mock (`data/kb/*.md` headers, `simulated` flag in DB rows).

## Checks
`npm run typecheck && npm run build` before every commit. Commit after each phase.
