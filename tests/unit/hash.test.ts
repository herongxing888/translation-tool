import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../../src/shared/hash';

describe('sha256Hex', () => {
  it('produces a stable 64-char hex digest', async () => {
    const h = await sha256Hex('hello');
    expect(h).toHaveLength(64);
    expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it('returns identical output for identical input', async () => {
    const a = await sha256Hex('the quick brown fox');
    const b = await sha256Hex('the quick brown fox');
    expect(a).toBe(b);
  });

  it('returns different output for different input', async () => {
    const a = await sha256Hex('foo');
    const b = await sha256Hex('bar');
    expect(a).not.toBe(b);
  });
});
