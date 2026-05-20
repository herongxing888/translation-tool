import { OpenAICompatibleVLM } from './openai-compatible-vlm';

export class KimiVisionProvider extends OpenAICompatibleVLM {
  constructor(apiKey: string) {
    super({
      id: 'kimi-vision',
      baseUrl: 'https://api.moonshot.cn/v1',
      // VERIFY MODEL NAME via curl /v1/models before shipping; Moonshot has
      // renamed/replaced their vision model several times.
      model: 'moonshot-v1-8k-vision-preview', // VERIFY MODEL NAME
      apiKey,
    });
  }
}
