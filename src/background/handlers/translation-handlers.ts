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

// DEBUG: trace EVERY abort call to find phantom cancels
function wrapController(ctrl: AbortController, requestId: string): AbortController {
  const origAbort = ctrl.abort.bind(ctrl);
  ctrl.abort = (reason?: any) => {
    // eslint-disable-next-line no-console
    console.warn(`[TT:abort-trace] requestId=${requestId} ABORT called`, {
      reason,
      stack: new Error('abort stack').stack,
    });
    return origAbort(reason);
  };
  // Also log when the signal flips to aborted (catches abort called via any path)
  ctrl.signal.addEventListener('abort', () => {
    // eslint-disable-next-line no-console
    console.warn(`[TT:abort-trace] requestId=${requestId} signal aborted`, {
      reason: ctrl.signal.reason,
    });
  });
  return ctrl;
}

export function registerTranslationHandlers(bus: MessageBus, router: TranslationRouter): void {
  bus.register('translate-text-batch', async (msg: Extract<TranslateRequest, { kind: 'translate-text-batch' }>) => {
    const ctrl = wrapController(new AbortController(), msg.requestId);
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
    if (ctrl) {
      // DEBUG: log who triggers abort so we can find phantom cancels
      // eslint-disable-next-line no-console
      console.warn('[TT:cancel] aborting requestId=' + msg.requestId, new Error('cancel stack').stack);
    }
    ctrl?.abort();
    inflight.delete(msg.requestId);
    return { ok: true, kind: 'cancel-ack' };
  });

  // Lightweight keep-alive ping (see keep-alive.ts).
  bus.register('sw-ping', async () => ({ ok: true, kind: 'sw-pong' }));
}
