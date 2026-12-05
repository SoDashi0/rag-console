// =============================================================================
// app/api/search/route.ts — семантический поиск по базе (GET ?q=...&limit=&source=).
// Это тот самый инструмент, которым пользуется и песочница в UI,
// и MCP-сервер для opencode — одна и та же логика, одинаковые результаты.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { getEmbedder } from "@/lib/embeddings";
import { QdrantClient } from "@/lib/qdrant";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const query = (searchParams.get("q") ?? "").trim();
  const limit = Math.min(Number(searchParams.get("limit") ?? 6) || 6, 25);
  const source = searchParams.get("source") ?? undefined;

  if (!query) {
    return NextResponse.json({ error: "Пустой запрос" }, { status: 400 });
  }

  try {
    const config = await loadConfig();
    const embedder = getEmbedder(config);

    // Вектор запроса считаем ТЕМ ЖЕ эмбеддером, что индексировал базу —
    // иначе сравнивать векторы бессмысленно (разные пространства).
    const [vector] = await embedder.embed([query]);

    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);
    const hits = await qdrant.searchPoints(
      config.qdrant.collection,
      vector,
      limit,
      source || undefined,
    );

    return NextResponse.json({
      query,
      dim: vector.length,
      results: hits.map((hit) => ({
        score: hit.score,
        text: String(hit.payload.text ?? ""),
        source: String(hit.payload.source ?? ""),
        relPath: String(hit.payload.rel_path ?? ""),
        chunkIndex: Number(hit.payload.chunk_index ?? 0),
        indexedAt: String(hit.payload.indexed_at ?? ""),
      })),
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
