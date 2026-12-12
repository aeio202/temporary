// "Fan messages are sensors": every fan message is classified (intent, urgency, language) with
// claude-haiku-5-5 and stored in fan_messages. The zone comes from the user's map position, not the LLM.
// Runs async (never blocks the chat answer). Keyword fallback when there is no API key or the call fails.
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { INTENTS, type Intent } from "../../../packages/shared/types.ts";
import { normalize } from "../../../packages/shared/geo.ts";
import { hasAnthropic } from "./env.ts";
import { insertFanMessage, zoneAt } from "./store.ts";

export const CLASSIFIER_MODEL = "claude-haiku-5-5";
const client = hasAnthropic ? new Anthropic() : null;

const Classification = z.object({
  intent: z.enum(INTENTS),
  urgency: z.number().int().min(0).max(3),
  lang: z.enum(["ro", "en", "other"]),
});
export type ClassificationT = z.infer<typeof Classification>;

const SYSTEM = `You label messages that festival-goers send to the NIBIRU resort assistant (Costinești, Romania). Messages are short, often Romanian with typos, slang and no diacritics, sometimes English.

intent (pick the single best):
- schedule: who plays / when / what's on
- directions: where is X, how to get somewhere inside the resort
- food / drink: food, restaurants, bars, alcohol
- water: drinking water, thirst, heat ("e foarte cald", "mor de sete")
- toilet: toilets, WC, toilet queues or dirty toilets
- transport: bus, train, taxi, parking, going home, last bus
- queue: complaints or questions about long queues/waiting (entrance, bar, bus)
- crowd: overcrowding, pushing, can't move, too many people
- safety: fights, theft, aggression, feeling unsafe, security
- medical: someone fainted, injured, sick, needs a doctor
- lost_found: lost items, lost friends or children
- tickets_payment: tickets, wristbands, top-up, card, prices, refunds
- info: other practical info (hours, rules, lockers, accessibility)
- complaint: general complaints not covered above
- smalltalk: greetings, thanks, jokes
- other

urgency: 0 = informational, 1 = mild discomfort/annoyance, 2 = needs staff attention soon (crowding, long queues, dirty toilets, someone feeling unwell), 3 = immediate risk to safety or life (unconscious, injury, violence, lost child, crush).
lang: language of the message.`;

/** Keyword classifier (fallback + simulator safety net). */
export function classifyByKeywords(text: string): ClassificationT {
  const t = normalize(text);
  const has = (...ws: string[]) => ws.some((w) => t.includes(w));
  const en = /\b(the|where|is|when|bus|toilet|water|help|please|last|hot|queue)\b/.test(t) && !/\b(unde|e|cand|ce|si)\b/.test(t);
  const lang = en ? "en" : "ro";
  if (has("lesin", "inconstient", "ranit", "sange", "faint", "injur", "ambulan", "doctor", "medic", "rau ")) return { intent: "medical", urgency: has("lesin", "inconstient", "faint", "sange") ? 3 : 2, lang };
  if (has("bataie", "cearta", "fura", "furat", "agresiv", "fight", "stole", "unsafe", "politie")) return { intent: "safety", urgency: 3, lang };
  if (has("copil pierdut", "lost child", "mi am pierdut", "am pierdut", "lost my", "pierdut")) return { intent: "lost_found", urgency: has("copil", "child") ? 3 : 1, lang };
  if (has("imping", "inghesu", "aglomer", "nu se poate respira", "crowd", "pushing", "crush", "prea multa lume")) return { intent: "crowd", urgency: 2, lang };
  if (has("autobuz", "bus", "tren", "train", "taxi", "uber", "bolt", "parcare", "parking", "acasa")) return { intent: "transport", urgency: has("coada", "queue", "ultimul", "last") ? 1 : 0, lang };
  if (has("coada", "astept", "queue", "line is", "waiting")) return { intent: "queue", urgency: 1, lang };
  if (has("apa", "water", "sete", "thirst", "cald", "hot", "caldura", "deshidrat")) return { intent: "water", urgency: has("cald", "hot", "caldura", "rau") ? 1 : 0, lang };
  if (has("toalet", "wc", "baie", "toilet", "pishu", "pipi")) return { intent: "toilet", urgency: has("murdar", "dirty", "coada", "queue") ? 1 : 0, lang };
  if (has("canta", "concert", "program", "cine", "ce e acum", "on now", "line up", "plays", "set")) return { intent: "schedule", urgency: 0, lang };
  if (has("pizza", "mancare", "foame", "burger", "food", "hungry", "shaorma")) return { intent: "food", urgency: 0, lang };
  if (has("bere", "cocktail", "bar", "beer", "drink")) return { intent: "drink", urgency: 0, lang };
  if (has("bilet", "ticket", "card", "top up", "bratara", "pret", "price", "bani")) return { intent: "tickets_payment", urgency: 0, lang };
  if (has("unde", "where", "cum ajung", "how do i get")) return { intent: "directions", urgency: 0, lang };
  if (has("salut", "multumesc", "mersi", "hello", "thanks", "hi")) return { intent: "smalltalk", urgency: 0, lang };
  return { intent: "other", urgency: 0, lang };
}

// Small concurrency cap so simulator bursts don't trip rate limits.
let active = 0;
const queue: (() => void)[] = [];
async function limited<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= 6) await new Promise<void>((r) => queue.push(r));
  active++;
  try {
    return await fn();
  } finally {
    active--;
    queue.shift()?.();
  }
}

export async function classifyText(text: string): Promise<ClassificationT & { by: "haiku" | "keywords" }> {
  if (!client) return { ...classifyByKeywords(text), by: "keywords" };
  try {
    const res = await limited(() =>
      client.messages.parse({
        model: CLASSIFIER_MODEL,
        max_tokens: 256,
        thinking: { type: "disabled" },
        output_config: { effort: "low", format: zodOutputFormat(Classification) },
        system: SYSTEM,
        messages: [{ role: "user", content: text.slice(0, 800) }],
      }),
    );
    if (res.parsed_output) return { ...res.parsed_output, by: "haiku" };
    console.warn("[classify] unparsed output, stop_reason:", res.stop_reason);
  } catch (err) {
    console.warn("[classify] Haiku failed, using keywords:", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : (err as Error).message);
  }
  return { ...classifyByKeywords(text), by: "keywords" };
}

/** Classify + store. Fire-and-forget from the chat route; awaited by the simulator. */
export async function recordFanMessage(msg: {
  sessionId: string;
  text: string;
  user: { x: number; y: number } | null;
  simulated?: boolean;
  /** Pre-labelled intent (simulator) used if classification falls back to keywords. */
  hint?: { intent: Intent; urgency: number };
}) {
  let c = await classifyText(msg.text);
  if (c.by === "keywords" && msg.hint) c = { ...c, intent: msg.hint.intent, urgency: msg.hint.urgency };
  const id = await insertFanMessage({
    session_id: msg.sessionId,
    text: msg.text,
    lang: c.lang,
    intent: c.intent,
    urgency: c.urgency,
    zone_id: zoneAt(msg.user?.x, msg.user?.y),
    user_x: msg.user?.x ?? null,
    user_y: msg.user?.y ?? null,
    simulated: msg.simulated ?? false,
  });
  return { id, ...c };
}

export function onFanMessage(msg: { sessionId: string; text: string; user: { x: number; y: number } | null; uiLang: string }) {
  recordFanMessage(msg).catch((err) => console.error("[classify] store failed:", (err as Error).message));
}
