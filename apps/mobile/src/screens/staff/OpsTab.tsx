// Ops map tab: the web ops map in a WebView (zones by live pressure, AI alerts, incidents, staff). Tap = new incident.
import { forwardRef, useState } from "react";
import { Modal, Pressable, ScrollView, Switch, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { INCIDENT_TYPES, type IncidentType, type Zone } from "../../../../../packages/shared/types.ts";
import { zoneForPoint } from "../../../../../packages/shared/geo.ts";
import { MapWebView, type MapWebViewHandle } from "../../components/MapWebView.tsx";
import { Btn, Input, T } from "../../components/ui.tsx";
import { INCIDENT_META } from "../../lib/staff.ts";
import { C, SEV_COLOR } from "../../theme.ts";

export const OpsTab = forwardRef<MapWebViewHandle, {
  zones: Zone[];
  onCreate: (b: { type: IncidentType; severity: number; description: string; x: number; y: number }) => Promise<void>;
}>(function OpsTab({ zones, onCreate }, ref) {
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [showStaff, setShowStaff] = useState(true);
  const mapRef = ref as React.RefObject<MapWebViewHandle | null>;
  return (
    <View style={{ flex: 1 }}>
      <MapWebView ref={ref} path="/embed/ops" params={{ staff: showStaff ? 1 : 0 }}
        onMessage={(m) => { if (m.type === "mapclick") setDraft({ x: Number(m.x), y: Number(m.y) }); }} />
      <View style={{ position: "absolute", right: 10, bottom: 10, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(20,5,31,0.85)", borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 }}>
        <T size={12}>Personal</T>
        <Switch value={showStaff} onValueChange={(v) => { setShowStaff(v); mapRef.current?.send({ type: "showStaff", value: v }); }} trackColor={{ true: C.pink }} />
      </View>
      {draft && (
        <IncidentForm draft={draft} zoneName={zoneForPoint(draft.x, draft.y, zones)?.name ?? "—"}
          onCancel={() => { setDraft(null); mapRef.current?.send({ type: "clearDraft" }); }}
          onCreate={async (b) => { await onCreate({ ...b, ...draft }); setDraft(null); mapRef.current?.send({ type: "clearDraft" }); mapRef.current?.send({ type: "reload" }); }} />
      )}
    </View>
  );
});

function IncidentForm({ draft, zoneName, onCancel, onCreate }: {
  draft: { x: number; y: number };
  zoneName: string;
  onCancel: () => void;
  onCreate: (b: { type: IncidentType; severity: number; description: string }) => Promise<void>;
}) {
  const insets = useSafeAreaInsets();
  const [type, setType] = useState<IncidentType>("medical");
  const [severity, setSeverity] = useState(2);
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal transparent animationType="slide" onRequestClose={onCancel}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" }}>
        <ScrollView style={{ maxHeight: "85%", backgroundColor: C.night2, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}
          contentContainerStyle={{ padding: 16, gap: 10, paddingBottom: insets.bottom + 16 }} keyboardShouldPersistTaps="handled">
          <T bold size={17}>Incident nou · <T dim size={17}>{zoneName}</T></T>
          <T dim size={11}>Poziție pe hartă: {Math.round(draft.x)}, {Math.round(draft.y)}</T>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {INCIDENT_TYPES.map((t) => (
              <Pressable key={t} onPress={() => setType(t)} style={{ width: "23%", alignItems: "center", paddingVertical: 8, borderRadius: 12, backgroundColor: type === t ? C.pink : C.night3 }}>
                <T size={20}>{INCIDENT_META[t].icon}</T>
              </Pressable>
            ))}
          </View>
          <T dim>{INCIDENT_META[type].label}</T>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {[1, 2, 3].map((sv) => (
              <Pressable key={sv} onPress={() => setSeverity(sv)} style={{ flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: 10, backgroundColor: severity === sv ? SEV_COLOR[sv as 1 | 2 | 3] : C.night3 }}>
                <T bold color={severity === sv ? C.night : C.text}>Severitate {sv}</T>
              </Pressable>
            ))}
          </View>
          <Input value={description} onChangeText={setDescription} placeholder="Descriere (opțional)" multiline style={{ minHeight: 60 }} />
          {err && <T color={C.red}>{err}</T>}
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Btn style={{ flex: 1 }} title={saving ? "Se creează…" : "Creează"} disabled={saving} onPress={async () => {
              setSaving(true);
              try { await onCreate({ type, severity, description: description.trim() || INCIDENT_META[type].label }); }
              catch (e) { setErr((e as Error).message); setSaving(false); }
            }} />
            <Btn kind="ghost" title="Anulează" onPress={onCancel} />
          </View>
          <T dim size={11}>Incidentul devine automat o sarcină asignată celui mai apropiat om liber (vezi Sarcini).</T>
        </ScrollView>
      </View>
    </Modal>
  );
}
