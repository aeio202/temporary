# Plan: AI crowd analytics from camera feeds

Status: **plan only** for the live CV pipeline. Since 12 Dec a **simulated** CCTV layer exists in the dashboard
(camera plan, coverage, blind zones, camera-down simulation, crowd heatmap from a simulated snapshot; see
`docs/ARCHITECTURE.md` → "CCTV layer"). The live pipeline below would feed real counts into it.

**Goal.** Add a computer-vision sensor to the staff dashboard: a crowd heatmap on the map, people count and density per
zone, and bottleneck ("dop") detection. Bottleneck alerts flow into the **existing** signal engine next to fan-message
signals. The pitch stays the same: *one system, many sensors (fan messages + cameras + staff reports) → one ops dashboard.*

**Hard constraint.** We have no NIBIRU footage. Everything is built on public clips from other venues, so the demo must
never pretend those clips were filmed at NIBIRU.

---

## 0. Decisions log

| # | Question | Decision |
|---|---|---|
| 1 | Venue strategy | **Option C (hybrid)**, including NIBIRU zone scores (task B4) |
| 2 | Pre-hackathon work allowed? | **Yes**: footage, calibration, CV processing and app code can be prepared before 7 Dec |
| 3 | Calibration tool | **Hidden web page** `/staff/calibrate` (not linked anywhere), see §4 |
| 4 | Python packages (opencv-python, numpy, torch, ultralytics, DM-Count weights) | **Approved** (offline scripts only; web/server get no new dependencies) |
| 5 | Footage and its licences (incl. non-commercial CroHD/MOT20) | **Pending**: the team lead provides the footage later; criteria in §2 stay as the checklist, licences are recorded in the manifest when it arrives |
| 6 | Hand-tuned build-up if no clip shows a jam forming | **Accepted**: marked `"counter": "tuned"` and disclosed if asked |
| 7 | Number of cameras (4 or 5) | **Open** until the footage is provided |

---

## 1. Venue strategy: **Option C (hybrid)**, built in two stages

> **Decision (confirmed by the team):** Option C, including the NIBIRU zone scores (task B4). B4 stays the last task
> and the only one we cut if time runs out.

| | A. Dedicated demo venue | B. Virtual cameras on NIBIRU | C. Hybrid |
|---|---|---|---|
| Honesty in front of the jury | ✅ footage shown where it "lives" | ❌ an entrance clip projected onto NIBIRU's Acces Est is a misrepresentation that a juror can expose with one question | ✅ projection only on the demo venue; NIBIRU receives *zone scores* labelled "simulat" |
| Technical correctness | ✅ homography maps camera ground → a map we drew to match the clip | ❌ the clip's ground geometry has nothing to do with NIBIRU's; a homography would be fiction | ✅ same as A |
| Visual impact | Good: real video, real heat on a map | Highest: everything on one map | High: real projection on the demo venue, plus "one system" on the NIBIRU map |
| Time | ~base | ~base − 2 h (no extra map) | A + ~2 h |

**Why C.** A is the honest, technically real showcase: pixels from the video land on a map where they belong. The small
NIBIRU add-on keeps the pitch story ("one dashboard for every sensor") without lying. NIBIRU zones only receive an
aggregated camera score, badged **📷 simulat**, never projected pixels.

**Staging.** Build A first; it is the must-have. The NIBIRU zone scores (B4 in §11) come last: in scope, and the
first thing cut if time runs out.

---

## 2. Footage selection

> **Status:** the footage will be **provided by the team lead** at a later date (decision 5). This section is the
> checklist to accept or reject each provided clip, and the source list below is reference only. The number of cameras
> (4 or 5) is decided once the clips are in (decision 7).

### Criteria (all must hold)
- **Static and elevated** camera: CCTV-like or a building/pole/hovering-drone view. No handheld, no pans or zooms, no
  aftermovies, no moving drones. A homography assumes a fixed camera; any camera motion breaks both projection and optical flow.
- **Ground visible**: at least 4 identifiable ground points for calibration (lane markings, barrier corners, tiles).
- **Density range** across the set: at least one calm clip, one dense clip and one clip where a crowd *builds up and
  slows down* (the bottleneck story). The build-up clip is the hardest to find; search for it first.
- **Lighting**: prefer day or well-lit night. A night clip only if it is bright (dark footage collapses detection quality).
- **Duration**: ≥ 30 s usable. We cut 30–90 s loops.
- **Resolution**: ≥ 720p source; we deliver 720p.
- **People not identifiable at a glance** (elevated, wide shots). It reduces privacy concerns, and we never do face or identity processing anyway.

### Sources and licences (⚠ verify each licence on the source page before download; record it in the manifest)

| Source | Content | Licence (as we understand it) | Use |
|---|---|---|---|
| **CroHD** (Head Tracking 21, motchallenge.net) | very dense crowds, elevated, 1920×1080, head boxes | CC BY-NC-SA 3.0 (non-commercial, share-alike, attribution) | dense + bottleneck candidates; ground-truth heads let us sanity-check counts |
| **MOT20** (motchallenge.net) | dense pedestrian scenes, static elevated, 1920×1080 | CC BY-NC-SA 3.0 | dense / medium |
| **VSCrowd** (Hugging Face) | 634 videos, many surveillance views | MIT per the brief (verify on the dataset card) | widest choice, easiest licence |
| **FDST** | 100 videos, 13 scenes, fixed cameras | research / academic use (terms unclear, verify) | backup only |
| **DroneCrowd** | drone footage | research use (verify) | only if hovering (static), otherwise excluded |
| **Pexels** | stock "crowd top view", "festival entrance" | Pexels License: free incl. commercial, no attribution, no misleading depiction of people | festival look (stage front, bar) |
| **Pixabay** | stock clips | Pixabay Content License: similar to Pexels | same |
| **Mixkit** | stock clips | Mixkit free licence (check the per-item terms) | same |
| **Coverr** | stock clips | Coverr licence: free incl. commercial | same |
| **Uppbeat** | mainly a **music** library | music licence | probably no usable video; skip unless a clip is found |

**Licence note for the pitch.** CroHD/MOT20 are *non-commercial*. Showing them at a hackathon is fine; a product for
Global Records would need its own footage, which is exactly the pitch ("runs on your cameras"). Whether to use them is
left open until the footage is provided (decision 5); the manifest's `licence` field is mandatory for every clip.

### Target set: 5 clips → 5 cameras of the demo venue (4 if decision 7 goes that way: drop `cam3` Bar first)

| Camera | Demo role | Wanted footage | Likely source |
|---|---|---|---|
| `cam1` Intrarea principală | **the bottleneck story**: crowd builds at the gate, speed drops | queue/gate, crowd densifying | CroHD / VSCrowd |
| `cam2` Front scena principală | very high density, but people sway in place | dense static crowd | MOT20 / Pexels |
| `cam3` Bar | medium density, slow-moving queue | bar/kiosk queue, elevated | stock |
| `cam4` Food court / piațetă | calm baseline: free flow | plaza, people walking | VSCrowd / stock |
| `cam5` Ieșire / stație autobuz | late-night surge (mirrors the NIBIRU bus story) | exit flow, crowd at a stop | VSCrowd / MOT20 |

`cam2` is deliberately **dense but not a bottleneck** (people dance in place, but the area is not a flow corridor). It
shows the jury the rule "high density alone ≠ dop".

### Files
```
assets/footage/                      # git-ignored (large)
  raw/<camera>.<ext>                 # original download
  <camera>.mp4                       # delivered clip (H.264 720p, see §9)
scripts/footage/manifest.json        # committed: per clip url, source, licence, attribution, trim in/out, sha256
scripts/footage/download.py          # committed: downloads from manifest, checks sha256, trims + transcodes (ffmpeg)
apps/web/public/footage/             # git-ignored: final mp4 + poster jpg copied here for the dashboard
```
Datasets that need a sign-up (MOTChallenge) are downloaded by hand once; the manifest then points to a local path.
Clips handed over by the team lead go into `assets/footage/raw/` and get a manifest entry with `url: null`, a `source`
note and the licence.

---

## 3. Vision pipeline (offline, Python)

### Why offline, not live
No GPU at the venue, unreliable Wi-Fi, and 1–5 s latency per frame on a laptop CPU for dense-crowd models. The demo
must not hang on stage. Precomputing gives deterministic, reviewable output. The live part is a *replay* of real model
output, in sync with the video, so it's honest to say "this is what the model produced on this footage".

### Model comparison

| Model | Strength | Weakness | Speed (laptop) | Licence |
|---|---|---|---|---|
| **YOLO11 / YOLOv8 person detection** (Ultralytics) | trivial to run, gives boxes → dots overlay | misses most people in dense crowds (occlusion); undercounts badly above ~2 p/m² | real-time on GPU, ~5–10 fps CPU | AGPL-3.0 (fine for offline scripts; note for a product) |
| Head detector (YOLO fine-tuned on CroHD / SCUT-HEAD) | better in dense scenes than full-body | community weights, quality varies; extra hunting | similar to YOLO | varies |
| **DM-Count** (density map, pretrained on ShanghaiTech / UCF-QNRF) | robust in dense crowds, gives a per-pixel density map that sums to the count | no individual positions; blurry at low density | ~1–3 fps CPU at 720p | MIT (verify repo) |
| P2PNet (point-based counting) | individual head points even in dense crowds | heavier setup, fewer maintained weights | ~1 fps CPU | verify repo |
| CSRNet | classic density map | older, weaker than DM-Count | slow | research code |
| **OpenCV Farnebäck optical flow** | per-cell speed and direction without tracking; independent of occlusion | measures pixel motion (needs the homography for m/s); sensitive to lighting flicker | real-time | Apache-2.0 (OpenCV) |
| Claude vision (optional) on sampled frames | natural-language scene notes in Romanian | not a measurement; cost per frame | offline, 1 call per ~10 s of video | API |

**Pick.** Per-clip choice via the manifest field `counter`:
- **DM-Count** for dense clips (cam1, cam2, cam5): density map → per-cell people count → p/m².
- **YOLO11s** for sparse/medium clips (cam3, cam4): boxes give the nice "dots" overlay.
- **Farnebäck** on every clip for speed and direction.
- **Fallback** when a model is visibly wrong on a clip (§9): hand-tuned keyframes, interpolated into the same timeline format.

Claude vision captions are optional. If used: `claude-sonnet-5-5` on one frame every ~10 s, prompt "describe the crowd
state in one short Romanian sentence (queue, standing still, free flow)". Stored in the timeline, never called live.

### Processing steps (`scripts/cv/`)
1. Read the point pairs saved by the hidden calibration page (`data/cameras/cameras.json`) and compute `H` with
   `cv2.findHomography` (see §4).
2. `process.py <camera>`: at **2 Hz** (every 15 frames at 30 fps):
   - counting model → density map (or YOLO boxes → points);
   - Farnebäck flow between frame *t* and *t+1 frame*, averaged per grid cell over the step;
   - aggregate into a fixed **ground grid** (cells defined in *map* space, ~1.5 m × 1.5 m, only inside the camera's
     ground ROI polygon);
   - per cell: `count`, `density` (p/m², count ÷ cell area in m²), `speed` (m/s: flow vector projected through `H`,
     pixel→map distance × venue `px_to_m` × fps), `dir` (rad).
3. `export_timeline.py`: writes `apps/web/public/footage/<camera>.timeline.json` (format below) plus PNG sanity plots
   (count over time, mean speed over time) into `scripts/cv/out/`.

### Timeline format (the contract every team codes against; write a fixture **first**)
```jsonc
{
  "camera_id": "cam1",
  "video": "/footage/cam1.mp4",
  "duration_s": 75.0,
  "step_s": 0.5,
  "counter": "dmcount",                  // or "yolo" | "tuned"
  "cells": [                             // static geometry, once
    { "i": 0, "img": [[x,y],[x,y],[x,y],[x,y]],   // quad in video pixels (overlay)
              "map": [[x,y],[x,y],[x,y],[x,y]],   // same quad projected on the demo venue map
              "area_m2": 2.3, "zone_id": "demo-gate" }
  ],
  "steps": [                             // one per step_s
    { "t": 0.0, "count": 41,
      "density": [0.4, 1.2, ...],        // p/m², per cell, 1 decimal
      "speed":   [1.1, 0.9, ...],        // m/s, per cell
      "dir":     [1.57, ...],            // rad, per cell (optional)
      "dets":    [[x,y], ...] }          // optional, YOLO clips only, video pixels
  ],
  "captions": [ { "t": 30.0, "ro": "Se formează coadă la intrare, oamenii stau pe loc." } ]
}
```
Size: ~100 cells × 150 steps × 3 values ≈ 200–400 KB per camera. Static file, loads instantly.

---

## 4. Projection to the map (homography)

**Why.** A camera sees the ground in perspective: a metre near the camera covers many more pixels than a metre at the
back. Naive scaling would squash the far crowd and inflate the near one, so density in p/m² and speed in m/s would be
wrong. A homography (`cv2.findHomography` from ≥ 4 ground-point pairs, RANSAC) is the correct planar mapping from image
ground plane to map plane.

### Calibration page (decision 3): hidden route `/staff/calibrate`

Not linked from any menu (same "don't share the URL" caveat as the demo panel); it has a ← home button like the other pages.

**Flow**
1. Pick a camera from a dropdown (from `GET /api/cameras?venue=demo-cameras`).
2. **Left pane: video frame.** The camera's poster JPG, or the paused `<video>` at a chosen time (a slider picks a
   frame where the ground is visible). Click 4–8 ground points; each gets a number.
3. **Right pane: demo venue map** (`MapView` with the demo venue image, `CRS.Simple`). Click the same points in the same
   order; the numbers pair them up.
4. **Live preview** once ≥ 4 pairs exist:
   - `H` is computed in the browser;
   - the camera's ground grid and FOV trapezoid are drawn projected on the map;
   - each clicked image point is projected and drawn next to its map point, with the **reprojection error in metres**
     (red if > 1 m), so a wrong click is obvious;
   - undo, drag a point to adjust, delete a pair.
5. **Save** → `PUT /api/cameras/:id/calibration` with `{ points: { img: [[x,y]…], map: [[x,y]…] }, fov, ground_roi }`.
   The server writes `data/cameras/cameras.json` (the source of truth, committed) and, when Supabase is configured,
   upserts `cameras.homography`.

**Why store the point pairs, not just the matrix.** The Python pipeline recomputes `H` from the *same* points with
`cv2.findHomography` (RANSAC), and the browser computes it with a small DLT solver. Both derive from one saved source of
truth, and points can be re-edited later; a bare matrix can't.

**Code (planned)**
- `apps/web/src/app/staff/calibrate/page.tsx` → `apps/web/src/views/Calibrate.tsx` (client-only, like the other views).
- `packages/shared/homography.ts`: normalised DLT (8×8 solve, no dependency), `project(H, [x,y])`, `reprojectionError()`.
  The same helper projects grid cells on the map elsewhere (M3).
- `apps/server/src/routes/cameras.ts`: `GET /api/cameras`, `PUT /api/cameras/:id/calibration` (zod-validated, writes the
  JSON file). This is the only write endpoint of the feature.
- Because the CV processing (C3/C5) needs `H`, **this page is built before the footage is processed** (task K1, §11).

**Scale.** The demo venue map has a fixed `px_to_m` (e.g. 0.1 m/px). Ground points in each clip are placed using real
cues (gate width ~3 m, lane markings, a person's shoulder width ~0.5 m). Scale is therefore **estimated**, and the pitch
says so.

---

## 5. Bottleneck ("dop") logic

Raw metrics come from Python; the **rule lives in TypeScript** (`packages/shared/camera.ts`). The engine, the video
overlay badge and the map highlight then all use one definition, and thresholds can be tuned live without reprocessing video.

### Rule (per camera zone, evaluated on the replayed stream)
1. **Smoothing**: EMA over 10 s for zone density (p90 of cell densities) and zone mean speed (cells with density ≥ 0.5 only).
2. **Baseline speed**: median zone speed over the previous 120 s (or the first 20 s of the clip at cold start).
3. A step is "congested" when **all** hold:
   - `density_p90 ≥ 3.0 p/m²` (Fruin level of service E: movement restricted),
   - `speed ≤ 0.35 m/s` **and** `speed ≤ 0.5 × baseline` (a drop of ≥ 50 %),
   - at least **3 adjacent cells** congested (≥ ~7 m²), so one noisy cell can't trigger it.
4. **Bottleneck** = congested for **≥ 20 s** continuously. **Clears** (hysteresis) when density < 2.4 or speed > 0.6 m/s
   for 30 s.
5. **Severity**: 1 if density 3–4, 2 if 4–5, 3 if ≥ 5 p/m² or the duration exceeds 90 s.

High density with normal speed (cam2, people dancing in place) **never** fires `camera_bottleneck`. It may optionally
show a non-alert "densitate ridicată" badge.

### Into the existing signal engine (`apps/server/src/signals/engine.ts`)
- New kinds in the `Kind` union: `camera_bottleneck` (and optional `camera_density`).
- `evaluate()` gets a second input: recent `camera_metrics` rows (§6). The rule above runs per zone and produces a
  `Trigger` exactly like the fan-message rules.
- **Evidence** reuses `AlertEvidence`: `summary` ("Camera 1 – Intrarea principală: densitate 4,2 pers/m², viteză medie
  −70 % în 2 min"), `anchor` = centroid of the congested cells (the field already exists for the bus-stop alert), plus
  `camera_id`, `density`, `speed_drop_pct`, `duration_s`.
- **De-duplication**: the existing partial unique index (one open alert per `(zone_id, kind)`) already covers it, since
  demo zones are real `zones` rows (§6). While open, evidence is refreshed each run, as today.
- **Copy**: `writeCopy()` with a new prompt branch. Haiku writes the Romanian message plus suggested action (e.g.
  "trimite 2 stewarzi la poarta 2, deschide culoarul lateral"). `templateCopy()` gets a deterministic fallback.
  Stewards: 2 at severity 1–2, 4 at severity 3.
- **Latency**: the engine runs every 30 s. For a crisp demo the replay calls `runSignals()` at the moment a bottleneck
  starts, just like the simulator's `signals` event does today.

---

## 6. Data model (new migration `supabase/migrations/<date>_cameras.sql`)

| Change | Why |
|---|---|
| `venues (id text pk, name, map_url, width, height, px_to_m, is_demo bool)`: rows `nibiru`, `demo-cameras` | the map is no longer a single hard-coded image |
| `zones.venue_id text default 'nibiru' references venues` | demo venue zones live in the same table, so the alert FK and dedup index just work |
| `cameras (id text pk, venue_id, zone_id, name, video_url, timeline_url, homography jsonb, fov jsonb [[x,y]…], position jsonb)` | camera metadata for the wall and the map icons |
| `camera_metrics (id bigserial, camera_id, zone_id, sim_t real, created_at timestamptz default now(), count int, density_mean real, density_p90 real, speed_mean real, congested_cells int, simulated bool default true)` | zone-level aggregates every 2 s of replay: small rows, cheap Realtime, what the engine reads |
| `alerts.source text default 'fan_signals'` (`fan_signals` \| `camera` \| `staff`), `alerts.camera_id text`, `alerts.severity smallint` | feed badge, click-to-focus camera, severity colour |
| RLS "anon read" policies on the new tables; add `camera_metrics` to the `supabase_realtime` publication | same pattern as the existing tables |

**Migration plan.** One additive migration, no destructive changes, `npm run seed` extended to upsert `venues`, demo
`zones` and `cameras` from `data/venues/demo-cameras/*.json`. The existing NIBIRU code filters `zones` by `venue_id =
'nibiru'` (`data.ts` cache, `zoneForPoint` for fan positions), so fans can never be "located" in the demo venue.

---

## 7. Backend

- **Serving**: videos and `*.timeline.json` are **static files** in `apps/web/public/footage/`. The browser never needs
  the API to play or overlay a camera.
- **Replay** (`apps/server/src/cameras/replay.ts`): loads the same timelines. The **simulator drives it**: new event kinds
  `{ kind: "camera_start", camera, at }` and `{ kind: "camera_stop", camera }`. Camera time follows the simulator's
  virtual clock and speed (`sim.t`), so pause, speed and reset already work. Every 2 s of sim time it aggregates the
  steps per camera zone and inserts one `camera_metrics` row (or into memory when Supabase is absent, as `store.ts` does today).
- **Endpoints** (Express, read-only except demo and calibration):
  - `GET /api/venues`, `GET /api/cameras?venue=demo-cameras`
  - `PUT /api/cameras/:id/calibration` (hidden calibration page, §4)
  - `GET /api/cameras/:id/metrics?since=` (dashboard catch-up after a reload)
  - `GET /api/staff/state?venue=` (extend the existing endpoint with camera metrics and the venue filter)
  - the demo endpoints stay; `/api/demo/status` adds `cameras: [{ id, t }]` so video players can sync.
- **NIBIRU zone scores (Option C)**: a mapping in `cameras.json` (`cam1 → nibiru: entry-est`, …) with
  `label: "simulat"`. The replay writes a parallel `camera_metrics` row for the NIBIRU zone; `zonePressure()` in
  `packages/shared/pressure.ts` adds a camera term. Nothing is projected; it's only a score and badge.

---

## 8. Frontend (staff dashboard)

| Piece | Where | Notes |
|---|---|---|
| **Venue switcher** | `Staff.tsx` header: `NIBIRU (live demo)` / `Venue demo camere` | `useOpsData(venue)` filters zones, alerts, metrics |
| **Multi-venue map** | generalise `lib/map.ts` (`MAP_IMAGE`, `IMAGE_BOUNDS`) into a `VenueImage {url,width,height}` prop on `MapView` | NIBIRU stays the default, so fan app and 3D are untouched |
| **Demo venue map** | `apps/web/public/map/demo-venue.png` (+ source `.svg`) | schematic top-down: gate, stage front, bar, food court, exit/bus stop; each camera's FOV drawn as a trapezoid |
| **Camera wall** | new tab **"Camere"** next to "Alerte AI" / "Incidente" / "Semnale fani", 2×3 grid | `<video muted loop playsInline preload>` + `<canvas>` overlay |
| **Video overlay** | canvas over each video | draw density cells (`cells[].img` quads, colour by density) or YOLO dots; count, mean speed, **DOP** badge when the shared rule fires; optional caption |
| **Map heat layer** | Leaflet `Polygon` per cell using `cells[].map` quads, colour = density | **no new dependency** (no `leaflet.heat`): projected quads are exact, while a blurred heat plugin would hide the homography we want to show |
| **Bottleneck on map** | pink outline + pulse at `evidence.anchor` (reuses the existing alert pulse) | |
| **Alert feed** | `AlertCard` gets a source badge 📷 Cameră / 💬 Fani / 🧑‍✈️ Staff and severity colour | click → open Camere tab, enlarge that camera, `focusZone` on the map (existing prop) |
| **Sync** | overlay indexes the timeline by `video.currentTime`, so it's frame-accurate locally; video follows sim time from `/api/demo/status` (drift > 0.5 s → seek; `playbackRate = sim speed`) | the overlay never depends on the network |

---

## 9. Performance and fallbacks

- **Video**: H.264 Main, 1280×720, 25–30 fps, CRF 28, `-movflags +faststart`, no audio, 30–90 s loop, target **≤ 8 MB**
  per clip (5 clips ≈ 40 MB). A poster JPG for the instant first paint. Five videos play smoothly on a laptop.
- **Offline-first**: footage, timelines and the map are local static files, nothing from a CDN at demo time. The demo
  laptop runs `npm run dev` locally, so a Wi-Fi drop doesn't matter. The existing chat fallback covers the Claude parts.
- **Model performs badly on a clip** (count jumps, flow noise):
  1. smooth more (longer EMA) and re-export;
  2. switch the counter (`dmcount` ↔ `yolo`) in the manifest;
  3. **hand-tuned timeline**: `scripts/cv/keyframes.json` (e.g. `t=0 density 1.0 speed 1.1 → t=40 density 4.2 speed
     0.3`), and `keyframes_to_timeline.py` interpolates it into the same format. Marked `"counter": "tuned"` and **said
     so** if asked;
  4. drop the clip and use 4 cameras.
- **Browser autoplay**: muted + `playsInline` is always allowed. If a video fails, the tile shows the poster plus overlay.

---

## 10. Demo script integration

### Simulator
Add a **camera segment** to `apps/server/src/demo/simulator.ts`. Simplest, keeping the existing 180 s story intact: a
second scenario selectable in the demo panel ("Scenariu: Camere", ~90 s). The demo panel gets a scenario dropdown.

| t | Event | Audience sees |
|---|---|---|
| 0 s | `camera_start` for every camera (4 or 5, decision 7), phase "Venue demo: trafic normal" | camera wall: live feeds, low heat, free flow |
| 15 s | cam1 clip section where the crowd builds | entrance cells turn orange; count climbs |
| 40 s | speed drops (≥ 50 %) | overlay speed figure drops; cells red but **no alert yet** (not sustained) |
| 60 s | sustained 20 s → rule fires → `runSignals()` | **DOP** badge on cam1, pink pulse on the map gate, alert "📷 Camera 1 – Intrarea principală: densitate 4,2 pers/m², viteză −70 % în 2 min → posibil dop, trimite 2 stewarzi" |
| 60 s (contrast) | cam2 dense but moving | no alert, which is the point ("densitate mare ≠ dop") |
| 75 s | presenter assigns stewards, then switches to NIBIRU | NIBIRU Acces Est shows a 📷 simulat score in the zone tooltip |

### `docs/DEMO.md` additions
A "Camere (60–90 s)" block after the fan story:
1. switch the venue
2. point at the camera wall
3. wait for the DOP badge plus the alert
4. click the alert to focus the camera and map
5. assign
6. say the honesty line from §13

---

## 11. Task breakdown (team of 6)

**Do first (T0, 1 h, CV + backend + frontend together): freeze the timeline JSON contract and commit a hand-written
fixture** (`apps/web/public/footage/fixture.timeline.json` + any test mp4). Everyone then works in parallel against it.

Pre-hackathon work is allowed (decision 2), so **almost everything is scheduled before 7 Dec**. The hackathon's 24 h are
for integration, tuning and rehearsal. Footage is the only external input: tasks marked ⏳ wait for the team lead's
hand-over (decision 5), everything else starts now against the T0 fixture.

| # | Task | Role | Est. | Depends on | When |
|---|---|---|---|---|---|
| T0 | Timeline JSON contract + hand-written fixture + any test mp4 | CV + backend + frontend | 1 h | – | **now** |
| B1 | Migration (`venues`, `zones.venue_id`, `cameras`, `camera_metrics`, `alerts.source/camera_id/severity`) + seed | backend | 2 h | T0 | before |
| M1 | `MapView`/`lib/map.ts` multi-venue + venue switcher plumbing | frontend map | 1.5 h | – | before |
| K1 | **Hidden calibration page** `/staff/calibrate` + `packages/shared/homography.ts` + `PUT /api/cameras/:id/calibration` | frontend map + backend | 3 h | M1, B1 | before |
| C1 | Python env (opencv, torch, ultralytics, DM-Count weights, all approved), YOLO baseline on a test clip | CV | 2 h | – | before |
| F2 | Camera wall tab: video grid, canvas overlay, sim-time sync (against the fixture) | frontend dashboard | 4 h | T0 | before |
| M3 | Projected cell layer + bottleneck highlight on the map | frontend map | 3 h | M1, T0 | before |
| B2 | `cameras/replay.ts` + simulator events + endpoints | backend | 3 h | B1, T0 | before |
| B3 | `packages/shared/camera.ts` rule + engine kinds + Haiku/template copy | backend | 2.5 h | B2 | before |
| F1 | `useOpsData(venue)`, alert source badge, severity, click-to-focus | frontend dashboard | 2 h | B1 | before |
| F3 | Demo panel scenario dropdown | frontend dashboard | 1 h | B2 | before |
| C6 | Keyframe fallback tool (`keyframes_to_timeline.py`) | CV | 1.5 h | T0 | before |
| P2 | Slide/talking points: honesty, privacy (no identification, aggregates only), "your ~150 cameras" | pitch | 1.5 h | – | before |
| D1 ⏳ | Check the provided clips against §2, record source + licence in `manifest.json`, **decide 4 or 5 cameras** (decision 7) | data/footage | 2 h | footage hand-over | before |
| D2 ⏳ | `download.py` / import: sha256, trim, transcode (ffmpeg) → `assets/footage/`, `public/footage/` | data/footage | 2 h | D1 | before |
| M2 ⏳ | Draw the demo venue map (SVG → PNG) from the clip scenes, zone polygons, camera FOVs, `px_to_m` | frontend map + data | 3 h | D1 | before |
| C4 ⏳ | Calibrate each camera on the hidden page (4–8 point pairs, check reprojection error) | CV + data | 1.5 h | K1, M2, D2 | before |
| C2 ⏳ | DM-Count on dense clips, per-cell counts | CV | 3 h | C1, D2 | before |
| C3 ⏳ | Farnebäck flow per cell → m/s via `H` | CV | 3 h | C4 | before |
| C5 ⏳ | `export_timeline.py` + sanity plots; review each clip; tuned timeline where needed (decision 6) | CV | 3 h | C2, C3, C6 | before |
| B4 | NIBIRU zone scores + `zonePressure` camera term (Option C; last to be cut) | backend | 2 h | B3 | before / during |
| C7 | (optional) Claude captions | CV | 1 h | C5 | during |
| P1 | `docs/DEMO.md` camera block, rehearse 3× with a timer | pitch | 2 h | all | during |
| I1 | Integration + full rehearsal on the demo laptop, offline | everyone | 3 h | all | during |

**Critical path** (from the footage hand-over): D1 → D2 → M2 → C4 → C3 → C5 → I1, about 2 working days for the
data/footage + CV pair. **Everything without ⏳ starts now** in parallel against the T0 fixture, so the app side is
finished and waiting when the clips arrive. **Latest safe footage hand-over: ~3 days before 7 Dec**, leaving a buffer for
a clip that has to be replaced or hand-tuned.

---

## 12. Risks and open decisions

| Risk / decision | Recommendation |
|---|---|
| Pre-hackathon work (HACKSTAGE rules) | **Resolved: allowed.** Schedule in §11 front-loads everything |
| No provided clip shows a crowd *building up* into a bottleneck | **Resolved: a tuned build-up is accepted** (`"counter": "tuned"`, disclosed if asked) |
| Dense-crowd counts are off by 20–40 % | fine for a demo: show density bands, not exact numbers; state "estimate" in the UI |
| Optical flow noise (lighting flicker, compression) | compute flow on the source, not the compressed mp4; mask to cells with people; EMA smoothing |
| Licence of the provided footage (incl. non-commercial CroHD/MOT20) | **Open until the footage arrives.** Record the licence per clip in the manifest; credit on screen |
| Privacy (GDPR) questions from the jury | the pipeline outputs aggregates only (counts, density, speed); no faces, no identities, no storage of footage in the product |
| Calibration UI location | **Resolved: hidden page `/staff/calibrate`** (§4), unlinked |
| New dependencies | **Resolved:** Python list approved; web/server still add none (projected polygons instead of `leaflet.heat`, own DLT homography solver) |
| Number of cameras / five videos too heavy on the demo laptop | **Open until the footage arrives** (decision 7). 720p CRF 28 ≤ 8 MB each; pause off-screen tiles; 4 cameras if needed |
| Option C's NIBIRU scores could be read as "real" | **decided: build them (Option C)**; always badge **📷 simulat** in the zone tooltip, legend and alert source |
| Footage hand-over comes late | app side is built against the T0 fixture first; latest safe hand-over ~3 days before 7 Dec (§11) |
| Engine 30 s tick makes the alert late | the replay calls `runSignals()` at bottleneck onset (same trick as the existing simulator) |

---

## 13. Pitch notes

"The footage you see comes from public research datasets and free stock clips filmed at other venues, so we show it on
a schematic demo venue instead of pretending it's NIBIRU. The pipeline is real: a crowd-counting model and optical flow
turn each camera into density and speed per square metre. A homography puts that on the map, and the same signal engine
that listens to fan messages raises a bottleneck alert only when density is high *and* people stop moving. Plugged into
NIBIRU's own cameras (the organisers mention ~150), it means one dashboard where fans, cameras and staff all report into
the same alert feed, and the ops team sees a jam forming before anyone calls for help."
