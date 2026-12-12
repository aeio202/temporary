"use client";
import dynamic from "next/dynamic";

// Leaflet touches `window` at import time: render client-side only.
const Cameras = dynamic(() => import("../../../views/Cameras.tsx").then((m) => m.Cameras), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-white/60">Se încarcă planul de camere…</div>,
});

export default function Page() {
  return <Cameras />;
}
