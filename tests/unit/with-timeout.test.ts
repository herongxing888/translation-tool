import { describe, expect, it } from 'vitest';
import { withTimeout } from '../../src/background/with-timeout';

describe('withTimeout', () => {
  it('resolves with value when promise resolves before timeout', async () => {
    const result = await withTimeout(Promise.resolve(42), 500, 'fast op');
    expect(result).toBe(42);
  });

  it('rejects with timeout error after ms when promise has not settled', async () => {
    const neverResolves = new Promise<never>(() => {});
    await expect(withTimeout(neverResolves, 50, 'slow op')).rejects.toThrow(
      'slow op timed out after 50ms',
    );
  });

  it("rejects with promise's own error when promise rejects before timeout", async () => {
    const failing = Promise.reject(new Error('original error'));
    await expect(withTimeout(failing, 500, 'fail op')).rejects.toThrow('original error');
  });
});
