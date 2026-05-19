import type { TranslationProvider, TargetLang } from './types';

const ENDPOINT = 'https://translate.googleapis.com/translate_a/single';

export class GoogleFreeProvider implements TranslationProvider {
  id = 'google-free';
  supports: ('text' | 'image')[] = ['text'];

  async translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    const tl = targetLang === 'zh-CN' ? 'zh-CN' : targetLang;
    const out: string[] = [];
    for (const text of batch) {
      const url = `${ENDPOINT}?client=gtx&sl=en&tl=${tl}&dt=t&q=${encodeURIComponent(text)}`;
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error(`Google free translate HTTP ${res.status}`);
      const data = await res.json() as Array<Array<Array<unknown>>>;
      // data[0] is an array of segments [[translated, original, ...], ...]
      const joined = data[0].map((seg) => String(seg[0] ?? '')).join('');
      out.push(joined);
    }
    return out;
  }
}
