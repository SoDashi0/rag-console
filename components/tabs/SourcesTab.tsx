// =============================================================================
// components/tabs/SourcesTab.tsx — «Папки»: выбор того, что индексируем.
// Каждая папка-источник хранит: путь, расширения, исключения.
// По умолчанию — тот же набор форматов, что был в convert.py.
// Исключения по префиксам имён (например, node_modules, .git) задаются на источник.
// =============================================================================

"use client";

import { useState } from "react";
import { ConfigResponse, fetchJson } from "../lib-client";
import { FolderBrowser } from "../FolderBrowser";

export function SourcesTab({
  config,
  reload,
}: {
  config: ConfigResponse | null;
  reload: () => void;
}) {
  const [browserOpen, setBrowserOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /** Сохранить список источников целиком. */
  async function saveSources(sources: ConfigResponse["sources"]) {
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/config", {
        method: "PUT",
        body: JSON.stringify({ sources }),
      });
      reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function addFolder(path: string) {
    setBrowserOpen(false);
    if (!config) return;
    if (config.sources.some((s) => s.path.toLowerCase() === path.toLowerCase())) {
      setError("Эта папка уже добавлена");
      return;
    }
    void saveSources([
      ...config.sources,
      {
        id: "src_" + Math.random().toString(36).slice(2, 10),
        path,
        extensions: [".txt", ".md", ".json", ".jsonl", ".docx", ".pdf"],
        excludeDirPrefixes: [],
      },
    ]);
  }

  if (!config) return <div className="empty">Загрузка…</div>;

  return (
    <div>
      <div className="card">
        <div className="row between">
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            Папки-источники ({config.sources.length})
          </h3>
          <button className="btn primary small" onClick={() => setBrowserOpen(true)} disabled={saving}>
            + Добавить папку
          </button>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          Всё содержимое папок (с выбранными расширениями) нарезается на куски и кладётся в Qdrant.
          Повторная индексация обновляет только изменённые файлы.
        </p>
      </div>

      {error && <div className="card" style={{ color: "var(--err)" }}>{error}</div>}

      {config.sources.map((source, i) => (
        <div className="card" key={source.id}>
          <div className="row between" style={{ marginBottom: 10 }}>
            <div className="source-path">{source.path}</div>
            <button
              className="btn danger small"
              onClick={() =>
                void saveSources(config.sources.filter((s) => s.id !== source.id))
              }
            >
              Убрать
            </button>
          </div>
          <div className="grid-2">
            <div className="field">
              <label>Расширения файлов (через запятую)</label>
              <input
                className="input mono"
                value={source.extensions.join(", ")}
                onChange={(e) => {
                  const next = [...config.sources];
                  next[i] = {
                    ...source,
                    extensions: e.target.value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
                  };
                  // Обновляем локально; сохранение — по кнопке ниже, чтобы не дёргать API на каждый символ.
                }}
                onBlur={() => void saveSources(config.sources)}
              />
            </div>
            <div className="field">
              <label>Исключить имена с префиксом (через запятую)</label>
              <input
                className="input mono"
                value={source.excludeDirPrefixes.join(", ")}
                onChange={(e) => {
                  const next = [...config.sources];
                  next[i] = {
                    ...source,
                    excludeDirPrefixes: e.target.value.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean),
                  };
                }}
                onBlur={() => void saveSources(config.sources)}
              />
              <div className="hint">Например: node_modules, .git, tmp — такие папки и файлы пропускаются.</div>
            </div>
          </div>
        </div>
      ))}

      {config.sources.length === 0 && (
        <div className="empty">
          Папок пока нет. Нажми «Добавить папку» и выбери, например, свою лору.
        </div>
      )}

      {browserOpen && <FolderBrowser onPick={addFolder} onClose={() => setBrowserOpen(false)} />}
    </div>
  );
}
