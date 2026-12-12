import { useCallback, useState } from "react";

export const PRESETS = [
  { id: "arena", x: 2569, y: 1539 },
  { id: "promenada", x: 2569, y: 651 },
  { id: "food", x: 2762, y: 799 },
  { id: "parcare", x: 985, y: 507 },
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
  const [position, setPositionState] = useState<{ x: number; y: number } | null>(() => read(`nibiru.pos2.${sessionId}`, null));

  const setPosition = useCallback((p: { x: number; y: number } | null) => {
    setPositionState(p);
    write(`nibiru.pos2.${sessionId}`, p);
  }, [sessionId]);

  const resetSession = useCallback(() => {
    const id = newSessionId();
    write("nibiru.session", id);
    write(`nibiru.pos2.${id}`, position);
    setSessionId(id);
    return id;
  }, [position]);

  return { sessionId, position, setPosition, resetSession };
}
