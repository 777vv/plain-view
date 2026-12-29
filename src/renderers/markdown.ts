import { createToolbar } from '../ui/toolbar';
import { setupPage, escHtml, copyText } from '../ui/common';
import { t } from '../ui/i18n';

let mdRoot: HTMLElement | null = null;
let rawDiv: HTMLElement | null = null;
let outlineWrapEl: HTMLElement | null = null;
let contentEl: HTMLElement | null = null;
let currentRaw = '';
let currentFilename = '';
let dragLineEl: HTMLElement | null = null;
let mdOutlinePct = 15;
let mdOutlineCollapsed = false;
let mdOutlineEmpty = false;
let outlinePrefExplicit = false;
let rawView = false;
let toolbarSetRaw: ((isRaw: boolean) => void) | null = null;
let outlineScrollBound = false;
let outlineActiveFrame = 0;
const NARROW_OUTLINE_QUERY = '(max-width: 960px)';
const OUTLINE_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="3" y1="4" x2="13" y2="4"/><line x1="3" y1="8" x2="13" y2="8"/><line x1="3" y1="12" x2="13" y2="12"/></svg>';
const OUTLINE_PCT_KEY = 'fv_md_outline_pct';
const OUTLINE_COLLAPSED_KEY = 'fv_md_outline_collapsed';
const OUTLINE_DEFAULT_PCT = 15;
// Keep the drag range compatible with the 75% article column: above 22% the
// outline + column would exceed the viewport once the drag preference is saved.
const OUTLINE_MIN_PCT = 12, OUTLINE_MAX_PCT = 22;
const OUTLINE_RAIL_PCT = 2;
// The article column is a % of the viewport: 75% when the outline is open,
// 88% when it is collapsed (the outline occupies 15% / 2% respectively).
const CONTENT_PCT_OPEN = 75, CONTENT_PCT_COLLAPSED = 88;

export function render(raw: string): void {
  currentRaw = raw;
  // location.pathname percent-encodes non-ASCII (e.g. 中文 → %E4%B8%AD), so
  // decode it to show the real filename. decodeURIComponent can throw on a
  // malformed sequence — fall back to the raw value in that case.
  const rawName = location.pathname.split('/').pop() || 'README.md';
  try { currentFilename = decodeURIComponent(rawName); }
  catch { currentFilename = rawName; }
  setupPage(currentFilename);

  const content = document.createElement('div');
  content.className = 'fv-content fv-md-page';
  content.id = 'fv-content';

  mdRoot = document.createElement('div');
  mdRoot.className = 'fv-md-root';

  rawDiv = document.createElement('div');
  rawDiv.className = 'fv-raw-view';
  rawDiv.style.display = 'none';

  // Outline sidebar (Word-style navigation pane). The toggle sits in the pane
  // header so it stays reachable even when the pane collapses to a slim rail.
  const outlineWrap = document.createElement('div');
  outlineWrap.className = 'fv-md-outline-wrap';
  const outlineHeader = document.createElement('div');
  outlineHeader.className = 'fv-md-outline-header';
  const outlineToggle = document.createElement('button');
  outlineToggle.type = 'button';
  outlineToggle.className = 'fv-btn fv-md-outline-toggle';
  outlineToggle.dataset.tip = t('收起大纲', 'Collapse outline');
  outlineToggle.setAttribute('aria-label', t('大纲', 'Outline'));
  outlineToggle.setAttribute('aria-expanded', 'true');
  outlineToggle.innerHTML = OUTLINE_ICON;
  outlineToggle.addEventListener('click', () => setOutlineCollapsed(!mdOutlineCollapsed));
  outlineHeader.appendChild(outlineToggle);
  const outline = document.createElement('div');
  outline.className = 'fv-md-outline';
  outlineWrap.append(outlineHeader, outline);
  outlineWrapEl = outlineWrap;
  contentEl = content;

  // Draggable divider between the pane and the content.
  const dragLine = document.createElement('div');
  dragLine.className = 'fv-md-outline-drag';
  dragLine.title = t('拖动调整宽度', 'Drag to resize');
  dragLine.addEventListener('mousedown', startOutlineResize);
  dragLineEl = dragLine;

  content.append(outlineWrap, mdRoot, rawDiv);
  document.body.appendChild(dragLine);

  rawView = false;
  toolbarSetRaw = null;
  mdOutlineEmpty = false;

  // Restore saved width / collapsed state. Auto-collapse on narrow screens only
  // when the user has never made an explicit choice, so we never silently
  // overwrite an explicit preference.
  const storedPct = Number(localStorage.getItem(OUTLINE_PCT_KEY));
  mdOutlinePct = Number.isFinite(storedPct) && storedPct > 0
    ? Math.min(OUTLINE_MAX_PCT, Math.max(OUTLINE_MIN_PCT, storedPct))
    : OUTLINE_DEFAULT_PCT;
  const storedCollapsed = localStorage.getItem(OUTLINE_COLLAPSED_KEY);
  outlinePrefExplicit = storedCollapsed !== null;
  mdOutlineCollapsed = storedCollapsed === '1';
  const narrowQuery = window.matchMedia(NARROW_OUTLINE_QUERY);
  if (!outlinePrefExplicit && narrowQuery.matches) mdOutlineCollapsed = true;
  narrowQuery.addEventListener('change', (ev) => {
    if (outlinePrefExplicit) return;
    setOutlineCollapsed(ev.matches, true);
  });
  setOutlineCollapsed(mdOutlineCollapsed, true);

  renderInto(raw);

  const { toolbar, setRaw } = createToolbar('MD', currentFilename, raw, {
    onRaw: (isRaw) => {
      rawView = isRaw;
      if (mdRoot) mdRoot.style.display = isRaw ? 'none' : '';
      if (rawDiv) rawDiv.style.display = isRaw ? '' : 'none';
      applyOutlineWidth();
      if (!isRaw) scheduleOutlineActive();
    },
    onCopy: () => { copyText(currentRaw); },
  });
  toolbarSetRaw = setRaw;

  addOpenButton(toolbar);
  addHistoryButton(toolbar);

  document.body.prepend(toolbar);
  document.body.appendChild(content);

  void recordHistory(location.href, currentFilename);
}

// Re-render the markdown body without rebuilding the toolbar (used by Open and
// History). NOTE: must not call setupPage — it clears document.body.
function loadContent(raw: string, filename: string): void {
  currentRaw = raw;
  currentFilename = filename;
  document.title = filename;
  renderInto(raw);
  const fn = document.querySelector('.fv-filename');
  if (fn) fn.textContent = filename;
  const meta = document.querySelector('.fv-meta');
  if (meta) meta.textContent = metaText(raw);
  // Opening a new file always shows the rendered view, not raw. Resetting via
  // the toolbar also runs the raw callback, which restores the outline layout.
  toolbarSetRaw?.(false);
  if (mdRoot) mdRoot.style.display = '';
  if (rawDiv) rawDiv.style.display = 'none';
}

function renderInto(raw: string): void {
  if (!mdRoot || !rawDiv) return;
  mdRoot.innerHTML = mdToHtml(raw);
  // Make internal links work. a.hash may be percent-encoded (e.g. GitHub-style
  // anchors containing CJK), while the heading id is the decoded text.
  mdRoot.querySelectorAll('a[href^="#"]').forEach((a) => {
    (a as HTMLAnchorElement).addEventListener('click', (e) => {
      e.preventDefault();
      let id = (a as HTMLAnchorElement).hash.slice(1);
      try { id = decodeURIComponent(id); } catch { /* keep raw hash */ }
      document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
    });
  });
  rawDiv.textContent = raw;
  buildOutline();
}

// Build the outline (table of contents) from the rendered headings. Clicking
// an entry smooth-scrolls to that heading.
function buildOutline(): void {
  if (!outlineWrapEl || !mdRoot) return;
  const outline = outlineWrapEl.querySelector<HTMLElement>('.fv-md-outline');
  if (!outline) return;
  outline.innerHTML = '';
  const heads = mdRoot.querySelectorAll('h1, h2, h3, h4, h5, h6');
  mdOutlineEmpty = heads.length === 0;
  let n = 0;
  heads.forEach((h) => {
    const level = parseInt(h.tagName[1], 10);
    if (!h.id) h.id = 'md-sec-' + n;
    n++;
    const a = document.createElement('a');
    a.className = 'fv-md-outline-item h' + level;
    a.textContent = h.textContent || '';
    a.href = '#' + h.id;
    a.title = h.textContent || '';
    a.dataset.target = h.id;
    a.addEventListener('click', (e) => {
      e.preventDefault();
      document.getElementById(h.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    outline.appendChild(a);
  });
  applyOutlineWidth();
  syncOutlineActive();
  if (!outlineScrollBound) {
    outlineScrollBound = true;
    window.addEventListener('scroll', scheduleOutlineActive, { passive: true });
    window.addEventListener('resize', scheduleOutlineActive);
  }
}

function syncOutlineActive(): void {
  if (!outlineWrapEl || !mdRoot || rawView) return;
  const items = outlineWrapEl.querySelectorAll<HTMLAnchorElement>('.fv-md-outline-item');
  if (items.length === 0) return;
  const heads = Array.from(mdRoot.querySelectorAll<HTMLElement>('h1, h2, h3, h4, h5, h6'));
  if (heads.length === 0) return;
  const threshold = 96; // fixed toolbar height + breathing room
  let activeId = heads[0].id;
  for (const h of heads) {
    if (h.getBoundingClientRect().top <= threshold) activeId = h.id;
    else break;
  }
  items.forEach((a) => {
    const on = a.dataset.target === activeId;
    a.classList.toggle('active', on);
    if (on) a.setAttribute('aria-current', 'location');
    else a.removeAttribute('aria-current');
  });
}

function scheduleOutlineActive(): void {
  if (outlineActiveFrame) return;
  outlineActiveFrame = requestAnimationFrame(() => {
    outlineActiveFrame = 0;
    syncOutlineActive();
  });
}

// Remember the heading currently being read so a column-width change (outline
// collapse/expand, auto-collapse) does not jump the reader to another section.
function captureScrollAnchor(): { el: HTMLElement; top: number } | null {
  if (!mdRoot || rawView) return null;
  const active = outlineWrapEl?.querySelector<HTMLAnchorElement>('.fv-md-outline-item.active');
  const id = active?.dataset.target;
  const el = (id ? document.getElementById(id) : null) ?? mdRoot.querySelector<HTMLElement>('[data-line]');
  if (!el) return null;
  return { el, top: el.getBoundingClientRect().top };
}

function restoreScrollAnchor(anchor: { el: HTMLElement; top: number } | null): void {
  if (!anchor) return;
  const delta = anchor.el.getBoundingClientRect().top - anchor.top;
  if (Math.abs(delta) > 1) window.scrollBy(0, delta);
}

function metaText(raw: string): string {
  const bytes = new Blob([raw]).size;
  const size = bytes >= 1024 ? (bytes / 1024).toFixed(1) + ' KB' : bytes + ' B';
  const lines = raw.length === 0 ? 0 : raw.split('\n').length;
  return size + ' · ' + lines + ' ' + t('行', 'lines');
}

function prependRight(toolbar: HTMLElement, el: HTMLElement): void {
  const right = toolbar.querySelector('.fv-toolbar-right');
  if (right) right.insertBefore(el, right.firstChild);
  else toolbar.appendChild(el);
}

// ── Open file (file picker) ───────────────────────────────────
const OPEN_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5.5a1 1 0 0 1 1-1h3l1.5 1.5H13a1 1 0 0 1 1 1V12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1z"/><path d="M8 9.5V6M6.5 7.5L8 6l1.5 1.5"/></svg>';

function addOpenButton(toolbar: HTMLElement): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.md,.markdown,text/markdown,text/plain';
  // Off-screen (not display:none) so .click() reliably opens the dialog.
  input.style.cssText = 'position:absolute;left:-9999px;top:0;opacity:0;';
  document.body.appendChild(input);
  input.addEventListener('change', () => {
    const f = input.files && input.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = () => {
      const text = String(r.result);
      loadContent(text, f.name);
      // Picker files have no path (browser limitation); keep a content
      // snapshot so the history entry can be reopened.
      void recordHistory(null, f.name, text);
    };
    r.readAsText(f);
    input.value = ''; // allow reopening the same file
  });
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'fv-btn';
  btn.innerHTML = OPEN_ICON + '<span style="font-size:12px">' + t('打开', 'Open') + '</span>';
  btn.addEventListener('click', () => input.click());
  prependRight(toolbar, btn);
}

// ── History dropdown (recently viewed files, by URL) ──────────
const HISTORY_ICON = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><polyline points="8 4.5 8 8 10.5 9.5"/></svg>';
const MD_HISTORY_KEY = 'fv_md_history';
const MD_HISTORY_MAX = 20;
interface MdHistItem { url: string; name: string; ts: number; content?: string; }

function addHistoryButton(toolbar: HTMLElement): void {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'fv-btn';
  btn.innerHTML = HISTORY_ICON + '<span style="font-size:12px">' + t('历史', 'History') + '</span>';
  const drop = document.createElement('div');
  drop.className = 'fv-memo-export-drop fv-md-hist-drop';
  drop.style.display = 'none';
  drop.style.minWidth = '220px';

  async function renderDrop(): Promise<void> {
    const list = await loadHistory();
    drop.innerHTML = '';
    if (list.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'fv-memo-export-item';
      empty.style.color = 'var(--fv-text-muted)';
      empty.style.cursor = 'default';
      empty.textContent = t('暂无历史', 'No history yet');
      drop.appendChild(empty);
      return;
    }
    for (const h of list) {
      const row = document.createElement('div');
      row.className = 'fv-md-hist-item';
      const name = document.createElement('button');
      name.type = 'button';
      name.className = 'fv-md-hist-name';
      name.textContent = h.name;
      name.title = h.url || t('通过「打开」按钮加载', 'Loaded via Open');
      name.addEventListener('click', (ev) => {
        ev.stopPropagation();
        drop.style.display = 'none';
        openHistory(h);
      });
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'fv-md-hist-del';
      del.setAttribute('aria-label', t('删除', 'Delete'));
      del.title = t('从历史删除', 'Remove from history');
      del.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/></svg>';
      del.addEventListener('click', async (ev) => {
        ev.stopPropagation();
        await removeFromHistory(h);
        await renderDrop(); // refresh the open dropdown, no confirm prompt
      });
      row.append(name, del);
      drop.appendChild(row);
    }
  }

  btn.addEventListener('click', async (e) => {
    e.stopPropagation();
    if (drop.style.display === 'none') {
      await renderDrop();
      drop.style.display = '';
      drop.classList.remove('fv-overlay-in');
      void drop.offsetWidth;
      drop.classList.add('fv-overlay-in');
    } else {
      drop.style.display = 'none';
    }
  });

  wrap.append(btn, drop);
  prependRight(toolbar, wrap);
  document.addEventListener('click', (e) => {
    if (drop.style.display === 'none') return;
    if (wrap.contains(e.target as Node)) return;
    drop.style.display = 'none';
  });
}

// Apply the current outline/column percentages + collapsed/raw/empty state.
// Outline width, the drag handle, and the content's left padding move together;
// the article column itself is 75% (open) or 88% (collapsed/no outline), centered
// inside the remaining area so the default result is 15 / 5 / 75 / 5 (or
// 2 / 5 / 88 / 5 when the outline is collapsed).
function applyOutlineWidth(includeContent = true): void {
  const showOutline = !rawView && !mdOutlineEmpty;
  const outlinePct = mdOutlineCollapsed ? OUTLINE_RAIL_PCT : mdOutlinePct;
  const contentPct = (mdOutlineCollapsed || mdOutlineEmpty) ? CONTENT_PCT_COLLAPSED : CONTENT_PCT_OPEN;
  if (outlineWrapEl) {
    outlineWrapEl.style.display = showOutline ? '' : 'none';
    outlineWrapEl.style.width = outlinePct + 'vw';
  }
  if (dragLineEl) {
    dragLineEl.style.display = showOutline && !mdOutlineCollapsed ? '' : 'none';
    dragLineEl.style.left = outlinePct + 'vw';
  }
  // content padding-left forces a costly reflow of the rendered document, so
  // during a drag we skip it (includeContent=false) and only align on release.
  if (includeContent && contentEl) contentEl.style.paddingLeft = showOutline ? outlinePct + 'vw' : '0px';
  if (includeContent && mdRoot) mdRoot.style.width = contentPct + 'vw';
}

function setOutlineCollapsed(collapsed: boolean, skipSave = false): void {
  const anchor = captureScrollAnchor();
  mdOutlineCollapsed = collapsed;
  outlineWrapEl?.classList.toggle('collapsed', collapsed);
  applyOutlineWidth();
  restoreScrollAnchor(anchor);
  const btn = outlineWrapEl?.querySelector<HTMLButtonElement>('.fv-md-outline-toggle');
  if (btn) {
    btn.dataset.tip = collapsed ? t('展开大纲', 'Expand outline') : t('收起大纲', 'Collapse outline');
    btn.setAttribute('aria-expanded', String(!collapsed));
  }
  if (!skipSave) {
    localStorage.setItem(OUTLINE_COLLAPSED_KEY, collapsed ? '1' : '0');
    outlinePrefExplicit = true;
  }
}

// Drag the divider to resize the pane (only meaningful when expanded).
function startOutlineResize(e: MouseEvent): void {
  e.preventDefault();
  document.body.classList.add('md-resizing');
  // rAF-throttle: mousemove fires faster than 60fps, but each applyOutlineWidth
  // reflows the (potentially long) document — coalescing to one apply per frame
  // keeps the drag smooth.
  let nextPct = mdOutlinePct;
  let frame = 0;
  const onMove = (ev: MouseEvent): void => {
    nextPct = Math.max(OUTLINE_MIN_PCT, Math.min(OUTLINE_MAX_PCT, (ev.clientX / window.innerWidth) * 100));
    if (frame) return;
    frame = requestAnimationFrame(() => { frame = 0; mdOutlinePct = nextPct; applyOutlineWidth(false); });
  };
  const onUp = (): void => {
    document.removeEventListener('mousemove', onMove);
    document.removeEventListener('mouseup', onUp);
    document.body.classList.remove('md-resizing');
    if (frame) cancelAnimationFrame(frame);
    mdOutlinePct = nextPct;
    applyOutlineWidth();
    localStorage.setItem(OUTLINE_PCT_KEY, String(Math.round(mdOutlinePct * 10) / 10));
  };
  document.addEventListener('mousemove', onMove);
  document.addEventListener('mouseup', onUp);
}

// Open a history entry. file:// or http(s):// URLs navigate (≈ typing the
// path into the address bar + Enter); the content script renders on arrival
// and re-records history. Picker-loaded files kept a content snapshot (the
// browser exposes no path), so reopen from that.
function openHistory(h: MdHistItem): void {
  if (h.url) { location.href = h.url; return; }
  if (h.content != null) { loadContent(h.content, h.name); return; }
  alert(t('该文档无法重新打开。', 'This document cannot be reopened.'));
}

// Record a viewed document. `url` is null for picker-loaded files (the browser
// exposes no path); for those we keep a content snapshot so history can reopen
// them. Dedupe key = url, or 'local:'+name when there's no url.
async function recordHistory(url: string | null, name: string, content?: string): Promise<void> {
  const key = url || ('local:' + name);
  const list = await loadHistory();
  const filtered = list.filter((h) => (h.url || ('local:' + h.name)) !== key);
  filtered.unshift({ url: url ?? '', name, ts: Date.now(), content: url ? undefined : content });
  await chrome.storage.local.set({ [MD_HISTORY_KEY]: filtered.slice(0, MD_HISTORY_MAX) });
}

async function loadHistory(): Promise<MdHistItem[]> {
  const data = await chrome.storage.local.get(MD_HISTORY_KEY);
  const list = data[MD_HISTORY_KEY];
  return Array.isArray(list) ? list as MdHistItem[] : [];
}

async function removeFromHistory(item: MdHistItem): Promise<void> {
  const list = await loadHistory();
  const key = item.url || ('local:' + item.name);
  const filtered = list.filter((h) => (h.url || ('local:' + h.name)) !== key);
  await chrome.storage.local.set({ [MD_HISTORY_KEY]: filtered });
}

// ── Basic Markdown → HTML converter ──────────────────────────

export function mdToHtml(md: string): string {
  return mdToHtmlInternal(md, new Set<string>());
}

function mdToHtmlInternal(md: string, usedIds: Set<string>): string {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];

  // Inject a data-line attribute (the 0-based source line index) into the
  // first opening tag of an HTML chunk. Used for scroll-sync mapping.
  const withLine = (html: string, line: number): string =>
    html.replace(/^<(\w+)/, `<$1 data-line="${line}"`);

  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const startLine = i;

    // Fenced code block
    const fenceMatch = line.match(/^(`{3,}|~{3,})([\w-]*)/);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const lang  = fenceMatch[2];
      i++;
      const codeLines: string[] = [];
      while (i < lines.length && !lines[i].startsWith(fence)) {
        codeLines.push(lines[i]);
        i++;
      }
      i++; // closing fence
      out.push(withLine(`<pre><code class="language-${escHtml(lang)}">${escHtml(codeLines.join('\n'))}</code></pre>`, startLine));
      continue;
    }

    // Headings
    const hMatch = line.match(/^(#{1,6})\s+(.*)/);
    if (hMatch) {
      const level = hMatch[1].length;
      const text  = inline(hMatch[2]);
      const id    = uniqueHeadingId(hMatch[2], usedIds);
      out.push(withLine(`<h${level} id="${id}">${text}</h${level}>`, startLine));
      i++; continue;
    }

    // Horizontal rule
    if (/^[-*_]{3,}\s*$/.test(line)) {
      out.push(withLine('<hr>', startLine));
      i++; continue;
    }

    // Blockquote
    if (line.startsWith('> ') || line === '>') {
      const bqLines: string[] = [];
      while (i < lines.length && (lines[i].startsWith('> ') || lines[i] === '>')) {
        bqLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      // Recurse, then shift inner data-line values by the blockquote's source
      // offset so they reference the original line numbers.
      const inner = mdToHtmlInternal(bqLines.join('\n'), usedIds);
      const shifted = inner.replace(/data-line="(\d+)"/g, (_m, n: string) =>
        `data-line="${startLine + parseInt(n, 10)}"`);
      out.push(withLine(`<blockquote>${shifted}</blockquote>`, startLine));
      continue;
    }

    // Ordered / unordered list
    if (/^(\s*)([-*+]|\d+\.)\s/.test(line)) {
      const { html, nextIndex } = parseList(lines, i);
      out.push(withLine(html, startLine));
      i = nextIndex;
      continue;
    }

    // Table
    if (line.includes('|')) {
      const tableResult = parseTable(lines, i);
      if (tableResult) {
        out.push(withLine(`<div class="fv-md-table-wrap">${tableResult.html}</div>`, startLine));
        i = tableResult.nextIndex;
        continue;
      }
    }

    // Empty line → paragraph break
    if (line.trim() === '') {
      out.push(withLine('<p></p>', startLine));
      i++; continue;
    }

    // Paragraph
    const paraLines: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !lines[i].match(/^#{1,6}\s/) &&
           !lines[i].match(/^(`{3,}|~{3,})/) && !lines[i].match(/^(\s*)([-*+]|\d+\.)\s/) &&
           !lines[i].startsWith('> ')) {
      paraLines.push(lines[i]);
      i++;
    }
    if (paraLines.length) out.push(withLine(`<p>${inline(paraLines.join('\n'))}</p>`, startLine));
  }

  return out.join('\n');
}

function uniqueHeadingId(text: string, usedIds: Set<string>): string {
  // Keep Unicode letters/numbers (so Chinese headings keep their anchors) and
  // drop inline link/code syntax before slugifying. Duplicate headings get
  // -1, -2, ... suffixes, matching the expectation of in-page anchors.
  const plain = text
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/`([^`]*)`/g, '$1');
  const base = plain
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
  let id = base;
  let n = 1;
  while (usedIds.has(id)) id = `${base}-${n++}`;
  usedIds.add(id);
  return id;
}

function parseList(lines: string[], start: number): { html: string; nextIndex: number } {
  const first = lines[start].match(/^(\s*)([-*+]|\d+\.)\s+(.*)/);
  if (!first) return { html: '', nextIndex: start };
  const baseIndent = first[1].length;
  const ordered = /^\d+\./.test(first[2]);
  const tag = ordered ? 'ol' : 'ul';
  const startNumber = ordered ? parseInt(first[2], 10) : 1;
  const items: { text: string; children: string[] }[] = [];
  let i = start;

  while (i < lines.length) {
    const line = lines[i];
    const m = line.match(/^(\s*)([-*+]|\d+\.)\s+(.*)/);
    if (m) {
      const indent = m[1].length;
      const itemOrdered = /^\d+\./.test(m[2]);
      if (indent < baseIndent) break;
      if (indent === baseIndent) {
        // A different list type at this level ends the current list; the outer
        // parser will start a new <ol>/<ul> for it.
        if (itemOrdered !== ordered) break;
        items.push({ text: m[3], children: [] });
        i++;
        continue;
      }
      // Deeper marker: parse a nested list whose own base indent is this
      // marker's indent, then attach it to the current item.
      if (items.length === 0) break;
      const nested = parseList(lines, i);
      if (!nested.html) break;
      items[items.length - 1].children.push(nested.html);
      i = nested.nextIndex;
      continue;
    }
    const indentation = (line.match(/^\s*/)?.[0].length ?? 0);
    if (items.length > 0 && line.trim() !== '' && indentation > baseIndent) {
      // Indented continuation line of the current item.
      items[items.length - 1].text += '\n' + line.trim();
      i++;
      continue;
    }
    break;
  }

  const body = items.map((item) => {
    const task = item.text.match(/^\[([ x])\]\s+(.*)/i);
    const inner = task
      ? `<input type="checkbox"${task[1].toLowerCase() === 'x' ? ' checked' : ''} disabled>${inline(task[2])}`
      : inline(item.text);
    return `<li>${inner}${item.children.join('')}</li>`;
  }).join('');
  const startAttr = ordered && startNumber !== 1 ? ` start="${startNumber}"` : '';
  return { html: `<${tag}${startAttr}>${body}</${tag}>`, nextIndex: i };
}

function parseTable(lines: string[], start: number): { html: string; nextIndex: number } | null {
  if (start + 1 >= lines.length) return null;
  const sep = lines[start + 1];
  if (!/^\s*\|?[\s|:-]+\|?\s*$/.test(sep)) return null;

  const headers = splitTableRow(lines[start]);
  if (!headers.length) return null;

  const aligns = splitTableRow(sep).filter((c) => c.trim()).map((c) => {
    c = c.trim();
    if (c.startsWith(':') && c.endsWith(':')) return 'center';
    if (c.endsWith(':')) return 'right';
    return 'left';
  });

  let i = start + 2;
  const rows: string[][] = [];
  while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
    rows.push(splitTableRow(lines[i]));
    i++;
  }

  const ths = headers.map((h, ci) => `<th style="text-align:${aligns[ci] || 'left'}">${inline(h)}</th>`).join('');
  const trs = rows.map((r) =>
    `<tr>${r.map((c, ci) => `<td style="text-align:${aligns[ci] || 'left'}">${inline(c)}</td>`).join('')}</tr>`
  ).join('');

  return { html: `<table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>`, nextIndex: i };
}

function splitTableRow(line: string): string[] {
  const s = line.trim();
  const from = s.startsWith('|') ? 1 : 0;
  const to = s.endsWith('|') ? s.length - 1 : s.length;
  const cells: string[] = [];
  let cur = '';
  let codeFence = '';
  for (let i = from; i < to; i++) {
    const ch = s[i];
    if (ch === '\\' && i + 1 < to) {
      cur += ch + s[i + 1];
      i++;
      continue;
    }
    if (ch === '`') {
      let j = i;
      while (j < to && s[j] === '`') j++;
      const run = s.slice(i, j);
      if (!codeFence) codeFence = run;
      else if (run === codeFence) codeFence = '';
      cur += run;
      i = j - 1;
      continue;
    }
    if (ch === '|' && !codeFence) {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

// ── Inline Markdown formatting ─────────────────────────────────

const SAFE_URL_SCHEMES = new Set(['http', 'https', 'mailto', 'ftp', 'tel']);

// Reject dangerous URL schemes (javascript:, data:, vbscript:, …) so they
// can't ride inside [text](url) or ![alt](src). Relative URLs (e.g.
// "images/a.png", "other.md", "./a", "#anchor") are allowed; any unknown
// scheme collapses to '#'.
function safeUrl(url: string): string {
  const candidate = url.trim();
  if (!candidate) return '#';
  // Strip whitespace/control chars for scheme detection only — browsers ignore
  // them while resolving, so "java\tscript:" must still be caught.
  const compact = candidate.replace(/[\u0000-\u0020\u007f\s]/g, '');
  const scheme = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(compact);
  if (scheme && !SAFE_URL_SCHEMES.has(scheme[1].toLowerCase())) return '#';
  return candidate.replace(/"/g, '%22');
}

// A compact set of HTML named entities commonly used in Markdown. Numeric
// references are handled generically. Decoding happens before HTML escaping,
// so entity-encoded markup stays inert while &#106;avascript: links are still
// caught by safeUrl().
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: '\u00a0', ensp: '\u2002', emsp: '\u2003', thinsp: '\u2009',
  zwnj: '\u200c', zwj: '\u200d', lrm: '\u200e', rlm: '\u200f',
  amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'',
  AMP: '&', LT: '<', GT: '>', QUOT: '"',
  copy: '\u00a9', reg: '\u00ae', trade: '\u2122', euro: '\u20ac',
  pound: '\u00a3', yen: '\u00a5', cent: '\u00a2', curren: '\u00a4',
  deg: '\u00b0', plusmn: '\u00b1', times: '\u00d7', divide: '\u00f7',
  micro: '\u00b5', middot: '\u00b7', bull: '\u2022', sect: '\u00a7',
  para: '\u00b6', hellip: '\u2026', permil: '\u2030', prime: '\u2032',
  Prime: '\u2033', dagger: '\u2020', Dagger: '\u2021', shy: '\u00ad',
  lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d',
  laquo: '\u00ab', raquo: '\u00bb', lsaquo: '\u2039', rsaquo: '\u203a',
  ndash: '\u2013', mdash: '\u2014', frac14: '\u00bc', frac12: '\u00bd',
  frac34: '\u00be', sup1: '\u00b9', sup2: '\u00b2', sup3: '\u00b3',
  larr: '\u2190', uarr: '\u2191', rarr: '\u2192', darr: '\u2193',
  harr: '\u2194', lArr: '\u21d0', uArr: '\u21d1', rArr: '\u21d2',
  dArr: '\u21d3', hArr: '\u21d4', ne: '\u2260', le: '\u2264',
  ge: '\u2265', infin: '\u221e', sum: '\u2211', prod: '\u220f',
  radic: '\u221a', asymp: '\u2248', equiv: '\u2261', sub: '\u2282',
  sup: '\u2283', spades: '\u2660', clubs: '\u2663', hearts: '\u2665',
  diams: '\u2666', check: '\u2713', eacute: '\u00e9', egrave: '\u00e8',
  agrave: '\u00e0', ccedil: '\u00e7', uuml: '\u00fc', ouml: '\u00f6',
  auml: '\u00e4', ntilde: '\u00f1', iacute: '\u00ed', oacute: '\u00f3',
  uacute: '\u00fa', szlig: '\u00df', alpha: '\u03b1', beta: '\u03b2',
  gamma: '\u03b3', delta: '\u03b4', epsilon: '\u03b5', theta: '\u03b8',
  lambda: '\u03bb', mu: '\u03bc', pi: '\u03c0', sigma: '\u03c3',
  tau: '\u03c4', phi: '\u03c6', omega: '\u03c9', Delta: '\u0394',
  Gamma: '\u0393', Theta: '\u0398', Lambda: '\u039b', Pi: '\u03a0',
  Sigma: '\u03a3', Phi: '\u03a6', Omega: '\u03a9',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#([xX][0-9a-fA-F]+|\d+)|[a-zA-Z][a-zA-Z0-9]+);/g, (entity, body: string) => {
    if (body[0] === '#') {
      const hex = body[1] === 'x' || body[1] === 'X';
      const code = parseInt(body.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\uFFFD';
      return String.fromCodePoint(code);
    }
    return NAMED_ENTITIES[body] ?? entity;
  });
}

function inline(text: string): string {
  // Stash inline-code spans first so their literal content is preserved and
  // their backticks don't get escaped or chewed by later patterns.
  const codes: string[] = [];
  text = text.replace(/`([^`]+)`/g, (_, c) => {
    codes.push(escHtml(c));
    return `\x00C${codes.length - 1}\x00`;
  });

  // Decode Markdown/CommonMark-style entity references after code spans are
  // stashed (so `&nbsp;` inside inline code stays literal) but before HTML
  // escaping (so decoded <, >, quotes are inert text).
  text = decodeEntities(text);

  // Escape any remaining HTML so user-supplied <script>, on*-handlers, etc.
  // become inert before we inject our own tags.
  text = escHtml(text);

  text = text
    .replace(/\*{3}([^*]+)\*{3}/g, '<strong><em>$1</em></strong>')
    .replace(/(?<![\p{L}\p{N}\p{M}])_{3}([^_]+)_{3}(?![\p{L}\p{N}\p{M}])/gu, '<strong><em>$1</em></strong>')
    .replace(/\*{2}([^*]+)\*{2}/g, '<strong>$1</strong>')
    .replace(/(?<![\p{L}\p{N}\p{M}])_{2}([^_]+)_{2}(?![\p{L}\p{N}\p{M}])/gu, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/(?<![\p{L}\p{N}\p{M}])_([^_]+)_(?![\p{L}\p{N}\p{M}])/gu, '<em>$1</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) =>
      `<img src="${safeUrl(src)}" alt="${alt}">`)
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) =>
      `<a href="${safeUrl(href)}">${label}</a>`)
    // Auto-link bare URLs, but not ones that are already inside an attribute
    // (preceded by `="` or `=`) from the previous link/image replacements.
    .replace(/(?<![="])https?:\/\/[^\s<]+/g, (u) => `<a href="${safeUrl(u)}">${u}</a>`)
    .replace(/  \n/g, '<br>');

  return text.replace(/\x00C(\d+)\x00/g, (_, i) => `<code>${codes[+i]}</code>`);
}

