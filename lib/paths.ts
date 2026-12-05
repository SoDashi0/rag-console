// =============================================================================
// lib/paths.ts — где приложение хранит свои данные.
// Все «живые» данные (конфиг, манифест, мета коллекции) лежат в папке
// <проект>/data — так их легко найти, забэкапить и вынести в gitignore.
// =============================================================================

import path from "path";

/** Корень данных. process.cwd() — это папка проекта, где запущен `npm run dev`. */
export const DATA_DIR = path.join(process.cwd(), "data");

/** Файл конфигурации (создаётся автоматически при первом запуске). */
export const CONFIG_PATH = path.join(DATA_DIR, "config.json");

/** Манифест инкрементальной индексации. */
export const MANIFEST_PATH = path.join(DATA_DIR, "manifest.json");

/** Мета-информация о коллекции (провайдер, модель, размерность). */
export const COLLECTION_META_PATH = path.join(DATA_DIR, "collection-meta.json");
