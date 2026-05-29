import { describe, expect, it, beforeEach } from 'vitest';
import { mountFloatingButton } from '../../src/content/floating-button';

function defaultOpts() {
  return {
    initialState: 'idle' as const,
    initialPosition: { rightOffset: 24, bottomOffset: 24 },
    iconUrl: 'icon://48.png',
    onToggle: () => {},
    onPositionChange: () => {},
    onOpenSettings: () => {},
  };
}

beforeEach(() => {
  document.body.innerHTML = '';
  const old = document.getElementById('__tt-floating-host');
  if (old) old.remove();
  // Reset window size to a known viewport
  Object.defineProperty(window, 'innerWidth', { value: 1024, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 768, configurable: true });
});

describe('mountFloatingButton', () => {
  it('creates host element with closed shadow root and FAB', () => {
    const api = mountFloatingButton(defaultOpts());
    const host = document.getElementById('__tt-floating-host');
    expect(host).not.toBeNull();
    // We cannot access closed shadow root from outside; verify via api
    expect(api).toBeDefined();
    expect(typeof api.unmount).toBe('function');
    expect(typeof api.notifyStateChanged).toBe('function');
  });

  it('unmount removes host element', () => {
    const api = mountFloatingButton(defaultOpts());
    expect(document.getElementById('__tt-floating-host')).not.toBeNull();
    api.unmount();
    expect(document.getElementById('__tt-floating-host')).toBeNull();
  });
});
