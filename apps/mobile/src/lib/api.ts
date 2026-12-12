// API client for the NIBIRU server. The site is behind HTTP Basic auth (nginx), so every request carries the
// credentials the user typed on the login screen (kept in SecureStore, see auth.tsx).
import { fetch as streamingFetch } from "expo/fetch";
import type { ChatStreamEvent } from "../../../../packages/shared/types.ts";

export interface Creds { server: string; username: string; password: string }

let creds: Creds | null = null;
export const setCreds = (c: Creds | null) => { creds = c; };
export const getCreds = () => creds;

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function base64(s: string) {
  const bytes = Array.from(new TextEncoder().encode(s));
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const [a, b, c] = [bytes[i], bytes[i + 1], bytes[i + 2]];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (b === undefined ? "=" : B64[(n >> 6) & 63]) + (c === undefined ? "=" : B64[n & 63]);
  }
  return out;
}
export const authHeader = (c: Creds) => `Basic ${base64(`${c.username}:${c.password}`)}`;
export const serverUrl = (c: Creds) => c.server.replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T>(path: string, init?: { method?: string; json?: unknown; signal?: AbortSignal }, c: Creds | null = creds): Promise<T> {
  if (!c) throw new ApiError(401, "Nu ești autentificat.");
  const res = await fetch(serverUrl(c) + path, {
    method: init?.method ?? (init?.json !== undefined ? "POST" : "GET"),
    headers: { Authorization: authHeader(c), ...(init?.json !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : undefined,
    signal: init?.signal,
  });
  if (!res.ok) {
    if (res.status === 401) throw new ApiError(401, "Utilizator sau parolă greșită.");
    if (res.status === 429) throw new ApiError(429, "Prea multe cereri. Mai încearcă peste un minut.");
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, body.error || `HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

/** POST /api/chat and parse the SSE stream (expo/fetch exposes the body as a ReadableStream). */
export async function streamChat(
  body: { session_id: string; message: string; user: { x: number; y: number } | null; lang: string },
  onEvent: (e: ChatStreamEvent) => void,
  signal?: AbortSignal,
) {
  const c = creds;
  if (!c) throw new ApiError(401, "Nu ești autentificat.");
  const res = await streamingFetch(`${serverUrl(c)}/api/chat`, {
    method: "POST",
    headers: { Authorization: authHeader(c), "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    if (res.status === 429) throw new ApiError(429, "Prea multe mesaje. Mai încearcă peste un minut.");
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, err.error || `HTTP ${res.status}`);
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
