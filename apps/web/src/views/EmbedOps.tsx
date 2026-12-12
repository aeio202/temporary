// Staff ops map for the Expo app's WebView. Tap = position for a new incident (the app shows the form).
import { useMemo, useState } from "react";
import { zonePressure } from "../../../../packages/shared/pressure.ts";
import { OpsMap, WINDOW_MIN } from "../components/OpsMap.tsx";
import { useOpsData } from "../lib/useOpsData.ts";
import { useStaffOps } from "../lib/staffChat.ts";
import { postToApp, query, useAppCommands } from "../lib/bridge.ts";

export function EmbedOps() {
  const ops = useOpsData();
  const staff = useStaffOps();
  const [showStaff, setShowStaff] = useState(() => query().get("staff") !== "0");
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null);
  const [focusZone, setFocusZone] = useState<string | null>(null);
  const [focusPoint, setFocusPoint] = useState<{ x: number; y: number } | null>(null);

  useAppCommands((cmd) => {
    if (cmd.type === "focusPoint") { setFocusZone(null); setFocusPoint({ x: Number(cmd.x), y: Number(cmd.y) }); }
    else if (cmd.type === "focusZone") { setFocusPoint(null); setFocusZone(String(cmd.id)); }
    else if (cmd.type === "clearDraft") setDraft(null);
    else if (cmd.type === "showStaff") setShowStaff(Boolean(cmd.value));
    else if (cmd.type === "reload") { ops.reload(); staff.reload(); }
  });

  const recent = useMemo(() => ops.messages.filter((m) => Date.now() - Date.parse(m.created_at) < WINDOW_MIN * 60_000), [ops.messages]);
  const pressure = useMemo(() => Object.fromEntries(ops.zones.map((z) => [z.id, zonePressure(z.id, recent, ops.incidents)])), [ops.zones, recent, ops.incidents]);

  return (
    <div className="relative h-[100dvh] w-full bg-night">
      <OpsMap zones={ops.zones} pressure={pressure} isNew={ops.isNew} staffOps={staff.ops} showStaff={showStaff} draft={draft}
        activeAlerts={ops.alerts.filter((a) => a.status !== "resolved")} openIncidents={ops.incidents.filter((i) => i.status !== "resolved")}
        focusZone={focusZone} focusPoint={focusPoint}
        onMapClick={(p) => { setDraft(p); postToApp({ type: "mapclick", x: Math.round(p.x), y: Math.round(p.y) }); }} />
      <div className="pointer-events-none absolute bottom-2 left-2 z-[1000] rounded-lg bg-night/85 px-2 py-1 text-[11px] text-white/80">
        Atinge harta = incident nou · culoare = presiune ({WINDOW_MIN} min)
      </div>
    </div>
  );
}
