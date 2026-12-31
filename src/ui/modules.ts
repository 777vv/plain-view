// Canonical Playground module metadata, shared by the workbench and the popup.
// Keep the order here as the fallback for users who have never reordered.

export type PlaygroundMode =
  | 'json'
  | 'markdown'
  | 'sql'
  | 'base64'
  | 'url'
  | 'translate'
  | 'diff'
  | 'qr'
  | 'memo';

export type ModuleLabel = { key: PlaygroundMode; zh: string; en: string };

export const MODULE_LABELS: ModuleLabel[] = [
  { key: 'json',      zh: 'JSON',      en: 'JSON' },
  { key: 'markdown',  zh: 'Markdown',  en: 'Markdown' },
  { key: 'sql',       zh: 'SQL',       en: 'SQL' },
  { key: 'base64',    zh: 'Base64',    en: 'Base64' },
  { key: 'url',       zh: 'URL',       en: 'URL' },
  { key: 'translate', zh: '翻译',      en: 'Translate' },
  { key: 'diff',      zh: '文本对比',  en: 'Compare' },
  { key: 'qr',        zh: '二维码',    en: 'QR Code' },
  { key: 'memo',      zh: '备忘录',    en: 'Memo' },
];

export const MODULE_ORDER: PlaygroundMode[] = MODULE_LABELS.map((m) => m.key);

export function isModuleKey(value: string): value is PlaygroundMode {
  return (MODULE_ORDER as string[]).includes(value);
}
