import { Router } from "express";
import { z } from "zod";
import type { ChatStreamEvent } from "../../../../packages/shared/types.ts";
import { resetSession, runChat } from "../agent/chat.ts";
import { onFanMessage } from "../classify.ts";

const ChatBody = z.object({
  session_id: z.string().min(4).max(100),
  message: z.string().trim().min(1).max(1000),
  user: z.object({ x: z.number(), y: z.number() }).nullable().optional(),
  lang: z.enum(["ro", "en"]).default("ro"),
});

export const chatRouter = Router();

/** POST /api/chat → text/event-stream of ChatStreamEvent */
chatRouter.post("/chat", async (req, res) => {
  const body = ChatBody.parse(req.body);
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  const abort = new AbortController();
  res.on("close", () => { if (!res.writableEnded) abort.abort(); });
  const emit = (e: ChatStreamEvent) => { if (!res.writableEnded) res.write(`data: ${JSON.stringify(e)}\n\n`); };

  // Every fan message is a sensor: classify + store asynchronously, never block the answer.
  onFanMessage({ sessionId: body.session_id, text: body.message, user: body.user ?? null, uiLang: body.lang });

  await runChat({ sessionId: body.session_id, text: body.message, user: body.user ?? null, uiLang: body.lang, emit, signal: abort.signal });
  res.end();
});

chatRouter.post("/chat/reset", (req, res) => {
  const { session_id } = z.object({ session_id: z.string() }).parse(req.body);
  resetSession(session_id);
  res.json({ ok: true });
});
