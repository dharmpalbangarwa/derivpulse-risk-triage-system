import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "DerivPulse — Autonomous risk, deterministic control",
  description: "Live risk triage and policy firewall for Deriv R_75 and R_100 telemetry. Calibrated ML, checkpointed agent proposals, human approvals, and append-only demo evidence.",
};

export const viewport: Viewport = {
  themeColor: "#f3f2ed",
  colorScheme: "light",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
