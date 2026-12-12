import type { ChatStreamEvent } from "../../../../packages/shared/types.ts";
import { API_URL } from "./api.ts";

/** POSTs a message and parses the SSE stream (fetch + ReadableStream; EventSource can't POST). */
export async function streamChat(
  body: { session_id: string; message: string; user: { x: number; y: number } | null; lang: string },
  onEvent: (e: ChatStreamEvent) => void,
  signal?: AbortSignal,
) {
  const res = await fetch(`${API_URL}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    throw new Error((err as { error?: string }).error || `HTTP ${res.status}`);
  }
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let idx;
    while ((idx = buf.indexOf("\n\n")) >= 0) {
      const chunk = buf.slice(0, idx);
      buf = buf.slice(idx + 2);
      const line = chunk.split("\n").find((l) => l.startsWith("data: "));
      if (line) onEvent(JSON.parse(line.slice(6)) as ChatStreamEvent);
    }
  }
}
