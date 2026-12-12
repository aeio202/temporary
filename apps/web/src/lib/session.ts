import { useCallback, useState } from "react";

export const PRESETS = [
  { id: "arena", x: 1700, y: 1040 },
  { id: "promenada", x: 1700, y: 440 },
  { id: "food", x: 1830, y: 540 },
  { id: "parcare", x: 620, y: 330 },
] as const;

function read<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function write(key: string, v: unknown) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(v));
  } catch { /* storage blocked: keep in memory only */ }
}

export function newSessionId() {
  return (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).toString();
}

/** Session id + the user's "Sunt aici" position, persisted per browser. */
export function useSession() {
  const [sessionId, setSessionId] = useState<string>(() => {
    const existing = read<string | null>("nibiru.session", null);
    if (existing) return existing;
    const id = newSessionId();
    write("nibiru.session", id);
    return id;
  });
  const [position, setPositionState] = useState<{ x: number; y: number } | null>(() => read(`nibiru.pos.${sessionId}`, null));

  const setPosition = useCallback((p: { x: number; y: number } | null) => {
    setPositionState(p);
    write(`nibiru.pos.${sessionId}`, p);
  }, [sessionId]);

  const resetSession = useCallback(() => {
    const id = newSessionId();
    write("nibiru.session", id);
    write(`nibiru.pos.${id}`, position);
    setSessionId(id);
    return id;
  }, [position]);

  return { sessionId, position, setPosition, resetSession };
}
