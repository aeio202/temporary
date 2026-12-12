import { Router } from "express";
import { z } from "zod";
import * as sim from "../demo/simulator.ts";
import { isDemoClock, now, setDemoClock } from "../clock.ts";

export const demoRouter = Router();

const withClock = <T extends object>(s: T) => ({ ...s, clock: now().toISOString(), demo_clock: isDemoClock() });

demoRouter.get("/demo/status", (_req, res) => void res.json(withClock(sim.status())));
demoRouter.post("/demo/start", (req, res) => {
  const { speed } = z.object({ speed: z.number().optional() }).parse(req.body ?? {});
  res.json(withClock(sim.start(speed)));
});
demoRouter.post("/demo/pause", (_req, res) => void res.json(withClock(sim.pause())));
demoRouter.post("/demo/resume", (_req, res) => void res.json(withClock(sim.resume())));
demoRouter.post("/demo/speed", (req, res) => {
  const { speed } = z.object({ speed: z.number() }).parse(req.body);
  res.json(withClock(sim.setSpeed(speed)));
});
demoRouter.post("/demo/reset", async (req, res) => {
  const { all } = z.object({ all: z.boolean().optional() }).parse(req.body ?? {});
  res.json(withClock(await sim.reset(all ?? false)));
});
demoRouter.post("/demo/clock", (req, res) => {
  const { iso } = z.object({ iso: z.string().nullable() }).parse(req.body);
  setDemoClock(iso);
  res.json(withClock(sim.status()));
});
