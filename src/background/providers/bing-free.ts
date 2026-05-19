import type { TranslationProvider, TargetLang } from './types';
import { logger } from '../../shared/logger';

interface BingAuth {
  ig: string;
  iid: string;
  key: number;
  token: string;
  fetchedAt: number;
}

const AUTH_TTL_MS = 30 * 60 * 1000; // 30 min
const TRANSLATE_URL = 'https://www.bing.com/ttranslatev3';
const PAGE_URL = 'https://www.bing.com/translator';

export class BingFreeProvider implements TranslationProvider {
  id = 'bing';
  supports: ('text' | 'image')[] = ['text'];
  private auth: BingAuth | null = null;

  async translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]> {
    // Bing's free endpoint translates one text per request; we serialize but
    // network is keep-alive so the cost is mostly RTT.
    const out: string[] = [];
    for (const text of batch) {
      out.push(await this.translateOne(text, targetLang, signal));
    }
    return out;
  }

  private async translateOne(text: string, targetLang: TargetLang, signal?: AbortSignal): Promise<string> {
    const bingTo = targetLang === 'zh-CN' ? 'zh-Hans' : targetLang;
    let attempt = 0;
    while (attempt < 2) {
      const auth = await this.getAuth(signal);
      const url = `${TRANSLATE_URL}?isVertical=1&IG=${auth.ig}&IID=${auth.iid}`;
      const body = new URLSearchParams({
        fromLang: 'en',
        text,
        to: bingTo,
        token: auth.token,
        key: String(auth.key),
      });
      const res = await fetch(url, { method: 'POST', body, signal, credentials: 'include' });
      if (res.status === 400 || res.status === 401) {
        logger.warn('bing', 'auth rejected, re-scraping', { status: res.status });
        this.auth = null;
        attempt++;
        continue;
      }
      if (!res.ok) throw new Error(`Bing translate HTTP ${res.status}`);
      const data = await res.json() as Array<{ translations: Array<{ text: string }> }>;
      const translation = data?.[0]?.translations?.[0]?.text;
      if (!translation) throw new Error(`Bing translate: unexpected response shape`);
      return translation;
    }
    throw new Error('Bing translate: auth re-scrape exhausted');
  }

  private async getAuth(signal?: AbortSignal): Promise<BingAuth> {
    if (this.auth && Date.now() - this.auth.fetchedAt < AUTH_TTL_MS) return this.auth;
    const res = await fetch(PAGE_URL, { credentials: 'include', signal });
    if (!res.ok) throw new Error(`Bing /translator HTTP ${res.status}`);
    const html = await res.text();
    const igMatch = html.match(/IG:"([^"]+)"/);
    const iidMatch = html.match(/data-iid="([^"]+)"/);
    const paramsMatch = html.match(/params_AbusePreventionHelper\s*=\s*\[([^\]]+)\]/);
    if (!igMatch || !iidMatch || !paramsMatch) {
      throw new Error('Bing auth scrape: page format changed');
    }
    const parts = paramsMatch[1].split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    const auth: BingAuth = {
      ig: igMatch[1],
      iid: iidMatch[1],
      key: Number(parts[0]),
      token: parts[1],
      fetchedAt: Date.now(),
    };
    this.auth = auth;
    return auth;
  }
}
