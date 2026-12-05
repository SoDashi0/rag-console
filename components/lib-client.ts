// =============================================================================
// components/lib-client.ts — общие помощники для клиентской части.
// Один fetchJson вместо копипасты try/catch в каждой вкладке,
// плюс типы, которые зеркалят ответы API (см. app/api/*).
// =============================================================================

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return data as T;
}

/** Ответ GET /api/config (ключ маскируется, есть флаг apiKeySet). */
export interface ConfigResponse {
  qdrant: { url: string; apiKey: string; collection: string };
  embedding: {
    provider: "ollama" | "openai" | "mock";
    ollama: { baseUrl: string; model: string };
    openai: { baseUrl: string; apiKey: string; model: string };
    mock: { dim: number };
  };
  chunking: { size: number; overlap: number };
  sources: {
    id: string;
    path: string;
    extensions: string[];
    excludeDirPrefixes: string[];
  }[];
  opencodeCleanup: { enabled: boolean; paths: string[] };
  autoIndex: { enabled: boolean; debounceMs: number };
  retrieval: {
    limit: number;
    minScore: number;
    smartCutoff: { enabled: boolean; relativeRatio: number; absoluteGap: number };
  };
  apiKeySet: boolean;
}

/** Ответ GET /api/health. */
export interface HealthResponse {
  ok: boolean;
  qdrant: { ok: boolean; version?: string; url: string };
  embedding: { provider: string; ok?: boolean; error?: string; models?: string[] };
  collection: {
    exists?: boolean;
    dim?: number;
    pointsCount?: number;
    error?: string;
    meta?: { provider: string; model: string; dim: number; createdAt: string } | null;
  };
}

/** Ответ GET /api/index/status. */
export interface StatusResponse {
  status: "idle" | "running" | "done" | "error" | "cancelled";
  phase: string;
  current: string;
  filesDone: number;
  filesTotal: number;
  chunksIndexed: number;
  log: string[];
  report: {
    filesTotal: number;
    filesSkipped: number;
    filesUpdated: number;
    filesDeleted: number;
    chunksAdded: number;
    errors: { file: string; message: string }[];
    durationMs: number;
    fullRebuild: boolean;
    opencodeCleanup: {
      removed: string[];
      absent: string[];
      failed: { path: string; message: string }[];
    } | null;
  } | null;
  error: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}

/** Ответ GET /api/search. */
export interface SearchResponse {
  query: string;
  dim: number;
  /** Лучший вес среди кандидатов (до отсечки) — видно, насколько запрос вообще попал. */
  maxScore: number;
  /** Эффективная отсечка, которая применилась к выдаче. */
  cutoff: number;
  /** Сколько кандидатов отсеялось. */
  dropped: number;
  results: {
    score: number;
    text: string;
    source: string;
    relPath: string;
    chunkIndex: number;
    indexedAt: string;
  }[];
}

/** Ответ GET /api/collection. */
export interface CollectionResponse {
  collection: string;
  exists: boolean;
  dim?: number;
  pointsCount?: number;
  meta: { provider: string; model: string; dim: number; createdAt: string } | null;
}

/** Одна папка кэша OpenCodeRAG (ответ GET /api/opencode-cleanup). */
export interface CleanupTarget {
  path: string;
  exists: boolean;
  files: number;
  bytes: number;
  error?: string;
}

/** Ответ GET /api/opencode-cleanup. */
export interface CleanupResponse {
  enabled: boolean;
  targets: CleanupTarget[];
}
