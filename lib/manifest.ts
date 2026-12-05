// =============================================================================
// lib/manifest.ts — память о том, что уже проиндексировано.
//
// Манифест = { "путь к файлу": { hash, ids, chunks, indexedAt } }.
//
// Инкрементальность работает так:
//   1. При обходе считаем sha256 содержимого каждого файла.
//   2. Хеш совпал с манифестом -> файл не трогаем (0 запросов к эмбеддеру).
//   3. Хеш другой -> удаляем старые точки этого файла (ids из манифеста),
//      нарезаем заново, заливаем новые, обновляем запись.
//   4. Файлы, которые БЫЛИ в манифесте, но исчезли с диска -> удаляем их точки.
//
// Именно это убирает главный недостаток твоего батника: больше не нужен
// «CLEAN rebuild» после каждой правки одного файла — база обновляется
// точечно, а полная пересборка остаётся как осознанная «красная кнопка».
// =============================================================================

import crypto from "crypto";
import { promises as fs } from "fs";
import { Manifest } from "./types";
import { DATA_DIR, MANIFEST_PATH } from "./paths";

export const EMPTY_MANIFEST: Manifest = { files: {} };

export async function loadManifest(): Promise<Manifest> {
  try {
    const raw = await fs.readFile(MANIFEST_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Manifest;
    return { files: parsed.files ?? {} };
  } catch {
    return { files: {} };
  }
}

/** Атомарная запись (tmp + rename) — чтобы сбой не оставил битый манифест. */
export async function saveManifest(manifest: Manifest): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = MANIFEST_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(manifest), "utf-8");
  await fs.rename(tmp, MANIFEST_PATH);
}

/** sha256 содержимого файла — «отпечаток» содержимого, а не mtime. */
export function hashBuffer(raw: Buffer): string {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

/** Очистить манифест (при полной пересборке). */
export async function resetManifest(): Promise<Manifest> {
  await saveManifest(EMPTY_MANIFEST);
  return { files: {} };
}
