// Regression checks for the hand-written Markdown renderer.
// Run with: npm test  (builds dist/ first)
import assert from 'node:assert/strict';
import { mdToHtml } from '../dist/renderers/markdown.js';

let passed = 0;
function check(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    console.error('  ✗ ' + name);
    throw err;
  }
}

const count = (html, re) => (html.match(re) || []).length;

console.log('Markdown renderer');

check('裸相对图片/文档链接不再变成 #', () => {
  const html = mdToHtml([
    '![img](images/icon.png)',
    '',
    '![dot](./images/a.png)',
    '',
    '![abs](https://example.com/a.png)',
    '',
    '[doc](other.md)',
    '',
    '[dot](./other.md)',
    '',
    '[anchor](#中文标题)',
  ].join('\n'));
  assert.match(html, /<img src="images\/icon\.png" alt="img">/);
  assert.match(html, /<img src="\.\/images\/a\.png"/);
  assert.match(html, /<img src="https:\/\/example\.com\/a\.png"/);
  assert.match(html, /<a href="other\.md">doc<\/a>/);
  assert.match(html, /<a href="\.\/other\.md">dot<\/a>/);
  assert.match(html, /<a href="#中文标题">anchor<\/a>/);
});

check('危险协议与原始 HTML 仍被拦截', () => {
  const html = mdToHtml([
    '![x](javascript:alert(1))',
    '',
    '![x](data:image/svg+xml,foo)',
    '',
    '[x](JaVaScRiPt:alert(1))',
    '',
    '<script>alert(1)</script>',
    '',
    '<img src=x onerror=alert(1)>',
  ].join('\n'));
  assert.doesNotMatch(html, /javascript:/i);
  assert.doesNotMatch(html, /data:image/i);
  assert.doesNotMatch(html, /<script>/i);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

check('空白/控制字符拼接的危险协议也被拦截', () => {
  const html = mdToHtml('[tab](java\tscript:alert(1))\n\n[upper](JaVaScRiPt:alert(1))');
  assert.doesNotMatch(html, /href="[^"]*javascript/i);
  assert.equal(count(html, /href="#"/g), 2);
});

check('中文标题保留锚点，重复标题自动去重', () => {
  const html = mdToHtml([
    '## 中文标题',
    '',
    '# Markdown 文件查看器测试',
    '',
    '### 其他 Markdown 语法',
    '',
    '### Setup',
    '',
    '### Setup',
    '',
    '## [Docs](https://example.com) 指南',
    '',
    '## 标题',
    '',
    '## 标题',
  ].join('\n'));
  assert.match(html, /id="中文标题"/);
  assert.match(html, /id="markdown-文件查看器测试"/);
  assert.match(html, /id="其他-markdown-语法"/);
  assert.match(html, /id="setup"/);
  assert.match(html, /id="setup-1"/);
  assert.match(html, /id="docs-指南"/);
  assert.match(html, /id="标题"/);
  assert.match(html, /id="标题-1"/);
});

check('下划线不再破坏 snake_case 与裸 URL', () => {
  const html = mdToHtml('snake_case_identifier _italic_ __bold__ 中文_斜体_中文 https://example.com/some_file_name/path_word');
  assert.match(html, /snake_case_identifier/);
  assert.doesNotMatch(html, /snake<em>/);
  assert.match(html, /<em>italic<\/em>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.doesNotMatch(html, /中文<em>/);
  assert.match(html, /href="https:\/\/example\.com\/some_file_name\/path_word"/);
  assert.doesNotMatch(html, /some<em>/);
});

check('表格行内代码里的 | 不再拆错列', () => {
  const html = mdToHtml([
    '| A | B |',
    '|---|---|',
    '| `x | y` | z |',
    '| `a|b` | c |',
  ].join('\n'));
  assert.equal(count(html, /<td/g), 4);
  assert.match(html, /<code>x \| y<\/code>/);
  assert.match(html, /<code>a\|b<\/code>/);
  assert.match(html, /class="fv-md-table-wrap"/);
});

check('嵌套列表保留类型与层级', () => {
  const html = mdToHtml([
    '- a',
    '  - b',
    '    1. c',
    '  - d',
    '- e',
  ].join('\n'));
  assert.equal(count(html, /<ul[\s>]/g), 2);
  assert.equal(count(html, /<ol[\s>]/g), 1);
  assert.match(html, /<li>a<ul><li>b<ol><li>c<\/li><\/ol><\/li><li>d<\/li><\/ul><\/li><li>e<\/li>/);
});

check('有序列表下的无序子列表不被压平', () => {
  const html = mdToHtml('1. one\n2. two\n   - sub\n   - sub2');
  assert.match(html, /<ol[^>]*><li>one<\/li><li>two<ul><li>sub<\/li><li>sub2<\/li><\/ul><\/li><\/ol>/);
});

check('任务列表与递增起始编号仍正常', () => {
  const tasks = mdToHtml('- [x] done\n- [ ] todo');
  assert.equal(count(tasks, /<input type="checkbox"/g), 2);
  assert.match(tasks, /checked disabled>done/);
  assert.match(tasks, /<input type="checkbox" disabled>todo/);
  const ordered = mdToHtml('3. three\n4. four');
  assert.match(ordered, /<ol[^>]*start="3"/);
});

check('基础块级语法回归（标题/段落/代码块/引用/加粗）', () => {
  const html = mdToHtml('# Title\n\nHello **world**.\n\n```js\nconst a = 1;\n```\n\n> quote');
  assert.match(html, /<h1 data-line="0" id="title">Title<\/h1>/);
  assert.match(html, /<p data-line="2">Hello <strong>world<\/strong>\.<\/p>/);
  assert.match(html, /<pre data-line="4"><code class="language-js">const a = 1;<\/code><\/pre>/);
  assert.match(html, /<blockquote data-line="8"><p data-line="8">quote<\/p><\/blockquote>/);
});

check('HTML 实体在正文中解码，代码内保持字面量', () => {
  const html = mdToHtml([
    'A&nbsp;B &amp; &lt;b&gt; &copy; &#169; &#x263A;',
    '',
    '`A&nbsp;B &amp;`',
    '',
    '&amp;lt;script&amp;gt;',
    '',
    '[A&nbsp;B](https://example.com)',
  ].join('\n'));
  assert.match(html, /<p data-line="0">A\u00a0B &amp; &lt;b&gt; \u00a9 \u00a9 \u263a<\/p>/);
  assert.match(html, /<code>A&amp;nbsp;B &amp;amp;<\/code>/);
  assert.match(html, /&amp;lt;script&amp;gt;/);
  assert.match(html, /<a href="https:\/\/example\.com">A\u00a0B<\/a>/);
  assert.doesNotMatch(html, /<p data-line="0">A&amp;nbsp;B/);
});

check('实体编码的危险协议仍由 safeUrl 拦截', () => {
  const html = mdToHtml('[x](java&#115;cript:alert(1))\n\n[y](jav&#x61;script:alert(1))');
  assert.equal(count(html, /href="#"/g), 2);
  assert.doesNotMatch(html, /href="[^"]*javascript/i);
});

console.log(`\n${passed} Markdown checks passed.`);
