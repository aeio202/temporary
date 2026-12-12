// Auto-assigned tasks (staff dispatch): who got each one and why, concurrency / escalation / queue badges, resolve.
import { useState } from "react";
import { FlatList, View } from "react-native";
import { Btn, Card, Empty, Pill, Select, T } from "../../components/ui.tsx";
import { DEPT_COLOR, TASK_META, clockTime, staffApi, type StaffOps } from "../../lib/staff.ts";
import { C } from "../../theme.ts";

const STATUS = {
  in_coada: { label: "în coadă", color: "rgba(250,204,21,0.25)", fg: "#fef08a" },
  asignat: { label: "asignat", color: "rgba(236,28,140,0.3)", fg: C.pinkSoft },
  rezolvat: { label: "rezolvat", color: "rgba(16,185,129,0.25)", fg: "#6ee7b7" },
} as const;

export function TasksTab({ ops, me, onOpenChannel, onFocusPoint, onChanged }: {
  ops: StaffOps | null; me: string; onOpenChannel: (id: string) => void; onFocusPoint: (p: { x: number; y: number }) => void; onChanged: () => void;
}) {
  const [show, setShow] = useState<"active" | "all">("active");
  const [busy, setBusy] = useState<string | null>(null);
  if (!ops) return <T dim style={{ padding: 16, textAlign: "center" }}>Se încarcă echipa…</T>;
  const tasks = ops.tasks.filter((t) => show === "all" || t.status !== "rezolvat");
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, padding: 10, borderBottomWidth: 1, borderColor: C.line }}>
        {ops.departments.filter((d) => d.id !== "coordonare").map((d) => {
          const m = ops.people.filter((p) => p.department === d.id && p.on_shift);
          const free = m.filter((p) => p.available).length;
          return (
            <View key={d.id} style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: C.night3, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
              <T size={11} color={DEPT_COLOR[d.id]}>●</T>
              <T size={11}>{d.name}</T>
              <T size={11} bold color={free === 0 ? C.red : C.text}>{free}/{m.length}</T>
            </View>
          );
        })}
        <View style={{ backgroundColor: C.night3, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4 }}>
          <T size={11}>⏳ Coadă <T size={11} bold color={ops.queue.length ? C.yellow : C.text}>{ops.queue.length}</T></T>
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 10, paddingVertical: 8 }}>
        <Select style={{ width: 190 }} title="Arată" value={show} onChange={setShow} options={[{ value: "active", label: "Active" }, { value: "all", label: "Toate (și rezolvate)" }]} />
        <T dim size={11} style={{ flex: 1, textAlign: "right" }}>Asignare automată · personal MOCK</T>
      </View>
      <FlatList data={tasks} keyExtractor={(t) => t.id} contentContainerStyle={{ padding: 12, paddingTop: 2, gap: 10 }}
        ListEmptyComponent={<Empty text="Nicio sarcină. Fiecare incident nou (hartă, raport de la fan, asistent) devine o sarcină asignată automat." />}
        renderItem={({ item: t }) => {
          const meta = TASK_META[t.type] ?? TASK_META.altele;
          const st = STATUS[t.status];
          return (
            <Card style={{ gap: 6, opacity: t.status === "rezolvat" ? 0.55 : 1, borderColor: t.priority === "urgent" && t.status !== "rezolvat" ? "rgba(239,68,68,0.5)" : C.line, backgroundColor: t.priority === "urgent" && t.status !== "rezolvat" ? "rgba(239,68,68,0.1)" : C.night3 }}>
              <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
                <T>{meta.icon}</T>
                <T bold size={13}>{meta.label}</T>
                {t.priority === "urgent" && <Pill text="URGENT" color={C.red} />}
                <Pill text={st.label} color={st.color} fg={st.fg} />
                <T dim size={11} style={{ marginLeft: "auto" }}>{t.id} · {clockTime(t.created_at)}</T>
              </View>
              <T>{t.description}</T>
              <T dim size={12}>📍 {t.zone_name}</T>
              {t.assignees.length > 0 && (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                  {t.assignees.map((a) => (
                    <View key={a.staff_id} style={{ flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: C.night, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
                      <T size={11} color={a.department ? DEPT_COLOR[a.department] : C.text}>●</T>
                      <T size={11}>{a.name}{a.role === "coordinator" ? " · coord." : a.distance_m != null ? ` · ${Math.round(a.distance_m)} m` : ""}</T>
                    </View>
                  ))}
                </View>
              )}
              {(t.concurrency.conflicted || t.escalated || t.from_queue) && (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 4 }}>
                  {t.concurrency.conflicted && <Pill text={`⚡ concurență ×${t.concurrency.moves}`} color="rgba(249,115,22,0.25)" fg="#fed7aa" />}
                  {t.escalated && <Pill text={`⏫ escaladat (nivel ${t.escalation_level})`} color="rgba(239,68,68,0.25)" fg="#fecaca" />}
                  {t.from_queue && <Pill text="⏳ preluat din coadă" color="rgba(250,204,21,0.25)" fg="#fef08a" />}
                </View>
              )}
              <View style={{ flexDirection: "row", gap: 6 }}>
                {t.channel_id && <Btn small kind="ghost" title="💬 Canal" onPress={() => onOpenChannel(t.channel_id!)} />}
                {t.x != null && t.y != null && <Btn small kind="ghost" title="📍 Hartă" onPress={() => onFocusPoint({ x: t.x!, y: t.y! })} />}
                {t.status !== "rezolvat" && (
                  <Btn small kind="green" style={{ marginLeft: "auto" }} title="Rezolvă" disabled={busy === t.id}
                    onPress={async () => { setBusy(t.id); await staffApi.resolve(t.id, me).catch(() => {}); setBusy(null); onChanged(); }} />
                )}
              </View>
            </Card>
          );
        }} />
    </View>
  );
}
