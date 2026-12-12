"use client";
import dynamic from "next/dynamic";

// Leaflet touches `window` at import time: render client-side only.
const FanApp = dynamic(() => import("../../views/FanApp.tsx").then((m) => m.FanApp), { ssr: false });

export default function Page() {
  return <FanApp />;
}
