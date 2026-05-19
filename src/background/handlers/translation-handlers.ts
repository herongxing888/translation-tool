import type { MessageBus } from '../message-bus';
import type { TranslationRouter } from '../translation-router';
import type {
  TranslateRequest,
  TranslateTextResponse,
  TranslateImageResponse,
  TranslateErrorResponse,
} from '../../shared/messages';
import { logger } from '../../shared/logger';
import { withKeepAlive } from '../keep-alive';

const inflight = new Map<string, AbortController>();

export function registerTranslationHandlers(bus: MessageBus, router: TranslationRouter): void {
  bus.register('translate-text-batch', async (msg: Extract<TranslateRequest, { kind: 'translate-text-batch' }>) => {
    const ctrl = new AbortController();
    inflight.set(msg.requestId, ctrl);
    try {
      const { results } = await withKeepAlive(() => router.translateTextBatch({
        contentType: msg.contentType,
        items: msg.items,
        videoId: msg.videoId,
        signal: ctrl.signal,
      }));
      return { ok: true, kind: 'translate-text-batch-result', requestId: msg.requestId, results } as TranslateTextResponse;
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      logger.warn('handler', 'text batch failed', { requestId: msg.requestId, error });
      return { ok: false, requestId: msg.requestId, error } as TranslateErrorResponse;
    } finally {
      inflight.delete(msg.requestId);
    }
  });

  bus.register('translate-image', async (msg: Extract<TranslateRequest, { kind: 'translate-image' }>) => {
    const ctrl = new AbortController();
    inflight.set(msg.requestId, ctrl);
    try {
      const { translation } = await withKeepAlive(() => router.translateImage({
        dataUrl: msg.dataUrl,
        imageBytesHashHint: msg.imageBytesHashHint,
        signal: ctrl.signal,
      }));
      return { ok: true, kind: 'translate-image-result', requestId: msg.requestId, translation } as TranslateImageResponse;
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      logger.warn('handler', 'image translate failed', { requestId: msg.requestId, error });
      return { ok: false, requestId: msg.requestId, error } as TranslateErrorResponse;
    } finally {
      inflight.delete(msg.requestId);
    }
  });

  bus.register('cancel', async (msg: { requestId: string }) => {
    const ctrl = inflight.get(msg.requestId);
    ctrl?.abort();
    inflight.delete(msg.requestId);
    return { ok: true, kind: 'cancel-ack' };
  });

  // Lightweight keep-alive ping (see keep-alive.ts).
  bus.register('sw-ping', async () => ({ ok: true, kind: 'sw-pong' }));
}
