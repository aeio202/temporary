// Greedy maximum coverage: at every step add the camera (mount point + orientation) that covers the most
// still-uncovered ground, weighted by importance and image quality, until max_camere or tinta_acoperire is reached.
//
// The objective is submodular (a camera never gains more after others were added), so the classic "lazy greedy"
// trick applies: keep the candidates in a max-heap by their last known gain and only re-evaluate the top one.
import type { Camera, CamerasConfig, Grid, MountPoint, Scene, Suggestion } from "./types.ts";
import { angleDiff, DEG } from "./geometry.ts";
import { optics, optimalTilt } from "./camera.ts";
import { lineOfSight } from "./visibility.ts";
import type { HeightField } from "./visibility.ts";

export interface OptimizeStep { camera_id: string; castig: number; arie_noua_m2: number; acoperire: number; acoperire_ponderata: number }

export interface OptimizeResult {
  cameras: Camera[];
  suggestions: Suggestion[];
  steps: OptimizeStep[];
  motivOprire: "max_camere" | "tinta_acoperire" | "castig_minim" | "fara_candidati";
  /** Sample-based estimates (the exact figures come from coverage.ts). */
  acoperire: number;
  acoperirePonderata: number;
  candidati: number;
  puncte: number;
}

interface Cand { m: number; h: number; yaw: number; tilt: number }

class MaxHeap {
  ids: number[] = [];
  keys: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, key: number) {
    const { ids, keys } = this;
    let i = ids.length;
    ids.push(id); keys.push(key);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (keys[p] >= key) break;
      ids[i] = ids[p]; keys[i] = keys[p]; i = p;
    }
    ids[i] = id; keys[i] = key;
  }
  pop(): [number, number] {
    const { ids, keys } = this;
    const top: [number, number] = [ids[0], keys[0]];
    const id = ids.pop()!, key = keys.pop()!;
    const n = ids.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] > keys[c]) c++;
        if (keys[c] <= key) break;
        ids[i] = ids[c]; keys[i] = keys[c]; i = c;
      }
      ids[i] = id; keys[i] = key;
    }
    return top;
  }
}

export function optimize(scene: Scene, grid: Grid, hf: HeightField, cfg: CamerasConfig): OptimizeResult {
  const S = grid.samples, nS = S.x.length;
  const o = optics(cfg), q = cfg.calitate, opt = cfg.optimizare, mc = cfg.montaj;
  const dmax = cfg.camera.distanta_max_m, dmax2 = dmax * dmax;
  const lambda = opt.pondere_calitate;
  const logK = Math.log(q.densitate_buna_px_m2 / q.densitate_min_px_m2);
  const mounts = scene.puncteMontare;
  const usable = (m: MountPoint) => !m.sintetic || mc.stalp_nou.activ;

  // 1. Per mount point (and height): the samples in range with a free line of sight. Independent of the orientation.
  const vis: Int32Array[][] = mounts.map((m) => m.inaltimi.map((h) => {
    const out: number[] = [];
    const c0 = Math.max(0, Math.floor((m.x - dmax) / grid.size)), c1 = Math.min(grid.cols - 1, Math.floor((m.x + dmax) / grid.size));
    const r0 = Math.max(0, Math.floor((m.y - dmax) / grid.size)), r1 = Math.min(grid.rows - 1, Math.floor((m.y + dmax) / grid.size));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const ci = grid.index[r * grid.cols + c];
      if (ci < 0) continue;
      for (let s = S.start[ci]; s < S.start[ci + 1]; s++) {
        const dx = S.x[s] - m.x, dy = S.y[s] - m.y;
        if (dx * dx + dy * dy <= dmax2 && lineOfSight(hf, m.x, m.y, h, S.x[s], S.y[s])) out.push(s);
      }
    }
    return Int32Array.from(out);
  }));

  // 2. Candidates: every allowed yaw (step pas_yaw_deg) x the tilts around the optimal one.
  const cands: Cand[] = [];
  mounts.forEach((m, mi) => {
    m.inaltimi.forEach((h, hi) => {
      if (!vis[mi][hi].length) return;
      const tilts = [...new Set(opt.tilt_suplimentar_deg.map((e) => Math.round(Math.min(cfg.camera.tilt_max_deg, Math.max(cfg.camera.tilt_min_deg, optimalTilt(h, cfg) + e)) * 10) / 10))];
      const yaws: number[] = [];
      if (m.yawSemi >= 180) for (let y = 0; y < 360; y += opt.pas_yaw_deg) yaws.push(y);
      else {
        // The optical axis must keep the whole horizontal field inside the allowed sector when possible.
        const half = Math.max(0, m.yawSemi - cfg.camera.fov_h_deg / 2);
        const n = Math.floor(half / opt.pas_yaw_deg);
        for (let k = -n; k <= n; k++) yaws.push((((m.yawCentru + k * opt.pas_yaw_deg) % 360) + 360) % 360);
      }
      for (const yaw of yaws) for (const tilt of tilts) cands.push({ m: mi, h: hi, yaw: Math.round(yaw * 10) / 10, tilt });
    });
  });

  // 3. State + gain evaluation
  const best = new Float32Array(nS).fill(-1); // best quality so far per sample, -1 = not covered
  let wTot = 0, aTot = 0, wCov = 0, aCov = 0;
  for (let s = 0; s < nS; s++) { wTot += S.w[s]; aTot += S.area[s]; }

  /** mode 0 = optimiser gain, 1 = apply (returns gain, updates state), 2 = importance-weighted new area only. */
  const newArea = { v: 0 };
  const evaluate = (c: Cand, mode: 0 | 1 | 2): number => {
    const m = mounts[c.m], h = m.inaltimi[c.h], list = vis[c.m][c.h];
    const y = c.yaw * DEG, t = c.tilt * DEG;
    const f0 = Math.sin(y) * Math.cos(t), f1 = Math.cos(y) * Math.cos(t), f2 = -Math.sin(t);
    const r0 = Math.cos(y), r1 = -Math.sin(y);
    const d0 = -f2 * r1, d1 = f2 * r0, d2 = f0 * r1 - f1 * r0;
    const rhoK = o.fx * o.fy * h;
    let g = 0, area = 0;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      const px = S.x[s] - m.x, py = S.y[s] - m.y;
      const zc = px * f0 + py * f1 - h * f2;
      if (zc <= 0.05) continue;
      const un = (px * r0 + py * r1) / (zc * o.tanH);
      if (un > 1 || un < -1) continue;
      const vn = (px * d0 + py * d1 - h * d2) / (zc * o.tanV);
      if (vn > 1 || vn < -1) continue;
      const rho = rhoK / (zc * zc * zc);
      if (rho < q.densitate_min_px_m2) continue;
      const e = Math.max(Math.abs(un), Math.abs(vn));
      const ql = Math.min(1, Math.log(rho / q.densitate_min_px_m2) / logK) * (1 - q.penalizare_margine * e * e);
      const prev = best[s];
      if (prev < 0) {
        area += S.area[s];
        g += mode === 2 ? S.w[s] : S.w[s] * (1 - lambda + lambda * ql);
        if (mode === 1) { best[s] = ql; wCov += S.w[s]; aCov += S.area[s]; }
      } else if (ql > prev && mode !== 2) {
        g += S.w[s] * lambda * (ql - prev);
        if (mode === 1) best[s] = ql;
      }
    }
    newArea.v = area;
    return g;
  };

  const used: number[][] = mounts.map(() => []);
  const valid = (c: Cand) => used[c.m].length < mc.max_camere_pe_punct && used[c.m].every((y) => angleDiff(y, c.yaw) >= mc.unghi_minim_intre_camere_deg);

  const run = (pool: number[], mode: 0 | 2, limit: number, onPick: (c: Cand, gain: number, area: number) => boolean): "limita" | "castig_minim" | "fara_candidati" | "oprit" => {
    const heap = new MaxHeap();
    const stamp = new Int32Array(cands.length).fill(-1);
    for (const ci of pool) { const g = evaluate(cands[ci], mode); if (g > 0) { heap.push(ci, g); stamp[ci] = 0; } }
    let round = 0;
    while (round < limit) {
      let picked = -1, gain = 0;
      while (heap.size) {
        const [ci, key] = heap.pop();
        const c = cands[ci];
        if (!valid(c)) continue;
        if (stamp[ci] === round) { picked = ci; gain = key; break; }
        const g = evaluate(c, mode);
        stamp[ci] = round;
        if (g > 0) heap.push(ci, g);
      }
      if (picked < 0) return "fara_candidati";
      if (gain < opt.castig_minim_m2) return "castig_minim";
      const c = cands[picked];
      evaluate(c, 1);
      used[c.m].push(c.yaw);
      round++;
      if (!onPick(c, gain, newArea.v)) return "oprit";
    }
    return "limita";
  };

  // 4. Main loop over the mount points that exist
  const cameras: Camera[] = [];
  const steps: OptimizeStep[] = [];
  const width = Math.max(2, String(opt.max_camere).length);
  const pool = cands.map((_, i) => i).filter((i) => usable(mounts[cands[i].m]));
  const end = run(pool, 0, opt.max_camere, (c, gain, area) => {
    const m = mounts[c.m];
    const id = `cam_${String(cameras.length + 1).padStart(width, "0")}`;
    cameras.push({ id, punct: m.id, tipMontaj: m.tip, loc: m.nume, x: m.x, y: m.y, h: m.inaltimi[c.h], yaw: c.yaw, tilt: c.tilt });
    steps.push({ camera_id: id, castig: gain, arie_noua_m2: area, acoperire: aCov / aTot, acoperire_ponderata: wCov / wTot });
    return wCov / wTot < opt.tinta_acoperire;
  });
  const motivOprire = end === "limita" ? "max_camere" : end === "oprit" ? "tinta_acoperire" : end;
  const acoperire = aCov / aTot, acoperirePonderata = wCov / wTot;

  // 5. Suggestions: what to add next, including new poles that do not exist on the map.
  const suggestions: Suggestion[] = [];
  if (cfg.sugestii.numar > 0) {
    run(cands.map((_, i) => i), 2, cfg.sugestii.numar, (c, _gain, area) => {
      const m = mounts[c.m];
      suggestions.push({ x: m.x, y: m.y, h: m.inaltimi[c.h], yaw: c.yaw, tilt: c.tilt, tip: m.tip, loc: m.nume, sintetic: m.sintetic, castig_m2: area });
      return true;
    });
  }

  return { cameras, suggestions, steps, motivOprire, acoperire, acoperirePonderata, candidati: pool.length, puncte: mounts.filter(usable).length };
}
