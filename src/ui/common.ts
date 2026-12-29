// Shared utilities used by every renderer + the content/viewer entry points.

import { applyTheme, getStoredTheme } from './themes';
import { applyFontSize, getStoredFontSize } from './fontSize';
import { t } from './i18n';

export function setupPage(title: string): void {
  document.title = title;
  document.body.innerHTML = '';
  document.body.className = 'fv-body';
  applyTheme(getStoredTheme());
  applyFontSize(getStoredFontSize());
}

// navigator.clipboard is only defined in secure contexts (HTTPS / localhost).
// On plain http:// pages it's undefined, so we need an execCommand fallback.
export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(t('已复制', 'Copied'));
      return;
    } catch { /* fall through to legacy path */ }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:absolute;left:-9999px;top:0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try { ok = document.execCommand('copy'); }
  finally { document.body.removeChild(ta); }
  if (ok) showToast(t('已复制', 'Copied'));
}

// Lightweight feedback pill. One element is reused so rapid copies don't stack.
let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function showToast(message: string): void {
  let el = document.querySelector<HTMLElement>('.fv-toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'fv-toast';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  const current = el;
  toastTimer = setTimeout(() => current.classList.remove('visible'), 1800);
}

export interface ConfirmOptions {
  title?: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

// In-product replacement for window.confirm(): same visual language as the rest
// of the extension, keyboard dismissible (Esc) and focus is returned afterwards.
export function confirmDialog(message: string, options: ConfirmOptions = {}): Promise<boolean> {
  return new Promise((resolve) => {
    const previous = document.activeElement as HTMLElement | null;
    const backdrop = document.createElement('div');
    backdrop.className = 'fv-confirm-backdrop';
    const dialog = document.createElement('div');
    dialog.className = 'fv-confirm';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    const titleId = 'fv-confirm-title-' + Date.now();
    const msgId = 'fv-confirm-msg-' + Date.now();
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.setAttribute('aria-describedby', msgId);

    const title = document.createElement('div');
    title.className = 'fv-confirm-title';
    title.id = titleId;
    title.textContent = options.title ?? t('请确认', 'Confirm');
    const msg = document.createElement('div');
    msg.className = 'fv-confirm-msg';
    msg.id = msgId;
    msg.textContent = message;

    const actions = document.createElement('div');
    actions.className = 'fv-confirm-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'fv-confirm-btn';
    cancel.textContent = options.cancelText ?? t('取消', 'Cancel');
    const ok = document.createElement('button');
    ok.type = 'button';
    ok.className = 'fv-confirm-btn fv-confirm-btn--primary' + (options.danger ? ' fv-confirm-btn--danger' : '');
    ok.textContent = options.confirmText ?? t('确定', 'OK');
    actions.append(cancel, ok);
    dialog.append(title, msg, actions);
    backdrop.appendChild(dialog);

    let settled = false;
    const close = (result: boolean): void => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKey, true);
      backdrop.remove();
      previous?.focus?.({ preventScroll: true });
      resolve(result);
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close(false);
      } else if (e.key === 'Tab') {
        // Two-button trap is enough for this dialog.
        const first = cancel;
        const last = ok;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault(); last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault(); first.focus();
        }
      }
    };
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close(false);
    });
    cancel.addEventListener('click', () => close(false));
    ok.addEventListener('click', () => close(true));
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(backdrop);
    cancel.focus({ preventScroll: true });
  });
}

export function escHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Inject the base stylesheet. Returns a promise that resolves once the
// stylesheet has loaded (or failed), so the caller can render afterwards
// without a flash of unstyled content.
export function injectStyles(): Promise<void> {
  const existing = document.getElementById('fv-base-styles') as HTMLLinkElement | null;
  if (existing) return existing.sheet ? Promise.resolve() : waitFor(existing);

  const link = document.createElement('link');
  link.rel  = 'stylesheet';
  link.href = chrome.runtime.getURL('styles/base.css');
  link.id   = 'fv-base-styles';
  (document.head ?? document.documentElement).appendChild(link);
  return waitFor(link);
}

function waitFor(link: HTMLLinkElement): Promise<void> {
  return new Promise((resolve) => {
    if (link.sheet) { resolve(); return; }
    link.addEventListener('load',  () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
  });
}
