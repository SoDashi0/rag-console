// =============================================================================
// lib/job.ts — менеджер фоновой задачи индексации.
//
// Проблема, которую решает: индексация занимает секунды-минуты, а HTTP-запрос
// нельзя держать открытым вечно. Поэтому POST /api/index только ЗАПУСКАЕТ
// задачу и сразу отвечает jobId, а UI опрашивает GET /api/index/status.
//
// Почему данные живут на globalThis: Next.js в dev-режиме пересоздаёт модули
// при hot-reload, и обычная переменная уровня модуля обнулилась бы.
// globalThis — общий для всех пересозданий, задача переживает правки кода.
// =============================================================================

import { AppConfig, IndexReport } from "./types";
import { IndexOptions, runIndexing } from "./indexer";

export interface IndexJob {
  status: "idle" | "running" | "done" | "error" | "cancelled";
  phase: string;
  current: string;
  filesDone: number;
  filesTotal: number;
  chunksIndexed: number;
  /** Кольцевой буфер лога (последние 400 строк) — UI рисует его как терминал. */
  log: string[];
  report?: IndexReport;
  error?: string;
  startedAt?: string;
  finishedAt?: string;
  cancelRequested: boolean;
}

const MAX_LOG_LINES = 400;

/** Достаём (или создаём) глобальный контейнер задачи. */
function getGlobal(): { job: IndexJob } {
  const g = globalThis as typeof globalThis & { __ragConsoleJob?: { job: IndexJob } };
  if (!g.__ragConsoleJob) {
    g.__ragConsoleJob = { job: freshJob() };
  }
  return g.__ragConsoleJob;
}

function freshJob(): IndexJob {
  return {
    status: "idle",
    phase: "",
    current: "",
    filesDone: 0,
    filesTotal: 0,
    chunksIndexed: 0,
    log: [],
    cancelRequested: false,
  };
}

export function getJob(): IndexJob {
  return getGlobal().job;
}

/** Запуск задачи. Если что-то уже идёт — вежливо отказываем. */
export function startIndexJob(config: AppConfig, options: IndexOptions): { started: boolean; error?: string } {
  const holder = getGlobal();
  if (holder.job.status === "running") {
    return { started: false, error: "Индексация уже идёт — дождитесь завершения." };
  }
  const mode = options.fullRebuild
    ? options.cleanOpenCode
      ? "ПОЛНАЯ ПЕРЕСБОРКА + чистка кэша OpenCodeRAG"
      : "ПОЛНАЯ ПЕРЕСБОРКА"
    : "инкрементально";
  const job: IndexJob = {
    ...freshJob(),
    status: "running",
    startedAt: new Date().toISOString(),
    log: [`=== Запуск индексации (${mode}) ===`],
  };
  holder.job = job;

  // Запускаем в фоне; ошибка не «вылетит» — она попадёт в статус задачи.
  void runIndexing(config, options, {
    onPhase: (phase) => {
      job.phase = phase;
    },
    onProgress: ({ filesDone, filesTotal, current }) => {
      job.filesDone = filesDone;
      job.filesTotal = filesTotal;
      job.current = current;
    },
    onLog: (line) => {
      job.log.push(line);
      if (job.log.length > MAX_LOG_LINES) job.log.splice(0, job.log.length - MAX_LOG_LINES);
    },
    isCancelled: () => job.cancelRequested,
  })
    .then((report) => {
      job.report = report;
      job.chunksIndexed = report.chunksAdded;
      job.status = job.cancelRequested ? "cancelled" : "done";
      job.finishedAt = new Date().toISOString();
    })
    .catch((err: Error) => {
      job.status = "error";
      job.error = err.message;
      job.finishedAt = new Date().toISOString();
      job.log.push(`ФАТАЛЬНО: ${err.message}`);
    });

  return { started: true };
}

/** Мягкая остановка: флаг проверяется между файлами, поэтому мгновенно не убить. */
export function cancelJob(): boolean {
  const job = getGlobal().job;
  if (job.status !== "running") return false;
  job.cancelRequested = true;
  job.log.push("… запрошена остановка (завершится после текущего файла)");
  return true;
}
