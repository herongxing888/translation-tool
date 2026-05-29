import { describe, expect, it, beforeEach, afterAll } from 'vitest';
import { mountFloatingButton } from '../../src/content/floating-button';
import { shouldMount } from '../../src/content/floating-button';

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

describe('shouldMount', () => {
  const origLocation = window.location;
  const origTop = window.top;

  function setLocation(href: string, contentType = 'text/html') {
    let url: { protocol: string; hostname: string; pathname: string; href: string };
    if (href === 'about:blank') {
      url = { href: 'about:blank', protocol: 'about:', hostname: '', pathname: 'blank' };
    } else {
      const parsed = new URL(href);
      url = {
        href: parsed.href,
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        pathname: parsed.pathname,
      };
    }
    Object.defineProperty(window, 'location', {
      value: url,
      configurable: true,
    });
    Object.defineProperty(document, 'contentType', {
      value: contentType,
      configurable: true,
    });
  }

  function setTopFrame(isTop: boolean) {
    Object.defineProperty(window, 'top', {
      value: isTop ? window : { fake: 'parent' },
      configurable: true,
    });
  }

  beforeEach(() => {
    setTopFrame(true);
    setLocation('https://example.com/');
  });

  afterAll(() => {
    Object.defineProperty(window, 'location', { value: origLocation, configurable: true });
    Object.defineProperty(window, 'top', { value: origTop, configurable: true });
  });

  it('returns true on normal http(s) top frame', () => {
    expect(shouldMount()).toBe(true);
  });

  it('returns false inside an iframe', () => {
    setTopFrame(false);
    expect(shouldMount()).toBe(false);
  });

  it('returns false on chrome://', () => {
    setLocation('chrome://extensions/');
    expect(shouldMount()).toBe(false);
  });

  it('returns false on about:blank', () => {
    setLocation('about:blank');
    expect(shouldMount()).toBe(false);
  });

  it('returns false on non-html content type', () => {
    setLocation('https://example.com/file.pdf', 'application/pdf');
    expect(shouldMount()).toBe(false);
  });

  it('returns false on youtube.com/watch', () => {
    setLocation('https://www.youtube.com/watch?v=abc123');
    expect(shouldMount()).toBe(false);
  });

  it('returns true on non-watch youtube pages (e.g. homepage)', () => {
    setLocation('https://www.youtube.com/');
    expect(shouldMount()).toBe(true);
  });
});
