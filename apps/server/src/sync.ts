// Upserts the data/ sources into Supabase. Used by the admin "Sync" button and `npm run seed`.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { EventItem, Poi, Zone } from "../../../packages/shared/types.ts";
import { requireDb } from "./db.ts";
import { files, readJson, withZones } from "./data.ts";

export async function syncZonesAndPois(zones: Zone[], pois: Poi[]) {
  const db = requireDb();
  const z = await db.from("zones").upsert(zones.map(({ id, name, polygon, capacity_estimate }) => ({ id, name, polygon, capacity_estimate })));
  if (z.error) throw z.error;
  const placed = withZones(pois, zones);
  const p = await db.from("pois").upsert(placed);
  if (p.error) throw p.error;
  // Remove rows that no longer exist in the source files.
  const ids = (xs: { id: string }[]) => `(${xs.map((x) => `"${x.id}"`).join(",")})`;
  if (pois.length) await db.from("pois").delete().not("id", "in", ids(pois));
  if (zones.length) await db.from("zones").delete().not("id", "in", ids(zones));
  return { zones: zones.length, pois: placed.length };
}

export async function syncEvents(events: EventItem[]) {
  const db = requireDb();
  const r = await db.from("events").upsert(events);
  if (r.error) throw r.error;
  if (events.length) await db.from("events").delete().not("id", "in", `(${events.map((e) => `"${e.id}"`).join(",")})`);
  return events.length;
}

/** Splits each data/kb/*.md file into chunks on "## " headings. */
export async function loadKbChunks() {
  const names = (await readdir(files.kbDir)).filter((f) => f.endsWith(".md")).sort();
  const chunks: { id: string; source: string; title: string; content: string }[] = [];
  for (const name of names) {
    const raw = (await readFile(path.join(files.kbDir, name), "utf8")).replace(/\r\n/g, "\n");
    const docTitle = raw.match(/^# (.+)$/m)?.[1]?.trim() ?? name;
    const sections = raw.split(/^## /m).slice(1);
    const base = name.replace(/\.md$/, "");
    if (sections.length === 0) {
      chunks.push({ id: base, source: name, title: docTitle, content: raw.trim() });
      continue;
    }
    sections.forEach((sec, i) => {
      const [heading, ...rest] = sec.split("\n");
      chunks.push({ id: `${base}#${i + 1}`, source: name, title: `${docTitle} — ${heading.trim()}`, content: rest.join("\n").trim() });
    });
  }
  return chunks;
}

export async function syncKb() {
  const db = requireDb();
  const chunks = await loadKbChunks();
  const del = await db.from("kb_chunks").delete().neq("id", "");
  if (del.error) throw del.error;
  const r = await db.from("kb_chunks").insert(chunks);
  if (r.error) throw r.error;
  return chunks.length;
}

export async function syncAll() {
  const zones = await readJson<Zone[]>(files.zones, []);
  const pois = await readJson<Poi[]>(files.pois, []);
  const events = await readJson<EventItem[]>(files.events, []);
  const zp = await syncZonesAndPois(zones, pois);
  const ev = await syncEvents(events);
  const kb = await syncKb();
  return { ...zp, events: ev, kb_chunks: kb };
}
