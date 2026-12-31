// Double-click token expansion for the file viewers and Playground.
//
// Post-selection match highlighting and its textarea mirror are intentionally
// not part of this module: they added timers and DOM work after every selection
// and made double-click selection feel laggy. Native ::selection handles the
// highlight; here we only expand a double-click to the full token.
//
// Runs fine in the content-script ISOLATED world: it shares the page DOM and
// Selection, so dblclick and getSelection work there. Textareas expand via
// selectionStart/End; rendered HTML locates the text node under the cursor
// via caretRangeFromPoint and replaces the native selection with that range.

const WORD_RE = /[\p{L}\p{N}_]/u;
// Rendered-text surfaces where a double-click should expand a token before the
// browser paints its own word selection. CSV cells are excluded because their
// double-click starts cell editing.
const TEXT_SCOPE_SEL = '.fv-content, .fv-pg-output, .fv-md-preview';
const INTERACTIVE_SEL = 'button, a, label, select, [role="button"], [contenteditable="true"]';

function isWord(ch: string): boolean {
  return ch.length > 0 && WORD_RE.test(ch[0]);
}

let enabled = false;
export function enableSmartSelection(): void {
  if (enabled) return;
  enabled = true;
  // Expand on the second mousedown, before the browser paints the native word
  // selection. Doing it later (on dblclick) means the first frame can show the
  // native word and a following frame shows the expanded token.
  document.addEventListener('mousedown', onMouseDown, true);
  document.addEventListener('dblclick', onDoubleClick);
}

// ── Second mousedown: expand before the native selection is painted ───────
function onMouseDown(e: MouseEvent): void {
  if (e.button !== 0 || e.detail !== 2) return;
  const target = e.target as HTMLElement | null;
  if (!target) return;

  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    if (typeof target.selectionStart !== 'number') return;
    const [s, en] = expandToken(target.value, target.selectionStart ?? 0);
    if (en <= s) return;
    e.preventDefault();
    target.setSelectionRange(s, en);
    return;
  }

  if (!target.closest(TEXT_SCOPE_SEL) || target.closest(INTERACTIVE_SEL)) return;
  const fn = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint;
  const point = fn ? fn.call(document, e.clientX, e.clientY) : null;
  if (!point) return;
  const node = point.startContainer;
  if (node.nodeType !== Node.TEXT_NODE) return;
  const text = node.nodeValue ?? '';
  const [s, en] = expandToken(text, point.startOffset);
  if (en <= s) return;
  const r = document.createRange();
  r.setStart(node, s);
  r.setEnd(node, en);
  const sel = window.getSelection();
  if (!sel) return;
  e.preventDefault();
  sel.removeAllRanges();
  sel.addRange(r);
}

// ── Double-click fallback: expand to the full token under the pointer ─────
function onDoubleClick(e: MouseEvent): void {
  const target = e.target as HTMLElement | null;
  if (!target) return;

  if (target instanceof HTMLTextAreaElement || target instanceof HTMLInputElement) {
    const v = target.value;
    const start = target.selectionStart ?? 0;
    const end = target.selectionEnd ?? 0;
    // Pivot at selectionStart only — Chrome's native dblclick can extend past
    // a space for CJK immediately before whitespace, so native `end` leaks.
    const [s2, e2] = expandToken(v, start);
    if (s2 !== start || e2 !== end) target.setSelectionRange(s2, e2);
    return;
  }

  // Locate the text node at the click point (coordinate-based — independent of
  // native-selection timing) and expand the token around it.
  const fn = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint;
  const point = fn ? fn.call(document, e.clientX, e.clientY) : null;
  if (!point) return;
  const node = point.startContainer;
  if (node.nodeType !== Node.TEXT_NODE) return;
  const text = node.nodeValue ?? '';
  const [s, en] = expandToken(text, point.startOffset);
  if (en <= s) return;
  const r = document.createRange();
  r.setStart(node, s);
  r.setEnd(node, en);
  const sel = window.getSelection();
  if (!sel) return;
  if (sel.rangeCount === 1) {
    const cur = sel.getRangeAt(0);
    if (cur.startContainer === node && cur.startOffset === s
      && cur.endContainer === node && cur.endOffset === en) return;
  }
  sel.removeAllRanges();
  sel.addRange(r);
}

// Expand the token containing `anchor` outward to the nearest non-word
// boundaries on both sides. Pivot at a single anchor (the click point / the
// native selection's left edge) rather than trusting a pre-existing range:
// Chrome's dblclick can select across a space for CJK before whitespace.
function expandToken(text: string, anchor: number): [number, number] {
  let s = anchor, e = anchor;
  while (s > 0 && isWord(text[s - 1])) s--;
  while (e < text.length && isWord(text[e])) e++;
  return [s, e];
}
