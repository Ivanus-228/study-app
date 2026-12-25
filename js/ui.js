// Кирпичики интерфейса.
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  add(el, kids);
  return el;
}
export function add(el, kids) {
  for (const k of kids.flat(Infinity)) if (k !== null && k !== undefined && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}

const P = {
  menu: 'M4 6h.01M4 12h.01M4 18h.01M8 6h12M8 12h12M8 18h12', back: 'M19 12H5M11 6l-6 6 6 6', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  right: 'M9 6l6 6-6 6', down: 'M6 9l6 6 6-6', check: 'M5 12.5l4.5 4.5L19 7.5', x: 'M6 6l12 12M18 6L6 18',
  clock: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2', book: 'M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5zM4 20.5A2.5 2.5 0 006.5 21H20v-3',
  pencil: 'M4 20l1-4L16.5 4.5a2.1 2.1 0 013 3L8 19z', inbox: 'M4 13l2.5-8h11L20 13v6H4zM4 13h5l1.5 2.5h3L15 13h5',
  layers: 'M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 16.5l9 5 9-5', repeat: 'M4 11a7 7 0 0112-4.5L19 9M19 4v5h-5M20 13a7 7 0 01-12 4.5L5 15M5 20v-5h5',
  cube: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5', gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-1-1.5-3.5-2.2.6-1.4-1.4.6-2.2L13 3l-1 2-1-2-3.5 1.5.6 2.2-1.4 1.4-2.2-.6L3 11l2 1-2 1 1.5 3.5 2.2-.6 1.4 1.4-.6 2.2L11 21l1-2 1 2 3.5-1.5-.6-2.2 1.4-1.4 2.2.6L21 13z',
  link: 'M10 14a4 4 0 006 .5l3-3a4 4 0 00-6-6l-1 1M14 10a4 4 0 00-6-.5l-3 3a4 4 0 006 6l1-1', data: 'M12 4c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3zM4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  camera: 'M4 8h3l1.5-2.5h7L17 8h3v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7z', image: 'M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9h.01',
  share: 'M12 15V4M8 7.5L12 4l4 3.5M5 12v8h14v-8', paste: 'M8 5H5v16h14V5h-3M9 3h6v4H9z', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', send: 'M4 12l16-8-6 16-3-7z',
  bulb: 'M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0012 3z', warn: 'M12 4l9 16H3zM12 10v4M12 17h.01',
  reset: 'M4 12a8 8 0 108-8H7M10 1L7 4l3 3', pause: 'M8 5v14M16 5v14', play: 'M7 5l12 7-12 7z', trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  chip: 'M7 7h10v10H7zM10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4', wave: 'M2 12c2.5-7 5-7 7.5 0s5 7 7.5 0S21 6 22 8', cloud: 'M7 18a4.5 4.5 0 01-.5-9A6 6 0 0118 10.5a3.8 3.8 0 01-.5 7.5z',
  nocloud: 'M7 18a4.5 4.5 0 01-.5-9A6 6 0 0118 10.5a3.8 3.8 0 01-.5 7.5zM4 4l16 16', search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4 4', download: 'M12 4v11M8 11.5L12 15l4-3.5M5 20h14',
};
export function icon(name, cls = '') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', `ic ${cls}`); s.setAttribute('aria-hidden', 'true');
  if (name === 'aa') {
    const t = document.createElementNS(s.namespaceURI, 'text');
    t.setAttribute('x', '12'); t.setAttribute('y', '17.5'); t.setAttribute('text-anchor', 'middle'); t.textContent = 'Aa'; s.append(t);
    s.classList.add('ic-aa');
  } else {
    const p = document.createElementNS(s.namespaceURI, 'path');
    p.setAttribute('d', P[name] || P.x); s.append(p);
  }
  return s;
}

export const btn = (label, on, { kind = '', ic, disabled, cls = '' } = {}) => h('button', { type: 'button', class: `btn ${kind} ${cls}`, onclick: on, disabled }, ic && icon(ic), h('span', {}, label));
export const iconBtn = (name, label, on, cls = '') => h('button', { type: 'button', class: `ib ${cls}`, 'aria-label': label, onclick: on }, icon(name));
export const caps = (t, right) => h('div', { class: 'caps' }, h('h2', {}, t), right);
export const card = (...k) => h('section', { class: 'card' }, ...k);
export const muted = (...k) => h('p', { class: 'muted' }, ...k);
export function row(label, value, on, { ic, sub } = {}) {
  return h(on ? 'button' : 'div', { class: 'row', type: on ? 'button' : null, onclick: on }, ic && icon(ic, 'row-ic'),
    h('span', { class: 'row-main' }, h('span', { class: 'row-label' }, label), sub && h('span', { class: 'row-sub' }, sub)),
    value !== undefined && value !== '' && h('span', { class: 'row-val' }, value), on && icon('right', 'row-go'));
}
export function segmented(options, value, on, label = '') {
  const box = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  const paint = (v) => box.replaceChildren(...options.map(([k, t]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(k === v), class: k === v ? 'on' : '', onclick: () => { paint(k); on(k); } }, t)));
  paint(value);
  return box;
}
export function stepper(value, { min, max, step, fmt = String, label }, on) {
  const out = h('output', {}, fmt(value));
  const go = (d) => { value = Math.min(max, Math.max(min, Math.round((value + d) * 100) / 100)); out.textContent = fmt(value); on(value); };
  return h('div', { class: 'stepper' }, iconBtn('minus', `${label}: меньше`, () => go(-step)), out, iconBtn('plus', `${label}: больше`, () => go(step)));
}
export const progress = (p, cls = '') => h('div', { class: `bar ${cls}`, role: 'progressbar', 'aria-valuenow': Math.round(p * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: { width: `${Math.round(p * 100)}%` } }));
export const empty = (ic, title, text, ...k) => h('div', { class: 'empty' }, icon(ic), h('h3', {}, title), h('p', {}, text), ...k);

let toastTimer;
export function toast(text, ms = 3200) {
  let t = document.querySelector('.toast');
  if (!t) document.body.append(t = h('div', { class: 'toast', role: 'status' }));
  t.textContent = text; t.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), ms);
}

// Нижняя шторка. Закрывается кнопкой «Назад», касанием мимо и Escape.
let openSheet = null;
export function sheet(build, { label = 'Меню', cls = '' } = {}) {
  closeSheet(true);
  const prev = document.activeElement;
  const panel = h('div', { class: `sheet ${cls}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': label, tabindex: '-1' });
  const wrap = h('div', { class: 'veil', onclick: (e) => { if (e.target === wrap) closeSheet(); } }, panel);
  add(panel, [build(() => closeSheet())]);
  document.body.append(wrap);
  history.pushState({ sheet: true }, '');
  openSheet = { wrap, prev };
  requestAnimationFrame(() => { wrap.classList.add('on'); panel.focus({ preventScroll: true }); });
  return panel;
}
export function closeSheet(silent = false) {
  if (!openSheet) return false;
  const { wrap, prev } = openSheet;
  openSheet = null;
  wrap.classList.remove('on');
  setTimeout(() => wrap.remove(), 200);
  if (prev && prev.isConnected) prev.focus({ preventScroll: true });
  if (!silent && history.state && history.state.sheet) history.back();
  return true;
}
export const sheetOpen = () => !!openSheet;
addEventListener('popstate', () => { if (openSheet) closeSheet(true); });
addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

export function ask(title, text, yes, { danger = false, no = 'Отмена' } = {}) {
  return new Promise((res) => {
    let answered = false;
    const done = (v) => { if (!answered) { answered = true; res(v); } };
    sheet((close) => [h('h3', {}, title), text && h('p', { class: 'muted' }, text), h('div', { class: 'btns' }, btn(no, () => { done(false); close(); }), btn(yes, () => { done(true); close(); }, { kind: danger ? 'danger' : 'main' }))], { label: title });
    const t = setInterval(() => { if (!openSheet) { clearInterval(t); done(false); } }, 150);
  });
}
export const when = (t) => {
  const d = new Date(t), n = new Date(), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const k = Math.round((day(n) - day(d)) / 86400000), hm = d.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  return k === 0 ? `сегодня, ${hm}` : k === 1 ? `вчера, ${hm}` : k === -1 ? 'завтра' : d.toLocaleDateString('ru', { day: 'numeric', month: 'long' });
};
