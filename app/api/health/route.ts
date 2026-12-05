// =============================================================================
// app/api/health/route.ts — единая проверка всего окружения.
// Это «шаг [0/6] Подготовка» из твоего старого батника, только в виде данных:
// UI рисует бейджи, а тебе больше не нужно читать консоль — статусы видны всегда.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";
import { loadCollectionMeta } from "@/lib/collection-meta";

export const dynamic = "force-dynamic";

/** Проверка Ollama: жива ли и есть ли нужная модель в ollama list. */
async function checkOllama(baseUrl: string, model: string) {
  try {
    const res = await fetch(`${baseUrl.replace(/\/+$/, "")}/api/tags`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const data = await res.json();
    const models: { name: string }[] = data?.models ?? [];
    // Ollama дописывает ":latest" к моделям без тега — учитываем оба варианта.
    const base = model.split(":")[0];
    const found = models.some(
      (m) => m.name === model || m.name.split(":")[0] === base,
    );
    return {
      ok: found,
      models: models.map((m) => m.name),
      error: found ? undefined : `Модель «${model}» не найдена. Скачай: ollama pull ${model}`,
    };
  } catch (err) {
    return { ok: false, error: `Ollama не отвечает: ${(err as Error).message}` };
  }
}

export async function GET() {
  const config = await loadConfig();

  // --- Qdrant ---
  const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);
  let qdrantOk = false;
  let qdrantVersion: string | undefined;
  let collection: Record<string, unknown> = {};
  try {
    const ping = await qdrant.ping();
    qdrantOk = Boolean(ping);
    qdrantVersion = ping?.version;
    const info = await qdrant.collectionInfo(config.qdrant.collection);
    const meta = await loadCollectionMeta();
    collection = {
      exists: info.exists,
      dim: info.dim,
      pointsCount: info.pointsCount,
      // «Отпечаток» модели из мета-файла — так UI может предупредить
      // о несовпадении ДО запуска индексации.
      meta: meta
        ? { provider: meta.provider, model: meta.model, dim: meta.dim, createdAt: meta.createdAt }
        : null,
    };
  } catch (err) {
    collection = { error: (err as Error).message };
  }

  // --- Эмбеддер: для ollama проверяем сервис и модель, mock всегда жив ---
  let embedding: Record<string, unknown> = { provider: config.embedding.provider };
  if (config.embedding.provider === "ollama") {
    embedding = {
      provider: "ollama",
      ...await checkOllama(config.embedding.ollama.baseUrl, config.embedding.ollama.model),
    };
  } else if (config.embedding.provider === "mock") {
    embedding = { provider: "mock", ok: true };
  } else {
    embedding = {
      provider: "openai",
      ok: Boolean(config.embedding.openai.apiKey),
      error: config.embedding.openai.apiKey
        ? undefined
        : "Не задан API-ключ — введи его на вкладке «Эмбеддер» и нажми «Проверить».",
    };
  }

  return NextResponse.json({
    ok: qdrantOk,
    qdrant: { ok: qdrantOk, version: qdrantVersion, url: config.qdrant.url },
    embedding,
    collection,
  });
}
