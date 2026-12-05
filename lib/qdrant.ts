// =============================================================================
// lib/qdrant.ts — тонкий клиент Qdrant поверх REST API.
//
// Почему свой клиент, а не официальный npm-пакет:
//   1. Ноль лишних зависимостей — меньше мест, где вайбкодинг что-то сломает.
//   2. Мы используем всего 6 операций, и они тут видны целиком — понятно, что происходит.
//   3. REST API Qdrant стабилен годами (v1), так что риск минимален.
//
// Почему id точки — UUID из sha256-ключа чанка:
//   Qdrant принимает в качестве id либо беззнаковое целое, либо UUID.
//   Наша «стабильная» строка-ключ ("путь|индекс|превью") — не UUID,
//   поэтому мы детерминированно превращаем её хеш в UUID-вид 8-4-4-4-12.
//   Детерминизм даёт ровно то, ради чего всё затевалось: неизменённый файл
//   даёт те же id, и повторная индексация просто перезаписывает те же точки.
// =============================================================================

import crypto from "crypto";

/** Ответ GET /collections/{name} — нам нужны только два поля. */
export interface QdrantCollectionInfo {
  exists: boolean;
  /** Размерность вектора коллекции (0/undefined, если коллекции нет). */
  dim?: number;
  pointsCount?: number;
}

/** Точка для upsert. */
export interface QdrantPoint {
  id: string;
  vector: number[];
  payload: Record<string, unknown>;
}

/** Результат поиска. */
export interface QdrantSearchResult {
  id: string;
  score: number;
  payload: Record<string, unknown>;
}

/** Превращаем стабильный ключ чанка в валидный UUID. */
export function uuidFromKey(key: string): string {
  const hex = crypto.createHash("sha256").update(key, "utf-8").digest("hex").slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

export class QdrantClient {
  constructor(
    private baseUrl: string,
    private apiKey: string,
  ) {}

  /** Общий обёрточный fetch: таймаут, авторизация, понятные ошибки. */
  private async request<T>(
    method: "GET" | "PUT" | "POST" | "DELETE",
    path: string,
    body?: unknown,
  ): Promise<T> {
    const url = this.baseUrl.replace(/\/+$/, "") + path;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60_000);
    try {
      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
          // Если ключ задан — Qdrant ждёт заголовок "api-key".
          ...(this.apiKey ? { "api-key": this.apiKey } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await res.text();
      if (!res.ok) {
        // Важно: показываем тело ответа — Qdrant оттуда пишет внятные причины.
        throw new Error(`Qdrant ${method} ${path} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
      }
      return (text ? JSON.parse(text) : {}) as T;
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Qdrant не ответил за 60с (${url}). Проверь, что контейнер запущен: docker start qdrant`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Жив ли Qdrant. Заодно возвращает версию — она видна в UI. */
  async ping(): Promise<{ version: string } | null> {
    try {
      const data = await this.request<{ version?: string }>("GET", "/");
      return { version: data.version ?? "?" };
    } catch {
      return null;
    }
  }

  /** Информация о коллекции: есть ли, размерность, число точек. */
  async collectionInfo(name: string): Promise<QdrantCollectionInfo> {
    try {
      const data = await this.request<any>("GET", `/collections/${encodeURIComponent(name)}`);
      const params = data?.result?.config?.params;
      // Векторы могут лежать в двух форматах: простом {size,distance} и named.
      const vectors = params?.vectors;
      const dim =
        typeof vectors === "object" && vectors !== null && "size" in vectors
          ? Number(vectors.size)
          : undefined;
      return {
        exists: true,
        dim,
        pointsCount: Number(data?.result?.points_count ?? 0),
      };
    } catch (err) {
      // 404 = коллекции просто нет, это нормальный сценарий первого запуска.
      if (err instanceof Error && err.message.includes("404")) {
        return { exists: false };
      }
      throw err;
    }
  }

  /** Создание коллекции под конкретную размерность векторов. */
  async createCollection(name: string, dim: number): Promise<void> {
    await this.request("PUT", `/collections/${encodeURIComponent(name)}`, {
      vectors: { size: dim, distance: "Cosine" },
    });
  }

  /** Удаление коллекции целиком (используется только кнопкой «Пересоздать»). */
  async deleteCollection(name: string): Promise<void> {
    await this.request("DELETE", `/collections/${encodeURIComponent(name)}`);
  }

  /** Загрузка точек. wait=true — чтобы после запроса данные уже лежали в коллекции. */
  async upsertPoints(name: string, points: QdrantPoint[]): Promise<void> {
    if (!points.length) return;
    // Батчим по 128 точек: разумен и для Ollama, и для облачных API.
    const BATCH = 128;
    for (let i = 0; i < points.length; i += BATCH) {
      await this.request("PUT", `/collections/${encodeURIComponent(name)}/points?wait=true`, {
        points: points.slice(i, i + BATCH),
      });
    }
  }

  /**
   * Поиск ближайших векторов.
   * filter позволяет искать только внутри одного источника (кнопка-фильтр в UI / MCP-инструмент).
   */
  async searchPoints(
    name: string,
    vector: number[],
    limit: number,
    sourcePath?: string,
  ): Promise<QdrantSearchResult[]> {
    const body: Record<string, unknown> = {
      vector,
      limit,
      with_payload: true,
    };
    if (sourcePath) {
      body.filter = {
        must: [{ key: "source", match: { value: sourcePath } }],
      };
    }
    const data = await this.request<any>(
      "POST",
      `/collections/${encodeURIComponent(name)}/points/search`,
      body,
    );
    return (data?.result ?? []).map((r: any) => ({
      id: String(r.id),
      score: Number(r.score),
      payload: r.payload ?? {},
    }));
  }

  /** Удаление точек по списку id — так вычищаются куски изменённых/удалённых файлов. */
  async deletePointsByIds(name: string, ids: string[]): Promise<void> {
    if (!ids.length) return;
    await this.request("POST", `/collections/${encodeURIComponent(name)}/points/delete`, {
      points: ids,
    });
  }

  /** Удаление ВСЕХ точек коллекции. Пустой фильтр в Qdrant = «совпадает всё». */
  async deleteAllPoints(name: string): Promise<void> {
    await this.request("POST", `/collections/${encodeURIComponent(name)}/points/delete`, {
      filter: {},
    });
  }

  /** Точное число точек. */
  async countPoints(name: string): Promise<number | null> {
    try {
      const data = await this.request<any>(
        "POST",
        `/collections/${encodeURIComponent(name)}/points/count`,
        { exact: true },
      );
      return Number(data?.result?.count ?? 0);
    } catch {
      return null;
    }
  }
}
