import type { TranslationProvider, TargetLang } from './types';
import { buildBatchPrompt, parseBatchResponse } from './llm-batch-prompt';
import { logger } from '../../shared/logger';

export interface OpenAICompatibleConfig {
  id: string;
  baseUrl: string;     // e.g. "https://api.deepseek.com"
  model: string;       // e.g. "deepseek-chat"
  apiKey: string;
  /** Cap items per batch request so single HTTP call stays <20s (SW keep-alive
   *  is belt-and-suspenders; small batches are the real guarantee). Default 8. */
  maxItemsPerBatch?: number;
}

interface ChatCompletionsResponse {
  choices: Array<{ message: { content: string } }>;
}

export class OpenAICompatibleLLM implements TranslationProvider {
  id: string;
  supports: ('text' | 'image')[] = ['text'];

  constructor(private cfg: OpenAICompatibleConfig) {
    this.id = cfg.id;
  }

  async translateText(batch: string[], _targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    if (!this.cfg.apiKey) throw new Error(`${this.cfg.id}: API key not configured`);
    if (batch.length === 0) return [];

    const chunkSize = this.cfg.maxItemsPerBatch ?? 8;
    const out: string[] = [];

    for (let i = 0; i < batch.length; i += chunkSize) {
      const chunk = batch.slice(i, i + chunkSize);
      try {
        // 1. Try batched chunk.
        const result = await this.callBatch(chunk, signal);
        out.push(...result);
      } catch (e) {
        logger.warn(this.cfg.id, 'chunk batch failed, falling back to per-item', (e as Error).message);
        // 2. Fallback: one request per item in this chunk only.
        for (const t of chunk) {
          out.push((await this.callBatch([t], signal))[0]);
        }
      }
    }
    return out;
  }

  private async callBatch(batch: string[], signal?: AbortSignal): Promise<string[]> {
    const prompt = buildBatchPrompt(batch);
    const url = `${this.cfg.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const res = await fetch(url, {
      method: 'POST',
      signal,
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: this.cfg.model,
        messages: [{ role: 'user', content: prompt }],
        temperature: 0,
        response_format: { type: 'json_object' },
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`${this.cfg.id} HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = await res.json() as ChatCompletionsResponse;
    const content = data?.choices?.[0]?.message?.content ?? '';

    // parseBatchResponse normalizes every shape providers emit (bare array,
    // object-wrapped array under any key, index-keyed map, single object) —
    // needed because response_format: json_object forces a top-level object.
    return parseBatchResponse(content, batch.length);
  }
}
