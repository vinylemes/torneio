import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Torneio de Futebol",
  description: "Controle de sorteios, placares e mata-mata do torneio caseiro."
};

export default function RootLayout({
  children
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
