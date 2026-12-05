// =============================================================================
// app/api/embeddings/test/route.ts — проверка эмбеддера из UI.
//
// Принимает ПОЛУЧЕВЫЕ настройки (то, что ты сейчас ввела в форме) и делает
// пробный запрос на один короткий текст. Конфиг не сохраняет — так можно
// проверять настройки ДО сохранения, не боясь испортить рабочий конфиг.
// Возвращает размерность векторов и задержку — сразу видно, жив ли сервис.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { EmbeddingProviderId } from "@/lib/types";
import { getEmbedder } from "@/lib/embeddings";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    provider?: EmbeddingProviderId;
    baseUrl?: string;
    model?: string;
    apiKey?: string;
    dim?: number;
  };

  try {
    const saved = await loadConfig();
    const provider = body.provider ?? saved.embedding.provider;

    // Собираем «виртуальный» конфиг: то, что ввели в форме, поверх сохранённого.
    const testConfig = {
      ...saved,
      embedding: {
        ...saved.embedding,
        provider,
        ollama: {
          ...saved.embedding.ollama,
          ...(provider === "ollama" ? { baseUrl: body.baseUrl ?? saved.embedding.ollama.baseUrl, model: body.model ?? saved.embedding.ollama.model } : {}),
        },
        openai: {
          ...saved.embedding.openai,
          ...(provider === "openai"
            ? {
                baseUrl: body.baseUrl ?? saved.embedding.openai.baseUrl,
                model: body.model ?? saved.embedding.openai.model,
                // Пустой ключ в форме = «используй сохранённый».
                apiKey: body.apiKey || saved.embedding.openai.apiKey,
              }
            : {}),
        },
        mock: {
          ...saved.embedding.mock,
          ...(provider === "mock" && body.dim ? { dim: body.dim } : {}),
        },
      },
    };

    const embedder = getEmbedder(testConfig);
    const t0 = Date.now();
    const [vector] = await embedder.embed(["проверка связи"]);
    const latencyMs = Date.now() - t0;

    return NextResponse.json({
      ok: true,
      provider,
      model: embedder.model,
      dim: vector.length,
      latencyMs,
      message: `${embedder.model}: dim=${vector.length}, ответ за ${latencyMs} мс`,
    });
  } catch (err) {
    return NextResponse.json({ ok: false, error: (err as Error).message }, { status: 400 });
  }
}
