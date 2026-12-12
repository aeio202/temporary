# Nibiru Crowd Ops: dashboard coordonator (UI)

React + Vite + Leaflet (leaflet.heat). Rulează pe date simulate în formatul final al contractului; trecerea pe WebSocket-ul real e o variabilă de mediu.

## Pornire

```bash
npm install
npm run dev          # http://localhost:5173 (date mock)
```

Date reale (backend Tutea), în `.env.local`:

```
VITE_DATA_SOURCE=ws
VITE_WS_URL=wss://<vps>/ws
```

Fallback în demo dacă pică backend-ul: deschide `http://localhost:5173/?source=mock`.

## Demo (doar cu sursa mock)

Apasă **D** pentru panoul de demo. Scurtături: **C** oprește/pornește `cam_03`, **N** sare +5 min, **R** reset.

Scenariu: heatmap live → click „+20 min” (sau alerta Main Stage din dreapta) → alerta Main Stage cu motiv → **C**: cam_03 devine roșie, cam_04/cam_05 „preiau”, apar cercuri de încredere scăzută, acoperirea scade 97% → 87%, zona pierdută apare roșie, zonele oarbe mov.

## Structură

```
src/
  App.jsx                    layout + stare (slider, straturi)
  data/source.js             comutator mock / ws
  data/mockSource.js         generator mesaje pe minut (format contract)
  data/wsSource.js           WebSocket real, reconectare automată
  data/mockCameras.js        10 camere simulate {camera_id, pozitie, camp_vizual, suprafata_m2}
  data/mockBlindZones.js     zone oarbe simulate {zone_oarbe:[...]}
  data/venue.js              centru, perimetru, repere (coordonate inventate)
  hooks/useLiveData.js       rutează mesajele după chei: straturi / camere / zone_oarbe
  lib/coverage.js            acoperire %, zonă pierdută, camere care preiau
  lib/geo.js                 helperi geo fără dependențe
  components/                MapView, HeatLayer, CameraLayer, TopBar, TimeSlider, SidePanel, DemoPanel
```

## Contract de date: ce folosește UI-ul

Mesajul pe minut este folosit exact cum e în contract. Mesajele sunt rutate după chei, deci pe același WebSocket pot veni și:

- `{"camere":[{camera_id, pozitie, camp_vizual, suprafata_m2}, ...]}`
- `{"zone_oarbe":[{id, poligon, suprafata_m2, motiv}, ...]}`

(sau prin REST: `VITE_CAMERAS_URL`, `VITE_BLIND_ZONES_URL`).

Propuneri de completare (opționale, UI-ul merge și fără ele):

1. **`camere` ca wrapper** pentru lista de camere (contractul definește doar obiectul cameră).
2. **Coordonate pentru repere**: hotspot-ul are doar `reper`. UI-ul caută coordonatele în `src/data/venue.js`; dacă hotspot-ul trimite și `lat`/`lon`, le folosește pe acelea.
3. **Perimetrul festivalului** (poligon) e necesar pentru „acoperire X%”. Acum e în `venue.js`; ideal vine de la Cazacu odată cu camerele.
4. **`incredere_straturi`** `{"acum":1,"peste_10":0.85,...}`: opacitatea straturilor de prognoză. Fără el, UI-ul folosește valorile implicite din `lib/format.js`.

Toate datele sunt simulate: fără persoane, telefoane sau GPS reale. Pe hartă apar doar densități.
