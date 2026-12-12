// Fan map for the Expo app's WebView: the full /app map (3D/2D, search, filters, "Mergi la" routes, position).
import { useMemo, useState } from "react";
import type { MapCard } from "../../../../packages/shared/types.ts";
import { FullMap } from "../components/FanMap.tsx";
import { STRINGS, type Lang } from "../lib/i18n.ts";
import { postToApp, query } from "../lib/bridge.ts";

export function EmbedMap() {
  const q = useMemo(query, []);
  const lang: Lang = q.get("lang") === "en" ? "en" : "ro";
  const mode = q.get("mode") === "pick" ? "pick" : "view";
  const [user, setUser] = useState(() => {
    const x = Number(q.get("ux")), y = Number(q.get("uy"));
    return q.has("ux") && Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
  });
  const card = useMemo(() => {
    try { return q.get("card") ? (JSON.parse(q.get("card")!) as MapCard) : null; } catch { return null; }
  }, [q]);
  return (
    <FullMap card={card} user={user} mode={mode} t={STRINGS[lang]} lang={lang}
      onClose={() => postToApp({ type: "close" })}
      onPickPosition={(p) => {
        setUser(p);
        postToApp({ type: "position", x: p.x, y: p.y });
        if (mode === "pick") postToApp({ type: "close" });
      }} />
  );
}
