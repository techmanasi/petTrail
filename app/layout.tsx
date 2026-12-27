import type { Metadata } from "next";
import { Big_Shoulders, IBM_Plex_Mono, IBM_Plex_Sans } from "next/font/google";
import "@/ui/tokens.css";
import "@/ui/components.css";
import { NavBar } from "@/app/_components/NavBar";

const display = Big_Shoulders({ weight: "variable", axes: ["opsz"], adjustFontFallback: false, fallback: ["Arial Narrow", "sans-serif"], subsets: ["latin"], variable: "--font-display" });
const body = IBM_Plex_Sans({ weight: ["400", "600"], subsets: ["latin"], variable: "--font-body" });
const data = IBM_Plex_Mono({ weight: ["400", "600"], subsets: ["latin"], variable: "--font-data" });

export const metadata: Metadata = { title: { default: "PetTrail", template: "%s · PetTrail" } };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" className={[display.variable, body.variable, data.variable].join(" ")}>
    <body className={body.className}>{children}<NavBar /></body>
  </html>;
}
