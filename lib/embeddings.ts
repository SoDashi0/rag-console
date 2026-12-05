// =============================================================================
// lib/embeddings.ts — провайдеры эмбеддингов.
//
// Смысл слоя: индексатору всё равно, КТО считает векторы. Он общается
// с интерфейсом Embedder { dim, embed(texts) }. Сегодня это Ollama / OpenAI API /
// mock, завтра ты можешь довайбкодить любой другой — добавляется один кейс ниже.
//
// Три провайдера:
//   ollama — локально, POST {base}/api/embed {model, input:[...]} -> {embeddings:[[..]]}
//   openai — OpenAI-совместимый POST {base}/embeddings {model, input} -> {data:[{embedding}]}
//            (OpenAI, Voyage, Jina, Gemini compat, LM Studio, vLLM, llama-swap...)
//   mock   — детерминированный вектор из sha256(текста), без сети.
//            Нужен, чтобы проверить ВЕСЬ пайплайн (чанкование, Qdrant, поиск),
//            не тратя ключей и не требуя Ollama. Смысла в векторах нет.
// =============================================================================

import crypto from "crypto";
import { AppConfig } from "./types";

/** Единый интерфейс эмбеддера для индексатора и поиска. */
export interface Embedder {
  /** Идентификатор провайдера (пишем в мета коллекции). */
  readonly providerId: string;
  /** Название модели (пишем в мета коллекции — это и есть «отпечаток»). */
  readonly model: string;
  /** Размерность векторов. Определяется заранее, чтобы создать коллекцию нужного размера. */
  readonly dim: number;
  /** Посчитать векторы для пачки текстов. Порядок ответа = порядку входа. */
  embed(texts: string[]): Promise<number[][]>;
}

/** Общий helper: POST с таймаутом и понятной ошибкой. */
async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} от ${url}: ${text.slice(0, 300)}`);
    }
    return JSON.parse(text);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Таймаут запроса к ${url}`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

/** L2-нормализация вектора — одинаковая предобработка для всех провайдеров. */
function normalize(vec: number[]): number[] {
  let sum = 0;
  for (const v of vec) sum += v * v;
  const norm = Math.sqrt(sum) || 1;
  return vec.map((v) => v / norm);
}

/** Провайдер Ollama. */
class OllamaEmbedder implements Embedder {
  readonly providerId = "ollama";
  constructor(private config: AppConfig) {}
  get model() {
    return this.config.embedding.ollama.model;
  }
  get dim() {
    // Размерность Ollama узнаём только фактически: после первого запроса.
    // Поэтому dim объявлен здесь как «заполняется при первом embed» через кеш.
    if (this._dim) return this._dim;
    throw new Error("Размерность Ollama ещё неизвестна — сначала вызовите probeDim()");
  }
  private _dim?: number;
  async embed(texts: string[]): Promise<number[][]> {
    const { baseUrl, model } = this.config.embedding.ollama;
    const data = await postJson(`${baseUrl.replace(/\/+$/, "")}/api/embed`, {
      model,
      input: texts,
    });
    const vectors = data?.embeddings;
    if (!Array.isArray(vectors) || vectors.length !== texts.length) {
      throw new Error(`Ollama вернула неожиданный формат ответа: ${JSON.stringify(data).slice(0, 200)}`);
    }
    if (!this._dim) this._dim = vectors[0].length;
    return vectors.map(normalize);
  }
  async probeDim(): Promise<number> {
    await this.embed(["probe"]);
    return this._dim!;
  }
}

/** Провайдер OpenAI-совместимого API. */
class OpenAIEmbedder implements Embedder {
  readonly providerId = "openai";
  constructor(private config: AppConfig) {}
  get model() {
    return this.config.embedding.openai.model;
  }
  get dim() {
    if (this._dim) return this._dim;
    throw new Error("Размерность API ещё неизвестна — сначала вызовите probeDim()");
  }
  private _dim?: number;
  async embed(texts: string[]): Promise<number[][]> {
    const { baseUrl, apiKey, model } = this.config.embedding.openai;
    if (!apiKey) throw new Error("Не задан API-ключ (вкладка «Эмбеддер»)");
    const data = await postJson(
      `${baseUrl.replace(/\/+$/, "")}/embeddings`,
      { model, input: texts },
      { Authorization: `Bearer ${apiKey}` },
    );
    const items = data?.data;
    if (!Array.isArray(items) || items.length !== texts.length) {
      throw new Error(`API вернул неожиданный формат: ${JSON.stringify(data).slice(0, 200)}`);
    }
    // Некоторые API возвращают куски не по порядку — сортируем по index.
    items.sort((a: any, b: any) => (a.index ?? 0) - (b.index ?? 0));
    const vectors = items.map((it: any) => it.embedding as number[]);
    if (!this._dim) this._dim = vectors[0].length;
    return vectors.map(normalize);
  }
  async probeDim(): Promise<number> {
    await this.embed(["probe"]);
    return this._dim!;
  }
}

/** Тестовый провайдер: sha256(текст) -> псевдослучайный нормированный вектор. */
class MockEmbedder implements Embedder {
  readonly providerId = "mock";
  readonly model = "mock-hash";
  constructor(private config: AppConfig) {}
  get dim() {
    return this.config.embedding.mock.dim;
  }
  async embed(texts: string[]): Promise<number[][]> {
    const dim = this.config.embedding.mock.dim;
    return texts.map((text) => {
      // Детерминизм важен: один и тот же текст -> один и тот же вектор,
      // иначе инкрементальная индексация (и стабильные id) потеряют смысл.
      let seed = crypto.createHash("sha256").update(text, "utf-8").digest();
      const vec: number[] = [];
      while (vec.length < dim) {
        for (let i = 0; i < seed.length && vec.length < dim; i++) {
          vec.push((seed[i] / 255) * 2 - 1);
        }
        seed = crypto.createHash("sha256").update(seed).digest();
      }
      return normalize(vec);
    });
  }
  async probeDim(): Promise<number> {
    return this.dim;
  }
}

/** Фабрика: конфиг -> готовый эмбеддер. */
export function getEmbedder(config: AppConfig): Embedder {
  switch (config.embedding.provider) {
    case "ollama":
      return new OllamaEmbedder(config);
    case "openai":
      return new OpenAIEmbedder(config);
    case "mock":
      return new MockEmbedder(config);
    default:
      throw new Error(`Неизвестный провайдер: ${config.embedding.provider}`);
  }
}

/**
 * Размерность выбранного провайдера.
 * Для ollama/openai делаем реальный пробный запрос на 1 короткий текст —
 * это дешёвый способ узнать dim и заодно проверить, что сервис вообще жив.
 */
export async function resolveDim(embedder: Embedder): Promise<number> {
  if (embedder.providerId === "mock") return embedder.dim;
  return (embedder as OllamaEmbedder | OpenAIEmbedder).probeDim();
}

/** Нарезка текстов на батчи с прогрессом — чтобы UI видел движение. */
export async function embedInBatches(
  embedder: Embedder,
  texts: string[],
  batchSize: number,
  onProgress?: (done: number, total: number) => void,
): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += batchSize) {
    const batch = texts.slice(i, i + batchSize);
    const vectors = await embedder.embed(batch);
    out.push(...vectors);
    onProgress?.(Math.min(i + batchSize, texts.length), texts.length);
  }
  return out;
}
