// =============================================================================
// lib/retrieval.ts — отбор кусков из выдачи: абсолютный порог + умная отсечка.
//
// Зачем отдельный файл: это чистая математика без Qdrant и HTTP — её легко
// проверить тестом и довайбкодить. Роут /api/search просто вызывает эти функции.
//
// Как считается отсечка (cutoff):
//   1. Абсолютный порог minScore действует всегда: всё ниже него отбрасываем.
//   2. Если включена «умная отсечка», добавляются ещё два ограничения
//      относительно ЛУЧШЕГО результата (top):
//        - не ниже доли:      top * relativeRatio
//        - не дальше отрыва:  top - absoluteGap
//      Действует самое строгое из всех ограничений (максимум из значений).
//
// Пример: top=0.80, minScore=0.3, ratio=0.7, gap=0.1 ->
//   cutoff = max(0.3, 0.56, 0.70) = 0.70.
// =============================================================================

import { RetrievalSettings } from "./types";

/** Всё, что умеет участвовать в отборе, обязано иметь score. */
export interface Scored {
  score: number;
}

/** Зажать число в диапазон (NaN/Infinity -> min, чтобы конфиг-мусор не ломал поиск). */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/** Эффективная отсечка для набора весов при данных настройках (0..1). */
export function effectiveCutoff(scores: number[], settings: RetrievalSettings): number {
  const top = scores.length ? Math.max(...scores) : 0;
  let cutoff = clamp(settings.minScore, 0, 1);
  if (settings.smartCutoff.enabled) {
    cutoff = Math.max(cutoff, top * clamp(settings.smartCutoff.relativeRatio, 0, 1));
    cutoff = Math.max(cutoff, top - clamp(settings.smartCutoff.absoluteGap, 0, 1));
  }
  return cutoff;
}

/** Итог отбора: лучший вес, отсечка, прошедшие куски, сколько отсеяно. */
export interface FilterResult<T extends Scored> {
  maxScore: number;
  cutoff: number;
  kept: T[];
  dropped: number;
}

/** Отфильтровать выдачу по настройкам. Порядок кусков сохраняется. */
export function filterByCutoff<T extends Scored>(
  hits: T[],
  settings: RetrievalSettings,
): FilterResult<T> {
  const scores = hits.map((hit) => hit.score);
  const cutoff = effectiveCutoff(scores, settings);
  const kept = hits.filter((hit) => hit.score >= cutoff);
  return {
    maxScore: scores.length ? Math.max(...scores) : 0,
    cutoff,
    kept,
    dropped: hits.length - kept.length,
  };
}
