export interface TranslationUnit {
  id: string;
  text: string;
  element: HTMLElement;
}

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'INPUT', 'TEXTAREA',
  'SELECT', 'OPTION', 'BUTTON', 'SVG', 'CANVAS', 'IFRAME', 'VIDEO', 'AUDIO',
]);

// Pure-chrome regions that are not reading content. NAV and ASIDE often
// contain useful navigation (e.g. Wikipedia's left TOC, sidebar related
// content) that users want translated, so we don't blanket-skip them.
const SKIP_REGION_TAGS = new Set(['FOOTER', 'HEADER']);

// ARIA roles that identify clearly chrome-only regions. "navigation",
// "complementary", "search" can wrap content worth translating (TOC, sidebars,
// search labels) so we don't skip those.
const SKIP_ROLES = new Set(['contentinfo', 'banner']);

// CSS class patterns for Wikipedia/MediaWiki and generic citation/reference
// elements that are usually noise. NOTE: 'toc' and 'infobox' deliberately
// removed — TOC entries are useful navigation, infoboxes are content.
const CHROME_CLASS_PATTERNS = /(?:^|\s)(navbox|references|reflist|mw-references-wrap|mw-jump-link|mw-editsection)(?:\s|-|_|$)/i;

const ATTR_ID = 'data-tt-id';
const TRANSLATION_CLASS = 'tt-translation';

let unitCounter = 0;
function nextId(): string {
  unitCounter++;
  return `tt-${Date.now().toString(36)}-${unitCounter}`;
}

export function extractTranslationUnits(root: HTMLElement): TranslationUnit[] {
  const units: TranslationUnit[] = [];
  visit(root, units);
  return units;
}

function visit(node: Node, out: TranslationUnit[]): void {
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;

  if (SKIP_TAGS.has(el.tagName)) return;
  if (SKIP_REGION_TAGS.has(el.tagName)) return;
  const role = el.getAttribute('role');
  if (role && SKIP_ROLES.has(role)) return;
  if (el.getAttribute('aria-hidden') === 'true') return;
  if (el.className && CHROME_CLASS_PATTERNS.test(el.className)) return;
  if (el.isContentEditable || el.getAttribute('contenteditable') === 'true') return;
  if (el.classList.contains(TRANSLATION_CLASS)) return;

  // Recurse into shadow DOM if present.
  if (el.shadowRoot) {
    for (const child of Array.from(el.shadowRoot.childNodes)) visit(child, out);
  }

  // A "leaf-text parent" is an element whose direct children include at least
  // one non-empty text node, and whose children are only text or inline tags
  // (no block-level descendants we'd want to translate separately).
  if (isLeafTextParent(el)) {
    const text = el.innerText.trim();
    if (text && isTranslatable(text)) {
      const id = nextId();
      el.setAttribute(ATTR_ID, id);
      out.push({ id, text, element: el });
    }
    // Don't recurse further into a leaf-text parent.
    return;
  }

  for (const child of Array.from(el.childNodes)) visit(child, out);
}

const INLINE_TAGS = new Set([
  'A', 'B', 'I', 'EM', 'STRONG', 'SPAN', 'U', 'SMALL', 'MARK',
  'SUB', 'SUP', 'CITE', 'Q', 'BR', 'WBR', 'ABBR', 'TIME', 'BDI', 'BDO',
  'KBD', 'SAMP', 'VAR', 'DFN',
]);

function isLeafTextParent(el: HTMLElement): boolean {
  let hasText = false;
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      if ((child.textContent ?? '').trim()) hasText = true;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const tag = (child as HTMLElement).tagName;
      if (!INLINE_TAGS.has(tag)) return false;
    }
  }
  return hasText;
}

function isTranslatable(text: string): boolean {
  // Must contain Latin letters (skips pure digits / punctuation / currency).
  if (!/[A-Za-z]/.test(text)) return false;
  // Skip text dominated by CJK (e.g. YouTube auto-translated descriptions) —
  // we only translate en→zh-CN, so if it's already mostly Chinese, leave it.
  const latin = (text.match(/[A-Za-z]/g) || []).length;
  const cjk = (text.match(/[㐀-鿿豈-﫿぀-ヿ]/g) || []).length;
  if (cjk > latin) return false;
  return true;
}

const TRANSLATION_ATTR = 'data-tt-translation-for';

export function injectTranslations(results: { id: string; translation: string }[]): void {
  for (const r of results) {
    const target = document.querySelector(`[${ATTR_ID}="${cssEscape(r.id)}"]`);
    if (!target) continue;

    // Remove any previous injection for this id.
    const existing = document.querySelector(`[${TRANSLATION_ATTR}="${cssEscape(r.id)}"]`);
    existing?.remove();

    const span = document.createElement('span');
    span.className = TRANSLATION_CLASS;
    span.setAttribute(TRANSLATION_ATTR, r.id);
    span.textContent = r.translation;
    target.insertAdjacentElement('afterend', span);
  }
}

export function removeAllTranslations(): void {
  document.querySelectorAll(`.${TRANSLATION_CLASS}`).forEach((el) => el.remove());
  document.querySelectorAll(`[${ATTR_ID}]`).forEach((el) => el.removeAttribute(ATTR_ID));
}

function cssEscape(s: string): string {
  // CSS.escape may not exist in all jsdom-like envs; fall back to manual quoting.
  if (typeof (globalThis as any).CSS?.escape === 'function') return (globalThis as any).CSS.escape(s);
  return s.replace(/(["\\\]])/g, '\\$1');
}
