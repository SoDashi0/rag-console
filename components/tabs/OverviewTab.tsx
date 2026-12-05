// =============================================================================
// components/tabs/OverviewTab.tsx — «Обзор»: состояние базы одним экраном.
// Показывает то, ради чего всё делается: сколько точек в Qdrant, под какую
// модель они посчитаны, что было при последней индексации.
// =============================================================================

"use client";

import { CollectionResponse, HealthResponse, StatusResponse } from "../lib-client";

export function OverviewTab({
  health,
  status,
  collection,
  reload,
  onGo,
}: {
  health: HealthResponse | null;
  status: StatusResponse | null;
  collection: CollectionResponse | null;
  reload: () => void;
  onGo: (tab: string) => void;
}) {
  const meta = collection?.meta;
  const lastReport = status?.report;

  return (
    <div>
      {/* --- Ключевые цифры --- */}
      <div className="grid-3">
        <div className="card">
          <div className="stat-num">{collection?.exists ? (collection.pointsCount ?? 0) : "—"}</div>
          <div className="stat-label">точек в коллекции «{collection?.collection}»</div>
        </div>
        <div className="card">
          <div className="stat-num">{collection?.exists ? collection.dim ?? "—" : "—"}</div>
          <div className="stat-label">размерность векторов (dim)</div>
        </div>
        <div className="card">
          <div className="stat-num" style={{ fontSize: 18, paddingTop: 6 }}>
            {meta ? `${meta.provider} / ${meta.model}` : "—"}
          </div>
          <div className="stat-label">модель, под которую создана коллекция</div>
        </div>
      </div>

      {/* --- Предупреждение о несовпадении модели --- */}
      {meta && collection?.dim && meta.dim !== collection.dim && (
        <div className="card" style={{ borderColor: "rgba(251,191,36,.4)" }}>
          <div className="card-title" style={{ color: "var(--warn)" }}>
            Отпечаток модели не совпадает
          </div>
          <p className="muted small" style={{ marginTop: 0 }}>
            Коллекция создана под <b>{meta.provider}/{meta.model}</b> (dim={meta.dim}), а текущий
            эмбеддер даёт dim={collection.dim}. Поиск будет врать. Пересоздай коллекцию в
            «Настройках» и запусти полную индексацию.
          </p>
        </div>
      )}

      {/* --- Проблемы окружения --- */}
      {health && (!health.qdrant.ok || health.embedding.ok === false) && (
        <div className="card" style={{ borderColor: "rgba(248,113,113,.4)" }}>
          <div className="card-title" style={{ color: "var(--err)" }}>
            Окружение не готово
          </div>
          <ul className="muted small" style={{ margin: 0, paddingLeft: 18 }}>
            {!health.qdrant.ok && (
              <li>
                Qdrant не отвечает ({health.qdrant.url}). Подними: <code>docker start qdrant</code>
              </li>
            )}
            {health.embedding.ok === false && <li>Эмбеддер: {health.embedding.error}</li>}
          </ul>
        </div>
      )}

      {/* --- Итог последней индексации --- */}
      <div className="card">
        <div className="row between">
          <h3 className="card-title" style={{ marginBottom: 0 }}>
            Последняя индексация
          </h3>
          <div className="row">
            <button className="btn small" onClick={reload}>
              Обновить
            </button>
            <button className="btn primary small" onClick={() => onGo("indexing")}>
              Индексировать
            </button>
          </div>
        </div>
        {lastReport ? (
          <p className="small muted" style={{ marginBottom: 0 }}>
            {(lastReport.durationMs / 1000).toFixed(1)} с ·{" "}
            {lastReport.fullRebuild ? "полная пересборка" : "инкрементально"} · обновлено{" "}
            <b style={{ color: "var(--gold-2)" }}>{lastReport.filesUpdated}</b> · пропущено{" "}
            <b>{lastReport.filesSkipped}</b> · удалено <b>{lastReport.filesDeleted}</b> · кусков{" "}
            <b>{lastReport.chunksAdded}</b>
            {lastReport.errors.length > 0 && (
              <span style={{ color: "var(--err)" }}> · ошибок {lastReport.errors.length}</span>
            )}
          </p>
        ) : (
          <p className="muted small" style={{ marginBottom: 0 }}>
            Ещё не запускалась. Начни с вкладки «Папки», если база пустая.
          </p>
        )}
      </div>

      {/* --- Шпаргалка: как это работает (чтобы не держать в голове) --- */}
      <div className="card">
        <h3 className="card-title">Как этим пользоваться</h3>
        <ol className="muted small" style={{ margin: 0, paddingLeft: 20, lineHeight: 1.9 }}>
          <li>«Папки» — добавь папки, тексты которых должны попасть в RAG.</li>
          <li>«Эмбеддер» — выбери Ollama (локально) или API-ключ; нажми «Проверить».</li>
          <li>«Индексация» — кнопка «Индексировать». Повторные запуски обновляют только изменённое.</li>
          <li>«Поиск» — песочница: проверь, что база отвечает на твои вопросы.</li>
          <li>
            opencode подключается через MCP — инструкция в <b>README.md</b> проекта.
          </li>
        </ol>
      </div>
    </div>
  );
}
