// =============================================================================
// app/layout.tsx — корневой layout Next.js.
// Метаданные и подключение глобальных стилей. Вся логика — в page.tsx.
// =============================================================================

import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "RAG Console — Qdrant для opencode",
  description:
    "Локальная консоль RAG: выбор папок, эмбеддер (локальный или API), индексация в Qdrant, поиск и MCP для opencode.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>
        {/* id нужен, чтобы глобальный фон из CSS вешался именно на контейнер */}
        <div id="root-wrapper">{children}</div>
      </body>
    </html>
  );
}
