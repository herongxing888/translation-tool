import { describe, expect, it, vi } from 'vitest';
import { MessageBus } from '../../src/background/message-bus';

describe('MessageBus', () => {
  it('routes a message by kind to the registered handler', async () => {
    const bus = new MessageBus();
    const handler = vi.fn(async () => ({ ok: true, value: 42 }));
    bus.register('foo', handler as any);
    const resp = await bus.dispatch({ kind: 'foo', x: 1 } as any);
    expect(handler).toHaveBeenCalled();
    expect(resp).toEqual({ ok: true, value: 42 });
  });

  it('returns undefined for unknown kind (lets other listeners handle it)', async () => {
    const bus = new MessageBus();
    const resp = await bus.dispatch({ kind: 'nonexistent' } as any);
    expect(resp).toBeUndefined();
  });

  it('rejects re-registering the same kind (prevents accidental collisions)', () => {
    const bus = new MessageBus();
    bus.register('foo', (async () => undefined) as any);
    expect(() => bus.register('foo', (async () => undefined) as any)).toThrow(/already/i);
  });

  it('catches handler errors and returns standardised error response', async () => {
    const bus = new MessageBus();
    bus.register('boom', (async () => { throw new Error('kaboom'); }) as any);
    const resp = await bus.dispatch({ kind: 'boom' } as any);
    expect(resp).toMatchObject({ ok: false });
    expect((resp as any).error).toContain('kaboom');
  });
});
