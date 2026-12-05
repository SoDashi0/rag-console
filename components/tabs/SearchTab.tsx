// =============================================================================
// components/tabs/SearchTab.tsx — «Поиск»: песочница семантического поиска.
// Здесь ты проверяешь качество базы ДО того, как ею начнёт пользоваться
// opencode через MCP. Тот же эндпоинт /api/search, что и у MCP-инструмента —
// результаты гарантированно совпадут.
// =============================================================================

"use client";

import { useState } from "react";
import { ConfigResponse, SearchResponse, fetchJson } from "../lib-client";

export function SearchTab({ config }: { config: ConfigResponse | null }) {
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(6);
  const [source, setSource] = useState("");
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function search() {
    if (!query.trim()) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ q: query, limit: String(limit) });
      if (source) params.set("source", source);
      setResult(await fetchJson<SearchResponse>(`/api/search?${params.toString()}`));
    } catch (err) {
      setError((err as Error).message);
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="card">
        <div className="field">
          <label>Запрос по смыслу (не по словам — по значению)</label>
          <div className="row">
            <input
              className="input"
              placeholder="Например: кто такая хозяйка таверны?"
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
          <div className="field" style={{ width: 140, marginBottom: 0 }}>
            <label>Кусков</label>
            <select className="input" value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
              {[3, 5, 6, 10, 15, 25].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>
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
      </div>

      {error && <div className="card" style={{ color: "var(--err)" }}>{error}</div>}

      {result && result.results.length === 0 && (
        <div className="empty">Ничего не нашлось. Проверь, что база проиндексирована и запрос про то, что в файлах.</div>
      )}

      {result?.results.map((r, i) => (
        <div className="result" key={i}>
          <div className="result-head">
            <span className="score-num">{r.score.toFixed(3)}</span>
            <div className="score-track">
              {/* score в Qdrant (Cosine) может быть и отрицательным — clamp для полосы */}
              <div className="score-fill" style={{ width: `${Math.max(0, Math.min(1, r.score)) * 100}%` }} />
            </div>
            <span className="result-path">
              {r.relPath} · кусок {r.chunkIndex}
            </span>
          </div>
          <div className="result-text">{r.text}</div>
        </div>
      ))}

      {!result && !loading && !error && (
        <div className="empty">
          Введи запрос и нажми «Найти». Найденное здесь — ровно то, что получит opencode через MCP.
        </div>
      )}
    </div>
  );
}
