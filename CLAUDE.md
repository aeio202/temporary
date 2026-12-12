# Conventions (NIBIRU Live Copilot)

Hackathon demo, 24h. Prefer fewer, working features. Keep the app runnable after every change.

## Stack (don't change without asking the team)
- npm workspaces: `apps/web` (React 19 + Vite + TS + Tailwind v4 + react-leaflet), `apps/server` (Express 5 + TS).
- Supabase (Postgres + Realtime). Anthropic via `@anthropic-ai/sdk`: `claude-sonnet-5-5` chat agent, `claude-haiku-5-5` classification and alert copy.
- **Ask before adding dependencies.** No router lib (tiny router in `apps/web/src/router.tsx`), no dotenv (`process.loadEnvFile`), no tsx (Node runs `.ts` directly).

## Code rules
- Server TS must be *erasable* (Node type stripping): no `enum`, no namespaces, no parameter properties; use `import type`; **relative imports end in `.ts`**.
- Shared code lives in `packages/shared/*.ts` and is imported by relative path from both apps.
- Coordinates are **image pixels** `{x, y}` on `apps/web/public/map/nibiru-map.png`, origin top-left. Convert to Leaflet with `toLatLng` (`[-y, x]`). Zones are `[[x,y],...]`.
- Secrets: `ANTHROPIC_API_KEY` and `SUPABASE_SERVICE_ROLE_KEY` are server-only. The browser only gets `VITE_*` vars (anon key, read-only via RLS). All writes go through the server API.
- Times are `timestamptz`; display in `Europe/Bucharest`. "Now" for schedule logic comes from `apps/server/src/clock.ts` (demo clock, overridable).
- UI copy is Romanian first, English via the toggle (`apps/web/src/lib/i18n.ts`).
- Mock data must be labelled as mock (`data/kb/*.md` headers, `simulated` flag in DB rows).

## Checks
`npm run typecheck && npm run build` before every commit. Commit after each phase.
