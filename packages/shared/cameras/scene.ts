// Builds the planning scene from the official map: festival contour, obstacles (with heights), ground surfaces,
// hot zones and the candidate mount points for cameras. Everything is in map metres.
import type { CamerasConfig, Enclosure, HotZone, MountKind, MountPoint, MultiPoly, Obstacle, ObstacleKind, OfficialMap, Pt, Ring, Scene, Surface } from "./types.ts";
import { bearing, bboxOverlap, bufferMP, circleRing, differenceMP, distToRing, intersectMP, isConvex, multiArea, multiBBox, pointInMulti, pointInRing, polyArea, ringArea, ringBBox, ringCentroid, ringSignedArea, simplifyMP, unionAll } from "./geometry.ts";
import { makeGeoref } from "./georef.ts";

const ccw = (r: Ring): Ring => (ringSignedArea(r) < 0 ? r.slice().reverse() : r);

function classify(name: string, model: string | null, z1: number, cfg: CamerasConfig): ObstacleKind {
  if (model === "stage") return "scena";
  if (model === "wheel" || model === "track") return "atractie";
  if (/^poarta/i.test(name)) return "intrare";
  if (z1 < cfg.montaj.colt_cladire.inaltime_min_cladire_m || model === "vending") return "mic";
  if (/tower|turn/i.test(name)) return "turn";
  if (/^wc\b|toalet/i.test(name)) return "toaleta";
  if (/^bar\b|\bbar$|beer/i.test(name)) return "bar";
  if (/cort|medical/i.test(name)) return "cort";
  if (/^(tehnic|backstage|depozitare|birou|receptie)/i.test(name)) return "cladire";
  return "stand";
}

/** Points every ~step metres along a closed ring, with the inward unit normal of the edge they sit on. */
function resampleRing(r: Ring, step: number): { p: Pt; nx: number; ny: number }[] {
  const out: { p: Pt; nx: number; ny: number }[] = [];
  const sign = ringSignedArea(r) > 0 ? 1 : -1;
  let carry = step / 2;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const nx = (-dy / len) * sign, ny = (dx / len) * sign;
    let d = carry;
    while (d <= len) { out.push({ p: [a[0] + (dx * d) / len, a[1] + (dy * d) / len], nx, ny }); d += step; }
    carry = d - len;
  }
  return out;
}

export function buildScene(official: OfficialMap, cfg: CamerasConfig): Scene {
  const geo = makeGeoref(cfg);
  const toMap = (pts: Pt[]): Ring => pts.map(([e, n]) => geo.officialToMap(e, n));
  const envelope: Ring = cfg.contur.anvelopa_px.map(([px, py]) => geo.pxToMap(px, py));
  const envBBox = ringBBox(envelope);
  const inEnvelope = (p: Pt) => pointInRing(envelope, p[0], p[1]);
  const oc = cfg.obstacole;

  // ---------- obstacles and open enclosures ----------
  const obstacole: Obstacle[] = [];
  const incinte: Enclosure[] = [];
  const footprints: Ring[] = []; // every structure footprint inside the festival (part of the contour)
  const push = (o: Omit<Obstacle, "convex" | "bbox">) => obstacole.push({ ...o, convex: isConvex(o.ring), bbox: ringBBox(o.ring) });

  for (const b of official.cladiri) {
    const ring = ccw(toMap(b.poligon));
    if (ring.length < 3 || !inEnvelope(ringCentroid(ring))) continue;
    const ov = oc.suprascrieri[b.id] ?? {};
    const nume = b.nume ?? b.id;
    footprints.push(ring);
    if (ov.obstacol === false || (b.model && oc.modele_deschise.includes(b.model))) {
      incinte.push({ id: b.id, nume, model: b.model ?? "deschis", ring, bbox: ringBBox(ring) });
      continue;
    }
    const sc = cfg.montaj.scena;
    const z1 = ov.inaltime_m ?? (b.model === "stage" ? (ringArea(ring) >= sc.prag_arie_m2 ? sc.inaltime_mare_m : sc.inaltime_mica_m) : (b.inaltime_m ?? oc.inaltime_implicita_m));
    push({ id: b.id, nume, tip: classify(nume, b.model, z1, cfg), z0: 0, z1, ring });
  }
  const byId = new Map(obstacole.map((o) => [o.id, o]));
  for (const e of official.etaje) {
    const base = byId.get(e.baza);
    const ring = ccw(toMap(e.poligon));
    if (!base || ring.length < 3) continue;
    push({ id: e.id ?? `${e.baza}-etaj`, nume: `${e.nume ?? base.nume} (etaj)`, tip: "etaj", z0: 0, z1: e.inaltime_m ?? base.z1 + 2.8, ring });
  }
  const near = (x: number, y: number, pad: number) => x > envBBox[0] - pad && x < envBBox[2] + pad && y > envBBox[1] - pad && y < envBBox[3] + pad;
  if (oc.copaci.activ) {
    official.copaci.forEach((t, i) => {
      const [x, y] = geo.officialToMap(t.x, t.y);
      if (near(x, y, 10)) push({ id: `copac-${i + 1}`, nume: "copac", tip: "copac", z0: oc.copaci.baza_coroana_m, z1: oc.copaci.inaltime_m, ring: circleRing(x, y, oc.copaci.raza_m, 8) });
    });
  }
  if (oc.sfere.activ) {
    for (const s of official.sfere) {
      const [x, y] = geo.officialToMap(s.x, s.y);
      const h = s.inaltime_m ?? 3;
      if (near(x, y, 0)) push({ id: s.id, nume: s.tip === "dome" ? "dom" : "planetă", tip: "sfera", z0: 0, z1: h, ring: circleRing(x, y, s.tip === "dome" ? h : h / 2, 10) });
    }
  }

  // ---------- ground surfaces ----------
  const suprafete: Surface[] = [];
  for (const s of official.suprafete) {
    if (cfg.contur.suprafete_excluse.includes(s.tip)) continue;
    const poly = s.poligon.map(toMap).filter((r) => r.length >= 3);
    if (!poly.length) continue;
    const bbox = ringBBox(poly[0]);
    if (!bboxOverlap(bbox, envBBox)) continue;
    suprafete.push({ id: s.id, tip: s.tip, poly, bbox, area: polyArea(poly) });
  }

  // ---------- festival contour: official ground + structures, inside the envelope, small gaps closed ----------
  const g = cfg.contur.inchidere_goluri_m;
  let contur: MultiPoly = unionAll([...suprafete.map((s) => [[s.poly[0]]] as MultiPoly), ...footprints.map((r) => [[r]] as MultiPoly)]);
  contur = intersectMP(contur, [[envelope]]);
  if (g > 0) contur = intersectMP(bufferMP(bufferMP(contur, g), -g), [[envelope]]);
  contur = simplifyMP(contur, cfg.contur.simplificare_m)
    .map((p) => p.filter((r, i) => i === 0 || ringArea(r) >= cfg.contur.gaura_minima_m2))
    .filter((p) => polyArea(p) >= 300);
  const conturArea = multiArea(contur);

  const solid = obstacole.filter((o) => o.z0 === 0);
  const liber = differenceMP(contur, unionAll(solid.map((o) => [[o.ring]] as MultiPoly)));

  // ---------- hot zones (more weight at optimisation) ----------
  const hz = cfg.ponderi.zone_fierbinti;
  const zoneFierbinti: HotZone[] = [];
  if (hz.incinte) for (const e of incinte) if (e.model === "perimeter") zoneFierbinti.push({ nume: e.nume, pondere: hz.pondere, poly: [e.ring] });
  for (const o of obstacole) {
    if (o.tip === "scena" && hz.raza_scena_m > 0) zoneFierbinti.push({ nume: `fața scenei ${o.nume}`, pondere: hz.pondere, centru: ringCentroid(o.ring), raza: hz.raza_scena_m + Math.sqrt(ringArea(o.ring)) / 2 });
    if (o.tip === "intrare" && hz.raza_intrare_m > 0) zoneFierbinti.push({ nume: o.nume, pondere: hz.pondere, centru: ringCentroid(o.ring), raza: hz.raza_intrare_m });
  }

  // ---------- mount points ----------
  const m = cfg.montaj;
  const cand: (Omit<MountPoint, "id"> & { prio: number })[] = [];
  const insideSolid = (x: number, y: number, except?: string) =>
    solid.some((o) => o.id !== except && x >= o.bbox[0] && x <= o.bbox[2] && y >= o.bbox[1] && y <= o.bbox[3] && pointInRing(o.ring, x, y));
  const inFestival = (x: number, y: number) => pointInMulti(contur, x, y);

  for (const o of solid) {
    if (o.tip === "sfera" || o.tip === "mic" || o.tip === "atractie") continue;
    if (oc.suprascrieri[o.id]?.montaj === false) continue;
    let tip: MountKind, heights: number[], semi: number, label: string, enabled: boolean;
    if (o.tip === "scena") { tip = "scena"; heights = [o.z1]; semi = m.scena.deschidere_deg / 2; label = `structura scenei ${o.nume}`; enabled = m.scena.activ; }
    else if (o.tip === "intrare") { tip = "intrare"; heights = [o.z1 + m.intrare.catarg_m]; semi = 180; label = `intrare ${o.nume}`; enabled = m.intrare.activ; }
    else if (o.tip === "turn" || o.z1 >= m.turn.inaltime_min_m) { tip = "turn"; heights = [o.z1 + m.turn.catarg_m]; semi = m.colt_cladire.deschidere_deg / 2; label = `turn ${o.nume}`; enabled = m.turn.activ; }
    else { tip = "colt_cladire"; heights = [o.z1 + m.colt_cladire.catarg_m]; semi = m.colt_cladire.deschidere_deg / 2; label = `colț ${o.tip === "bar" ? "bar " : ""}${o.nume}`; enabled = m.colt_cladire.activ; }
    if (!enabled) continue;
    const r = o.ring, n = r.length;
    for (let i = 0; i < n; i++) {
      const a = r[(i + n - 1) % n], b = r[i], c = r[(i + 1) % n];
      const ux = a[0] - b[0], uy = a[1] - b[1], vx = c[0] - b[0], vy = c[1] - b[1];
      const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy);
      if (lu < 0.5 || lv < 0.5) continue;
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (cross <= 0) continue; // reflex corner of a counter-clockwise ring
      const cos = (ux * vx + uy * vy) / (lu * lv);
      if (cos < -0.94) continue; // almost straight (> 160°): not a real corner
      let ox = -(ux / lu + vx / lv), oy = -(uy / lu + vy / lv);
      const lo = Math.hypot(ox, oy) || 1;
      ox /= lo; oy /= lo;
      const x = b[0] + ox * m.decalaj_m, y = b[1] + oy * m.decalaj_m;
      if (!inFestival(x, y) || insideSolid(x, y, o.id)) continue;
      cand.push({ tip, nume: label, x, y, inaltimi: heights, yawCentru: bearing(ox, oy), yawSemi: semi, structura: o.id, sintetic: false, prio: heights[0] + (tip === "scena" ? 100 : 0) });
    }
  }
  if (m.gard_incinta.activ) {
    for (const e of incinte) {
      if (e.model !== "perimeter") continue;
      for (const q of resampleRing(e.ring, m.gard_incinta.pas_m)) {
        const x = q.p[0] + q.nx * m.decalaj_m, y = q.p[1] + q.ny * m.decalaj_m;
        if (!inFestival(x, y) || insideSolid(x, y)) continue;
        cand.push({ tip: "gard_incinta", nume: `gardul incintei ${e.nume}`, x, y, inaltimi: [m.gard_incinta.inaltime_m], yawCentru: bearing(q.nx, q.ny), yawSemi: m.gard_incinta.deschidere_deg / 2, structura: e.id, sintetic: false, prio: 3 });
      }
    }
  }
  if (m.gard_perimetru.activ) {
    for (const p of contur) {
      for (const q of resampleRing(p[0], m.gard_perimetru.pas_m)) {
        const x = q.p[0] + q.nx * 1, y = q.p[1] + q.ny * 1;
        if (!inFestival(x, y) || insideSolid(x, y)) continue;
        cand.push({ tip: "gard_perimetru", nume: "gardul perimetral", x, y, inaltimi: [m.gard_perimetru.inaltime_m], yawCentru: bearing(q.nx, q.ny), yawSemi: m.gard_perimetru.deschidere_deg / 2, structura: null, sintetic: false, prio: 2 });
      }
    }
  }
  if (m.totem.activ) {
    for (const t of official.recuzita) {
      if (t.tip !== "totem") continue;
      const [x, y] = geo.officialToMap(t.x, t.y);
      if (inFestival(x, y) && !insideSolid(x, y)) cand.push({ tip: "totem", nume: t.nume, x, y, inaltimi: [m.totem.inaltime_m], yawCentru: 0, yawSemi: 180, structura: t.id, sintetic: false, prio: 4 });
    }
  }
  // New poles (not on the official map): only where there is free ground away from structures.
  const bbox = multiBBox(contur);
  const sp = m.stalp_nou;
  for (let y = bbox[1] + sp.pas_m / 2; y < bbox[3]; y += sp.pas_m) {
    for (let x = bbox[0] + sp.pas_m / 2; x < bbox[2]; x += sp.pas_m) {
      if (!pointInMulti(liber, x, y)) continue;
      const d = sp.distanta_fata_de_obstacole_m;
      if (solid.some((o) => x > o.bbox[0] - d && x < o.bbox[2] + d && y > o.bbox[1] - d && y < o.bbox[3] + d && distToRing(o.ring, x, y) < d)) continue;
      cand.push({ tip: "stalp_nou", nume: "stâlp nou", x, y, inaltimi: [sp.inaltime_m], yawCentru: 0, yawSemi: 180, structura: null, sintetic: true, prio: 0 });
    }
  }

  // Keep the best mount when several are closer than the minimum spacing (real structures first, taller first).
  cand.sort((a, b) => b.prio - a.prio);
  const dmin = m.distanta_minima_intre_puncte_m;
  const hash = new Map<string, number[]>();
  const kept: typeof cand = [];
  for (const c of cand) {
    const gx = Math.floor(c.x / dmin), gy = Math.floor(c.y / dmin);
    let clash = false;
    for (let dy = -1; dy <= 1 && !clash; dy++) for (let dx = -1; dx <= 1 && !clash; dx++) {
      for (const k of hash.get(`${gx + dx},${gy + dy}`) ?? []) if (Math.hypot(kept[k].x - c.x, kept[k].y - c.y) < dmin) { clash = true; break; }
    }
    if (clash) continue;
    const key = `${gx},${gy}`;
    (hash.get(key) ?? hash.set(key, []).get(key)!).push(kept.length);
    kept.push(c);
  }
  // Stable ids: sorted by position (top-left first)
  kept.sort((a, b) => b.y - a.y || a.x - b.x);
  const puncteMontare: MountPoint[] = kept.map(({ prio: _p, ...c }, i) => ({ id: `mp_${String(i + 1).padStart(3, "0")}`, ...c }));

  return { contur, conturArea, liber, liberArea: multiArea(liber), bbox, obstacole, incinte, suprafete, zoneFierbinti, puncteMontare };
}
