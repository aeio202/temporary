import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Playfair_Display, Space_Grotesk } from "next/font/google";
import "leaflet/dist/leaflet.css";
import "./globals.css";

const spaceGrotesk = Space_Grotesk({ subsets: ["latin", "latin-ext"], variable: "--font-space-grotesk", display: "swap" });
// Serif display font for the location cards' titles (concept style).
const playfair = Playfair_Display({ subsets: ["latin", "latin-ext"], variable: "--font-playfair", display: "swap" });

export const metadata: Metadata = {
  title: "NIBIRU Live Copilot",
  description: "AI guide for NIBIRU fans and live ops dashboard for staff.",
  icons: {
    icon: "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><circle cx='16' cy='16' r='14' fill='%23ec1c8c'/><circle cx='16' cy='16' r='6' fill='%2314051f'/></svg>",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#14051f",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ro" className={`${spaceGrotesk.variable} ${playfair.variable}`}>
      <body>{children}</body>
    </html>
  );
}
