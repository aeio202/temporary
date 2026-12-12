// Login: server URL + the site's username/password, verified against /api/health and kept in SecureStore.
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";
import { api, setCreds, type Creds } from "./api.ts";

const KEY = "nibiru.creds";
export const DEFAULT_SERVER = (Constants.expoConfig?.extra?.defaultServer as string | undefined) ?? "https://beacon.andreitutea.com";

interface AuthState {
  creds: Creds | null;
  ready: boolean;
  login: (c: Creds) => Promise<void>;
  logout: () => Promise<void>;
}
const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [creds, setState] = useState<Creds | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .then((raw) => {
        if (!raw) return;
        const c = JSON.parse(raw) as Creds;
        setCreds(c);
        setState(c);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  const login = useCallback(async (c: Creds) => {
    const clean = { ...c, server: c.server.trim().replace(/\/+$/, ""), username: c.username.trim() };
    await api<{ ok: boolean }>("/api/health", undefined, clean); // throws on wrong password / unreachable server
    await SecureStore.setItemAsync(KEY, JSON.stringify(clean));
    setCreds(clean);
    setState(clean);
  }, []);

  const logout = useCallback(async () => {
    await SecureStore.deleteItemAsync(KEY).catch(() => {});
    setCreds(null);
    setState(null);
  }, []);

  return <Ctx.Provider value={{ creds, ready, login, logout }}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}
