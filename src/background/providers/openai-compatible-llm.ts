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

    // response_format: json_object guarantees an OBJECT (not array) at the top level.
    // Our prompt asks for an array but the provider wraps it. Strip any wrapping object
    // and try both shapes.
    const tryShapes = [content, extractInnerArray(content)];
    for (const candidate of tryShapes) {
      if (!candidate) continue;
      try {
        return parseBatchResponse(candidate, batch.length);
      } catch { /* try next */ }
    }
    throw new Error(`${this.cfg.id}: response not parseable as batch`);
  }
}

function extractInnerArray(s: string): string | null {
  // Look for `"results": [ ... ]` or `"items": [ ... ]` patterns.
  const m = s.match(/"(?:results|items|data|translations)"\s*:\s*(\[[\s\S]*?\])/);
  return m ? m[1] : null;
}
