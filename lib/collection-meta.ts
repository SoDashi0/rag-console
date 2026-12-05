// =============================================================================
// lib/collection-meta.ts — «отпечаток» модели, под которую создана коллекция.
//
// История вопроса: в твоём батнике была подсказка
//   «fingerprint mismatch -> сменилась модель/размерность эмбеддингов».
// Qdrant не хранит произвольных метаданных коллекции, поэтому мы держим
// их в соседнем файле data/collection-meta.json. Индексатор сравнивает
// dim/модель ДО загрузки и выдаёт понятное предупреждение вместо падения.
// =============================================================================

import { promises as fs } from "fs";
import { CollectionMeta } from "./types";
import { COLLECTION_META_PATH, DATA_DIR } from "./paths";

export async function loadCollectionMeta(): Promise<CollectionMeta | null> {
  try {
    const raw = await fs.readFile(COLLECTION_META_PATH, "utf-8");
    return JSON.parse(raw) as CollectionMeta;
  } catch {
    return null;
  }
}

export async function saveCollectionMeta(meta: CollectionMeta): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = COLLECTION_META_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(meta, null, 2), "utf-8");
  await fs.rename(tmp, COLLECTION_META_PATH);
}

export async function clearCollectionMeta(): Promise<void> {
  try {
    await fs.unlink(COLLECTION_META_PATH);
  } catch {
    // Файла может не быть — это нормально.
  }
}
