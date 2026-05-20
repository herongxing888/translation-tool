import type { MessageBus } from '../message-bus';

export function registerImageFetchHandler(bus: MessageBus): void {
  bus.register('fetch-image-bytes', async (msg: { srcUrl: string }) => {
    try {
      const res = await fetch(msg.srcUrl);
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const blob = await res.blob();
      const dataUrl: string = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as string);
        r.onerror = () => reject(r.error);
        r.readAsDataURL(blob);
      });
      return { ok: true, dataUrl };
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  });
}
