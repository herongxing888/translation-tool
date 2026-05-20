import { describe, expect, it } from 'vitest';
import { extractTranslationUnits, injectTranslations, removeAllTranslations } from '../../src/content/dom-scanner';

function setupDoc(html: string): HTMLElement {
  document.body.innerHTML = html;
  return document.body;
}

describe('extractTranslationUnits', () => {
  it('extracts text from simple paragraphs', () => {
    const root = setupDoc('<p>Hello world</p><p>Second paragraph</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text)).toEqual(['Hello world', 'Second paragraph']);
  });

  it('treats parent of mixed inline content as one unit', () => {
    const root = setupDoc('<p>Hello <strong>world</strong>, today</p>');
    const units = extractTranslationUnits(root);
    expect(units).toHaveLength(1);
    expect(units[0].text.replace(/\s+/g, ' ').trim()).toBe('Hello world, today');
  });

  it('skips script, style, code, pre, input, textarea, contenteditable', () => {
    const root = setupDoc(`
      <p>Translate me</p>
      <script>const x = "Do not translate";</script>
      <style>.x { color: red; }</style>
      <code>noTranslateInCode</code>
      <pre>line1\nline2</pre>
      <input value="Skip input">
      <textarea>Skip textarea</textarea>
      <div contenteditable="true">Skip editable</div>
    `);
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['Translate me']);
  });

  it('skips empty text and pure whitespace', () => {
    const root = setupDoc('<p></p><p>   </p><p>real text</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['real text']);
  });

  it('skips text that is purely numeric or punctuation', () => {
    const root = setupDoc('<p>123</p><p>!!!</p><p>$5.99</p><p>real text</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['real text']);
  });

  it('assigns unique ids to each unit', () => {
    const root = setupDoc('<p>a</p><p>b</p><p>c</p>');
    const units = extractTranslationUnits(root);
    const ids = units.map((u) => u.id);
    expect(new Set(ids).size).toBe(3);
  });

  it('recurses into shadow DOM', () => {
    const root = setupDoc('<div id="host"></div><p>outside</p>');
    const host = root.querySelector('#host')!;
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = '<p>inside shadow</p>';
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim()).sort()).toEqual(['inside shadow', 'outside']);
  });

  it('translates content inside <nav> (TOC/sidebar content is useful)', () => {
    const root = setupDoc('<nav><p>Navigation link</p></nav><p>Article content</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim()).sort()).toEqual(['Article content', 'Navigation link']);
  });

  it('translates element with role="navigation" (TOC items)', () => {
    const root = setupDoc('<div role="navigation"><p>Nav item</p></div><p>Page content</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim()).sort()).toEqual(['Nav item', 'Page content']);
  });

  it('skips content inside <footer>', () => {
    const root = setupDoc('<footer><p>Copyright 2026</p></footer><p>Article content</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['Article content']);
  });

  it('skips element with role="contentinfo"', () => {
    const root = setupDoc('<div role="contentinfo"><p>Footer info</p></div><p>Article content</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['Article content']);
  });

  it('skips element with aria-hidden="true"', () => {
    const root = setupDoc('<div aria-hidden="true"><p>Hidden text</p></div><p>Visible content</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['Visible content']);
  });

  it('skips element whose className contains navbox', () => {
    const root = setupDoc('<div class="navbox"><p>Navbox content</p></div><p>Main content</p>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['Main content']);
  });

  it('does not skip elements with normal classes like paragraph or text-content', () => {
    const root = setupDoc('<p class="paragraph">First paragraph</p><div class="text-content"><p>Second paragraph</p></div>');
    const units = extractTranslationUnits(root);
    expect(units.map((u) => u.text.trim())).toEqual(['First paragraph', 'Second paragraph']);
  });
});

describe('injectTranslations / removeAllTranslations', () => {
  it('appends a translation span after each translated unit', () => {
    document.body.innerHTML = '<p data-tt-id="u1">Hello</p>';
    injectTranslations([{ id: 'u1', translation: '你好' }]);
    const span = document.querySelector('.tt-translation');
    expect(span?.textContent).toBe('你好');
    expect(span?.previousElementSibling?.textContent).toBe('Hello');
  });

  it('ignores ids that no longer exist in DOM', () => {
    document.body.innerHTML = '<p data-tt-id="u1">Hello</p>';
    expect(() =>
      injectTranslations([
        { id: 'u1', translation: '你好' },
        { id: 'missing', translation: '不存在' },
      ]),
    ).not.toThrow();
    expect(document.querySelectorAll('.tt-translation').length).toBe(1);
  });

  it('removeAllTranslations clears all injected spans and ids', () => {
    document.body.innerHTML = '<p data-tt-id="u1">Hello</p><p data-tt-id="u2">World</p>';
    injectTranslations([
      { id: 'u1', translation: '你好' },
      { id: 'u2', translation: '世界' },
    ]);
    expect(document.querySelectorAll('.tt-translation').length).toBe(2);
    removeAllTranslations();
    expect(document.querySelectorAll('.tt-translation').length).toBe(0);
    expect(document.querySelectorAll('[data-tt-id]').length).toBe(0);
  });

  it('injecting twice replaces rather than duplicating', () => {
    document.body.innerHTML = '<p data-tt-id="u1">Hello</p>';
    injectTranslations([{ id: 'u1', translation: '你好' }]);
    injectTranslations([{ id: 'u1', translation: '你好（修改）' }]);
    const spans = document.querySelectorAll('.tt-translation');
    expect(spans.length).toBe(1);
    expect(spans[0].textContent).toBe('你好（修改）');
  });
});
