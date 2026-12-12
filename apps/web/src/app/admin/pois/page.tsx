"use client";
import dynamic from "next/dynamic";

// Leaflet touches `window` at import time: render client-side only.
const AdminPois = dynamic(() => import("../../../views/AdminPois.tsx").then((m) => m.AdminPois), { ssr: false });

export default function Page() {
  return <AdminPois />;
}
