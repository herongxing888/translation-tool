import { describe, expect, it, beforeEach, afterAll } from 'vitest';
import { vi } from 'vitest';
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

function pointerEvent(type: string, x: number, y: number) {
  // Fallback when PointerEvent isn't constructible: dispatch a MouseEvent
  // that carries the same fields used by the implementation.
  try {
    return new PointerEvent(type, {
      pointerId: 1,
      clientX: x,
      clientY: y,
      bubbles: true,
      cancelable: true,
      composed: true,
    });
  } catch {
    return new MouseEvent(type, { clientX: x, clientY: y, bubbles: true, cancelable: true, composed: true });
  }
}

function getFab(): HTMLElement {
  // The FAB sits inside a closed shadow root which we can't query from outside.
  // The implementation also stores the FAB reference on the host for test access.
  const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
    __ttFab?: HTMLElement;
  };
  return host.__ttFab!;
}

describe('FAB pointer behavior', () => {
  it('treats pointerdown→up with <3px movement as a click (opens panel via onToggle? NO — opens panel)', () => {
    const onToggle = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onToggle });
    const fab = getFab();

    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));

    // Click opens panel (not toggle translate directly)
    // Panel toggle is observed indirectly: a subsequent click closes it.
    // Here we only assert that onToggle is NOT called (panel != translate).
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('treats pointerdown→move>3px→up as a drag (no click, position written)', () => {
    const onPositionChange = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onPositionChange });
    const fab = getFab();

    fab.dispatchEvent(pointerEvent('pointerdown', 1000, 700));
    document.dispatchEvent(pointerEvent('pointermove', 500, 400));
    document.dispatchEvent(pointerEvent('pointerup', 500, 400));

    expect(onPositionChange).toHaveBeenCalledTimes(1);
    const pos = onPositionChange.mock.calls[0][0];
    expect(pos).toHaveProperty('rightOffset');
    expect(pos).toHaveProperty('bottomOffset');
    expect(pos.rightOffset).toBeGreaterThanOrEqual(0);
    expect(pos.bottomOffset).toBeGreaterThanOrEqual(0);
  });

  it('pointercancel during drag does not write position', () => {
    const onPositionChange = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onPositionChange });
    const fab = getFab();

    fab.dispatchEvent(pointerEvent('pointerdown', 1000, 700));
    document.dispatchEvent(pointerEvent('pointermove', 500, 400));
    document.dispatchEvent(pointerEvent('pointercancel', 500, 400));

    expect(onPositionChange).not.toHaveBeenCalled();
  });
});

function getPanel(): HTMLElement {
  const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
    __ttPanel?: HTMLElement;
  };
  return host.__ttPanel!;
}

function getConfirmButton(): HTMLButtonElement {
  const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
    __ttConfirm?: HTMLButtonElement;
  };
  return host.__ttConfirm!;
}

function getStatusEl(): HTMLElement {
  const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
    __ttStatus?: HTMLElement;
  };
  return host.__ttStatus!;
}

describe('panel state display', () => {
  it('panel is hidden initially', () => {
    mountFloatingButton(defaultOpts());
    const panel = getPanel();
    expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('clicking FAB toggles panel visibility', () => {
    mountFloatingButton(defaultOpts());
    const fab = getFab();
    const panel = getPanel();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(panel.hasAttribute('hidden')).toBe(false);
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('shows idle copy when state is idle', () => {
    mountFloatingButton({ ...defaultOpts(), initialState: 'idle' });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getStatusEl().textContent).toBe('准备翻译当前页面');
    expect(getConfirmButton().textContent).toBe('翻译当前页面');
  });

  it('shows observing copy when state is observing', () => {
    mountFloatingButton({ ...defaultOpts(), initialState: 'observing' });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getStatusEl().textContent).toBe('已翻译，点击还原原文');
    expect(getConfirmButton().textContent).toBe('还原原文');
  });

  it('confirm button calls onToggle and closes panel', () => {
    const onToggle = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onToggle });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    const panel = getPanel();
    const confirm = getConfirmButton();
    confirm.click();
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(panel.hasAttribute('hidden')).toBe(true);
  });

  it('notifyStateChanged updates panel copy on next open', () => {
    const api = mountFloatingButton({ ...defaultOpts(), initialState: 'idle' });
    const fab = getFab();
    api.notifyStateChanged('observing');
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getStatusEl().textContent).toBe('已翻译，点击还原原文');
  });

  it('Escape key closes panel', () => {
    mountFloatingButton(defaultOpts());
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getPanel().hasAttribute('hidden')).toBe(false);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(getPanel().hasAttribute('hidden')).toBe(true);
  });

  it('settings link calls onOpenSettings and closes panel', () => {
    const onOpenSettings = vi.fn();
    mountFloatingButton({ ...defaultOpts(), onOpenSettings });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    const host = document.getElementById('__tt-floating-host')! as HTMLElement & {
      __ttSettingsLink?: HTMLAnchorElement;
    };
    host.__ttSettingsLink!.click();
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    expect(getPanel().hasAttribute('hidden')).toBe(true);
  });

  it('clicking outside host closes panel', () => {
    mountFloatingButton(defaultOpts());
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getPanel().hasAttribute('hidden')).toBe(false);
    document.dispatchEvent(pointerEvent('pointerdown', 500, 500));
    expect(getPanel().hasAttribute('hidden')).toBe(true);
  });

  it('notifyStateChanged while panel open updates copy immediately', () => {
    const api = mountFloatingButton({ ...defaultOpts(), initialState: 'idle' });
    const fab = getFab();
    fab.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    fab.dispatchEvent(pointerEvent('pointerup', 101, 100));
    expect(getStatusEl().textContent).toBe('准备翻译当前页面');
    api.notifyStateChanged('observing');
    expect(getStatusEl().textContent).toBe('已翻译，点击还原原文');
    expect(getConfirmButton().textContent).toBe('还原原文');
  });
});
