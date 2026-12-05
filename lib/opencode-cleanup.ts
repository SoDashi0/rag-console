// =============================================================================
// lib/opencode-cleanup.ts — удаление кэша OpenCodeRAG (.opencode\wiki, rag_db).
//
// Зачем: плагин OpenCodeRAG строит СВОЙ индекс по файлам проекта и держит его
// отдельно от Qdrant. После полной пересборки базы RAG старый wiki-кэш может
// подсовывать модели «фантомные» знания: opencode отвечает по устаревшим
// кускам, хотя Qdrant уже пересобран. Поэтому при полной пересборке можно
// (по желанию, с подтверждением в UI) стереть и его.
//
// ВАЖНО: чистка НЕ входит в инкрементальную индексацию и никогда не запускается
// сама — только если пользователь в диалоге выбрал «Пересобрать и удалить кэш».
//
// Безопасность: удаляем только вложенные папки. Корень диска, сам проект
// и папки-предки проекта защищены проверкой assertSafeTarget.
// =============================================================================

import { promises as fs } from "fs";
import path from "path";

/** Что известно про одну папку кэша — для предупреждения в UI. */
export interface CleanupTargetInfo {
  path: string;
  exists: boolean;
  files: number;
  bytes: number;
  /** Ошибка чтения (нет доступа и т.п.), если была. */
  error?: string;
}

/** Рекурсивно считаем файлы и суммарный размер (нужно для честного предупреждения). */
async function measure(dir: string): Promise<{ files: number; bytes: number }> {
  let files = 0;
  let bytes = 0;
  const stack: string[] = [dir];
  while (stack.length) {
    const current = stack.pop()!;
    const entries = await fs.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const abs = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(abs);
      } else if (entry.isFile()) {
        files++;
        try {
          bytes += (await fs.stat(abs)).size;
        } catch {
          // Файл могли удалить параллельно — не роняем подсчёт.
        }
      }
    }
  }
  return { files, bytes };
}

/** Осмотр папок чистки: существует ли, сколько файлов и байт внутри. */
export async function inspectCleanupTargets(paths: string[]): Promise<CleanupTargetInfo[]> {
  const out: CleanupTargetInfo[] = [];
  for (const raw of paths) {
    const target = path.resolve(raw);
    try {
      const stat = await fs.stat(target);
      if (!stat.isDirectory()) {
        out.push({ path: target, exists: true, files: 0, bytes: stat.size, error: "это файл, а не папка" });
        continue;
      }
      const { files, bytes } = await measure(target);
      out.push({ path: target, exists: true, files, bytes });
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      out.push({
        path: target,
        exists: false,
        files: 0,
        bytes: 0,
        error: code === "ENOENT" ? undefined : (err as Error).message,
      });
    }
  }
  return out;
}

/**
 * Защита от катастрофы: удалять можно только достаточно глубокую папку.
 * Отказ будет при: корне диска, самом проекте rag-console, папке-предке проекта.
 */
function assertSafeTarget(raw: string): string {
  const target = path.resolve(raw);
  const parsed = path.parse(target);
  if (!parsed.root || target === parsed.root) {
    throw new Error("это корень диска — отказ");
  }
  const cwd = process.cwd();
  if (target === cwd || cwd.startsWith(target + path.sep)) {
    throw new Error("эта папка содержит сам проект rag-console — отказ");
  }
  const depth = target
    .slice(parsed.root.length)
    .split(/[\\/]+/)
    .filter(Boolean).length;
  if (depth < 2) {
    throw new Error("слишком высоко в дереве папок — отказ");
  }
  return target;
}

/** Итог удаления: что удалили, чего не было, что не получилось. */
export interface CleanupResult {
  removed: string[];
  absent: string[];
  failed: { path: string; message: string }[];
}

/**
 * Удаление папок из списка. Ошибка одной папки не мешает остальным
 * и НЕ роняет индексацию: результат уходит в отчёт и лог.
 */
export async function deleteCleanupTargets(paths: string[]): Promise<CleanupResult> {
  const result: CleanupResult = { removed: [], absent: [], failed: [] };
  for (const raw of paths) {
    let target: string;
    try {
      target = assertSafeTarget(raw);
    } catch (err) {
      result.failed.push({ path: raw, message: (err as Error).message });
      continue;
    }
    try {
      await fs.access(target);
    } catch {
      result.absent.push(target);
      continue;
    }
    try {
      // maxRetries помогает, если файлы минуту назад держал другой процесс.
      await fs.rm(target, { recursive: true, force: false, maxRetries: 3, retryDelay: 200 });
      result.removed.push(target);
    } catch (err) {
      result.failed.push({ path: target, message: (err as Error).message });
    }
  }
  return result;
}
