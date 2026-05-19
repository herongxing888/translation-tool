import type { TranslationProvider } from './types';

export class ProviderRegistry {
  private map = new Map<string, TranslationProvider>();

  register(p: TranslationProvider): void {
    this.map.set(p.id, p);
  }

  get(id: string): TranslationProvider {
    const p = this.map.get(id);
    if (!p) throw new Error(`Provider "${id}" not registered`);
    return p;
  }

  has(id: string): boolean {
    return this.map.has(id);
  }

  ids(): string[] {
    return [...this.map.keys()];
  }
}
