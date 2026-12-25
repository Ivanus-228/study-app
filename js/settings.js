// Вид и чтение. Хранится в localStorage, чтобы тема включалась до загрузки базы.
import { h, segmented, stepper } from './ui.js';

export const THEMES = [['space', 'Космос', '#0B0E1C', '#E8EAF8'], ['night', 'Ночь', '#000000', '#C9C9CF'], ['sepia', 'Сепия', '#F3E9D2', '#3A2D1A'], ['day', 'День', '#FFFFFF', '#171A2B']];
const FONTS = { serif: "'Noto Serif',serif", book: "Literata,serif", sans: 'Roboto,sans-serif', mono: "'Roboto Mono',monospace" };
const DEF = { theme: 'space', font: 'serif', size: 17, line: 1.6, width: 640, align: 'justify', eco: false, ecoAsked: false };
let cur = null;
export function settings() { if (!cur) { try { cur = { ...DEF, ...JSON.parse(localStorage.getItem('look') || '{}') }; } catch { cur = { ...DEF }; } } return cur; }
export function applySettings() {
  const s = settings(), r = document.documentElement, t = THEMES.find((x) => x[0] === s.theme) || THEMES[0];
  r.dataset.theme = t[0];
  for (const [k, v] of [['--read-font', FONTS[s.font] || FONTS.serif], ['--read-size', `${s.size}px`], ['--read-line', s.line], ['--read-width', `${s.width}px`], ['--read-align', s.align]]) r.style.setProperty(k, v);
  const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t[0] === 'day' ? '#F5F6FB' : t[2];
}
export function saveSettings(p) { cur = { ...settings(), ...p }; try { localStorage.setItem('look', JSON.stringify(cur)); } catch { /* без памяти настройки живут до закрытия */ } applySettings(); }

export function readingControls() {
  const s = settings(), box = h('div', { class: 'themes' });
  const paint = () => box.replaceChildren(...THEMES.map(([k, t, bg, fg]) => h('button', { type: 'button', class: settings().theme === k ? 'on' : '', 'aria-pressed': String(settings().theme === k), style: { background: bg, color: fg }, onclick: () => { saveSettings({ theme: k }); paint(); } }, t)));
  paint();
  const line = (t, el) => h('div', { class: 'setrow' }, h('span', {}, t), el);
  return h('div', {}, box,
    line('Шрифт', segmented([['serif', 'Антиква'], ['book', 'Книжный'], ['sans', 'Гротеск'], ['mono', 'Моно']], s.font, (v) => saveSettings({ font: v }), 'Шрифт')),
    line('Размер', stepper(s.size, { min: 13, max: 28, step: 1, fmt: (v) => `${v} px`, label: 'Размер' }, (v) => saveSettings({ size: v }))),
    line('Интерлиньяж', stepper(s.line, { min: 1.2, max: 2.2, step: 0.1, fmt: (v) => v.toFixed(1), label: 'Интерлиньяж' }, (v) => saveSettings({ line: v }))),
    line('Ширина строки', stepper(s.width, { min: 320, max: 760, step: 40, label: 'Ширина строки' }, (v) => saveSettings({ width: v }))),
    line('Выравнивание', segmented([['left', 'Влево'], ['justify', 'По ширине']], s.align, (v) => saveSettings({ align: v }), 'Выравнивание')));
}
