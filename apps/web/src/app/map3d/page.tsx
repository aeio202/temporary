"use client";
import dynamic from "next/dynamic";

const Map3DTest = dynamic(() => import("../../views/Map3DTest.tsx").then((m) => m.Map3DTest), { ssr: false });

export default function Page() {
  return <Map3DTest />;
}
