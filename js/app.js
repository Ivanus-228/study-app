// Запуск, маршруты, боковое меню, обновления.
import { h, icon, iconBtn, caps, btn, toast, sheetOpen, ask } from './ui.js';
import { openDb, all, kv, setKv } from './db.js';
import { settings, saveSettings, applySettings } from './settings.js';
import { acceptFile, dueCards } from './store.js';
import { sync } from './sync.js';
import * as V from './views.js';

applySettings();
const app = document.getElementById('app');
let view = null, seq = 0, reg = null, fresh = null, asked = false;

const NAV = [['today', 'clock', 'Сегодня'], ['learn', 'book', 'Урок'], ['homework', 'pencil', 'Домашка'], ['reviews', 'inbox', 'Проверка'], null, ['courses', 'layers', 'Курсы'], ['repeat', 'repeat', 'Повторение'], ['scenes', 'cube', 'Сцены']];
const ctx = { offlineReady: () => !!(navigator.serviceWorker && navigator.serviceWorker.controller), checkUpdate: async () => { if (!reg) { toast('Обновления проверяются в установленном приложении'); return; } try { await reg.update(); toast(reg.waiting || reg.installing ? 'Есть новая версия, загружаю' : 'Стоит последняя версия'); } catch { toast('Нет сети'); } } };

async function route() {
  const my = ++seq, [name = 'today', ...a] = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  drawer(false);
  let v;
  try {
    if (name === 'learn') { const d = await V.load(), l = [...d.lessons].filter((x) => !x.done).sort((x, y) => (y.opened_at || 0) - (x.opened_at || 0) || x.data.order - y.data.order)[0]; location.replace(l ? `#/lesson/${l.course_id}/${l.id}` : '#/courses'); return; }
    v = await ({ today: () => V.today(), lesson: () => V.lesson(...a), homework: () => V.homework(a[0]), task: () => V.taskPage(...a), reviews: () => V.reviews(), answer: () => V.answerPage(a[0]), courses: () => V.courses(), course: () => V.course(a[0]), 'new-course': () => V.newCourse(), repeat: () => V.repeat(), scenes: () => V.scenes(), connect: () => V.connect(), settings: () => V.settingsPage(ctx), data: () => V.dataPage() }[name] || V.today)();
  } catch (e) {
    console.error(e);
    v = { title: 'Не открылось', el: h('div', { class: 'card' }, h('h3', {}, 'Этот экран не открылся'), h('p', { class: 'muted' }, `Данные на месте. ${e.message || e}`), h('div', { class: 'btns' }, btn('На главный экран', () => { location.hash = '#/today'; }, { kind: 'main' }))) };
  }
  if (my !== seq) { if (v.onLeave) v.onLeave(); return; }
  const again = view && view.key === location.hash, y = scrollY;
  if (view && view.onLeave) view.onLeave();
  view = v; v.key = location.hash; v.name = name;
  document.title = `${v.title} · Drift Study`;
  app.replaceChildren(h('header', { class: `top ${v.pill || v.back ? 'pill' : ''}` }, v.back ? iconBtn('back', 'Назад', () => { location.hash = v.back; }) : iconBtn('menu', 'Меню', () => drawer(true)), h('h1', {}, v.title), v.actions), fresh || '', v.el, v.fab ? h('button', { type: 'button', class: 'fab', 'aria-label': 'Добавить', onclick: V.plusSheet }, icon('plus')) : '');
  if (v.onShow) requestAnimationFrame(v.onShow); else scrollTo(0, again ? y : 0);
}
addEventListener('hashchange', route);

/* ---------- Боковое меню ---------- */

const nav = h('nav', { 'aria-label': 'Меню' }), dr = h('div', { class: 'drawer' }, h('div', { class: 'shade', onclick: () => drawer(false) }), nav);
document.body.append(dr);
async function drawer(on) {
  if (!on) { dr.classList.remove('on'); return; }
  const [cards, answers] = await Promise.all([all('cards'), all('answers')]), due = dueCards(cards).length, news = answers.filter((a) => a.review && !a.seen).length;
  const go = (k) => () => { drawer(false); location.hash = `#/${k}`; }, cur = { lesson: 'learn', task: 'homework', answer: 'reviews', course: 'courses' }[view && view.name] || (view && view.name);
  nav.replaceChildren(h('div', { class: 'brand' }, h('img', { src: 'icons/icon-192.png', alt: '' }), 'Drift Study'),
    ...NAV.map((n) => (n ? h('button', { type: 'button', class: `nav ${cur === n[0] ? 'on' : ''}`, onclick: go(n[0]) }, icon(n[1]), n[2], n[0] === 'repeat' && due ? h('i', {}, due) : n[0] === 'reviews' && news ? h('i', {}, news) : '') : caps('Учёба'))),
    h('div', { class: 'gap' }), btn('Связь с Claude', go('connect'), { ic: 'link' }), btn('Настройки', go('settings'), { ic: 'gear' }), btn('Копия данных', go('data'), { ic: 'data' }));
  dr.classList.add('on'); nav.querySelector('.nav.on, .nav').focus({ preventScroll: true });
}
addEventListener('keydown', (e) => { if (e.key === 'Escape') drawer(false); });
let sx = 0, sy = 0;
nav.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
nav.addEventListener('touchend', (e) => { const t = e.changedTouches[0]; if (sx - t.clientX > 60 && Math.abs(t.clientY - sy) < 60) drawer(false); });

/* ---------- Данные изменились ---------- */

let rt = 0;
function refresh() {
  clearTimeout(rt);
  rt = setTimeout(() => { if (!view || sheetOpen() || document.hidden) return; if (view.live) route(); else if (view.onData) view.onData(); }, 250);
}
addEventListener('study', refresh);
try { new BroadcastChannel('study').onmessage = refresh; } catch { /* нет поддержки */ }

const hide = () => { if (view && view.onHide) view.onHide(); };
document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); else { refresh(); sync('open'); } });
addEventListener('pagehide', hide);
addEventListener('online', () => sync('online'));
setInterval(async () => {
  if (document.hidden) return;
  // Раз в минуту, пока есть что отправить или ждём ответа, но не дольше 20 минут подряд.
  const subs = await all('submissions'), w = subs.filter((s) => s.state === 'sent').map((s) => s.sent_at);
  if (!w.length || Date.now() - Math.max(...w) < 20 * 60000 || subs.some((s) => s.state === 'queue')) sync('tick');
}, 60000);

/* ---------- Service worker и обновления ---------- */

function offerUpdate(w) {
  fresh = h('div', { class: 'banner' }, h('span', {}, 'Готова новая версия'), btn('Обновить', async () => { hide(); asked = true; w.postMessage('skip'); }, { kind: 'main' }));
  const top = app.querySelector('.top'); if (top && !app.querySelector('.banner')) top.after(fresh);
}
async function worker() {
  if (!('serviceWorker' in navigator)) return;
  const had = !!navigator.serviceWorker.controller; let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if ((had || asked) && !reloading) { reloading = true; setKv('need_update', false).catch(() => {}).finally(() => location.reload()); } });
  try {
    reg = await navigator.serviceWorker.register('sw.js', { type: 'module', updateViaCache: 'none' });
    const watch = (w) => { if (w) w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w); }); };
    if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
    watch(reg.installing); reg.addEventListener('updatefound', () => watch(reg.installing));
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  } catch (e) { console.warn('sw', e); }
}

// Встроенный курс кладём в базу один раз на версию. Прогресс и ответы не трогаем.
async function seed() {
  try {
    const list = await (await fetch('demo/index.json')).json();
    if (await kv('seed') === list.version) return;
    for (const p of list.files) await acceptFile(p.path, await (await fetch(`demo/${p.file}`)).text());
    await setKv('seed', list.version);
  } catch (e) { console.warn('seed', e); }
}

async function battery() {
  if (!navigator.getBattery || settings().eco || settings().ecoAsked) return;
  const b = await navigator.getBattery();
  if (b.level < 0.2 && !b.charging) { saveSettings({ ecoAsked: true }); if (await ask('Заряда меньше 20%', 'Включить экономию? 3D будет загружаться только по касанию.', 'Включить', { no: 'Не сейчас' })) saveSettings({ eco: true }); }
}

(async () => {
  try { await openDb(); } catch (e) {
    app.replaceChildren(h('div', { class: 'card' }, h('h3', {}, 'Не открылось хранилище'), h('p', { class: 'muted' }, `${e.message || e}. Данные не удалены. Закрой приложение и открой снова.`), h('div', { class: 'btns' }, btn('Попробовать ещё раз', () => location.reload(), { kind: 'main' }))));
    return;
  }
  await seed(); await route(); worker();
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  sync('open'); setTimeout(() => battery().catch(() => {}), 4000);
})();
