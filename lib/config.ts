// =============================================================================
// lib/config.ts — загрузка и сохранение конфигурации.
//
// Почему конфиг — просто JSON-файл, а не БД:
//   данных мало, менять их нужно из UI, и ты должна уметь открыть
//   файл руками и поправить значение без перезапуска сервера.
//
// ВАЖНО про API-ключ:
//   GET /api/config всегда возвращает apiKey: "" и флаг apiKeySet,
//   чтобы ключ не гулял по сети лишний раз. При сохранении:
//   поле apiKeyUpdate === undefined -> ключ не трогаем,
//   строка (в том числе пустая) -> ключ перезаписывается.
// =============================================================================

import { promises as fs } from "fs";
import {
  AppConfig,
  EmbeddingProviderId,
  OpenAISettings,
  SourceConfig,
} from "./types";
import { CONFIG_PATH, DATA_DIR } from "./paths";

/** Значения по умолчанию. Подобраны под твой текущий сетап (Ollama + qwen3-embedding:4b). */
export function defaultConfig(): AppConfig {
  return {
    qdrant: {
      url: "http://localhost:6333",
      apiKey: "",
      collection: "tavern_lore",
    },
    embedding: {
      provider: "ollama",
      ollama: {
        baseUrl: "http://localhost:11434",
        model: "qwen3-embedding:4b",
      },
      openai: {
        baseUrl: "https://api.openai.com/v1",
        apiKey: "",
        model: "text-embedding-3-small",
      },
      mock: { dim: 256 },
    },
    chunking: { size: 1000, overlap: 100 },
    sources: [],
    // Папки кэша OpenCodeRAG, которые чистил старый батник (шаг [3/6]).
    // Пути можно поменять во вкладке «Настройки».
    opencodeCleanup: {
      enabled: true,
      paths: [
        "C:\\Users\\batur\\Documents\\Проект по умолчанию\\.opencode\\wiki",
        "C:\\Users\\batur\\Documents\\Проект по умолчанию\\.opencode\\rag_db",
      ],
    },
    // По умолчанию автоиндексация выключена: она заметна только когда её
    // осознанно включат на вкладке «Авто».
    autoIndex: { enabled: false, debounceMs: 3000 },
    // Настройки выдачи: действуют и на вкладку «Поиск», и на MCP в opencode.
    retrieval: {
      limit: 6,
      minScore: 0.3,
      smartCutoff: { enabled: false, relativeRatio: 0.7, absoluteGap: 0.1 },
    },
  };
}

/** Безопасное чтение конфига: если файла нет или он битый — отдаём дефолт. */
export async function loadConfig(): Promise<AppConfig> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, "utf-8");
    const parsed = JSON.parse(raw) as Partial<AppConfig>;
    // Глубокое слияние с дефолтом: чтобы при добавлении новых полей
    // в будущих версиях старый конфиг продолжал работать без миграций.
    const def = defaultConfig();
    return {
      qdrant: { ...def.qdrant, ...parsed.qdrant },
      embedding: {
        ...def.embedding,
        ...parsed.embedding,
        ollama: { ...def.embedding.ollama, ...parsed.embedding?.ollama },
        openai: { ...def.embedding.openai, ...parsed.embedding?.openai },
        mock: { ...def.embedding.mock, ...parsed.embedding?.mock },
      },
      chunking: { ...def.chunking, ...parsed.chunking },
      sources: Array.isArray(parsed.sources) ? parsed.sources : [],
      opencodeCleanup: {
        ...def.opencodeCleanup,
        ...parsed.opencodeCleanup,
        paths: Array.isArray(parsed.opencodeCleanup?.paths)
          ? parsed.opencodeCleanup.paths
          : def.opencodeCleanup.paths,
      },
      autoIndex: { ...def.autoIndex, ...parsed.autoIndex },
      retrieval: {
        ...def.retrieval,
        ...parsed.retrieval,
        smartCutoff: { ...def.retrieval.smartCutoff, ...parsed.retrieval?.smartCutoff },
      },
    };
  } catch {
    return defaultConfig();
  }
}

/** Атомарная запись конфига (tmp + rename, чтобы не остаться с битым файлом при сбое). */
export async function saveConfig(config: AppConfig): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = CONFIG_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(config, null, 2), "utf-8");
  await fs.rename(tmp, CONFIG_PATH);
}

/**
 * Слияние присланной из UI части с существующим конфигом.
 * openai.apiKeyUpdate === undefined -> ключ сохраняем как был.
 */
export function mergeConfig(
  current: AppConfig,
  patch: Partial<AppConfig> & { apiKeyUpdate?: string },
): AppConfig {
  const next: AppConfig = {
    ...current,
    ...patch,
    qdrant: { ...current.qdrant, ...patch.qdrant },
    embedding: {
      ...current.embedding,
      ...patch.embedding,
      ollama: {
        ...current.embedding.ollama,
        ...patch.embedding?.ollama,
      },
      openai: {
        ...current.embedding.openai,
        ...patch.embedding?.openai,
      },
      mock: { ...current.embedding.mock, ...patch.embedding?.mock },
    },
    chunking: { ...current.chunking, ...patch.chunking },
    sources: Array.isArray(patch.sources) ? patch.sources : current.sources,
    opencodeCleanup: {
      ...current.opencodeCleanup,
      ...patch.opencodeCleanup,
      paths: Array.isArray(patch.opencodeCleanup?.paths)
        ? patch.opencodeCleanup.paths
        : current.opencodeCleanup.paths,
    },
    autoIndex: { ...current.autoIndex, ...patch.autoIndex },
    retrieval: {
      ...current.retrieval,
      ...patch.retrieval,
      smartCutoff: { ...current.retrieval.smartCutoff, ...patch.retrieval?.smartCutoff },
    },
  };
  // Обработка ключа: undefined = «не трогать», строка = «записать».
  if (patch.apiKeyUpdate !== undefined) {
    next.embedding.openai.apiKey = patch.apiKeyUpdate;
  } else {
    // Если патч пришёл с masked-версией (пустая строка) — восстанавливаем старый ключ.
    if (patch.embedding?.openai && !patch.embedding.openai.apiKey) {
      next.embedding.openai.apiKey = current.embedding.openai.apiKey;
    }
  }
  return next;
}

/** Версия конфига для отдачи в UI: ключ скрыт, но флаг «ключ задан» есть. */
export function maskConfig(config: AppConfig): AppConfig & { apiKeySet: boolean } {
  return {
    ...config,
    embedding: {
      ...config.embedding,
      openai: { ...config.embedding.openai, apiKey: "" },
    },
    apiKeySet: Boolean(config.embedding.openai.apiKey),
  };
}

/** Генерация короткого id источника. */
export function newSourceId(): string {
  return "src_" + Math.random().toString(36).slice(2, 10);
}

/** Валидация одного источника (чтобы мусор из UI не попал в конфиг). */
export function normalizeSource(raw: Partial<SourceConfig>): SourceConfig | null {
  if (!raw.path || typeof raw.path !== "string") return null;
  const exts = (raw.extensions ?? [])
    .map((e) => e.toLowerCase().trim())
    .filter((e) => e.startsWith("."));
  return {
    id: raw.id || newSourceId(),
    path: raw.path,
    extensions: exts.length ? exts : [".txt", ".md", ".json", ".jsonl", ".docx", ".pdf"],
    excludeDirPrefixes: (raw.excludeDirPrefixes ?? ["vectfox", "vf_"]).map((p) =>
      p.toLowerCase(),
    ),
  };
}

/** Тип провайдера -> человекочитаемое название (для логов и UI). */
export function providerLabel(id: EmbeddingProviderId): string {
  switch (id) {
    case "ollama":
      return "Ollama (локально)";
    case "openai":
      return "OpenAI-совместимый API";
    case "mock":
      return "Тестовый (без сети)";
  }
}

/** Проверка настроек OpenAI-провайдера перед работой. */
export function openaiSettings(config: AppConfig): OpenAISettings {
  return config.embedding.openai;
}
