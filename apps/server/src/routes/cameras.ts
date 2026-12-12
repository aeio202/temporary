// SIMULATED CCTV plan on the official map: the files written by `npm run cameras:build` (data/cameras/*.json).
//   GET /api/cameras/scene | cameras | grid | report      (report = coverage_report.json)
//   GET /api/cameras/snapshot                             (crowd snapshot on these cameras: npm run cameras:snapshot)
// Read from disk on every request, so a new build shows up after a page refresh.
import { Router } from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DATA_DIR } from "../env.ts";

const FILES: Record<string, string> = { scene: "scene.json", cameras: "cameras.json", grid: "grid.json", report: "coverage_report.json", snapshot: "snapshot.json" };

export const camerasRouter = Router();

camerasRouter.get("/cameras/:name", async (req, res) => {
  const file = FILES[String(req.params.name).replace(/\.json$/, "")];
  if (!file) return void res.status(404).json({ error: "unknown file", available: Object.keys(FILES) });
  try {
    res.type("application/json").send(await readFile(path.join(DATA_DIR, "cameras", file), "utf8"));
  } catch {
    res.status(404).json({ error: `data/cameras/${file} lipsește: rulează \`npm run ${file === "snapshot.json" ? "cameras:snapshot" : "cameras:build"}\`` });
  }
});
