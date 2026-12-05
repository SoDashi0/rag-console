// =============================================================================
// components/tabs/AutoIndexTab.tsx — «Авто»: автоиндексация по изменениям.
//
// Тумблер включает серверный вотчер (lib/watcher.ts): он следит за папками-
// источниками и сам запускает инкрементальную индексацию после правок.
// Вкладка только показывает статус (опрос /api/auto-index раз в 3 сек)
// и позволяет включить/выключить + настроить паузу.
//
// Важно: вотчер живёт на сервере и работает, пока запущено приложение,
// даже если эта вкладка закрыта в браузере.
// =============================================================================

"use client";

import { useCallback, useEffect, useState } from "react";
import { ConfigResponse, fetchJson } from "../lib-client";

/** Ответ GET /api/auto-index (см. lib/watcher.ts). */
interface AutoIndexStatus {
  enabled: boolean;
  running: boolean;
  watchedPaths: string[];
  pendingChanges: number;
  debounceMs: number;
  lastTriggeredAt?: string;
  error?: string;
}

export function AutoIndexTab({
  config,
  reload,
}: {
  config: ConfigResponse | null;
  reload: () => void;
}) {
  const [status, setStatus] = useState<AutoIndexStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setStatus(await fetchJson<AutoIndexStatus>("/api/auto-index"));
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  // Живой статус: пока вкладка открыта, обновляем раз в 3 секунды.
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 3000);
    return () => clearInterval(timer);
  }, [refresh]);

  /** Сохранить правку конфига (тумблер или пауза). */
  async function patch(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify(body) });
      reload();
      await refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!config) return <div className="empty">Загрузка…</div>;
  const on = config.autoIndex.enabled;

  return (
    <div>
      {/* --- Главный тумблер --- */}
      <div className="card">
        <div className="row between">
          <div>
            <h3 className="card-title" style={{ marginBottom: 4 }}>
              Автоиндексация
            </h3>
            <p className="hint" style={{ margin: 0 }}>
              Следит за папками-источниками и сам запускает инкрементальную индексацию
              после изменений файлов.
            </p>
          </div>
          <button
            className={`switch ${on ? "on" : ""}`}
            aria-label="Переключить автоиндексацию"
            aria-pressed={on}
            disabled={busy}
            onClick={() => void patch({ autoIndex: { enabled: !on } })}
          />
        </div>
      </div>

      {/* --- Живой статус вотчера --- */}
      <div className="card">
        <h3 className="card-title">Статус</h3>
        {status ? (
          <>
            <div className="row" style={{ marginBottom: 8, flexWrap: "wrap" }}>
              <span className={`badge ${status.running ? "ok" : "warn"}`}>
                <span className="dot" />{" "}
                {status.running
                  ? "Слежение активно"
                  : on
                    ? "Слежение не запущено"
                    : "Выключено"}
              </span>
              {status.pendingChanges > 0 && (
                <span className="badge warn">
                  <span className="dot" /> изменений в очереди: {status.pendingChanges}
                </span>
              )}
            </div>
            {status.watchedPaths.map((p) => (
              <div key={p} className="mono small" style={{ wordBreak: "break-all" }}>
                ▸ {p}
              </div>
            ))}
            <p className="small muted" style={{ margin: "8px 0 0" }}>
              Пауза после изменения: {(status.debounceMs / 1000).toFixed(0)} с
              {status.lastTriggeredAt
                ? ` · последний автозапуск: ${new Date(status.lastTriggeredAt).toLocaleTimeString()}`
                : ""}
            </p>
            {status.error && (
              <p className="small" style={{ color: "var(--err)", marginBottom: 0 }}>
                {status.error}
              </p>
            )}
          </>
        ) : (
          <p className="hint" style={{ margin: 0 }}>
            Проверяю…
          </p>
        )}
        <p className="hint" style={{ marginBottom: 0 }}>
          Работает, пока запущено приложение (start.bat / npm start). Прогресс индексации
          виден на вкладке «Индексация».
        </p>
      </div>

      {/* --- Пауза --- */}
      <div className="card">
        <h3 className="card-title">Настройка</h3>
        <div className="field" style={{ maxWidth: 260, marginBottom: 0 }}>
          <label>Пауза после изменения, секунд</label>
          <input
            className="input mono"
            type="number"
            min={1}
            defaultValue={Math.round(config.autoIndex.debounceMs / 1000)}
            onBlur={(e) => {
              const sec = Math.max(1, Number(e.target.value) || 3);
              if (sec * 1000 !== config.autoIndex.debounceMs) {
                void patch({ autoIndex: { debounceMs: sec * 1000 } });
              }
            }}
          />
          <div className="hint">
            Чем больше пауза, тем реже индексация при массовой правке файлов.
          </div>
        </div>
      </div>

      {error && (
        <div className="card" style={{ color: "var(--err)" }}>
          {error}
        </div>
      )}
    </div>
  );
}
