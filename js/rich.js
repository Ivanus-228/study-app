// Тексты уроков. Только создание узлов DOM: HTML из урока остаётся обычным текстом.
import { h } from './ui.js';

export function tex(src, display = false) {
  const el = h(display ? 'div' : 'span', { class: display ? 'tex-block' : 'tex' });
  try { window.katex.render(src, el, { displayMode: display, throwOnError: false, trust: false, strict: false, maxExpand: 200, maxSize: 20 }); }
  catch { el.textContent = src; }
  return el;
}
const TOKEN = /(\$[^$\n]+\$)|(\*\*[^*\n]+(?:\*(?!\*)[^*\n]*)*\*\*)|(\*[^*\s][^*\n]*\*)|(`[^`\n]+`)|(\n)/g;
export function inline(text) {
  const f = document.createDocumentFragment(), s = String(text ?? '');
  let at = 0;
  for (const m of s.matchAll(TOKEN)) {
    if (m.index > at) f.append(s.slice(at, m.index));
    const t = m[0];
    if (m[1]) f.append(tex(t.slice(1, -1)));
    else if (m[2]) f.append(h('strong', {}, inline(t.slice(2, -2))));
    else if (m[3]) f.append(h('em', {}, inline(t.slice(1, -1))));
    else if (m[4]) f.append(h('code', {}, t.slice(1, -1)));
    else f.append(h('br'));
    at = m.index + t.length;
  }
  if (at < s.length) f.append(s.slice(at));
  return f;
}
export function block(b) {
  switch (b.type) {
    case 'h': return h('h3', {}, inline(b.text));
    case 'p': return h('p', {}, inline(b.text));
    case 'note': return h('div', { class: 'note' }, inline(b.text));
    case 'list': return h('ul', {}, b.items.map((i) => h('li', {}, inline(i))));
    case 'formula': return tex(b.tex, true);
    case 'code': return h('pre', {}, h('code', {}, b.text));
    case 'table': return h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, b.head.map((c) => h('th', {}, inline(c))))), h('tbody', {}, b.rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, inline(c))))))));
    default: return null;
  }
}
