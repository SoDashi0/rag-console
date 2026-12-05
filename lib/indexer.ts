// =============================================================================
// lib/indexer.ts — сердце проекта: конвейер индексации.
//
//   папки-источники -> обход файлов -> чанкование -> эмбеддинги -> upsert в Qdrant
//                                    \-> манифест (что и когда проиндексировано)
//
// Почему он здесь, а не в API-роуте: роут только запускает задачу (lib/job.ts),
// а вся логика — в этой чистой функции. Так её можно тестировать и
// довайбкодить отдельно от HTTP-обвязки.
// =============================================================================

import { promises as fs } from "fs";
import path from "path";
import { AppConfig, Chunk, FoundFile, IndexReport } from "./types";
import { getEmbedder, embedInBatches, resolveDim } from "./embeddings";
import { QdrantClient, QdrantPoint } from "./qdrant";
import {
  loadManifest,
  saveManifest,
  hashBuffer,
  resetManifest,
} from "./manifest";
import {
  loadCollectionMeta,
  saveCollectionMeta,
} from "./collection-meta";
import { parseFileToText, makeChunks, MAX_FILE_BYTES } from "./chunker";
import { deleteCleanupTargets } from "./opencode-cleanup";

/** Лимит размера батча эмбеддингов. 32 — безопасно и для Ollama, и для API. */
const EMBED_BATCH = 32;

/** Колбэки для UI: фаза, прогресс, лог. */
export interface IndexCallbacks {
  onPhase: (phase: string) => void;
  onProgress: (info: { filesDone: number; filesTotal: number; current: string }) => void;
  onLog: (line: string) => void;
  isCancelled: () => boolean;
}

/** Рекурсивный обход папки-источника с фильтрами (аналог rglob("*") в convert.py). */
async function walkSource(source: AppConfig["sources"][number]): Promise<FoundFile[]> {
  const found: FoundFile[] = [];
  const exts = new Set(source.extensions.map((e) => e.toLowerCase()));

  async function walk(dir: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      // Нет доступа или папка исчезла — не роняем весь обход, просто пишем в лог.
      return;
    }
    for (const entry of entries) {
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        await walk(abs);
        continue;
      }
      if (!entry.isFile()) continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!exts.has(ext)) continue;
      try {
        const stat = await fs.stat(abs);
        if (stat.size > MAX_FILE_BYTES) continue;
        found.push({
          abs,
          rel: path.relative(source.path, abs).replace(/\\/g, "/"),
          size: stat.size,
        });
      } catch {
        continue;
      }
    }
  }

  await walk(source.path);
  return found.filter((file) => {
    // Исключаем по префиксам ЛЮБОЙ части пути (как EXCLUDE_PREFIXES в convert.py),
    // чтобы "vectfox"/"vf_" не попали в базу, даже если лежат глубоко.
    const parts = file.rel.split("/");
    return !parts.some((part) =>
      source.excludeDirPrefixes.some((prefix) => part.toLowerCase().startsWith(prefix)),
    );
  });
}

/** Что запускать: обычная индексация или полная пересборка (+ чистка кэша opencode). */
export interface IndexOptions {
  fullRebuild: boolean;
  /** Удалить .opencode\wiki и rag_db (имеет смысл только вместе с fullRebuild). */
  cleanOpenCode: boolean;
}

/** Главная функция индексации. Бросает понятные ошибки — их увидит UI. */
export async function runIndexing(
  config: AppConfig,
  options: IndexOptions,
  cb: IndexCallbacks,
): Promise<IndexReport> {
  const startedAt = Date.now();
  const { fullRebuild } = options;
  const qdrant = new QdrantClient(config.qdrant.url, config.qdrant.apiKey);

  // --- Шаг 1. Эмбеддер и размерность -------------------------------------
  cb.onPhase("Проверка эмбеддера");
  const embedder = getEmbedder(config);
  cb.onLog(`Эмбеддер: ${embedder.providerId} / ${embedder.model}`);
  let dim: number;
  try {
    dim = await resolveDim(embedder);
    cb.onLog(`Размерность векторов: ${dim}`);
  } catch (err) {
    throw new Error(
      `Эмбеддер недоступен: ${(err as Error).message}. ` +
        (config.embedding.provider === "ollama"
          ? "Проверь, что Ollama запущена и модель скачана (ollama list)."
          : "Проверь baseUrl и API-ключ на вкладке «Эмбеддер»."),
    );
  }

  // --- Шаг 2. Коллекция Qdrant и «отпечаток» модели ----------------------
  cb.onPhase("Проверка Qdrant");
  const ping = await qdrant.ping();
  if (!ping) {
    throw new Error(
      `Qdrant не отвечает на ${config.qdrant.url}. Подними контейнер: docker start qdrant`,
    );
  }
  cb.onLog(`Qdrant ${ping.version} отвечает`);

  const info = await qdrant.collectionInfo(config.qdrant.collection);
  if (!info.exists) {
    cb.onLog(`Коллекции «${config.qdrant.collection}» нет — создаю под dim=${dim}`);
    await qdrant.createCollection(config.qdrant.collection, dim);
  } else if (info.dim !== dim) {
    // Это бывший «fingerprint mismatch» — теперь честное сообщение вместо загадки.
    throw new Error(
      `Коллекция «${config.qdrant.collection}» создана под dim=${info.dim}, а выбранный эмбеддер даёт dim=${dim}. ` +
        `Сменишь модель — коллекцию нужно пересоздать (кнопка в «Настройках»): векторы разных моделей несовместимы.`,
    );
  } else {
    cb.onLog(`Коллекция «${config.qdrant.collection}»: ${info.pointsCount ?? 0} точек, dim=${dim}`);
  }

  let manifest = await loadManifest();
  const meta = await loadCollectionMeta();
  /** Итог чистки кэша OpenCodeRAG (null = не запускалась). */
  let cleanup: IndexReport["opencodeCleanup"] = null;

  if (fullRebuild) {
    cb.onPhase("Полная пересборка");
    cb.onLog("Полная пересборка: удаляю все точки коллекции…");
    await qdrant.deleteAllPoints(config.qdrant.collection);
    manifest = await resetManifest();
    cb.onLog("Старые точки и манифест очищены");

    // Чистка кэша OpenCodeRAG: wiki/rag_db живут отдельно от Qdrant, поэтому
    // без неё модель в opencode может отвечать по «фантомным» знаниям.
    if (options.cleanOpenCode) {
      if (config.opencodeCleanup.enabled) {
        cb.onPhase("Чистка кэша OpenCodeRAG");
        cb.onLog("Удаляю кэш OpenCodeRAG (wiki/rag_db), чтобы не осталось фантомных знаний…");
        const result = await deleteCleanupTargets(config.opencodeCleanup.paths);
        for (const p of result.removed) cb.onLog(`- кэш удалён: ${p}`);
        for (const p of result.absent) cb.onLog(`· кэш уже отсутствует: ${p}`);
        for (const f of result.failed) cb.onLog(`! не удалось удалить ${f.path}: ${f.message}`);
        cleanup = result;
      } else {
        cb.onLog("Чистка кэша OpenCodeRAG отключена в настройках — пропускаю");
      }
    }
  }

  // Сохраняем отпечаток модели в мета-файл: провайдер+модель+dim.
  await saveCollectionMeta({
    provider: embedder.providerId as never,
    model: embedder.model,
    dim,
    createdAt: meta?.createdAt ?? new Date().toISOString(),
    lastFullRebuild: fullRebuild ? new Date().toISOString() : meta?.lastFullRebuild,
  });

  // --- Шаг 3. Обход источников ------------------------------------------
  cb.onPhase("Обход папок");
  const allFiles: { source: string; file: FoundFile }[] = [];
  for (const source of config.sources) {
    const files = await walkSource(source);
    cb.onLog(`Источник ${source.path}: найдено ${files.length} файлов`);
    for (const file of files) allFiles.push({ source: source.path, file });
  }

  // Файлы, исчезнувшие с диска: были в манифесте, но не найдены сейчас.
  const currentAbs = new Set(allFiles.map((f) => f.file.abs));
  const deletedFiles = Object.keys(manifest.files).filter(
    (abs) => !currentAbs.has(abs) && config.sources.some((s) => abs.startsWith(s.path)),
  );

  const report: IndexReport = {
    filesTotal: allFiles.length,
    filesSkipped: 0,
    filesUpdated: 0,
    filesDeleted: 0,
    chunksAdded: 0,
    errors: [],
    durationMs: 0,
    fullRebuild,
    opencodeCleanup: cleanup,
  };

  // --- Шаг 4. Обработка файлов ------------------------------------------
  cb.onPhase("Индексация");
  let done = 0;
  for (const { source, file } of allFiles) {
    if (cb.isCancelled()) {
      cb.onLog("Остановлено пользователем — прогресс сохранён");
      break;
    }
    cb.onProgress({ filesDone: done, filesTotal: allFiles.length, current: file.rel });

    try {
      const raw = await fs.readFile(file.abs);
      const hash = hashBuffer(raw);

      // Инкрементальность в действии: содержимое не менялось — пропускаем.
      const prev = manifest.files[file.abs];
      if (!fullRebuild && prev && prev.hash === hash) {
        report.filesSkipped++;
        done++;
        continue;
      }

      // Файл изменился: сначала вычищаем его старые куски из Qdrant.
      if (prev?.ids?.length) {
        await qdrant.deletePointsByIds(config.qdrant.collection, prev.ids);
      }

      const text = await parseFileToText(file.abs);
      if (!text.trim()) {
        cb.onLog(`· ${file.rel}: пустой текст, пропущен`);
        manifest.files[file.abs] = {
          hash,
          ids: [],
          chunks: 0,
          indexedAt: new Date().toISOString(),
        };
        done++;
        continue;
      }

      const isMarkdown = file.abs.toLowerCase().endsWith(".md");
      const chunks: Chunk[] = makeChunks(
        file.rel,
        text,
        config.chunking.size,
        config.chunking.overlap,
        isMarkdown,
      );

      // Эмбеддинги батчами, чтобы UI видел прогресс внутри крупного файла.
      const vectors = await embedInBatches(
        embedder,
        chunks.map((c) => c.text),
        EMBED_BATCH,
        (doneB, totalB) => {
          cb.onProgress({
            filesDone: done,
            filesTotal: allFiles.length,
            current: `${file.rel} (${doneB}/${totalB} кусков)`,
          });
        },
      );

      const now = new Date().toISOString();
      const points: QdrantPoint[] = chunks.map((chunk, i) => ({
        id: chunk.uuid,
        vector: vectors[i],
        payload: {
          // Payload читают поиск и UI. "source" = корень источника (для фильтров),
          // "rel_path" = путь внутри источника (человекочитаемый).
          text: chunk.text,
          source,
          rel_path: file.rel,
          chunk_index: chunk.index,
          file_hash: hash,
          indexed_at: now,
        },
      }));
      await qdrant.upsertPoints(config.qdrant.collection, points);

      manifest.files[file.abs] = {
        hash,
        ids: chunks.map((c) => c.uuid),
        chunks: chunks.length,
        indexedAt: now,
      };
      report.filesUpdated++;
      report.chunksAdded += chunks.length;
      cb.onLog(`+ ${file.rel}: ${chunks.length} кусков`);
      done++;
    } catch (err) {
      // Один битый файл не роняет индексацию — пишем в отчёт и идём дальше.
      const message = (err as Error).message;
      report.errors.push({ file: file.rel, message });
      cb.onLog(`! ${file.rel}: ${message}`);
      done++;
    }
  }

  // --- Шаг 5. Удаление исчезнувших файлов -------------------------------
  cb.onPhase("Очистка удалённых");
  for (const abs of deletedFiles) {
    try {
      const entry = manifest.files[abs];
      if (entry?.ids?.length) {
        await qdrant.deletePointsByIds(config.qdrant.collection, entry.ids);
      }
      delete manifest.files[abs];
      report.filesDeleted++;
      cb.onLog(`- ${abs}: удалён из базы`);
    } catch (err) {
      report.errors.push({ file: abs, message: (err as Error).message });
    }
  }

  // --- Шаг 6. Сохраняем манифест и отдаём отчёт -------------------------
  cb.onPhase("Сохранение");
  await saveManifest(manifest);
  report.durationMs = Date.now() - startedAt;
  cb.onPhase("Готово");
  cb.onLog(
    `Готово за ${(report.durationMs / 1000).toFixed(1)}с: обновлено ${report.filesUpdated}, ` +
      `пропущено ${report.filesSkipped}, удалено ${report.filesDeleted}, кусков залито ${report.chunksAdded}`,
  );
  return report;
}
