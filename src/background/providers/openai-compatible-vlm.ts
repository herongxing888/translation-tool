import type { TranslationProvider, TargetLang } from './types';

export interface OpenAICompatibleVLMConfig {
  id: string;
  baseUrl: string;
  model: string;
  apiKey: string;
}

const PROMPT = `请识别图片中的所有英文文字，并翻译成简体中文。
- 如果图片没有可识别的英文文字，回复："图片中未检测到英文文字"
- 否则按以下格式输出：

【原文】
<识别到的英文，保留换行和层次>

【译文】
<简体中文翻译，与原文对应>`;

export class OpenAICompatibleVLM implements TranslationProvider {
  id: string;
  supports: ('text' | 'image')[] = ['image'];

  constructor(private cfg: OpenAICompatibleVLMConfig) {
    this.id = cfg.id;
  }

  // Text translation is unsupported on VLM-only entries; router enforces.
  async translateText(): Promise<string[]> {
    throw new Error(`${this.cfg.id}: text translation not supported`);
  }

  async translateImage(dataUrl: string, _targetLang: TargetLang, signal?: AbortSignal): Promise<string> {
    if (!this.cfg.apiKey) throw new Error(`${this.cfg.id}: API key not configured`);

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
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: PROMPT },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ],
        temperature: 0,
        max_tokens: 1024,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`${this.cfg.id} HTTP ${res.status}: ${body.slice(0, 200)}`);
    }
    const data = await res.json() as { choices: Array<{ message: { content: string } }> };
    const content = data?.choices?.[0]?.message?.content?.trim() ?? '';
    if (!content) throw new Error(`${this.cfg.id}: empty response`);
    return content;
  }
}
