import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Genshin Personal Hub — Gestão Passiva, Enka, GOOD & Coach IA",
  description:
    "Web App pessoal passivo (ToS-safe) para gestão, sincronização Enka/GOOD, scanner multimodal HITL, planner determinístico e Coach IA de Genshin Impact.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body className="antialiased">{children}</body>
    </html>
  );
}
