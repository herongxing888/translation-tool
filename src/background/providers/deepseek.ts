import { OpenAICompatibleLLM } from './openai-compatible-llm';

export class DeepSeekProvider extends OpenAICompatibleLLM {
  constructor(apiKey: string) {
    super({
      id: 'deepseek',
      baseUrl: 'https://api.deepseek.com',
      model: 'deepseek-chat',
      apiKey,
    });
  }
}
