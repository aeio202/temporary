import type { FanMessage, Incident } from "./types.ts";

/** How much each intent says about on-site pressure (0 = not a signal). */
export const INTENT_WEIGHT: Record<string, number> = {
  crowd: 3, safety: 3, medical: 3, water: 1.5, queue: 1.5, toilet: 1, transport: 0.8, complaint: 1, lost_found: 1,
};

export interface ZonePressure {
  score: number; // 0..1
  messages: number;
  weighted: number;
  openIncidents: number;
  byIntent: Record<string, number>;
}

/** Live pressure of one zone from recent fan messages (already windowed) and open incidents. */
export function zonePressure(zoneId: string, recent: FanMessage[], incidents: Incident[]): ZonePressure {
  const byIntent: Record<string, number> = {};
  let weighted = 0;
  let messages = 0;
  for (const m of recent) {
    if (m.zone_id !== zoneId) continue;
    messages++;
    const intent = m.intent ?? "other";
    byIntent[intent] = (byIntent[intent] ?? 0) + 1;
    weighted += (INTENT_WEIGHT[intent] ?? 0.2) * (1 + 0.5 * (m.urgency ?? 0));
  }
  const open = incidents.filter((i) => i.zone_id === zoneId && i.status !== "resolved");
  weighted += open.reduce((s, i) => s + i.severity * 2.5, 0);
  return { score: 1 - Math.exp(-weighted / 12), messages, weighted, openIncidents: open.length, byIntent };
}

/** green -> yellow -> red */
export function pressureColor(score: number): string {
  const s = Math.max(0, Math.min(1, score));
  const hue = 130 - 130 * s;
  return `hsl(${hue} 90% 50%)`;
}
