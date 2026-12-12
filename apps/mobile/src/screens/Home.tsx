import { useEffect, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Btn, Card, T } from "../components/ui.tsx";
import { api } from "../lib/api.ts";
import { useAuth } from "../lib/auth.tsx";
import { C } from "../theme.ts";

interface Health { ok: boolean; supabase: boolean; anthropic: boolean; data_source: string; counts: Record<string, number> }

export function Home({ onOpen }: { onOpen: (screen: "fan" | "staff") => void }) {
  const insets = useSafeAreaInsets();
  const { creds, logout } = useAuth();
  const [health, setHealth] = useState<Health | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api<Health>("/api/health").then(setHealth).catch((e) => setErr((e as Error).message)); }, []);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.night }} contentContainerStyle={{ padding: 20, paddingTop: insets.top + 28, gap: 16 }}>
      <T bold size={32}>NIBIRU <T bold size={32} color={C.pink}>Live Copilot</T></T>
      <T dim>Un singur creier, două fețe: asistentul pentru fani și dashboard-ul pentru staff.</T>
      <Pressable onPress={() => onOpen("fan")} style={({ pressed }) => ({ backgroundColor: C.pink, borderRadius: 18, padding: 18, opacity: pressed ? 0.8 : 1 })}>
        <T bold size={18}>📱 Fan app</T>
        <T color="rgba(255,255,255,0.85)" style={{ marginTop: 4 }}>Chat cu ghidul NIBIRU, harta 3D, rute „Mergi la”, raportări.</T>
      </Pressable>
      <Pressable onPress={() => onOpen("staff")} style={({ pressed }) => ({ backgroundColor: C.night3, borderRadius: 18, padding: 18, opacity: pressed ? 0.8 : 1 })}>
        <T bold size={18}>🖥️ Staff</T>
        <T dim style={{ marginTop: 4 }}>Hartă ops, alerte AI, incidente, sarcini, chat staff și asistentul AI.</T>
      </Pressable>
      <Card>
        {err && <T color={C.pinkSoft}>Server indisponibil: {err}</T>}
        {health && (
          <View style={{ gap: 4 }}>
            <T dim>Supabase: {health.supabase ? "✅" : "❌"} · Anthropic: {health.anthropic ? "✅" : "❌"}</T>
            <T dim>Date: {health.data_source} · {health.counts.pois} POI · {health.counts.zones} zone · {health.counts.events} evenimente</T>
          </View>
        )}
        {!health && !err && <T dim>Verific serverul…</T>}
        <T dim size={12} style={{ marginTop: 8 }}>{creds?.server} · {creds?.username}</T>
      </Card>
      <Btn kind="ghost" title="Deconectare" onPress={logout} />
    </ScrollView>
  );
}
