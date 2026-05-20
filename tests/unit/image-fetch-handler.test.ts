import { describe, expect, it, vi, beforeEach } from 'vitest';
import { registerImageFetchHandler } from '../../src/background/handlers/image-fetch-handler';
import { MessageBus } from '../../src/background/message-bus';

beforeEach(() => { vi.restoreAllMocks(); });

describe('registerImageFetchHandler', () => {
  it('fetches image bytes and returns data URL', async () => {
    const blob = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' });
    (globalThis as any).fetch = vi.fn(async () => new Response(blob, { status: 200 }));
    const bus = new MessageBus();
    registerImageFetchHandler(bus);
    const resp = await bus.dispatch({ kind: 'fetch-image-bytes', srcUrl: 'https://x.test/a.png' });
    expect((resp as any).ok).toBe(true);
    expect((resp as any).dataUrl).toMatch(/^data:image\/png;base64,/);
  });

  it('returns error response on HTTP failure', async () => {
    (globalThis as any).fetch = vi.fn(async () => new Response('', { status: 403 }));
    const bus = new MessageBus();
    registerImageFetchHandler(bus);
    const resp = await bus.dispatch({ kind: 'fetch-image-bytes', srcUrl: 'https://x.test/a.png' });
    expect((resp as any).ok).toBe(false);
    expect((resp as any).error).toMatch(/403/);
  });
});
