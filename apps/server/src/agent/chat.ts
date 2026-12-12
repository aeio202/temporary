// Chat agent: claude-sonnet-5-5 with tool use, streamed to the browser as SSE events.
// Manual loop (not the beta tool runner) so we can forward text deltas, tool status and map cards as they happen.
import Anthropic from "@anthropic-ai/sdk";
import type { ChatStreamEvent, MapCard } from "../../../../packages/shared/types.ts";
import { zoneForPoint } from "../../../../packages/shared/geo.ts";
import { cache } from "../data.ts";
import { fmtLocal, now } from "../clock.ts";
import { hasAnthropic } from "../env.ts";
import { SYSTEM_PROMPT, contextBlock } from "./prompt.ts";
import { runTool, toolDefinitions, type ToolContext } from "./tools.ts";
import { fallbackAnswer } from "./fallback.ts";

export const CHAT_MODEL = "claude-sonnet-5-5";
const MAX_TOOL_ROUNDS = 6;
const MAX_HISTORY = 40;

const client = hasAnthropic ? new Anthropic() : null;

type Msg = Anthropic.Beta.BetaMessageParam;
const sessions = new Map<string, { messages: Msg[]; touched: number }>();

function history(sessionId: string): Msg[] {
  let s = sessions.get(sessionId);
  if (!s) {
    s = { messages: [], touched: Date.now() };
    sessions.set(sessionId, s);
  }
  s.touched = Date.now();
  // Keep history bounded; cut only at a plain user text turn so tool_use/tool_result pairs stay intact.
  if (s.messages.length > MAX_HISTORY) {
    const idx = s.messages.findIndex((m, i) => i >= s!.messages.length - MAX_HISTORY && m.role === "user" && typeof m.content === "string");
    if (idx > 0) s.messages = s.messages.slice(idx);
  }
  return s.messages;
}

// Forget idle sessions (in-memory only; fine for a demo).
setInterval(() => {
  const cutoff = Date.now() - 2 * 3600_000;
  for (const [id, s] of sessions) if (s.touched < cutoff) sessions.delete(id);
}, 600_000).unref();

export function resetSession(sessionId: string) {
  sessions.delete(sessionId);
}

class RetryableStreamError extends Error {}

export async function runChat(opts: {
  sessionId: string;
  text: string;
  user: { x: number; y: number } | null;
  uiLang: string;
  emit: (e: ChatStreamEvent) => void;
  signal?: AbortSignal;
}) {
  const { emit } = opts;
  const lang = opts.uiLang === "en" ? "en" : "ro";
  const offlineCtx = (): ToolContext => ({
    sessionId: opts.sessionId,
    user: opts.user,
    emitMap: (card) => emit({ type: "map", card }),
    emitIncident: (id) => emit({ type: "incident", id }),
  });
  if (!client) {
    await fallbackAnswer(opts.text, offlineCtx(), lang, emit);
    emit({ type: "done" });
    return;
  }

  const messages = history(opts.sessionId);
  const zone = opts.user ? zoneForPoint(opts.user.x, opts.user.y, cache.zones) : null;
  const ctxText = contextBlock({ now: fmtLocal(now(), true), user: opts.user, zoneName: zone?.name ?? null, uiLang: opts.uiLang });
  const turnStart = messages.length;
  messages.push({ role: "user", content: `${ctxText}\n\n${opts.text}` });

  let mapShown = false;
  let spatialCandidate: string[] | null = null;
  const ctx: ToolContext = {
    sessionId: opts.sessionId,
    user: opts.user,
    emitMap: (card: MapCard) => {
      mapShown = true;
      emit({ type: "map", card });
    },
    emitIncident: (id) => emit({ type: "incident", id }),
  };

  try {
    let retries = 0;
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      const stream = client.beta.messages.stream(
        {
          model: CHAT_MODEL,
          max_tokens: 8000,
          system: SYSTEM_PROMPT,
          tools: toolDefinitions,
          messages,
          output_config: { effort: "low" }, // chat on a phone: fast, short answers
          cache_control: { type: "ephemeral" },
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default", // re-run on a fallback model if the request is declined
        },
        { signal: opts.signal },
      );

      stream.on("text", (delta) => emit({ type: "text", text: delta }));
      stream.on("streamEvent", (ev) => {
        if (ev.type === "content_block_start" && ev.content_block.type === "tool_use") emit({ type: "tool", name: ev.content_block.name });
      });

      let message: Anthropic.Beta.BetaMessage;
      try {
        message = await stream.finalMessage();
        retries = 0;
      } catch (err) {
        // Unparseable streamed tool input or dropped connection: re-issue the turn (API errors are rethrown).
        if (err instanceof Anthropic.APIError || opts.signal?.aborted || retries++ >= 2) throw err;
        console.warn("[chat] stream failed, retrying turn:", (err as Error).message);
        continue;
      }

      if (message.stop_reason === "refusal") {
        emit({ type: "text", text: opts.uiLang === "en" ? "Sorry, I can't help with that one." : "Îmi pare rău, nu te pot ajuta cu asta." });
        break;
      }

      const toolUses = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
      messages.push({ role: "assistant", content: message.content });
      if (toolUses.length === 0 || message.stop_reason === "end_turn") break;
      if (message.stop_reason === "max_tokens") throw new RetryableStreamError("tool input truncated (max_tokens)");

      // Run all tool calls of this turn in parallel; return all results in one user message.
      const results = await Promise.all(
        toolUses.map(async (t) => {
          const r = await runTool(t.name, t.input, ctx);
          if (!r.isError && ["find_nearest", "get_poi", "search_pois"].includes(t.name)) {
            const out = JSON.parse(r.content) as { results?: { id: string; on_map?: boolean }[]; matches?: { id: string; on_map?: boolean }[] };
            const ids = (out.results ?? out.matches ?? []).filter((p) => p.on_map !== false).map((p) => p.id);
            if (ids.length) spatialCandidate = ids.slice(0, t.name === "search_pois" ? 3 : 1);
          }
          return { type: "tool_result" as const, tool_use_id: t.id, content: r.content, is_error: r.isError || undefined };
        }),
      );
      messages.push({ role: "user", content: results });
    }

    // Safety net: spatial answer but the model didn't open the map -> show the top result anyway.
    if (!mapShown && spatialCandidate) {
      await runTool("show_on_map", { poi_ids: spatialCandidate }, ctx);
    }
    emit({ type: "done" });
  } catch (err) {
    // Roll back this turn so the session history never ends mid tool-call.
    messages.splice(turnStart);
    if (opts.signal?.aborted) return;
    console.error("[chat] falling back to offline mode:", err instanceof Anthropic.APIError ? `${err.status} ${err.message}` : err);
    // Demo resilience: answer from the same tools with the keyword router instead of showing an error.
    try {
      emit({ type: "text", text: "\n" });
      await fallbackAnswer(opts.text, offlineCtx(), lang, emit);
      emit({ type: "done" });
    } catch (e2) {
      console.error("[chat] fallback failed", e2);
      emit({ type: "error", message: lang === "en" ? "Something went wrong. Please try again." : "Ceva n-a mers. Încearcă din nou." });
    }
  }
}
