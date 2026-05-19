import { logger } from '../shared/logger';

type Handler = (msg: any) => Promise<unknown> | unknown;

export class MessageBus {
  private handlers = new Map<string, Handler>();

  register(kind: string, handler: Handler): void {
    if (this.handlers.has(kind)) {
      throw new Error(`MessageBus: kind "${kind}" already registered`);
    }
    this.handlers.set(kind, handler);
  }

  /** Returns the handler's response, or undefined if no handler is registered. */
  async dispatch(msg: { kind?: string; [key: string]: unknown }): Promise<unknown> {
    if (!msg?.kind) return undefined;
    const handler = this.handlers.get(msg.kind);
    if (!handler) return undefined;
    try {
      return await handler(msg);
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      logger.warn('bus', `handler "${msg.kind}" threw`, error);
      return { ok: false, kind: 'error', requestId: (msg as any).requestId, error };
    }
  }

  /** Bind onto chrome.runtime.onMessage. Call once at SW boot. */
  listen(): void {
    chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      this.dispatch(msg).then((resp) => sendResponse(resp));
      return true; // keep channel open for async sendResponse
    });
  }
}
