// =============================================================================
// app/page.tsx — «оболочка» приложения: шапка, бейджи статуса, вкладки.
//
// Данные и единый polling живут здесь, вкладки — тупые компоненты,
// которые получают пропсы. Так проще довайбкодить: новая вкладка =
// новый файл в components/tabs + одна строка в массиве TABS ниже.
// =============================================================================

"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CollectionResponse,
  ConfigResponse,
  HealthResponse,
  StatusResponse,
  fetchJson,
} from "@/components/lib-client";
import { OverviewTab } from "@/components/tabs/OverviewTab";
import { SourcesTab } from "@/components/tabs/SourcesTab";
import { EmbeddingsTab } from "@/components/tabs/EmbeddingsTab";
import { IndexingTab } from "@/components/tabs/IndexingTab";
import { AutoIndexTab } from "@/components/tabs/AutoIndexTab";
import { SearchTab } from "@/components/tabs/SearchTab";
import { SettingsTab } from "@/components/tabs/SettingsTab";

const TABS = [
  { id: "overview", label: "Обзор" },
  { id: "sources", label: "Папки" },
  { id: "embeddings", label: "Эмбеддер" },
  { id: "indexing", label: "Индексация" },
  { id: "auto", label: "Авто" },
  { id: "search", label: "Поиск" },
  { id: "settings", label: "Настройки" },
] as const;

export default function Home() {
  const [tab, setTab] = useState<string>("overview");
  const [config, setConfig] = useState<ConfigResponse | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [collection, setCollection] = useState<CollectionResponse | null>(null);

  /** Перечитать конфиг + здоровье. Вызывается вкладками после изменений. */
  const reload = useCallback(() => {
    void fetchJson<ConfigResponse>("/api/config").then(setConfig).catch(() => undefined);
    void fetchJson<HealthResponse>("/api/health").then(setHealth).catch(() => undefined);
    void fetchJson<CollectionResponse>("/api/collection").then(setCollection).catch(() => undefined);
  }, []);

  /** Опрос статуса индексации: активно во время работы, реже в покое. */
  const reloadStatus = useCallback(() => {
    void fetchJson<StatusResponse>("/api/index/status").then(setStatus).catch(() => undefined);
  }, []);

  useEffect(() => {
    reload();
    reloadStatus();
  }, [reload, reloadStatus]);

  // Опрос статуса: пока индексация идёт — каждые 1.5с, потом каждые 8с.
  const running = status?.status === "running";
  useEffect(() => {
    const interval = setInterval(reloadStatus, running ? 1500 : 8000);
    return () => clearInterval(interval);
  }, [running, reloadStatus]);

  // Авто-переключение фокуса на лог, когда задача стартовала из другой вкладки.
  useEffect(() => {
    if (running && tab !== "indexing" && tab !== "search") setTab("indexing");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);

  return (
    <div>
      {/* --- Шапка --- */}
      <div className="header">
        <div className="logo">RAG Console</div>
        <div className="subtitle">Qdrant · выбор папок · эмбеддер на твой выбор · MCP для opencode</div>
      </div>

      {/* --- Бейджи здоровья (тот же смысл, что проверки [0/6] в старом батнике) --- */}
      <div className="badge-row">
        <span className={`badge ${health?.qdrant.ok ? "ok" : "err"}`}>
          <span className="dot" /> Qdrant {health?.qdrant.ok ? health.qdrant.version : "нет связи"}
        </span>
        <span className={`badge ${health?.embedding.ok ? "ok" : health?.embedding.ok === false ? "err" : ""}`}>
          <span className="dot" />
          Эмбеддер: {health?.embedding.provider ?? "…"}
          {health?.embedding.ok === false ? " (ошибка)" : ""}
        </span>
        <span className={`badge ${health?.collection.exists ? "ok" : "warn"}`}>
          <span className="dot" />
          Коллекция: {health?.collection.exists ? `${health.collection.pointsCount ?? 0} точек` : "не создана"}
        </span>
        {running && (
          <span className="badge warn">
            <span className="dot" /> Индексация идёт…
          </span>
        )}
      </div>

      {/* --- Вкладки --- */}
      <div className="tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`tab ${tab === t.id ? "active" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* --- Содержимое вкладок --- */}
      {tab === "overview" && (
        <OverviewTab health={health} status={status} collection={collection} reload={reload} onGo={setTab} />
      )}
      {tab === "sources" && <SourcesTab config={config} reload={reload} />}
      {tab === "embeddings" && <EmbeddingsTab config={config} reload={reload} />}
      {tab === "indexing" && (
        <IndexingTab status={status} collection={collection} reloadStatus={reloadStatus} />
      )}
      {tab === "auto" && <AutoIndexTab config={config} reload={reload} />}
      {tab === "search" && <SearchTab config={config} reload={reload} />}
      {tab === "settings" && <SettingsTab config={config} collection={collection} reload={reload} />}
    </div>
  );
}
