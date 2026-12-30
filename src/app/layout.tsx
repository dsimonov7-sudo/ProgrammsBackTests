import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Лаборатория стратегий · Основной тренд + откат",
  description: "Загрузка истории бирж, автоподбор параметров и реалистичный бэктест стратегий с индикатором основного тренда.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ru">
      <body className="bg-slate-950 text-slate-100 antialiased">{children}</body>
    </html>
  );
}
