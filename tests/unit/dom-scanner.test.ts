import { describe, expect, it } from 'vitest';
import { extractTranslationUnits } from '../../src/content/dom-scanner';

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
});
