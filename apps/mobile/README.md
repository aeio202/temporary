# NIBIRU Live Copilot: mobile app (Expo)

Expo SDK 58 / React Native 0.88. One app, two faces like the website: **Fan** (visitor chat, map, routes, reports)
and **Staff** (ops map, AI alerts, incidents, auto-assigned tasks, staff chat + AI assistant, fan signals).
It talks to the same server as the website (default `https://beacon.andreitutea.com`).

## Run it (Expo Go)
```bash
cd apps/mobile
npm install            # standalone project: NOT part of the root npm workspaces
npx expo start         # scan the QR code with Expo Go (Android) or the Camera app (iOS)
```
Phone and PC on the same Wi-Fi. If that doesn't work (different networks, firewall): `npx expo start --tunnel`.

On first launch the app asks for the **site's username and password** (the nginx Basic auth). They are checked
against `/api/health` and stored on the phone with `expo-secure-store`. "Alt server…" points it to another server
(e.g. a local `http://<PC-IP>:5173`).

## How it is built
- **Native screens** (`src/screens`): login, home, fan chat (SSE streaming via `expo/fetch`), staff tabs.
- **Maps in a WebView** (`src/components/MapWebView.tsx`): the website's `/embed/map` (fan 3D/2D map, search,
  filters, "Mergi la" routes, position) and `/embed/ops` (staff ops map). Same code as the web, so the cubes and
  animations stay identical. Page ↔ app messages: `apps/web/src/lib/bridge.ts`.
- **Shared code**: `packages/shared/*` (types, geo, UI strings) is bundled by Metro (`metro.config.js`).
- Staff data is polled (`src/lib/staff.ts`): incidents/alerts every 4 s, staff ops 4 s, channels 3 s, messages 2 s.

## Checks
```bash
npx tsc --noEmit -p .
npx expo export --platform android   # Metro bundle
npx expo-doctor
```
