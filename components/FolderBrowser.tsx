// =============================================================================
// components/FolderBrowser.tsx — модальный браузер папок.
//
// Почему нельзя просто <input type="file" webkitdirectory>:
//   браузеры отдают содержимое папки, но НЕ путь к ней (безопасность).
//   А нам нужен именно путь для серверной индексации.
//   Поэтому навигацию по дискам делает сервер (GET /api/fs), а это окно
//   просто рисует список и запоминает выбранную папку.
// =============================================================================

"use client";

import { useCallback, useEffect, useState } from "react";

interface FsResponse {
  path: string;
  parent: string | null;
  entries: { name: string; path: string }[];
  drives?: string[];
}

export function FolderBrowser({
  onPick,
  onClose,
  initialPath,
}: {
  onPick: (path: string) => void;
  onClose: () => void;
  /** С какой папки открыть окно (без неё — корень/список дисков). */
  initialPath?: string;
}) {
  const [current, setCurrent] = useState<FsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  /** Открыть папку (path=null => показать корни/диски). */
  const open = useCallback(async (path?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const url = path ? `/api/fs?path=${encodeURIComponent(path)}` : "/api/fs";
      const res = await fetch(url);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Ошибка навигации");
      setCurrent(data as FsResponse);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void open(initialPath ?? null);
  }, [open, initialPath]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">Выбери папку для индексации</div>
        <div className="modal-body">
          {loading && (
            <div className="empty">
              <span className="spinner" /> Загрузка…
            </div>
          )}
          {error && <div className="empty" style={{ color: "var(--err)" }}>{error}</div>}
          {current && !loading && (
            <>
              {/* Диски — только в корне (Windows) */}
              {current.drives && current.drives.length > 0 && (
                <>
                  {current.drives.map((drive) => (
                    <button key={drive} className="dir-row" onClick={() => void open(drive)}>
                      <span className="icon">[Д]</span> {drive}
                    </button>
                  ))}
                </>
              )}
              {/* Вверх на уровень */}
              {current.parent !== null && (
                <button className="dir-row" onClick={() => void open(current.parent)}>
                  <span className="icon">↑</span> На уровень выше
                </button>
              )}
              {/* Папки внутри */}
              {current.entries.map((entry) => (
                <button key={entry.path} className="dir-row" onClick={() => void open(entry.path)}>
                  <span className="icon">▸</span> {entry.name}
                </button>
              ))}
              {current.entries.length === 0 && !current.parent && !current.drives?.length && (
                <div className="empty">Папок нет</div>
              )}
            </>
          )}
        </div>
        <div className="modal-foot">
          <span className="crumb">{current?.path || "Корень"}</span>
          <span className="row">
            <button className="btn small" onClick={onClose}>
              Отмена
            </button>
            <button
              className="btn primary small"
              disabled={!current?.path}
              onClick={() => current && onPick(current.path)}
            >
              Выбрать эту папку
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}
