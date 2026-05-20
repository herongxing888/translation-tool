import { OpenAICompatibleVLM } from './openai-compatible-vlm';

export class DeepSeekVLProvider extends OpenAICompatibleVLM {
  constructor(apiKey: string) {
    super({
      id: 'deepseek-vl',
      baseUrl: 'https://api.deepseek.com',
      // VERIFY MODEL NAME via curl /v1/models before shipping; deepseek-vl was
      // the original name but newer revisions exist (e.g. deepseek-vl2).
      model: 'deepseek-vl', // VERIFY MODEL NAME
      apiKey,
    });
  }
}
