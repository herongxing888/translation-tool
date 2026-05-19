export type TargetLang = 'zh-CN';

export interface TranslationProvider {
  id: string;
  supports: ('text' | 'image')[];
  /** Translate a batch of texts. Order of output corresponds to order of input. */
  translateText(batch: string[], targetLang: TargetLang, signal?: AbortSignal): Promise<string[]>;
  translateImage?(dataUrl: string, targetLang: TargetLang, signal?: AbortSignal): Promise<string>;
}

export interface ProviderConstructor {
  new (config: ProviderConfig): TranslationProvider;
}

export interface ProviderConfig {
  apiKey?: string;
}
