# Demo — golden path (~60–80 s, simulator at 2×)

**Setup (before going on stage)**
- [ ] One-time: migration run in Supabase, `npm run seed` done, POI positions checked (see README → Status).
- [ ] `npm run dev` running (or the Railway + Netlify deploy), `/api/health` shows `supabase: true, anthropic: true`.
- [ ] Laptop: `/staff?demo=1` full screen. Phone: `/app` (same session for the whole demo).
- [ ] Demo panel → **↺ Reset** (deletes simulated rows, clock back to Saturday 22:30). Use **Șterge tot** only to wipe test data.
- [ ] Phone: tap **📍 Sunt aici → la Arena**. Chip shows "NIBIRU Arena".
- [ ] Backup: if the venue wifi dies, the chat falls back to the offline keyword router (same tools, same map cards).

**The run** (at 2× the scripted 3-minute timeline takes 90 s; alerts also appear on the engine's 30 s tick — hit **⚡ Semnale** to force one)

| t | who | action | what the audience sees |
|---|---|---|---|
| 0s | laptop | Demo panel → set **2×**, then **▶ Start** | Calm map, KPIs ticking, "Semnale fani" feed filling |
| 5s | phone | Chip **🎶 Ce e acum?** | Streaming answer: Alan Walker on the Arena, Topic on Central Stage, real times from the schedule |
| 12s | phone | Chip **🚻 Toaletă aproape** | Answer + inline map card: you (blue dot), Toalete — Arena, walking route along the alleys, "158 m · 2 min" |
| 18s | phone | Tap the card | Full-screen official map with the route. Optional: tap **3D** for the 3D view (only the route + destination highlighted; tap e.g. **🚻 Toalete** in the filter bar to show more) |
| ~35s | laptop | Food Corner turns red | **Alert "WATER · Food Corner"**: "18 întrebări despre apă… în 5 min" + suggested action (send N people from the calmest zone) |
| ~40s | phone | Type **"e cineva leșinat lângă bar"** | Bot says call 112, files the report, shows the nearest medical point; on the laptop a 🚑 marker pulses and a MEDICAL alert appears |
| ~50s | laptop | Click **Asignează → Echipa Medicală**, then **Rezolvă** | KPI "Timp mediu răspuns" updates |
| ~55–78s | laptop | Clock jumps to **02:45**, bus surge | **TRANSPORT SURGE** pulse at the bus stop: "Trimite 4 oameni … la Stația de autobuz; cere o cursă suplimentară" |
| ~65s | phone | Chip **🚌 Autobuz** | "Ultima cursă spre Constanța 03:30" + map card to the bus stop |
| ~80s | — | Pitch line | "Fan messages are sensors. One brain, two faces." |

**Talking points**
- Answers are grounded: the agent calls tools over structured data (schedule, POIs) and only uses retrieval (Postgres FTS) for free text. It never invents set times. See `docs/ARCHITECTURE.md`.
- Alerts are explainable: deterministic thresholds decide; Haiku only writes the copy. Evidence is shown on every alert.
- Plugs into the existing NIBIRU app: same map, same POI legend, chat + dashboard as add-ons.

**What's mocked** (say it if asked)
- Line-up and set times (fictional), bus/train times, prices, some procedures (`[MOCK]` in `data/kb/*.md`).
- Free water points (not on the official map), user positions (tap / presets), simulated crowd traffic.
- The map image is stitched from app screenshots; POI positions are estimates from the screenshots.
- Routes are computed from the map image's colours (walk grid), and distances use a rough 0.5 m/px scale.
- The 3D view is generated from our 2D map (extruded stalls, procedural trees); it is not the official 3D model.
