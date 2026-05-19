export interface TranslationUnit {
  id: string;
  text: string;
  element: HTMLElement;
}

const SKIP_TAGS = new Set([
  'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'INPUT', 'TEXTAREA',
  'SELECT', 'OPTION', 'BUTTON', 'SVG', 'CANVAS', 'IFRAME', 'VIDEO', 'AUDIO',
]);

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
  // Skip pure digits, pure punctuation, currency-only strings with no letters.
  return /[A-Za-z]/.test(text);
}
