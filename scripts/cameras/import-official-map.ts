// Imports the geometry of the official NIBIRU map (https://nibiru.net/harta, the 3D widget) into
// data/cameras/official-map.json: building footprints with heights, trees, planets, ground surfaces, totems.
// The widget ships this data inside its JavaScript bundle; it is parsed as *data* (no eval, nothing is executed).
//
//   node scripts/cameras/import-official-map.ts                 download from nibiru.net
//   node scripts/cameras/import-official-map.ts --from file.js  parse a saved copy of the widget chunk
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");
const OUT = path.join(ROOT, "data/cameras/official-map.json");
const SITE = "https://nibiru.net";
const UA = { "user-agent": "Mozilla/5.0 (map import)" };

// ---------- safe parser for JS data literals (objects, arrays, strings, numbers, !0 / !1) ----------

function parseLiteral(src: string, start: number): { value: unknown; end: number } {
  let i = start;
  const fail = (m: string): never => { throw new Error(`${m} at ${i}: …${src.slice(Math.max(0, i - 30), i + 30)}…`); };
  const ws = () => { while (i < src.length && /\s/.test(src[i])) i++; };
  const str = () => {
    const q = src[i++];
    let out = "";
    while (i < src.length && src[i] !== q) {
      let c = src[i++];
      if (c === "\\") {
        c = src[i++];
        if (c === "n") out += "\n";
        else if (c === "t") out += "\t";
        else if (c === "u") { out += String.fromCharCode(parseInt(src.slice(i, i + 4), 16)); i += 4; }
        else if (c === "x") { out += String.fromCharCode(parseInt(src.slice(i, i + 2), 16)); i += 2; }
        else out += c;
      } else {
        if (q === "`" && c === "$" && src[i] === "{") fail("template interpolation (code, not data)");
        out += c;
      }
    }
    i++;
    return out;
  };
  const value = (): unknown => {
    ws();
    const c = src[i];
    if (c === "{") {
      i++;
      const o: Record<string, unknown> = {};
      ws();
      while (src[i] !== "}") {
        ws();
        let k: string;
        if (src[i] === '"' || src[i] === "'") k = str();
        else {
          const m = /^[A-Za-z_$][\w$]*|^\d+(\.\d+)?/.exec(src.slice(i, i + 80));
          if (!m) fail("key expected");
          k = m![0];
          i += k.length;
        }
        ws();
        if (src[i] !== ":") fail("':' expected");
        i++;
        o[k] = value();
        ws();
        if (src[i] === ",") i++;
        ws();
      }
      i++;
      return o;
    }
    if (c === "[") {
      i++;
      const a: unknown[] = [];
      ws();
      while (src[i] !== "]") {
        a.push(value());
        ws();
        if (src[i] === ",") i++;
        ws();
      }
      i++;
      return a;
    }
    if (c === '"' || c === "'" || c === "`") return str();
    if (c === "!" && (src[i + 1] === "0" || src[i + 1] === "1")) { i += 2; return src[i - 1] === "0"; }
    if (src.startsWith("null", i)) { i += 4; return null; }
    if (src.startsWith("void 0", i)) { i += 6; return null; }
    if (src.startsWith("true", i)) { i += 4; return true; }
    if (src.startsWith("false", i)) { i += 5; return false; }
    const m = /^-?(0x[0-9a-fA-F]+|(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?)/.exec(src.slice(i, i + 40));
    if (!m) fail("unsupported token (code, not data)");
    i += m![0].length;
    return Number(m![0]);
  };
  const v = value();
  return { value: v, end: i };
}

/** Parses the array literal that contains the first match of `marker` (which must sit at the array's first element). */
function arrayAt(src: string, marker: string): unknown[] | null {
  const at = src.indexOf(marker);
  if (at < 0) return null;
  const open = src.lastIndexOf("[", at);
  if (open < 0 || at - open > 4) return null;
  return parseLiteral(src, open).value as unknown[];
}

// ---------- download ----------

async function text(url: string): Promise<string> {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.text();
}

/** The widget is a lazily loaded chunk: follow chunk references from the page until one contains the map features. */
async function downloadWidget(): Promise<string> {
  const html = await text(`${SITE}/harta`);
  const seen = new Set<string>();
  let queue = [...new Set(html.match(/\/_next\/static\/chunks\/[\w.~-]+\.js/g) ?? [])];
  for (let depth = 0; depth < 3 && queue.length; depth++) {
    const next: string[] = [];
    for (const p of queue) {
      if (seen.has(p)) continue;
      seen.add(p);
      const js = await text(SITE + p);
      if (js.includes('kind:"building"') && js.includes('type:"Feature"')) return js;
      for (const m of js.match(/static\/chunks\/[\w.~-]+\.js/g) ?? []) next.push("/_next/" + m);
    }
    queue = [...new Set(next)];
  }
  throw new Error("Could not find the map widget chunk on nibiru.net/harta (the site may have changed).");
}

// ---------- convert ----------

interface Feature {
  properties: Record<string, unknown> & { id?: string; kind?: string; type?: string; name?: string; class?: string; height_m?: number; model?: string | null; stack?: { p: Record<string, unknown>; ring: [number, number][] }[] };
  geometry: { type: "Polygon" | "Point"; coordinates: unknown };
}

const fromArg = process.argv.indexOf("--from");
const src = fromArg > 0 ? fs.readFileSync(process.argv[fromArg + 1], "utf8") : await downloadWidget();

const features = arrayAt(src, '{type:"Feature",properties:') as Feature[] | null;
if (!features) throw new Error("Feature list not found in the widget.");

// Local projection used by the widget: [(lon - lon0) * 111320 * cos(lat0), (lat - lat0) * 111320]
const pm = /\(\w-(\d+\.\d+)\)\*\w+,\(\w-(\d+\.\d+)\)\*111320\]/.exec(src);
if (!pm) throw new Error("Projection origin not found in the widget.");
const lon0 = Number(pm[1]);
const lat0 = Number(pm[2]);
const kx = 111320 * Math.cos((lat0 * Math.PI) / 180);
const r2 = (n: number) => Math.round(n * 100) / 100;
const toM = (c: [number, number]): [number, number] => [r2((c[0] - lon0) * kx), r2((c[1] - lat0) * 111320)];
/** GeoJSON ring (closed) -> open ring in metres, without consecutive duplicates. */
const ring = (coords: [number, number][]): [number, number][] => {
  const out: [number, number][] = [];
  for (const c of coords) {
    const p = toM(c);
    const last = out[out.length - 1];
    if (!last || last[0] !== p[0] || last[1] !== p[1]) out.push(p);
  }
  if (out.length > 1 && out[0][0] === out[out.length - 1][0] && out[0][1] === out[out.length - 1][1]) out.pop();
  return out;
};

const cladiri = [];
const etaje = [];
const copaci = [];
const sfere = [];
const suprafete = [];
for (const f of features) {
  const p = f.properties;
  if (p.kind === "building" && f.geometry.type === "Polygon") {
    const rings = f.geometry.coordinates as [number, number][][];
    cladiri.push({ id: p.id, nume: p.name ?? null, clasa: p.class ?? null, inaltime_m: p.height_m ?? null, model: p.model ?? null, poligon: ring(rings[0]) });
    for (const s of p.stack ?? []) {
      etaje.push({ id: s.p.id ?? null, baza: p.id, nume: s.p.name ?? p.name ?? null, inaltime_m: (s.p.height_m as number | undefined) ?? null, poligon: ring(s.ring) });
    }
  } else if (p.kind === "prop3d" && f.geometry.type === "Point") {
    const [x, y] = toM(f.geometry.coordinates as [number, number]);
    if (p.type === "tree" || p.type === "tree2") copaci.push({ x, y, tip: p.type });
    else sfere.push({ id: p.id, x, y, tip: p.type, inaltime_m: p.height_m ?? null });
  } else if (p.kind === "surface" && f.geometry.type === "Polygon") {
    suprafete.push({ id: p.id, tip: p.type, poligon: (f.geometry.coordinates as [number, number][][]).map(ring) });
  }
}

type Prop = { id: string; name: string; kind?: string; type?: string; x: number; y: number };
const recuzita = [
  ...((arrayAt(src, '{id:"tot-') as Prop[] | null) ?? []).map((t) => ({ id: t.id, nume: t.name, tip: "totem", x: r2(t.x), y: r2(t.y) })),
  ...((arrayAt(src, '{id:"atm",name:') as Prop[] | null) ?? []).map((t) => ({ id: t.id, nume: t.name, tip: t.kind ?? "recuzita", x: r2(t.x), y: r2(t.y) })),
];

const out = {
  sursa: `${SITE}/harta — widgetul 3D oficial (geometria e inclusă în codul public al paginii)`,
  atribuire: "Date hartă © NIBIRU; fundal © colaboratorii OpenStreetMap (ODbL), conform widgetului oficial",
  extras_la: new Date().toISOString().slice(0, 10),
  nota: "Coordonate în metri locali ai hărții oficiale: x = est, y = nord, față de proiectie.lon0/lat0. Folosit doar ca geometrie (obstacole, suprafețe, locuri de montare); pozițiile camerelor sunt simulate.",
  proiectie: { lon0, lat0, metri_pe_grad_lon: r2(kx), metri_pe_grad_lat: 111320 },
  cladiri,
  etaje,
  copaci,
  sfere,
  suprafete,
  recuzita,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(out) + "\n");
console.log(`official-map.json: ${cladiri.length} clădiri (+${etaje.length} etaje), ${copaci.length} copaci, ${sfere.length} sfere/domuri, ${suprafete.length} suprafețe, ${recuzita.length} recuzită → ${path.relative(ROOT, OUT)} (${Math.round(fs.statSync(OUT).size / 1024)} KB)`);
