// =============================================================================
// components/tabs/SettingsTab.tsx — «Настройки»: Qdrant, чанкование, danger zone.
// Поля сохраняются по blur (уход с поля) — как в других вкладках, чтобы
// не дёргать API на каждый символ, но и не терять введённое.
// =============================================================================

"use client";

import { useEffect, useState } from "react";
import { CollectionResponse, ConfigResponse, fetchJson } from "../lib-client";
import { FolderBrowser } from "../FolderBrowser";

export function SettingsTab({
  config,
  collection,
  reload,
}: {
  config: ConfigResponse | null;
  collection: CollectionResponse | null;
  reload: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRecreate, setConfirmRecreate] = useState(false);
  // Мини-редактор путей кэша OpenCodeRAG: текстовое поле + браузер папок.
  const [browserOpen, setBrowserOpen] = useState(false);
  const [browserStart, setBrowserStart] = useState<string | undefined>(undefined);
  const [pathsText, setPathsText] = useState("");

  // Держим текстовое поле в синхронизации с сохранённым конфигом.
  useEffect(() => {
    setPathsText(config?.opencodeCleanup.paths.join("\n") ?? "");
  }, [config?.opencodeCleanup.paths]);

  async function patch(body: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify(body) });
      reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Пересоздание коллекции: drop + create под текущий dim, сброс манифеста. */
  async function recreate() {    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetchJson<{ message: string }>("/api/collection", {
        method: "POST",
        body: JSON.stringify({ action: "recreate" }),
      });
      setNotice(res.message);
      setConfirmRecreate(false);
      reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Сохранить список путей кэша OpenCodeRAG. */
  async function savePaths(paths: string[]) {
    await patch({ opencodeCleanup: { paths } });
  }

  /** Добавить папку, выбранную в браузере (дубликаты не добавляем). */
  function addPath(picked: string) {
    setBrowserOpen(false);
    if (!config) return;
    if (config.opencodeCleanup.paths.some((p) => p.toLowerCase() === picked.toLowerCase())) {
      return;
    }
    void savePaths([...config.opencodeCleanup.paths, picked]);
  }

  /** Открыть браузер папок (можно сразу с нужной папки). */
  function openBrowserAt(start?: string) {
    setBrowserStart(start);
    setBrowserOpen(true);
  }

  if (!config) return <div className="empty">Загрузка…</div>;

  return (
    <div>
      <div className="card">
        <h3 className="card-title">Qdrant</h3>
        <div className="grid-2">
          <div className="field">
            <label>URL</label>
            <input
              className="input mono"
              defaultValue={config.qdrant.url}
              onBlur={(e) => void patch({ qdrant: { url: e.target.value.trim() } })}
            />
            <div className="hint">Локальный контейнер обычно http://localhost:6333</div>
          </div>
          <div className="field">
            <label>Имя коллекции</label>
            <input
              className="input mono"
              defaultValue={config.qdrant.collection}
              onBlur={(e) => void patch({ qdrant: { collection: e.target.value.trim() } })}
            />
            <div className="hint">Сменишь имя — база станет «пустой», старая коллекция останется в Qdrant.</div>
          </div>
        </div>
        <div className="field">
          <label>API-ключ Qdrant (если задан в контейнере)</label>
          <input
            className="input mono"
            type="password"
            placeholder="не задан"
            onBlur={(e) => e.target.value && void patch({ qdrant: { apiKey: e.target.value.trim() } })}
          />
          <div className="hint">Для локального docker-контейнера без ключа — оставь пустым.</div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title">Чанкование</h3>
        <div className="grid-2">
          <div className="field">
            <label>Размер куска, символов</label>
            <input
              className="input mono"
              type="number"
              defaultValue={config.chunking.size}
              onBlur={(e) => void patch({ chunking: { size: Number(e.target.value) || 1000 } })}
            />
          </div>
          <div className="field">
            <label>Перекрытие, символов</label>
            <input
              className="input mono"
              type="number"
              defaultValue={config.chunking.overlap}
              onBlur={(e) => void patch({ chunking: { overlap: Number(e.target.value) || 100 } })}
            />
            <div className="hint">Перекрытие должно быть меньше размера куска.</div>
          </div>
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          Изменения действуют со следующей индексации. Уже залитые куски не пересчитываются —
          при желании сделай «Полную пересборку» на вкладке «Индексация».
        </p>
      </div>

      <div className="card">
        <div className="row between" style={{ marginBottom: 8 }}>
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            Чистка кэша OpenCodeRAG
          </h3>
          <span className="small muted">
            Сейчас:{" "}
            {config.opencodeCleanup.enabled ? (
              <b style={{ color: "var(--ok)" }}>включена</b>
            ) : (
              <b>выключена</b>
            )}
          </span>
        </div>
        <p className="small muted" style={{ marginTop: 0 }}>
          Эти папки удаляются при «Полной пересборке», если в предупреждении выбрать
          «Пересобрать и удалить кэш». Нужно, чтобы opencode не отвечал по устаревшей
          wiki-базе плагина OpenCodeRAG.
        </p>

        {/* Верх: ввод вручную. Одна строка = один путь, как и раньше. */}
        <div className="field">
          <label>Пути кэша (по одному на строку)</label>
          <textarea
            className="input mono"
            rows={4}
            value={pathsText}
            onChange={(e) => setPathsText(e.target.value)}
            onBlur={() => {
              const next = pathsText
                .split("\n")
                .map((s) => s.trim())
                .filter(Boolean);
              if (next.join("\n") !== config.opencodeCleanup.paths.join("\n")) {
                void savePaths(next);
              }
            }}
          />
          <div className="hint">Можно вписать вручную или добавить папку кнопкой ниже.</div>
        </div>

        <div className="row" style={{ marginBottom: 10, flexWrap: "wrap" }}>
          <button className="btn small" onClick={() => openBrowserAt(undefined)}>
            + Добавить папку
          </button>
          <button
            className="btn small"
            onClick={() =>
              void patch({ opencodeCleanup: { enabled: !config.opencodeCleanup.enabled } })
            }
          >
            {config.opencodeCleanup.enabled ? "Выключить чистку" : "Включить чистку"}
          </button>
        </div>

        {/* Список добавленных путей: клик по пути открывает браузер папок оттуда. */}
        {config.opencodeCleanup.paths.length === 0 ? (
          <div className="empty">Путей к кэшу нет. Добавь папку или впиши путь вручную.</div>
        ) : (
          config.opencodeCleanup.paths.map((p) => (
            <div className="source-item" key={p} style={{ padding: "8px 10px", marginBottom: 6 }}>
              <button
                className="source-path mono"
                title="Открыть выбор папок отсюда"
                style={{
                  background: "none",
                  border: "none",
                  color: "var(--text)",
                  cursor: "pointer",
                  textAlign: "left",
                  padding: 0,
                  flex: 1,
                }}
                onClick={() => openBrowserAt(p)}
              >
                {p}
              </button>
              <button
                className="btn danger small"
                title="Убрать путь из списка"
                onClick={() =>
                  void savePaths(config.opencodeCleanup.paths.filter((x) => x !== p))
                }
              >
                ×
              </button>
            </div>
          ))
        )}

        {/* Примеры: где кэш лежит по архитектуре OpenCodeRAG. */}
        <div className="hint" style={{ marginTop: 10, lineHeight: 1.7 }}>
          Обычно кэш лежит внутри папки проекта, где запущен opencode:
          <br />
          <span className="mono">&lt;папка проекта&gt;\.opencode\wiki</span> и{" "}
          <span className="mono">&lt;папка проекта&gt;\.opencode\rag_db</span>
          <br />
          Примеры: <span className="mono">C:\Users\&lt;имя&gt;\Documents\&lt;проект&gt;\.opencode\wiki</span>,{" "}
          <span className="mono">D:\проекты\&lt;проект&gt;\.opencode\rag_db</span>
          <br />
          Точные пути видны в <span className="mono">opencode-rag.json</span> проекта:{" "}
          <span className="mono">vectorStore.path</span> и папка wiki рядом. Глобальный конфиг
          opencode (<span className="mono">C:\Users\&lt;имя&gt;\.config\opencode</span>) удалять не
          нужно.
        </div>

        {browserOpen && (
          <FolderBrowser
            initialPath={browserStart}
            onPick={addPath}
            onClose={() => setBrowserOpen(false)}
          />
        )}
      </div>

      <div className="card" style={{ borderColor: "rgba(248,113,113,.35)" }}>
        <h3 className="card-title" style={{ color: "var(--err)" }}>
          Danger zone
        </h3>
        <p className="small muted" style={{ marginTop: 0 }}>
          Пересоздать коллекцию «{collection?.collection}»: старые векторы удаляются, создаётся
          новая пустая коллекция под текущий эмбеддер, манифест сбрасывается — все файлы будут
          переиндексированы. Нужна при смене модели эмбеддингов (dim не совпадает) или если база
          совсем «заросла».
        </p>
        {confirmRecreate ? (
          <div className="row">
            <span className="small" style={{ color: "var(--warn)" }}>
              Векторы будут удалены безвозвратно. Точно?
            </span>
            <button className="btn danger small" onClick={() => void recreate()} disabled={saving}>
              Да, пересоздать
            </button>
            <button className="btn small" onClick={() => setConfirmRecreate(false)}>
              Отмена
            </button>
          </div>
        ) : (
          <button className="btn danger small" onClick={() => setConfirmRecreate(true)}>
            Пересоздать коллекцию
          </button>
        )}
        {notice && (
          <p className="small" style={{ color: "var(--ok)", marginTop: 8, marginBottom: 0 }}>
            {notice}
          </p>
        )}
      </div>

      {error && <div className="card" style={{ color: "var(--err)" }}>{error}</div>}
      {saving && <p className="hint">Сохранение…</p>}
    </div>
  );
}
