import { t, isZh } from '../ui/i18n';
import { MODULE_LABELS, MODULE_ORDER, type PlaygroundMode } from '../ui/modules';

// Sync the popup theme with the main app. The main app stores its theme in
// localStorage under 'fv_theme'; since the popup shares the extension origin,
// it can read the same value. Apply it before rendering to avoid a flash.
const savedTheme = localStorage.getItem('fv_theme');
if (savedTheme === 'github-dark') {
  document.documentElement.setAttribute('data-fv-theme', 'github-dark');
}
document.documentElement.lang = isZh() ? 'zh-CN' : 'en';

function openPlayground(mode?: string): void {
  const base = chrome.runtime.getURL('playground.html');
  chrome.tabs.create({ url: mode ? `${base}?mode=${encodeURIComponent(mode)}` : base });
}

function setText(id: string, text: string): void {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

setText('popup-lead', t('格式化、对照与记录，一处完成。', 'Format, compare and capture text in one place.'));
setText('open-playground-label', t('打开工作台', 'Open Playground'));
setText('popup-quick-title', t('快速打开', 'Quick open'));
setText('popup-hint', t('拖入文件即可预览，或从右键菜单发送文本。', 'Drop a file to preview, or send text from the right-click menu.'));
setText('popup-source', t('源码 ↗', 'Source ↗'));

document.getElementById('open-playground')?.addEventListener('click', () => openPlayground());

async function renderQuickModules(): Promise<void> {
  const grid = document.getElementById('popup-module-grid');
  const section = document.getElementById('popup-quick-section');
  const count = document.getElementById('popup-quick-count');
  if (!grid || !section || !count) return;

  let order: PlaygroundMode[] = [...MODULE_ORDER];
  const disabled = new Set<string>();
  try {
    const data = await chrome.storage.local.get(['disabledFormats', 'pg_order']);
    const storedOrder = Array.isArray(data['pg_order']) ? data['pg_order'] as string[] : [];
    const orderValid =
      storedOrder.length === MODULE_ORDER.length &&
      MODULE_ORDER.every((key) => storedOrder.includes(key));
    if (orderValid) order = storedOrder as PlaygroundMode[];
    if (Array.isArray(data['disabledFormats'])) {
      data['disabledFormats'].forEach((id: unknown) => {
        if (typeof id === 'string') disabled.add(id);
      });
    }
  } catch { /* use the full default list */ }

  const modules = [...MODULE_LABELS]
    .filter((m) => order.includes(m.key) && !disabled.has(m.key))
    .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));

  section.hidden = modules.length === 0;
  if (modules.length === 0) return;

  count.textContent = isZh()
    ? `${modules.length} 个模块`
    : `${modules.length} ${modules.length === 1 ? 'module' : 'modules'}`;
  grid.replaceChildren();

  for (const m of modules) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'popup-module';
    btn.dataset.mode = m.key;
    btn.textContent = isZh() ? m.zh : m.en;
    btn.setAttribute('aria-label', isZh() ? `打开 ${btn.textContent}` : `Open ${btn.textContent}`);
    btn.addEventListener('click', () => openPlayground(m.key));
    grid.appendChild(btn);
  }
}

void renderQuickModules();
