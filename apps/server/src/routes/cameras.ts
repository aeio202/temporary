// SIMULATED CCTV plan on the official map: the files written by `npm run cameras:build` (data/cameras/*.json).
//   GET /api/cameras/scene | cameras | grid | report      (report = coverage_report.json)
//   GET /api/cameras/scenarii                             (crowd scenarios on these cameras: npm run cameras:snapshot)
//   GET /api/cameras/scenarii/:id                         (one scenario, snapshot format)
//   GET /api/cameras/snapshot                             (the default scenario)
// Read from disk on every request, so a new build shows up after a page refresh.
import { Router, type Response } from "express";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DATA_DIR } from "../env.ts";

const FILES: Record<string, string> = { scene: "scene.json", cameras: "cameras.json", grid: "grid.json", report: "coverage_report.json" };
const dir = path.join(DATA_DIR, "cameras");
const NO_SCENARIOS = { error: "data/cameras/scenarii lipsește: rulează `npm run cameras:snapshot`" };

const sendFile = async (res: Response, file: string, missing: object) => {
  try {
    res.type("application/json").send(await readFile(path.join(dir, file), "utf8"));
  } catch {
    res.status(404).json(missing);
  }
};
const scenarioIndex = async (): Promise<{ implicit: string; scenarii: { id: string }[] } | null> => {
  try {
    return JSON.parse(await readFile(path.join(dir, "scenarii", "index.json"), "utf8"));
  } catch {
    return null;
  }
};

export const camerasRouter = Router();

camerasRouter.get("/cameras/scenarii", (_req, res) => sendFile(res, path.join("scenarii", "index.json"), NO_SCENARIOS));

camerasRouter.get("/cameras/scenarii/:id", async (req, res) => {
  const id = String(req.params.id).replace(/\.json$/, "");
  const index = await scenarioIndex();
  if (!index) return void res.status(404).json(NO_SCENARIOS);
  // Only ids from the index (they are also checked as plain slugs), so the path can never leave data/cameras/scenarii.
  if (!/^[a-z0-9-]+$/.test(id) || !index.scenarii.some((s) => s.id === id)) return void res.status(404).json({ error: "scenariu necunoscut", available: index.scenarii.map((s) => s.id) });
  await sendFile(res, path.join("scenarii", `${id}.json`), NO_SCENARIOS);
});

camerasRouter.get("/cameras/snapshot", async (_req, res) => {
  const index = await scenarioIndex();
  if (!index) return void res.status(404).json(NO_SCENARIOS);
  await sendFile(res, path.join("scenarii", `${index.implicit}.json`), NO_SCENARIOS);
});

camerasRouter.get("/cameras/:name", async (req, res) => {
  const file = FILES[String(req.params.name).replace(/\.json$/, "")];
  if (!file) return void res.status(404).json({ error: "unknown file", available: [...Object.keys(FILES), "scenarii", "snapshot"] });
  await sendFile(res, file, { error: `data/cameras/${file} lipsește: rulează \`npm run cameras:build\`` });
});
