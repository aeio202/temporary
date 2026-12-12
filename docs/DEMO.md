# Demo — golden path (~90 s, simulator at 2×)

**Setup (before going on stage)**
- [ ] `/api/health` shows `supabase: true, anthropic: true` (live site, or `npm run dev` locally).
- [ ] Laptop: `https://beacon.andreitutea.com/?demo=1` full screen, logged in. Default tab is **Chat**.
- [ ] Phone: Expo app (`cd apps/mobile && npx expo start`, scan with Expo Go), logged in → **Staff** → **Hartă**.
- [ ] Demo panel → **↺ Reset** (deletes simulated rows, clock back to Saturday 22:30). Use **Șterge tot** only to wipe test data.
- [ ] Optional reset of staff state (tasks, chat): restart the API, or `POST /api/staff/reset`.
- [ ] "Scrii ca" = **Andreea Ciobanu · coordonator șef** on the laptop.

**The run** (at 2× the scripted 3-minute timeline takes 90 s; alerts also appear on the engine's 30 s tick — hit **⚡ Semnale** to force one)

| t | where | action | what the audience sees |
|---|---|---|---|
| 0s | laptop | Demo panel → **2×**, **▶ Start** | Calm map, KPIs ticking, staff dots on the map, **Semnale** feed filling |
| ~10s | laptop | Chat tab → **🤖 Asistent staff** → "Cine e liber la Medical lângă Arena?" | The 3 nearest free medics with walking distance |
| ~20s | laptop | "Raportează: cineva a leșinat în fața scenei de la Arena" | Urgent task created and auto-assigned (3 medics + 1 security + zone coordinator); dashed lines from each worker to the spot; 112 reminder |
| ~30s | laptop | **Sarcini** tab | The task with who got it and why (distance, skill), concurrency / queue / escalation badges |
| ~35s | laptop | Food Corner turns red | **Alert "WATER · Food Corner"**: evidence ("18 întrebări despre apă… în 5 min") + suggested action |
| ~45s | laptop | Map toolbar → **📹 Camere CCTV**, then **Camere** tab → **Aglomerație** | Crowd heatmap; ⚠ hotspot "Central Stage · până la 6,2 pers/m²" |
| ~55s | laptop | **Camere** → **⚡ Pică una** | Coverage drops (67,4% → 67,0%), the lost ground turns red, backup cameras take over cells |
| ~65s | laptop | **3D** | Official buildings, the selected camera's frustum and the heatmap on the ground |
| ~70s | phone | **Hartă** → **📹 Camere** → **📊 Panou** | Same layer and panel on the phone; **Chat** tab: the incident channel with the system timeline |
| ~80s | laptop | Clock jumps to **02:45**, bus surge | **TRANSPORT SURGE** pulse at the bus stop with a suggested action |
| ~90s | — | Pitch line | "Every message and every camera is a sensor. One dashboard for the whole staff." |

**Talking points**
- Dispatch has no accept step: nearest free person of the right department by walking distance, workload and skills;
  urgent cases go to 3 people at once plus the coordinator; concurrency is tagged and counted; nobody free → queue;
  not resolved in time → escalation.
- Alerts are explainable: deterministic thresholds decide; Haiku only writes the copy. Evidence is shown on every alert.
- The assistant acts through the same functions as the UI (same rules: only coordinators broadcast, only assignees or
  coordinators resolve).
- External agents can use the same data through the MCP endpoint (`/api/mcp`).

**What's mocked** (say it if asked)
- Line-up and set times, bus/train times, prices, some procedures (`[MOCK]` in `data/kb/*.md`).
- The 51 staff members and their positions, the simulated fan traffic.
- The whole CCTV layer: camera positions, coverage and the crowd snapshot are simulated on the official map's geometry.
- POI positions are estimates; distances use a rough 0.338 m/px scale.
