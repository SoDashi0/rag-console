// =============================================================================
// components/tabs/EmbeddingsTab.tsx — «Эмбеддер»: локально или API-ключ.
//
// Это та самая фича, которой не хватало готовым Qdrant-утилитам для opencode:
// пользователь сам решает, ЧЕМ считать векторы.
//   ollama — приватно и бесплатно, но нужен запущенный Ollama;
//   openai — любой OpenAI-совместимый сервис (ключ в config.json, маскируется в UI);
//   mock   — проверка пайплайна без сети (векторы без смысла!).
// Кнопка «Проверить» шлёт настройки на /api/embeddings/test и НЕ сохраняет их —
// можно пробовать варианты до сохранения.
// =============================================================================

"use client";

import { useState } from "react";
import { ConfigResponse, fetchJson } from "../lib-client";

interface TestResult {
  ok: boolean;
  message?: string;
  dim?: number;
  latencyMs?: number;
  error?: string;
}

type ProviderId = ConfigResponse["embedding"]["provider"];

export function EmbeddingsTab({
  config,
  reload,
}: {
  config: ConfigResponse | null;
  reload: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<TestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [apiKeyInput, setApiKeyInput] = useState("");

  // Сужаем тип один раз: ниже по коду cfg гарантированно не null.
  const cfg = config;
  if (!cfg) return <div className="empty">Загрузка…</div>;

  const provider = cfg.embedding.provider;

  /** Переключение провайдера: сохраняем сразу и перезагружаем конфиг. */
  async function switchProvider(id: ProviderId) {
    setError(null);
    try {
      await fetchJson("/api/config", {
        method: "PUT",
        body: JSON.stringify({ embedding: { provider: id } }),
      });
      reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  /**
   * Сохранение настроек текущего провайдера.
   * Ключ отправляем ТОЛЬКО если он введён в поле — иначе сервер «не трогает» старый.
   */
  async function save() {
    if (!cfg) return;
    setSaving(true);
    setError(null);
    try {
      await fetchJson("/api/config", {
        method: "PUT",
        body: JSON.stringify({
          embedding: {
            provider,
            ollama: cfg.embedding.ollama,
            openai: { ...cfg.embedding.openai, apiKey: "" },
            mock: cfg.embedding.mock,
          },
          ...(apiKeyInput ? { apiKeyUpdate: apiKeyInput } : {}),
        }),
      });
      setApiKeyInput("");
      reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  /** Пробный запрос: один короткий текст -> dim и задержка. */
  async function runTest() {
    if (!cfg) return;
    setTesting(true);
    setTest(null);
    try {
      const result = await fetchJson<TestResult>("/api/embeddings/test", {
        method: "POST",
        body: JSON.stringify({
          provider,
          baseUrl:
            provider === "ollama"
              ? cfg.embedding.ollama.baseUrl
              : cfg.embedding.openai.baseUrl,
          model:
            provider === "ollama"
              ? cfg.embedding.ollama.model
              : provider === "openai"
                ? cfg.embedding.openai.model
                : undefined,
          apiKey: apiKeyInput || undefined,
          dim: provider === "mock" ? cfg.embedding.mock.dim : undefined,
        }),
      });
      setTest(result);
    } catch (err) {
      setTest({ ok: false, error: (err as Error).message });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div>
      <div className="card">
        <h3 className="card-title">Провайдер эмбеддингов</h3>
        <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
          {(
            [
              ["ollama", "Локально · Ollama"],
              ["openai", "API-ключ · OpenAI-совместимый"],
              ["mock", "Тестовый · без сети"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              className={provider === id ? "btn primary small" : "btn small"}
              onClick={() => void switchProvider(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="hint" style={{ marginBottom: 0 }}>
          Сменишь модель эмбеддингов — размерность векторов изменится, и коллекцию придётся
          пересоздать (кнопка в «Настройках»). Векторы разных моделей несравнимы между собой.
        </p>
      </div>

      {provider === "ollama" && (
        <div className="card">
          <h3 className="card-title">Настройки Ollama</h3>
          <div className="grid-2">
            <div className="field">
              <label>Base URL</label>
              <input
                className="input mono"
                defaultValue={cfg.embedding.ollama.baseUrl}
                onBlur={(e) =>
                  void fetchJson("/api/config", {
                    method: "PUT",
                    body: JSON.stringify({
                      embedding: { ollama: { baseUrl: e.target.value.trim() } },
                    }),
                  })
                }
              />
              <div className="hint">Обычно http://localhost:11434</div>
            </div>
            <div className="field">
              <label>Модель</label>
              <input
                className="input mono"
                defaultValue={cfg.embedding.ollama.model}
                onBlur={(e) =>
                  void fetchJson("/api/config", {
                    method: "PUT",
                    body: JSON.stringify({
                      embedding: { ollama: { model: e.target.value.trim() } },
                    }),
                  })
                }
              />
              <div className="hint">
                У тебя стоит qwen3-embedding:4b. Проверить: <code>ollama list</code>
              </div>
            </div>
          </div>
        </div>
      )}

      {provider === "openai" && (
        <div className="card">
          <h3 className="card-title">Настройки API</h3>
          <div className="grid-2">
            <div className="field">
              <label>Base URL (OpenAI-совместимый)</label>
              <input
                className="input mono"
                defaultValue={cfg.embedding.openai.baseUrl}
                onBlur={(e) =>
                  void fetchJson("/api/config", {
                    method: "PUT",
                    body: JSON.stringify({
                      embedding: { openai: { baseUrl: e.target.value.trim() } },
                    }),
                  })
                }
              />
              <div className="hint">
                OpenAI: https://api.openai.com/v1 · Voyage: https://api.voyageai.com/v1 · Jina:
                https://api.jina.ai/v1 · локальные LM Studio / vLLM — свой URL
              </div>
            </div>
            <div className="field">
              <label>Модель</label>
              <input
                className="input mono"
                defaultValue={cfg.embedding.openai.model}
                onBlur={(e) =>
                  void fetchJson("/api/config", {
                    method: "PUT",
                    body: JSON.stringify({
                      embedding: { openai: { model: e.target.value.trim() } },
                    }),
                  })
                }
              />
              <div className="hint">Например: text-embedding-3-small, voyage-code-3</div>
            </div>
          </div>
          <div className="field">
            <label>
              API-ключ{" "}
              {cfg.apiKeySet && <span style={{ color: "var(--ok)" }}>· ключ сохранён</span>}
            </label>
            <input
              className="input mono"
              type="password"
              placeholder={cfg.apiKeySet ? "•••••••••••• (оставь пустым, чтобы не менять)" : "sk-..."}
              value={apiKeyInput}
              onChange={(e) => setApiKeyInput(e.target.value)}
            />
            <div className="hint">
              Ключ хранится в data/config.json на твоей машине (в UI никогда не показывается целиком).
            </div>
          </div>
        </div>
      )}

      {provider === "mock" && (
        <div className="card">
          <h3 className="card-title">Тестовый провайдер</h3>
          <div className="field" style={{ maxWidth: 240 }}>
            <label>Размерность вектора (dim)</label>
            <input className="input mono" type="number" value={cfg.embedding.mock.dim} disabled />
          </div>
          <p className="hint" style={{ marginBottom: 0 }}>
            Векторы считаются из sha256 текста: детерминированные, но БЕЗ смыслового поиска.
            Годится только чтобы проверить пайплайн (чанкование, Qdrant, поиск) без Ollama и без ключа.
          </p>
        </div>
      )}

      <div className="card">
        <div className="row between">
          <div>
            <h3 className="card-title" style={{ marginBottom: 0 }}>
              Проверка и сохранение
            </h3>
            <p className="hint" style={{ marginBottom: 0 }}>
              «Проверить» шлёт один пробный текст и показывает размерность — можно тестировать
              до сохранения.
            </p>
          </div>
          <div className="row">
            <button className="btn small" onClick={() => void runTest()} disabled={testing}>
              {testing ? <span className="spinner" /> : "Проверить"}
            </button>
            <button className="btn primary small" onClick={() => void save()} disabled={saving}>
              Сохранить
            </button>
          </div>
        </div>
        {test && (
          <p
            className="small mono"
            style={{ marginBottom: 0, marginTop: 12, color: test.ok ? "var(--ok)" : "var(--err)" }}
          >
            {test.ok ? test.message : test.error}
          </p>
        )}
        {error && (
          <p className="small" style={{ color: "var(--err)", marginBottom: 0 }}>
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
