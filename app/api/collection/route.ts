// =============================================================================
// app/api/collection/route.ts — управление коллекцией Qdrant.
// GET  -> статистика + мета «отпечатка» модели
// POST { action: "recreate" } -> удалить коллекцию и создать заново под
//      текущий эмбеддер; манифест сбрасывается — все файлы переиндексируются.
//      Это «красная кнопка» из README: она нужна только при смене модели.
// =============================================================================

import { NextResponse } from "next/server";
import { loadConfig } from "@/lib/config";
import { QdrantClient } from "@/lib/qdrant";
import { loadCollectionMeta, saveCollectionMeta, clearCollectionMeta } from "@/lib/collection-meta";
import { getEmbedder, resolveDim } from "@/lib/embeddings";
import { resetManifest } from "@/lib/manifest";

export const dynamic = "force-dynamic";

export async function GET() {
  const config = await loadConfig();
  const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);
  const info = await qdrant.collectionInfo(config.qdrant.collection);
  const meta = await loadCollectionMeta();
  return NextResponse.json({
    collection: config.qdrant.collection,
    ...info,
    meta,
  });
}

export async function POST(req: Request) {
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  if (action !== "recreate") {
    return NextResponse.json({ error: "Неизвестное действие" }, { status: 400 });
  }

  try {
    const config = await loadConfig();
    const embedder = getEmbedder(config);
    const dim = await resolveDim(embedder); // заодно проверяем, что эмбеддер жив
    const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

    await qdrant.deleteCollection(config.qdrant.collection);
    await qdrant.createCollection(config.qdrant.collection, dim);
    await resetManifest();
    await saveCollectionMeta({
      provider: embedder.providerId as never,
      model: embedder.model,
      dim,
      createdAt: new Date().toISOString(),
    });
    return NextResponse.json({
      recreated: true,
      dim,
      message: `Коллекция «${config.qdrant.collection}» создана заново (dim=${dim}). Запусти индексацию.`,
    });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 500 });
  }
}
