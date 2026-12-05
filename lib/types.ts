// =============================================================================
// lib/types.ts — все типы данных проекта в одном месте.
// Почему так: когда типы собраны вместе, довайбкодить проще —
// ИИ (и ты) сразу видит, какая структура за что отвечает.
// =============================================================================

/** Доступные провайдеры эмбеддингов. */
export type EmbeddingProviderId = "ollama" | "openai" | "mock";

/** Настройки локального Ollama (эмбеддинги считаются на твоей машине). */
export interface OllamaSettings {
  /** Базовый URL Ollama, обычно http://localhost:11434 */
  baseUrl: string;
  /** Модель эмбеддингов, например qwen3-embedding:4b */
  model: string;
}

/**
 * Настройки OpenAI-совместимого API.
 * Почему один провайдер на всё: почти все сервисы эмбеддингов
 * (OpenAI, Voyage, Jina, Gemini в compat-режиме, локальные LM Studio/vLLM)
 * поддерживают один и тот же формат POST {baseUrl}/embeddings.
 */
export interface OpenAISettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

/** Тестовый провайдер: детерминированные векторы без сети. Нужен для проверки пайплайна. */
export interface MockSettings {
  dim: number;
}

/** Один источник индексации = одна папка, которую ты выбрала в UI. */
export interface SourceConfig {
  /** Уникальный id источника (генерируем при добавлении). */
  id: string;
  /** Абсолютный путь к папке. */
  path: string;
  /** Какие расширения читаем (в нижнем регистре, с точкой). */
  extensions: string[];
  /**
   * Префиксы имён папок/файлов, которые пропускаем.
   * Унаследовано из твоего convert.py: ("vectfox", "vf_") по правилу AGENTS.md.
   */
  excludeDirPrefixes: string[];
}

/**
 * Настройки чистки кэша OpenCodeRAG.
 * Плагин OpenCodeRAG держит собственный индекс по файлам проекта (.opencode\wiki
 * и .opencode\rag_db) — он живёт ОТДЕЛЬНО от Qdrant. Если его не почистить при
 * полной пересборке, модель в opencode может отвечать по «фантомным» знаниям.
 */
export interface OpenCodeCleanupSettings {
  /** Включена ли опция вообще (выключатель во вкладке «Настройки»). */
  enabled: boolean;
  /** Папки кэша, которые можно удалять (по умолчанию wiki и rag_db). */
  paths: string[];
}

/**
 * Настройки автоиндексации: серверный вотчер следит за папками-источниками
 * и сам запускает инкрементальную индексацию после изменений.
 * Работает, пока запущено приложение.
 */
export interface AutoIndexSettings {
  /** Включено ли авто-слежение (тумблер на вкладке «Авто»). */
  enabled: boolean;
  /** Пауза после последнего изменения файла перед запуском, мс. */
  debounceMs: number;
}

/**
 * Умная отсечка: отбрасываем куски, которые заметно слабее лучшего результата.
 * Работает поверх обычного порога minScore.
 */
export interface SmartCutoffSettings {
  enabled: boolean;
  /** Куски ниже этой доли от лучшего score отбрасываются (0..1). */
  relativeRatio: number;
  /** И куски, отставшие от лучшего больше чем на эту величину score (0..1). */
  absoluteGap: number;
}

/**
 * Настройки выдачи поиска. Действуют и на вкладку «Поиск», и на MCP-инструмент
 * rag_search в opencode: что не прошло отсечку, в модель не попадёт.
 */
export interface RetrievalSettings {
  /** Максимум кусков в выдаче (1..100). */
  limit: number;
  /** Абсолютный минимум cosine-score (0..1), по умолчанию 0.3. */
  minScore: number;
  smartCutoff: SmartCutoffSettings;
}

/** Вся конфигурация приложения. Хранится в data/config.json. */
export interface AppConfig {
  qdrant: {
    url: string;
    apiKey: string;
    collection: string;
  };
  embedding: {
    provider: EmbeddingProviderId;
    ollama: OllamaSettings;
    openai: OpenAISettings;
    mock: MockSettings;
  };
  chunking: {
    /** Размер куска в символах (как CHUNK_SIZE=1000 в convert.py). */
    size: number;
    /** Перекрытие кусков в символах (как STEP=900 => перекрытие 100). */
    overlap: number;
  };
  sources: SourceConfig[];
  /** Чистка кэша OpenCodeRAG при полной пересборке. */
  opencodeCleanup: OpenCodeCleanupSettings;
  /** Автоиндексация по изменениям в папках-источниках. */
  autoIndex: AutoIndexSettings;
  /** Порог и лимиты выдачи поиска (влияют на opencode через MCP). */
  retrieval: RetrievalSettings;
}

/** Одна порция текста, готовая к эмбеддингу и загрузке в Qdrant. */
export interface Chunk {
  /** Стабильный ключ: "относительный_путь|индекс|превью" (идея из convert.py). */
  key: string;
  /** UUID-форма ключа — именно её Qdrant требует как id точки. */
  uuid: string;
  /** Индекс куска внутри файла. */
  index: number;
  /** Текст куска. */
  text: string;
}

/** Запись манифеста по одному файлу — основа инкрементальной индексации. */
export interface ManifestEntry {
  /** sha256 содержимого файла: если не изменился — файл пропускаем. */
  hash: string;
  /** id точек, которые этот файл положил в Qdrant (для удаления при изменении/удалении). */
  ids: string[];
  /** Сколько кусков получилось. */
  chunks: number;
  /** ISO-время последней индексации. */
  indexedAt: string;
}

/** Манифест = снимок состояния «какой файл когда индексировался». */
export interface Manifest {
  files: Record<string, ManifestEntry>;
}

/** Мета-информация о коллекции (снимаем проблему «fingerprint mismatch»). */
export interface CollectionMeta {
  provider: EmbeddingProviderId;
  model: string;
  dim: number;
  createdAt: string;
  lastFullRebuild?: string;
}

/** Файл, найденный при обходе источника. */
export interface FoundFile {
  /** Абсолютный путь. */
  abs: string;
  /** Путь относительно корня источника (внутри — только прямые слеши). */
  rel: string;
  /** Размер в байтах. */
  size: number;
}

/** Итоговый отчёт об индексации — попадает в UI и в лог. */
export interface IndexReport {
  filesTotal: number;
  filesSkipped: number;
  filesUpdated: number;
  filesDeleted: number;
  chunksAdded: number;
  errors: { file: string; message: string }[];
  durationMs: number;
  fullRebuild: boolean;
  /** Итог чистки кэша OpenCodeRAG (null = чистка не запускалась). */
  opencodeCleanup: {
    removed: string[];
    absent: string[];
    failed: { path: string; message: string }[];
  } | null;
}
