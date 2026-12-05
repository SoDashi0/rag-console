// =============================================================================
// components/tabs/SearchTab.tsx — «Поиск»: песочница + настройки выдачи.
//
// Сверху — тестовый поиск (тот же /api/search, что у MCP в opencode):
//   * «максимальный вес по запросу» — лучший score среди кандидатов;
//   * «отсечка» и «отсеяно» — что именно отбросили настройки.
// Результаты показываем ПЛИТКОЙ в отдельном скроллящемся блоке фиксированной
// высоты: 25 кусков не растягивают страницу, а плитку можно открыть целиком.
// Ниже — детальные настройки (лимит, порог, умная отсечка) с пояснениями;
// они же действуют на rag_search в opencode.
// =============================================================================

"use client";

import { useEffect, useState } from "react";
import { ConfigResponse, SearchResponse, fetchJson } from "../lib-client";

/** Ползунок с подписью: значение применяется по отпусканию (или уходу фокуса). */
function SliderRow({
  label,
  hint,
  display,
  min,
  max,
  step,
  value,
  onChange,
  onCommit,
}: {
  label: string;
  hint: string;
  display: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (v: number) => void;
  onCommit: (v: number) => void;
}) {
  return (
    <div className="field" style={{ marginBottom: 16 }}>
      <div className="row between">
        <label style={{ marginBottom: 0 }}>{label}</label>
        <span className="mono small" style={{ color: "var(--gold-2)" }}>
          {display}
        </span>
      </div>
      <input
        className="range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onBlur={(e) => onCommit(Number(e.target.value))}
      />
      <div className="hint">{hint}</div>
    </div>
  );
}

export function SearchTab({ config, reload }: { config: ConfigResponse | null; reload: () => void }) {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState("");
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Индекс раскрытой плитки (null = ничего не раскрыто). */
  const [openIndex, setOpenIndex] = useState<number | null>(null);

  // Локальные значения ползунков: во время перетаскивания обновляем их,
  // а в конфиг пишем только по отпусканию, чтобы не дёргать API на каждый пиксель.
  const [limit, setLimit] = useState(6);
  const [minScore, setMinScore] = useState(0.3);
  const [smartOn, setSmartOn] = useState(false);
  const [ratio, setRatio] = useState(0.7);
  const [gap, setGap] = useState(0.1);

  // После сохранения конфиг перечитывается — синхронизируем локальные значения.
  useEffect(() => {
    if (!config) return;
    setLimit(config.retrieval.limit);
    setMinScore(config.retrieval.minScore);
    setSmartOn(config.retrieval.smartCutoff.enabled);
    setRatio(config.retrieval.smartCutoff.relativeRatio);
    setGap(config.retrieval.smartCutoff.absoluteGap);
  }, [config]);

  /** Сохранить правку настроек. */
  async function patch(body: Record<string, unknown>) {
    setError(null);
    try {
      await fetchJson("/api/config", { method: "PUT", body: JSON.stringify(body) });
      reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function search() {
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    setOpenIndex(null);
    try {
      const params = new URLSearchParams({ q: query });
      if (source) params.set("source", source);
      setResult(await fetchJson<SearchResponse>(`/api/search?${params.toString()}`));
    } catch (err) {
      setError((err as Error).message);
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  const opened = openIndex !== null ? result?.results[openIndex] : undefined;

  return (
    <div>
      {/* --- Тестовый поиск --- */}
      <div className="card">
        <div className="field">
          <label>Запрос по смыслу (не по словам — по значению)</label>
          <div className="row">
            <input
              className="input"
              placeholder="Например: как настроить резервное копирование?"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void search()}
            />
            <button className="btn primary" onClick={() => void search()} disabled={loading || !query.trim()}>
              {loading ? <span className="spinner" /> : "Найти"}
            </button>
          </div>
        </div>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <div className="field" style={{ flex: 1, marginBottom: 0, minWidth: 220 }}>
            <label>Только источник (необязательно)</label>
            <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">Все источники</option>
              {config?.sources.map((s) => (
                <option key={s.id} value={s.path}>
                  {s.path}
                </option>
              ))}
            </select>
          </div>
        </div>

        {result && (
          <p className="small muted" style={{ margin: "14px 0 0" }}>
            Максимальный вес по запросу:{" "}
            <b className="mono" style={{ color: "var(--gold-2)" }}>
              {result.maxScore.toFixed(3)}
            </b>
            {" · "}отсечка: <span className="mono">{result.cutoff.toFixed(3)}</span>
            {" · "}отсеяно кусков: {result.dropped}
          </p>
        )}
      </div>

      {error && (
        <div className="card" style={{ color: "var(--err)" }}>
          {error}
        </div>
      )}

      {/* --- Результаты: отдельный скроллящийся блок, страницу не растягивает --- */}
      {result && (
        <div className="card">
          <div className="row between" style={{ marginBottom: 10 }}>
            <h3 className="card-title" style={{ marginBottom: 0 }}>
              Результаты ({result.results.length})
            </h3>
            <span className="hint">нажми на плитку, чтобы рассмотреть полностью</span>
          </div>
          {result.results.length === 0 ? (
            <div className="empty">
              Ничего не прошло отсечку. Максимальный вес {result.maxScore.toFixed(3)} — попробуй
              снизить порог ниже этого значения.
            </div>
          ) : (
            <div className="results-scroll">
              <div className="result-grid">
                {result.results.map((r, i) => (
                  <button key={i} className="tile" onClick={() => setOpenIndex(i)}>
                    <div className="row between" style={{ marginBottom: 6 }}>
                      <span className="score-num" style={{ minWidth: 0, textAlign: "left" }}>
                        {r.score.toFixed(3)}
                      </span>
                      <span className="result-path" style={{ fontSize: 11 }}>
                        {r.relPath}
                      </span>
                    </div>
                    <div className="tile-text">{r.text}</div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* --- Детальные настройки выдачи --- */}
      <div className="card">
        <h3 className="card-title">Настройки выдачи</h3>
        <p className="hint" style={{ marginTop: 0 }}>
          Действуют и на эту вкладку, и на инструмент rag_search в opencode (MCP).
        </p>

        <SliderRow
          label="Максимум кусков"
          display={`${limit}`}
          min={1}
          max={50}
          step={1}
          value={limit}
          onChange={setLimit}
          onCommit={(v) => {
            if (config && v !== config.retrieval.limit) void patch({ retrieval: { limit: v } });
          }}
          hint="Сколько кусков максимум вернуть. Для файла на 100к слов (это ~600 кусков) обычно хватает 5–10."
        />

        <SliderRow
          label="Минимальный вес куска"
          display={minScore.toFixed(2)}
          min={0}
          max={1}
          step={0.01}
          value={minScore}
          onChange={setMinScore}
          onCommit={(v) => {
            if (config && v !== config.retrieval.minScore) void patch({ retrieval: { minScore: v } });
          }}
          hint="Кусок вставляется, только если его вес не ниже порога. 0.3 — разумный старт; смотри на «максимальный вес» выше и подстраивай."
        />

        <div className="row between" style={{ marginTop: 4 }}>
          <div style={{ paddingRight: 16 }}>
            <div className="small" style={{ fontWeight: 600 }}>
              Умная отсечка
            </div>
            <div className="hint">
              Если лучший кусок явно сильнее остальных, слабые отбрасываются автоматически.
            </div>
          </div>
          <button
            className={`switch ${smartOn ? "on" : ""}`}
            aria-label="Переключить умную отсечку"
            aria-pressed={smartOn}
            onClick={() => {
              const next = !smartOn;
              setSmartOn(next);
              void patch({ retrieval: { smartCutoff: { enabled: next } } });
            }}
          />
        </div>

        {smartOn && (
          <div style={{ marginTop: 14 }}>
            <SliderRow
              label="Не ниже доли от лучшего"
              display={`${Math.round(ratio * 100)}%`}
              min={0}
              max={1}
              step={0.05}
              value={ratio}
              onChange={setRatio}
              onCommit={(v) => {
                if (config && v !== config.retrieval.smartCutoff.relativeRatio) {
                  void patch({ retrieval: { smartCutoff: { relativeRatio: v } } });
                }
              }}
              hint="Куски слабее этой доли от лучшего результата не вставляются. 70% — мягко, 90% — жёстко."
            />
            <SliderRow
              label="Не дальше отрыва от лучшего"
              display={`−${gap.toFixed(2)}`}
              min={0}
              max={1}
              step={0.01}
              value={gap}
              onChange={setGap}
              onCommit={(v) => {
                if (config && v !== config.retrieval.smartCutoff.absoluteGap) {
                  void patch({ retrieval: { smartCutoff: { absoluteGap: v } } });
                }
              }}
              hint="И куски, отставшие от лучшего больше чем на эту величину веса."
            />
          </div>
        )}
      </div>

      {/* --- Раскрытая плитка целиком (модалка) --- */}
      {opened && (
        <div className="modal-backdrop" onClick={() => setOpenIndex(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">{opened.relPath}</div>
            <div className="modal-body" style={{ padding: 16 }}>
              <div className="row" style={{ marginBottom: 10 }}>
                <span className="score-num" style={{ minWidth: 0, textAlign: "left" }}>
                  {opened.score.toFixed(3)}
                </span>
                <span className="result-path">
                  кусок {opened.chunkIndex} · {opened.source}
                </span>
              </div>
              <div className="result-text" style={{ maxHeight: "55vh" }}>
                {opened.text}
              </div>
            </div>
            <div className="modal-foot">
              <span className="crumb">{opened.indexedAt ? `проиндексировано: ${opened.indexedAt}` : ""}</span>
              <button className="btn small" onClick={() => setOpenIndex(null)}>
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
