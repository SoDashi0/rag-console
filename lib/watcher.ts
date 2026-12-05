// =============================================================================
// lib/watcher.ts — автоиндексация: слежение за папками-источниками.
//
// Как работает:
//   1. Для каждой папки-источника открывается fs.watch({ recursive: true })
//      (на Windows это один дескриптор на всё дерево — дешево).
//   2. Событие фильтруется: берём только файлы с расширениями источника
//      и не берём служебные папки (vectfox/vf_ и т.п.).
//   3. Изменения копятся, таймер debounce ждёт паузу (по умолчанию 3 сек):
//      массовая правка сотни файлов даст ОДИН запуск индексации, а не сто.
//   4. Если индексация уже идёт — повторная попытка откладывается, а не теряется.
//
// Почему состояние на globalThis: Next в dev-режиме пересоздаёт модули при
// hot-reload, а вотчеры и таймеры должны пережить перезагрузку кода.
//
// Запуск: instrumentation.ts (register) при старте сервера + API сохранения
// конфига (syncAutoIndex). Вкладка «Авто» только показывает статус и
// переключает флаг в конфиге.
// =============================================================================

import fs from "fs";
import path from "path";
import { AppConfig } from "./types";
import { loadConfig } from "./config";
import { getJob, startIndexJob } from "./job";

/** Внутреннее состояние вотчера (живёт глобально). */
interface AutoIndexState {
  watchers: fs.FSWatcher[];
  watchedPaths: string[];
  enabled: boolean;
  pendingChanges: number;
  debounceMs: number;
  timer?: NodeJS.Timeout;
  lastTriggeredAt?: string;
  error?: string;
}

/** Публичный статус для вкладки «Авто» (GET /api/auto-index). */
export interface AutoIndexStatus {
  enabled: boolean;
  running: boolean;
  watchedPaths: string[];
  pendingChanges: number;
  debounceMs: number;
  lastTriggeredAt?: string;
  error?: string;
}

function getState(): AutoIndexState {
  const g = globalThis as typeof globalThis & { __ragAutoIndex?: AutoIndexState };
  if (!g.__ragAutoIndex) {
    g.__ragAutoIndex = {
      watchers: [],
      watchedPaths: [],
      enabled: false,
      pendingChanges: 0,
      debounceMs: 3000,
    };
  }
  return g.__ragAutoIndex;
}

export function getAutoIndexStatus(): AutoIndexStatus {
  const s = getState();
  return {
    enabled: s.enabled,
    running: s.watchers.length > 0,
    watchedPaths: [...s.watchedPaths],
    pendingChanges: s.pendingChanges,
    debounceMs: s.debounceMs,
    lastTriggeredAt: s.lastTriggeredAt,
    error: s.error,
  };
}

/** Нужен ли нам этот файл: расширение из источника и нет запрещённых префиксов. */
function isRelevant(source: AppConfig["sources"][number], rel: string): boolean {
  if (!rel) return true; // имя события не пришло — считаем, что что-то изменилось
  const parts = rel.split(/[\\/]/).filter(Boolean);
  if (!parts.length) return true;
  if (
    parts.some((part) =>
      source.excludeDirPrefixes.some((prefix) => part.toLowerCase().startsWith(prefix)),
    )
  ) {
    return false;
  }
  const ext = path.extname(parts[parts.length - 1]).toLowerCase();
  return source.extensions.includes(ext);
}

/** Остановить все вотчеры и отложенный запуск. */
export function stopAutoIndex(): void {
  const s = getState();
  for (const watcher of s.watchers) {
    try {
      watcher.close();
    } catch {
      // уже закрыт — не страшно
    }
  }
  s.watchers = [];
  s.watchedPaths = [];
  s.enabled = false;
  s.pendingChanges = 0;
  if (s.timer) {
    clearTimeout(s.timer);
    s.timer = undefined;
  }
}

/**
 * Привести вотчер к текущему конфигу: остановить старое, запустить новое.
 * Вызывается при старте сервера и после каждого сохранения конфига.
 */
export async function syncAutoIndex(config?: AppConfig): Promise<void> {
  const cfg = config ?? (await loadConfig());
  stopAutoIndex();
  const s = getState();
  s.enabled = cfg.autoIndex.enabled;
  s.debounceMs = Math.max(500, cfg.autoIndex.debounceMs || 3000);
  s.error = undefined;
  if (!cfg.autoIndex.enabled) return;
  if (!cfg.sources.length) {
    s.error = "Нет папок-источников — следить не за чем.";
    return;
  }

  for (const source of cfg.sources) {
    try {
      const watcher = fs.watch(source.path, { recursive: true }, (_event, filename) => {
        const rel = filename ? String(filename) : "";
        if (!isRelevant(source, rel)) return;
        onFileChanged();
      });
      watcher.on("error", (err) => {
        s.error = `Вотчер (${source.path}): ${(err as Error).message}`;
      });
      s.watchers.push(watcher);
      s.watchedPaths.push(source.path);
    } catch (err) {
      s.error = `Не удалось следить за ${source.path}: ${(err as Error).message}`;
    }
  }
}

/** Изменение файла: копим счётчик и (пере)запускаем паузу перед индексацией. */
function onFileChanged(): void {
  const s = getState();
  s.pendingChanges++;
  if (s.timer) clearTimeout(s.timer);
  s.timer = setTimeout(() => {
    s.timer = undefined;
    void triggerIndex();
  }, s.debounceMs);
}

/** Запуск инкрементальной индексации, если она ещё не идёт. */
async function triggerIndex(): Promise<void> {
  const s = getState();
  if (!s.enabled) return;

  const config = await loadConfig();
  if (!config.autoIndex.enabled || !config.sources.length) return;

  // Индексация уже идёт (кнопкой или прошлым авто-запуском) — подождём и повторим.
  if (getJob().status === "running") {
    s.timer = setTimeout(() => {
      s.timer = undefined;
      void triggerIndex();
    }, Math.max(s.debounceMs, 5000));
    return;
  }

  const changed = s.pendingChanges;
  const result = startIndexJob(config, { fullRebuild: false, cleanOpenCode: false });
  if (result.started) {
    s.pendingChanges = 0;
    s.lastTriggeredAt = new Date().toISOString();
    s.error = undefined;
    // Заметка в логе задачи: почему она вообще запустилась.
    getJob().log.push(`=== Автоиндексация: изменилось файлов/событий: ${changed} ===`);
  } else {
    // Гонка: кто-то запустил задачу между проверкой и стартом.
    s.timer = setTimeout(() => {
      s.timer = undefined;
      void triggerIndex();
    }, Math.max(s.debounceMs, 5000));
  }
}
