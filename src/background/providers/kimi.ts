import { OpenAICompatibleLLM } from './openai-compatible-llm';

export class KimiProvider extends OpenAICompatibleLLM {
  constructor(apiKey: string) {
    super({
      id: 'kimi',
      baseUrl: 'https://api.moonshot.cn/v1',
      model: 'moonshot-v1-8k',
      apiKey,
    });
  }
}
