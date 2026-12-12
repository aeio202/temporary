import { env } from "./env.ts";

// Demo clock: an anchor time that advances with real time. Overridable at runtime (demo panel).
let anchor: { demo: number; real: number } | null = env.demoClock
  ? { demo: Date.parse(env.demoClock), real: Date.now() }
  : null;

export function now(): Date {
  if (!anchor) return new Date();
  return new Date(anchor.demo + (Date.now() - anchor.real));
}

export function setDemoClock(iso: string | null) {
  anchor = iso ? { demo: Date.parse(iso), real: Date.now() } : null;
}

export function isDemoClock() {
  return anchor !== null;
}

/** Format a Date in Europe/Bucharest as "HH:mm" (or with weekday). */
export function fmtLocal(d: Date | string, withDay = false): string {
  const date = typeof d === "string" ? new Date(d) : d;
  return new Intl.DateTimeFormat("ro-RO", {
    timeZone: "Europe/Bucharest",
    hour: "2-digit",
    minute: "2-digit",
    ...(withDay ? { weekday: "short", day: "2-digit", month: "2-digit" } : {}),
  }).format(date);
}
