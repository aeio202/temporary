// Camera coverage planner: shared types. Plain erasable TS (runs in Node directly and in the browser).
//
// Coordinate frames
//   official metres  x = east, y = north around the official map's projection origin (data/cameras/official-map.json)
//   map metres       x = right, y = up on the map image, origin = config.harta.origine_px. ALL geometry here uses this.
//   image pixels     nibiru-map-2026.webp, origin top-left, y down (what the rest of the app uses)
//   GPS              lat/lon derived from map metres through config.georef (fictitious origin by default)

/** [x, y] in map metres. */
export type Pt = [number, number];
/** Open ring (first point is not repeated at the end). */
export type Ring = Pt[];
/** [outer, ...holes] */
export type Poly = Ring[];
export type MultiPoly = Poly[];
export type BBox = [minX: number, minY: number, maxX: number, maxY: number];

// ---------- config (data/cameras/config.json; keys are Romanian because the team edits this file) ----------

export interface CamerasConfig {
  grid: { celula_m: number; esantioane_pe_latura: number; arie_minima_utila: number };
  harta: { imagine: string; latime_px: number; inaltime_px: number; px_pe_m: number; rotatie_fata_de_nord_deg: number; tx: number; ty: number; origine_px: [number, number] };
  georef: { origine: { lat: number; lon: number }; rotatie_nord_deg: number };
  contur: { anvelopa_px: [number, number][]; inchidere_goluri_m: number; simplificare_m: number; gaura_minima_m2: number; suprafete_excluse: string[] };
  camera: { model: string; rezolutie_px: [number, number]; fov_h_deg: number; fov_v_deg: number; distanta_max_m: number; tilt_min_deg: number; tilt_max_deg: number };
  montaj: {
    distanta_minima_intre_puncte_m: number;
    max_camere_pe_punct: number;
    unghi_minim_intre_camere_deg: number;
    decalaj_m: number;
    colt_cladire: { activ: boolean; catarg_m: number; inaltime_min_cladire_m: number; deschidere_deg: number };
    scena: { activ: boolean; inaltime_mare_m: number; inaltime_mica_m: number; prag_arie_m2: number; deschidere_deg: number };
    intrare: { activ: boolean; catarg_m: number };
    turn: { activ: boolean; catarg_m: number; inaltime_min_m: number };
    gard_incinta: { activ: boolean; inaltime_m: number; pas_m: number; deschidere_deg: number };
    gard_perimetru: { activ: boolean; inaltime_m: number; pas_m: number; deschidere_deg: number };
    totem: { activ: boolean; inaltime_m: number };
    stalp_nou: { activ: boolean; inaltime_m: number; pas_m: number; distanta_fata_de_obstacole_m: number };
  };
  obstacole: {
    copaci: { activ: boolean; inaltime_m: number; baza_coroana_m: number; raza_m: number };
    sfere: { activ: boolean };
    modele_deschise: string[];
    modele_fara_montaj: string[];
    inaltime_implicita_m: number;
    suprascrieri: Record<string, { inaltime_m?: number; obstacol?: boolean; montaj?: boolean; nota?: string }>;
  };
  calitate: { densitate_min_px_m2: number; densitate_buna_px_m2: number; penalizare_margine: number; prag_principala: number; procent_min: number };
  ponderi: { suprafete: Record<string, number>; implicit: number; zone_fierbinti: { pondere: number; incinte: boolean; raza_scena_m: number; raza_intrare_m: number } };
  optimizare: { max_camere: number; tinta_acoperire: number; pas_yaw_deg: number; tilt_suplimentar_deg: number[]; pondere_calitate: number; castig_minim_m2: number; rezolutie_raster_m: number };
  zone_oarbe: { arie_minima_m2: number; simplificare_m: number };
  sugestii: { numar: number };
  /** Crowd heatmap: colour scale and the simulated snapshot (npm run cameras:snapshot). */
  aglomeratie?: CrowdConfig;
}

/** [near, far] people per m². */
type Range = [number, number];
/** A crowd around something: [near, far] densities up to `raza_m`, then fading to 0 over `estompare_m`. */
export interface CrowdSource { raza_m: number; densitate: Range; estompare_m: number }
/** The crowd in front of a stage (inside an opening angle facing the audience). primii_m 0 = no packed first rows. */
export interface StageCrowd { unghi_deschidere_deg: number; primii_m: number; densitate_primii_m?: Range; pana_la_m: number; densitate_rest: Range; estompare_m: number }
/** An extra crowd: around the obstacles named (or of the type) `langa`, else along the festival edge; x_min_m keeps only x ≥ it. */
export interface CrowdZone extends CrowdSource { nume: string; langa?: string; x_min_m?: number }
export interface CrowdSim {
  seed: number;
  zgomot: number;
  /** By obstacle name (scene.json). */
  scene: Record<string, StageCrowd>;
  porti: CrowdSource;
  baruri: CrowdSource;
  food_court: CrowdSource;
  toalete: CrowdSource;
  zone?: CrowdZone[];
  alei: Range;
  relaxare: Range;
  margine_m: number;
  margine: Range;
  /** Multiplies the source confidence (rain, smoke). Default 1. */
  incredere_factor?: number;
}
/** What a scenario changes in `simulare`: objects are merged key by key, arrays and numbers replace; a stage set to null is removed. */
export type CrowdSimOverride =
  { [K in Exclude<keyof CrowdSim, "scene">]?: CrowdSim[K] extends number | unknown[] | undefined ? CrowdSim[K] : Partial<CrowdSim[K]> }
  & { scene?: Record<string, Partial<StageCrowd> | null> };
export interface CrowdScenario {
  /** Also the file name: data/cameras/scenarii/<id>.json. */
  id: string;
  nume: string;
  ts: string;
  descriere: string;
  checkin_total_zi: number;
  /** Obstacles each red zone must be next to (one red zone per name); [] = no red zone. Checked by snapshot-check.ts. */
  zone_rosii: string[];
  simulare?: CrowdSimOverride;
}
export interface CrowdConfig {
  /** Upper bound (exclusive) of each colour class, people per m². */
  clase_pers_m2: { lime: number; verde: number; galben: number; portocaliu: number };
  prag_alerta_pers_m2: number;
  prag_monitorizare_pers_m2: number;
  /** Scenario shown first (and served by /api/cameras/snapshot). */
  scenariu_implicit: string;
  /** Common base of every scenario. */
  simulare: CrowdSim;
  scenarii: CrowdScenario[];
}

// ---------- official map (input) ----------

export interface OfficialMap {
  sursa: string;
  extras_la: string;
  proiectie: { lon0: number; lat0: number; metri_pe_grad_lon: number; metri_pe_grad_lat: number };
  cladiri: { id: string; nume: string | null; clasa: string | null; inaltime_m: number | null; model: string | null; poligon: Pt[] }[];
  etaje: { id: string | null; baza: string; nume: string | null; inaltime_m: number | null; poligon: Pt[] }[];
  copaci: { x: number; y: number; tip: string }[];
  sfere: { id: string; x: number; y: number; tip: string; inaltime_m: number | null }[];
  suprafete: { id: string; tip: string; poligon: Pt[][] }[];
  recuzita: { id: string; nume: string; tip: string; x: number; y: number }[];
}

// ---------- scene ----------

export type ObstacleKind = "scena" | "bar" | "stand" | "cort" | "toaleta" | "intrare" | "turn" | "cladire" | "etaj" | "copac" | "sfera" | "atractie" | "mic";

/** A vertical prism: footprint `ring` between heights z0 and z1 (z0 > 0 = a tree crown: rays pass underneath). */
export interface Obstacle {
  id: string;
  nume: string;
  tip: ObstacleKind;
  z0: number;
  z1: number;
  ring: Ring;
  convex: boolean;
  bbox: BBox;
}

/** Open structure (fenced enclosure, sports court): drawn and used for mount points, but not an obstacle. */
export interface Enclosure { id: string; nume: string; model: string; ring: Ring; bbox: BBox }

export interface Surface { id: string; tip: string; poly: Poly; bbox: BBox; area: number }

export type MountKind = "colt_cladire" | "scena" | "intrare" | "turn" | "gard_incinta" | "gard_perimetru" | "totem" | "stalp_nou";

export interface MountPoint {
  id: string;
  tip: MountKind;
  /** Human-readable place, e.g. "colț BAR 07". */
  nume: string;
  x: number;
  y: number;
  /** Mounting heights to try (metres above ground). */
  inaltimi: number[];
  /** Allowed yaw sector, clockwise from map-up, in degrees: centre ± semi. semi = 180 means any direction. */
  yawCentru: number;
  yawSemi: number;
  /** Id of the structure it is mounted on (obstacle / enclosure), if any. */
  structura: string | null;
  /** true = does not exist on the official map (a new pole we would have to install). */
  sintetic: boolean;
}

export interface HotZone { nume: string; pondere: number; poly?: Poly; centru?: Pt; raza?: number }

export interface Scene {
  /** Festival area (may be several polygons, with holes). */
  contur: MultiPoly;
  conturArea: number;
  /** contur minus solid obstacle footprints: where people can stand. */
  liber: MultiPoly;
  liberArea: number;
  bbox: BBox;
  obstacole: Obstacle[];
  incinte: Enclosure[];
  suprafete: Surface[];
  zoneFierbinti: HotZone[];
  puncteMontare: MountPoint[];
}

// ---------- cameras ----------

export interface Camera {
  id: string;
  /** Mount point id. */
  punct: string;
  tipMontaj: MountKind;
  loc: string;
  x: number;
  y: number;
  /** Height above ground, metres. */
  h: number;
  /** Clockwise from map-up, degrees. */
  yaw: number;
  /** Below the horizon, degrees. */
  tilt: number;
}

export interface CameraView {
  camera: Camera;
  /** Frustum ∩ ground ∩ festival, no occlusion. */
  teoretic: MultiPoly;
  /** What the camera really sees on the ground (teoretic minus obstacle shadows). */
  vizibil: MultiPoly;
  arie: number;
  /** Image pixel -> map metres. */
  H: number[][];
}

// ---------- grid ----------

export interface Cell {
  id: string;
  r: number;
  c: number;
  /** Centre, map metres. */
  cx: number;
  cy: number;
  /** Free area inside the festival (m²). */
  arie: number;
  /** Importance weight (surface type, hot zones). */
  pondere: number;
}

export interface Grid {
  size: number;
  cols: number;
  rows: number;
  cells: Cell[];
  /** cell index by r * cols + c (r = floor(y / size), counted from the bottom of the map), or -1. */
  index: Int32Array;
  /**
   * Sample points used by the optimiser (n per cell side, only the free ones). `w` = importance-weighted area the
   * sample stands for, `area` = plain area, `start[i]..start[i+1]` = the samples of cell i.
   */
  samples: { x: Float32Array; y: Float32Array; cell: Int32Array; w: Float32Array; area: Float32Array; start: Int32Array };
}

export interface CellCamera { camera_id: string; procent: number; calitate: number; rol: "principala" | "secundara"; scor: number }

export interface BlindZone { id: string; poly: Poly; arie: number; motiv: "neacoperit" | "in_spatele_obstacolului"; obstacol: string | null; centru: Pt }

export interface Suggestion { x: number; y: number; h: number; yaw: number; tilt: number; tip: MountKind; loc: string; sintetic: boolean; castig_m2: number }
