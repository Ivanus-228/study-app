// Экраны. Каждый возвращает { title, el, back, actions, fab, live, onLeave }.
import { h, add, btn, iconBtn, icon, caps, card, muted, row, segmented, stepper, progress, empty, toast, sheet, ask, when } from './ui.js';
import { inline, block } from './rich.js';
import { all, get, kv, setKv, tx } from './db.js';
import { plural, DAY, APP_VERSION } from './util.js';
import { answerStatus, dueCards, reviewCard, checkTask, weakSkills, requestCourse, requestLessons, requestTest, retryFailed, lessonKey, leaseActive, INTERVALS, validateScene } from './store.js';
import { sync, plan, askBackground, RULES } from './sync.js';
import { taskView, chip, photoStrip, verdictLine, correctText } from './task-view.js';
import { runSetup, testState, guessOwner, TOKEN_LINK, defaultExpiry } from './setup.js';
import { exportAll, readBackup, importAll, share, pasteAnswer } from './data.js';
import { settings, saveSettings, THEMES, readingControls } from './settings.js';

const go = (p) => { location.hash = p; };
export const load = async () => {
  const [courses, lessons, answers, subs, requests, followups, cards, broken, lease, auth, state] = await Promise.all([all('courses'), all('lessons'), all('answers'), all('submissions'), all('requests'), all('followups'), all('cards'), all('broken'), kv('lease'), kv('auth'), kv('sync_state')]);
  courses.sort((a, b) => a.created_at - b.created_at); lessons.sort((a, b) => a.data.order - b.data.order);
  return { courses, lessons, answers, subs, requests, followups, cards, broken, lease, auth, state };
};
const cName = (c) => (c.data ? c.data.title : c.request ? c.request.subject : 'Курс');
const ofCourse = (d, id) => d.lessons.filter((l) => l.course_id === id);
const nextLesson = (d, id) => ofCourse(d, id).find((l) => !l.done);
const lessonIcon = (l) => ({ circuit: 'chip', function_plot: 'wave', wave: 'wave', layers: 'layers' }[l.data.scene && l.data.scene.type] || (l.data.scene ? 'cube' : 'book'));
const pct = (l) => (l.done ? 1 : Math.min(0.99, l.pct || 0));
const lastBy = (answers) => { const m = new Map(); for (const a of [...answers].sort((x, y) => x.answered_at.localeCompare(y.answered_at))) m.set(`${a.course_id}/${a.lesson_id || 'f'}/${a.task_id}`, a); return m; };
const withStatus = (d, a) => (a ? { ...a, status: a.task.kind === 'open' ? answerStatus(a, d.subs.find((s) => s.id === a.submission_id), d.lease) : a.correct ? 'checked' : 'error' } : null);

function homeworkOf(d) {
  const last = lastBy(d.answers), todo = [], active = new Set(d.courses.filter((c) => !c.paused).map((c) => c.id));
  for (const f of [...d.followups].sort((a, b) => b.created_at - a.created_at)) if (!last.has(`${f.course_id}/f/${f.id}`) && active.has(f.course_id)) todo.push({ task: f.task, course_id: f.course_id, lesson_id: null, from: 'из разбора' });
  for (const l of d.lessons) if ((l.done || l.pct > 0.02) && active.has(l.course_id)) for (const t of l.data.homework) if (!last.has(`${l.course_id}/${l.id}/${t.id}`)) todo.push({ task: t, course_id: l.course_id, lesson_id: l.id, from: l.data.title });
  return todo;
}

/* ---------- Состояние связи одной строкой ---------- */

export async function linkLine(d) {
  const p = await plan(), waiting = d.subs.filter((s) => s.state === 'sent'), queue = d.subs.filter((s) => s.state === 'queue').length;
  const n = p.count + queue, st = d.state || {}, left = d.auth && d.auth.expires ? Math.ceil((Date.parse(d.auth.expires) - Date.now()) / DAY) : null;
  if (!d.auth) return { warn: n > 0, ic: 'nocloud', text: n ? `Ждут отправки: ${n}. Связь с Claude не настроена` : 'Связь с Claude не настроена', to: '#/connect' };
  if (st.kind === 'auth' && !st.ok) return { warn: true, ic: 'warn', text: 'Токен не работает. Ответы в сохранности, нужен новый токен', to: '#/connect' };
  if (left !== null && left <= 14) return { warn: true, ic: 'warn', text: left <= 0 ? 'Срок токена вышел. Создай новый' : `Токен закончится через ${left} ${plural(left, 'день', 'дня', 'дней')}`, to: '#/connect' };
  const late = waiting.find((s) => Date.now() - s.sent_at > RULES.late);
  if (late) return { warn: true, ic: 'clock', text: 'Claude долго не отвечает', to: '#/reviews' };
  if (!st.ok && st.kind === 'offline') return { ic: 'nocloud', text: n ? `Нет сети. Сохранено ответов и просьб: ${n}` : 'Нет сети. Уроки работают и так', to: '#/reviews' };
  if (st.ok === false && st.kind !== 'offline') return { warn: true, ic: 'warn', text: st.message, to: '#/reviews' };
  if (waiting.some((s) => leaseActive(d.lease) && d.lease.submission_ids.includes(s.id))) return { ic: 'clock', text: 'Claude проверяет прямо сейчас', to: '#/reviews' };
  if (waiting.length) return { ic: 'cloud', text: 'Отправлено, ждём Claude', to: '#/reviews' };
  if (n) return { ic: 'clock', text: p.until ? `Сохранено: ${n}. Уйдёт примерно в ${new Date(p.until).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' })}` : `Сохранено: ${n}. Скоро отправлю`, to: '#/reviews' };
  return { ic: 'cloud', text: st.last_ok ? `Всё отправлено. Связь была ${when(st.last_ok)}` : 'Связь настроена', to: '#/connect' };
}
const lineEl = (l) => h('button', { type: 'button', class: `line ${l.warn ? 'warn' : ''}`, onclick: () => go(l.to) }, icon(l.ic), h('span', {}, l.text));

/* ---------- Сегодня ---------- */

const cover = (l, big) => h('div', { class: `cover ${l.data.order % 2 ? '' : 'b'}` }, icon(lessonIcon(l)), h('span', {}, `УРОК ${l.data.order}`), h('em', {}, h('i', { style: { width: `${pct(l) * 100}%` } })), big);
const tile = (l) => h('button', { type: 'button', class: 'tile', onclick: () => go(`#/lesson/${l.course_id}/${l.id}`) }, cover(l), h('b', {}, l.data.title), h('small', {}, l.done ? 'пройден' : l.pct > 0.02 ? `${Math.round(pct(l) * 100)}%` : `${l.data.minutes} мин`));

export async function today() {
  const d = await load(), el = h('div', {});
  el.append(lineEl(await linkLine(d)));
  const open = d.courses.filter((c) => !c.paused);
  const cur = [...d.lessons].filter((l) => !l.done && open.some((c) => c.id === l.course_id)).sort((a, b) => (b.opened_at || 0) - (a.opened_at || 0) || a.data.order - b.data.order)[0];
  if (cur) {
    const c = d.courses.find((x) => x.id === cur.course_id), list = ofCourse(d, cur.course_id), done = list.filter((l) => l.done).length;
    el.append(h('button', { type: 'button', class: 'card cont', onclick: () => go(`#/lesson/${cur.course_id}/${cur.id}`) }, cover(cur), h('div', {}, h('span', { class: 'k' }, cur.opened_at ? 'Продолжить' : 'Начать'), h('b', {}, cur.data.title), h('small', {}, `${cName(c)} · ${cur.data.minutes} мин`), progress(pct(cur)), h('small', {}, `${Math.round(pct(cur) * 100)}% урока · пройдено ${done} из ${list.length}`))));
  }
  const due = dueCards(d.cards).length, todo = homeworkOf(d).length, fresh = d.answers.filter((a) => a.review && !a.seen).length;
  el.append(h('div', { class: 'trio' }, [['Повторить', due, '#/repeat'], ['Домашка', todo, '#/homework'], ['Разборы', fresh, '#/reviews']].map(([t, n, to]) => h('button', { type: 'button', onclick: () => go(to) }, h('b', {}, n), h('span', {}, t)))));
  for (const c of open) {
    const list = ofCourse(d, c.id);
    if (list.length) el.append(caps(cName(c), h('button', { type: 'button', onclick: () => go(`#/course/${c.id}`) }, 'Весь курс')), h('div', { class: 'grid' }, list.filter((l, i) => !l.done || i >= list.length - 6).slice(0, 9).map(tile)));
    else el.append(caps(cName(c)), pendingCard(d, c));
  }
  if (!d.courses.length) el.append(empty('book', 'Курсов пока нет', 'Добавь предмет, и Claude составит программу.', btn('Новый курс', () => go('#/new-course'), { kind: 'main', ic: 'plus' })));
  const last = await kv('last_export');
  if (d.answers.length > 10 && Date.now() - (last || d.answers[0] && Date.parse(d.answers[0].answered_at)) > 14 * DAY) el.append(caps('Копия данных'), h('div', { class: 'rows' }, row('Сохранить копию в файл', '', () => go('#/data'), { ic: 'download', sub: 'Прошло больше двух недель' })));
  return { title: 'Сегодня', el, fab: true, live: true };
}
function pendingCard(d, c) {
  const r = d.requests.find((x) => x.type === 'new_course' && x.course_id === c.id), sub = r && d.subs.find((s) => s.id === r.submission_id);
  if (r && r.error) return card(h('h3', {}, 'Claude не смог составить курс'), muted(r.error), h('div', { class: 'btns' }, btn('Попросить ещё раз', async () => { await retryFailed(r.submission_id); sync('button'); }, { kind: 'main' })));
  return card(h('h3', {}, c.data ? 'Программа готова, уроки пишутся' : 'Claude составляет программу'), muted(!d.auth ? 'Заявка сохранена на телефоне. Она уйдёт, когда настроишь связь.' : sub && sub.issue ? 'Заявка отправлена. Уроки появятся здесь сами.' : 'Заявка сохранена и уйдёт, как только появится сеть.'), !d.auth && h('div', { class: 'btns' }, btn('Настроить связь', () => go('#/connect'), { kind: 'main' })));
}

/* ---------- Урок ---------- */

export async function lesson(course_id, id) {
  const l = await get('lessons', lessonKey(course_id, id));
  if (!l) return { title: 'Урок', back: '#/today', el: empty('book', 'Этого урока нет на телефоне', 'Возможно, он ещё не загрузился.') };
  const d = await load(), L = l.data, last = lastBy(d.answers), views = [], tasks = [];
  const list = ofCourse(d, course_id), at = list.findIndex((x) => x.id === id), nxt = list[at + 1];
  const mark = (patch) => tx('lessons', 'readwrite', async (s) => { const o = await s.lessons.get(l.key); if (o) await s.lessons.put({ ...o, ...patch }); });
  await mark({ opened_at: Date.now() });
  const el = h('article', { class: 'read' }), secs = [];
  const sec = (name) => { const s = h('h2', { class: 'sec', id: `sec-${secs.length}` }, name); secs.push([name, s]); el.append(s); };
  const task = (t, n, scope) => { const v = taskView(t, { course_id, lesson_id: id, n, scope, last: withStatus(d, last.get(`${course_id}/${id}/${t.id}`)), onAnswer: (a) => { if (a.task.kind === 'open') { askBackground(); setTimeout(() => sync('tick'), RULES.quiet + 2000); } } }); tasks.push(v); return v; };

  const pool = d.cards.filter((c) => !c.done && c.course_id === course_id && c.task.kind !== 'open' && c.lesson_id !== id).sort((a, b) => a.due_at - b.due_at).slice(0, 3);
  if (l.salvaged || d.broken.some((b) => b.course_id === course_id && b.lesson_id === id && !b.scene)) el.append(brokenNote(d.broken.find((b) => b.course_id === course_id && b.lesson_id === id), course_id, id, l.salvaged ? 'Часть урока пришла с ошибкой. Показываю всё, что удалось прочитать.' : 'Пришла новая версия урока с ошибкой. Показываю прошлую, она целая.'));
  if (pool.length && !l.done) {
    sec('Вспомни'); const box = h('div', {}, h('p', { class: 'muted' }, 'Короткий возврат к тому, что раньше не получилось. Можно пропустить.'));
    pool.forEach((c) => box.append(recallCard(c))); el.append(box);
  }
  el.append(h('h1', {}, L.title), L.goal && h('p', { class: 'goal' }, inline(L.goal)));
  secs.push(['Объяснение', el.lastElementChild]);
  el.append(...L.explanation.map(block).filter(Boolean));
  if (L.example) {
    sec('Пример с решением'); el.append(h('p', {}, inline(L.example.prompt)));
    const box = h('div', {}); let k = 0; const total = L.example.steps.length;
    const more = btn('Показать первый шаг', () => { const s = L.example.steps[k++]; if (s) box.append(h('div', { class: 'step' }, h('b', {}, k), h('div', {}, inline(s.text), s.why && h('small', {}, inline(s.why))))); if (k >= total) { if (L.example.answer) box.append(h('p', {}, h('strong', {}, 'Ответ: '), inline(L.example.answer))); more.remove(); } else more.lastElementChild.textContent = 'Следующий шаг'; });
    el.append(box, more); if (!total) more.click();
  }
  if (L.scene) {
    sec('Посмотри сам');
    const errs = validateScene(L.scene);
    if (errs.length) el.append(h('div', { class: 'scene' }, h('div', { class: 'stage' }, h('div', { class: 'load' }, typeof L.scene.fallback_text === 'string' && L.scene.fallback_text ? L.scene.fallback_text : 'Данные сцены пришли с ошибкой.')), h('div', { class: 'sbody' }, h('p', { class: 'muted' }, 'Сцена не открылась, остальной урок работает.'), askFix(course_id, id, d.broken))));
    else { const slot = h('div', { class: 'scene' }, h('div', { class: 'stage' })); el.append(slot); lazyScene(slot, L.scene, views); }
  }
  if (L.mistakes.length) { sec('Частые ошибки'); L.mistakes.forEach((m) => el.append(h('div', { class: 'mist' }, h('p', { class: 'no' }, h('b', {}, 'Неверно: '), inline(m.wrong)), h('p', {}, inline(m.why)), h('p', { class: 'yes' }, h('b', {}, 'Верно: '), inline(m.right))))); }
  if (L.quiz.length) { sec('Мини-тест'); L.quiz.forEach((t, i) => el.append(task(t, i + 1))); }
  if (L.homework.length) { sec('Домашка'); L.homework.forEach((t, i) => el.append(task(t, i + 1))); }
  if (L.summary.length) { sec('Главное'); el.append(h('ul', {}, L.summary.map((s) => h('li', {}, inline(s))))); }
  const end = h('div', { class: 'btns' });
  const paintEnd = () => end.replaceChildren(...[!l.done && btn('Урок пройден', async () => { l.done = true; await mark({ done: true, done_at: Date.now(), pct: 1 }); paintEnd(); toast('Отлично. Ошибки вернутся в повторении'); sync('tick'); }, { kind: 'main', ic: 'check' }), l.done && nxt && btn(`Дальше: ${nxt.data.title}`, () => go(`#/lesson/${course_id}/${nxt.id}`), { kind: 'main' }), l.done && !nxt && btn('На главный экран', () => go('#/today'), { kind: 'main' })].filter(Boolean));
  paintEnd(); el.append(end);

  // Место в уроке помним долей высоты: шрифт можно менять.
  let t = 0; const frac = () => { const H = document.documentElement.scrollHeight - innerHeight; return H > 0 ? Math.min(1, scrollY / H) : 0; };
  const savePos = () => { t = 0; const f = frac(); return mark({ pos: f, ...(l.done ? {} : { pct: Math.max(l.pct || 0, f) }) }); };
  const onScroll = () => { if (!t) t = setTimeout(savePos, 600); };
  return {
    title: L.title, back: '#/today', el, pill: true,
    actions: [iconBtn('menu', 'Содержание урока', () => sheet((close) => [h('h3', {}, 'В этом уроке'), secs.map(([n, s]) => row(n, '', () => { close(); setTimeout(() => s.scrollIntoView({ block: 'start' }), 220); }))], { label: 'Содержание' })), iconBtn('aa', 'Настройки чтения', () => sheet(() => readingControls(), { label: 'Настройки чтения' }))],
    onShow: () => { if (l.pos > 0.01) scrollTo(0, l.pos * (document.documentElement.scrollHeight - innerHeight)); else scrollTo(0, 0); addEventListener('scroll', onScroll, { passive: true }); },
    onHide: () => Promise.all([t ? savePos() : null, ...tasks.map((v) => v.flush && v.flush())]),
    onLeave: () => { removeEventListener('scroll', onScroll); if (t) { clearTimeout(t); } tasks.forEach((v) => v.flush && v.flush()); views.forEach((v) => v.destroy()); },
    onData: async () => { const n = await load(), m = lastBy(n.answers); for (const v of tasks) { const a = m.get(`${course_id}/${id}/${v.id.slice(5)}`), c = v.querySelector('.ans-head .chip'); if (a && c) c.replaceWith(chip(withStatus(n, a).status)); } },
  };
}
function askFix(course_id, id, broken) {
  const b = broken.find((x) => x.course_id === course_id && x.lesson_id === id);
  if (b && b.newer) return h('p', { class: 'muted' }, 'Нужно обновить приложение.');
  if (b && b.asked) return h('p', { class: 'muted' }, 'Просьба исправить уже отправлена.');
  const w = h('div', { class: 'btns' }, btn('Попросить исправить', async () => { await requestLessons(course_id, { reason: 'repair', repair_lessons: [id] }); if (b) await tx('broken', 'readwrite', (s) => s.broken.put({ ...b, asked: true })); w.replaceChildren(h('p', { class: 'muted' }, 'Просьба сохранена. Claude перепишет урок.')); sync('button'); }, { ic: 'repeat' }));
  return w;
}
const brokenNote = (b, course_id, id, text) => h('div', { class: 'task' }, h('p', {}, text), askFix(course_id, id, b ? [b] : []));

function lazyScene(slot, scene, views) {
  const io = new IntersectionObserver(async (e) => {
    if (!e.at(-1).isIntersecting) return;
    io.disconnect();
    try { const { SceneView } = await import('./scenes.js'); if (!slot.isConnected) return; const v = new SceneView(scene, { eco: settings().eco }); views.push(v); slot.replaceWith(v.el); }
    catch { slot.querySelector('.stage').replaceChildren(h('div', { class: 'load' }, scene.fallback_text || 'Сцена не открылась.')); }
  }, { rootMargin: '300px' });
  io.observe(slot);
}

/* ---------- Карточка повторения ---------- */

function recallCard(c, onDone) {
  const box = h('div', { class: 'task' }), t = c.task;
  const finish = async (right) => { await reviewCard(c.id, right); };
  const show = (right, mine) => { box.replaceChildren(h('div', { class: 'q' }, inline(t.prompt)), verdictLine(right ? 'correct' : 'wrong'), mine && h('p', { class: 'muted' }, `Твой ответ: ${mine}. Верный: ${correctText(t)}`), t.solution && h('div', { class: 'sol' }, inline(t.solution)), h('p', { class: 'muted' }, right ? (c.box >= INTERVALS.length - 1 ? 'Пять верных повторов подряд. Карточка ушла.' : `Вернётся через ${INTERVALS[c.box + 1]} ${plural(INTERVALS[c.box + 1], 'день', 'дня', 'дней')}.`) : 'Вернётся завтра.'), onDone && h('div', { class: 'btns' }, btn('Дальше', onDone, { kind: 'main' }))); };
  if (t.kind === 'open') {
    add(box, [h('div', { class: 'q' }, inline(t.prompt)), h('p', { class: 'muted' }, 'Ответь про себя или на бумаге, потом сравни.'), btn('Показать ответ', (e) => { e.currentTarget.replaceWith(h('div', {}, h('div', { class: 'sol' }, inline(t.solution)), h('div', { class: 'btns' }, btn('Не вспомнил', async () => { await finish(false); show(false); }), btn('Вспомнил', async () => { await finish(true); show(true); }, { kind: 'main' })))); })]);
    return box;
  }
  let val = t.kind === 'choice' ? [] : ''; const say = h('p', { class: 'muted', role: 'alert' });
  const check = async () => { const r = (t.kind === 'choice' ? val.length : String(val).trim()) ? checkTask(t, val) : null; if (r === null) { say.textContent = t.kind === 'choice' ? 'Выбери вариант.' : 'Напиши ответ.'; return; } await finish(r); show(r, r ? null : t.kind === 'choice' ? val.map((i) => t.options[i]).join('; ') : val); };
  const body = h('div', {});
  if (t.kind === 'choice') { const many = t.answer.correct.length > 1, paint = () => body.replaceChildren(...t.options.map((o, i) => h('button', { type: 'button', class: `opt ${many ? 'sq' : ''} ${val.includes(i) ? 'sel' : ''}`, onclick: () => { val = many ? (val.includes(i) ? val.filter((x) => x !== i) : [...val, i]) : [i]; paint(); } }, h('span', { class: 'dot' }), h('span', {}, inline(o))))); paint(); }
  else body.append(h('div', { class: 'withunit' }, h('input', { type: 'text', 'aria-label': 'Ответ', inputmode: t.kind === 'number' ? 'decimal' : 'text', autocomplete: 'off', oninput: (e) => { val = e.target.value; }, onkeydown: (e) => { if (e.key === 'Enter') check(); } }), t.answer.unit && h('b', {}, t.answer.unit)));
  add(box, [h('div', { class: 'q' }, inline(t.prompt)), body, say, h('div', { class: 'btns' }, btn('Проверить', check, { kind: 'main' }))]);
  return box;
}
export async function repeat() {
  const d = await load(), due = dueCards(d.cards), el = h('div', {}), total = due.length;
  const next = () => {
    const c = due.shift();
    if (!c) { const soon = d.cards.filter((x) => !x.done && x.due_at > Date.now()).sort((a, b) => a.due_at - b.due_at)[0]; el.replaceChildren(empty('repeat', total ? 'На сегодня всё' : 'Повторять пока нечего', soon ? `Следующая карточка вернётся ${when(soon.due_at)}.` : 'Сюда попадают задания, в которых была ошибка. Они возвращаются через 1, 3, 7, 16 и 35 дней.')); return; }
    const l = d.lessons.find((x) => x.course_id === c.course_id && x.id === c.lesson_id);
    el.replaceChildren(caps(`Осталось: ${due.length + 1}`), recallCard(c, next), l ? h('div', { class: 'rows' }, row('Открыть урок', '', () => go(`#/lesson/${c.course_id}/${c.lesson_id}`), { sub: l.data.title, ic: 'book' })) : '');
    scrollTo(0, 0);
  };
  next();
  return { title: 'Повторение', el };
}

/* ---------- Домашка ---------- */

export async function homework(tab = 'todo') {
  const d = await load(), el = h('div', {}), box = h('div', {}), todo = homeworkOf(d);
  const paint = (t) => {
    if (t === 'todo') box.replaceChildren(...(todo.length ? [h('div', { class: 'rows' }, todo.map((x) => row(inline(x.task.prompt), '', () => go(`#/task/${x.course_id}/${x.lesson_id || 'f'}/${x.task.id}`), { ic: x.task.kind === 'open' ? (x.task.allow_photo ? 'camera' : 'pencil') : 'check', sub: `${x.from} · ${x.task.kind === 'open' ? 'проверит Claude' : 'проверка сразу'}` })))] : [empty('pencil', 'Всё решено', d.lessons.length ? 'Домашка появляется, когда открываешь урок.' : 'Сначала нужен курс.')]));
    else {
      const done = d.answers.filter((a) => (a.task.kind === 'open' || /^[hf]/.test(a.task_id))).sort((a, b) => b.answered_at.localeCompare(a.answered_at)).slice(0, 80);
      box.replaceChildren(...(done.length ? [h('div', { class: 'rows' }, done.map((a) => { const s = withStatus(d, a); return row(inline(a.task.prompt), a.task.kind === 'open' ? chip(s.status) : chip(a.correct ? 'checked' : 'error', a.correct ? 'верно' : 'ошибка'), () => go(a.task.kind === 'open' ? `#/answer/${a.id}` : `#/task/${a.course_id}/${a.lesson_id || 'f'}/${a.task_id}`), { sub: when(a.answered_at) }); }))] : [empty('inbox', 'Пока ничего не сдано', 'Здесь будут все твои ответы.')]));
    }
  };
  paint(tab); el.append(segmented([['todo', `Решить: ${todo.length}`], ['done', 'Сдано']], tab, paint, 'Список'), h('div', { style: { height: '12px' } }), box);
  return { title: 'Домашка', el, fab: true };
}
export async function taskPage(course_id, lid, tid) {
  const d = await load(), l = lid === 'f' ? null : d.lessons.find((x) => x.course_id === course_id && x.id === lid), f = lid === 'f' ? d.followups.find((x) => x.id === tid) : null;
  const t = f ? f.task : l && [...l.data.homework, ...l.data.quiz].find((x) => x.id === tid), back = '#/homework';
  if (!t) return { title: 'Задание', back, el: empty('pencil', 'Задание не нашлось', 'Возможно, урок обновился.') };
  const last = withStatus(d, lastBy(d.answers).get(`${course_id}/${lid}/${tid}`)), after = h('div', {});
  const v = taskView(t, { course_id, lesson_id: l ? lid : null, last, onAnswer: async (a) => { if (a.task.kind === 'open') { askBackground(); setTimeout(() => sync('tick'), RULES.quiet + 2000); } const rest = homeworkOf(await load()); after.replaceChildren(h('div', { class: 'btns' }, rest.length ? btn('Следующее задание', () => go(`#/task/${rest[0].course_id}/${rest[0].lesson_id || 'f'}/${rest[0].task.id}`), { kind: 'main' }) : btn('Готово', () => go(back), { kind: 'main' }))); } });
  return { title: f ? 'Новое задание' : 'Домашка', back, el: h('div', {}, v, after, l && h('div', { class: 'rows' }, row('Открыть урок', '', () => go(`#/lesson/${course_id}/${lid}`), { ic: 'book', sub: l.data.title }))), onHide: () => v.flush && v.flush(), onLeave: () => v.flush && v.flush() };
}

/* ---------- Проверка ---------- */

export async function reviews() {
  const d = await load(), el = h('div', {}), p = await plan(), line = await linkLine(d);
  const queue = d.subs.filter((s) => s.state === 'queue'), has = p.count + queue.length;
  el.append(card(h('h3', {}, has ? `Ждут отправки: ${has}` : d.subs.some((s) => s.state === 'sent') ? 'Claude проверяет' : d.subs.length ? 'Всё отправлено' : 'Отправлять пока нечего'), muted(line.text + '.'),
    queue.some((s) => s.error) && muted(queue.find((s) => s.error).error),
    h('div', { class: 'btns' }, d.auth ? btn('Отправить сейчас', async (e) => { const b = e.currentTarget; b.disabled = true; const st = await sync('button'); b.disabled = false; toast(st.ok ? 'Готово: всё отправлено и проверено на новое' : st.message); }, { kind: 'main', ic: 'send' }) : btn('Настроить связь', () => go('#/connect'), { kind: 'main', ic: 'link' }))));
  const late = d.subs.find((s) => s.state === 'sent' && Date.now() - s.sent_at > RULES.late);
  if (late) el.append(card(h('h3', {}, 'Ответа нет больше 12 часов'), muted('Могли кончиться лимиты Pro, или облачная задача выключена. Ответы в сохранности, повторно их слать не нужно.'), h('div', { class: 'btns' }, btn('Открыть задачу', () => open('https://claude.ai/code/routines', '_blank', 'noopener')), btn('Напомнить Claude', async () => { const n = await kv('last_nudge_at'); if (n && Date.now() - n < RULES.nudge) { toast('Напоминать можно раз в 6 часов'); return; } await setKv('last_nudge_at', Date.now()); await requestTest(); const st = await sync('button'); toast(st.ok ? 'Напоминание отправлено' : st.message); }, { kind: 'main' }))));
  el.append(h('div', { class: 'rows' }, row('Поделиться с Claude', '', async () => { const q = queue[0] || (p.count ? null : d.subs.filter((s) => s.state === 'sent').at(-1)); if (!q && !p.count) { toast('Пока нечего отправлять'); return; } try { const r = await share(q); toast({ shared: 'Отправь это в чат Claude, потом вставь его ответ сюда', copied: 'Текст скопирован. Вставь его в чат Claude', cancel: 'Отменено', empty: 'Пока нечего отправлять' }[r]); } catch { toast('Не получилось поделиться'); } }, { ic: 'share', sub: 'Запасной путь через обычный чат' }), row('Вставить разбор', '', pasteSheet, { ic: 'paste', sub: 'Ответ Claude из чата' })));
  const open = d.answers.filter((a) => a.task.kind === 'open').sort((a, b) => (b.reviewed_at || Date.parse(b.answered_at)) - (a.reviewed_at || Date.parse(a.answered_at)));
  if (open.length) el.append(caps('Ответы'), h('div', { class: 'rows' }, open.slice(0, 100).map((a) => row(inline(a.task.prompt), chip(withStatus(d, a).status), () => go(`#/answer/${a.id}`), { sub: a.review ? [{ correct: 'Верно', partial: 'Частично верно', wrong: 'Есть ошибка', unreadable: a.photos.length ? 'Фото не читается' : 'Без оценки' }[a.review.verdict], a.seen ? '' : ' · новый разбор'].join('') : when(a.answered_at) }))));
  const reqs = d.requests.filter((r) => r.type !== 'connection_test').sort((a, b) => b.created_at - a.created_at);
  if (reqs.length) el.append(caps('Просьбы'), h('div', { class: 'rows' }, reqs.slice(0, 20).map((r) => { const s = d.subs.find((x) => x.id === r.submission_id), c = d.courses.find((x) => x.id === r.course_id), st = r.error ? 'error' : r.done ? 'checked' : s && s.issue ? (leaseActive(d.lease) && d.lease.submission_ids.includes(s.id) ? 'checking' : 'sent') : 'saved'; return row(r.type === 'new_course' ? 'Новый курс' : r.payload.reason === 'repair' ? 'Исправить урок' : 'Ещё уроки', chip(st, st === 'checked' ? 'готово' : undefined), r.error ? async () => { if (await ask('Попросить ещё раз?', r.error, 'Отправить заново')) { await retryFailed(r.submission_id); sync('button'); } } : null, { sub: [c && cName(c), r.message].filter(Boolean).join(' · ') }); })));
  if (!open.length && !reqs.length) el.append(empty('inbox', 'Разборов пока нет', 'Сдай развёрнутый ответ или фото тетради, и разбор появится здесь.'));
  return { title: 'Проверка', el, live: true };
}
function pasteSheet() {
  sheet((close) => {
    const ta = h('textarea', { 'aria-label': 'Ответ Claude', placeholder: 'Вставь сюда весь ответ Claude' }), say = muted('');
    return [h('h3', {}, 'Вставить разбор'), ta, say, h('div', { class: 'btns' }, btn('Из буфера', async () => { try { ta.value = await navigator.clipboard.readText(); } catch { say.textContent = 'Телефон не дал доступ к буферу. Нажми на поле и вставь вручную.'; } }, { ic: 'paste' }), btn('Принять', async () => { const r = await pasteAnswer(ta.value); say.textContent = r.text; if (r.ok) { toast(r.text); close(); } }, { kind: 'main' }))];
  }, { label: 'Вставить разбор' });
}
export async function answerPage(id) {
  const a = await get('answers', id);
  if (!a) return { title: 'Разбор', back: '#/reviews', el: empty('inbox', 'Ответ не нашёлся', '') };
  const d = await load(), s = withStatus(d, a), r = a.review, el = h('div', {});
  const box = h('div', { class: 'task' }, h('div', { class: 'q' }, inline(a.task.prompt)), h('div', { class: 'ans-head' }, h('div', {}, a.text ? inline(a.text) : h('span', { class: 'muted' }, 'Ответ на фото')), chip(s.status)), a.photos.length > 0 && await photoStrip(a.photos));
  el.append(box);
  const part = (lab, t) => t && h('div', {}, h('span', { class: 'lab' }, lab), inline(t));
  if (r) {
    box.append(verdictLine(r.verdict, r.score, a.photos.length > 0), h('div', { class: 'sol' }, part('Что верно', r.what_is_right), part('Где ошибка', r.error_location), part('Почему это ошибка', r.error_reason), part('Фото', r.photo_note), part('Верное решение', r.correct_solution)));
    if (r.follow_up) { const f = withStatus(d, lastBy(d.answers).get(`${a.course_id}/f/${r.follow_up.id}`)); el.append(caps('Новое задание'), taskView(r.follow_up, { course_id: a.course_id, lesson_id: null, last: f })); }
    if (!a.seen) await tx('answers', 'readwrite', async (x) => x.answers.put({ ...(await x.answers.get(id)), seen: true }));
  } else {
    if (a.error) box.append(h('p', { class: 'verdict badd' }, icon('warn'), a.error), h('div', { class: 'btns' }, btn('Отправить заново', async () => { await retryFailed(a.submission_id); sync('button'); go('#/reviews'); }, { kind: 'main', ic: 'send' })));
    box.append(h('div', { class: 'sol' }, h('div', {}, h('span', { class: 'lab' }, 'Образец: сравни сам, пока Claude не проверил'), inline(a.task.solution || 'Образца нет'))));
  }
  return { title: 'Разбор', back: '#/reviews', el };
}

/* ---------- Курсы ---------- */

export async function courses() {
  const d = await load(), el = h('div', {}), list = h('div', {});
  const paint = (q = '') => {
    const s = q.trim().toLowerCase();
    if (s) { const hit = d.lessons.filter((l) => (l.data.title + ' ' + l.data.goal + ' ' + JSON.stringify(l.data.explanation)).toLowerCase().includes(s)).slice(0, 30); list.replaceChildren(hit.length ? h('div', { class: 'rows' }, hit.map((l) => row(l.data.title, '', () => go(`#/lesson/${l.course_id}/${l.id}`), { ic: lessonIcon(l), sub: `Урок ${l.data.order}` }))) : empty('search', 'Ничего не нашлось', 'Попробуй другое слово.')); return; }
    list.replaceChildren(...d.courses.map((c) => { const L = ofCourse(d, c.id), done = L.filter((l) => l.done).length; return h('button', { type: 'button', class: 'card', style: { display: 'block', width: '100%' }, onclick: () => go(`#/course/${c.id}`) }, h('h3', {}, cName(c)), muted(c.paused ? 'На паузе' : !c.data ? 'Claude составляет программу' : `Уроков на телефоне: ${L.length}, пройдено: ${done}`), L.length > 0 && progress(done / L.length)); }));
  };
  if (d.lessons.length > 6) el.append(h('input', { type: 'search', placeholder: 'Поиск по урокам', 'aria-label': 'Поиск по урокам', oninput: (e) => paint(e.target.value), style: { 'margin-bottom': '12px' } }));
  paint(); el.append(list, btn('Новый курс', () => go('#/new-course'), { ic: 'plus', cls: 'wide' }));
  return { title: 'Курсы', el };
}
export async function course(id) {
  const d = await load(), c = d.courses.find((x) => x.id === id), el = h('div', {});
  if (!c) return { title: 'Курс', back: '#/courses', el: empty('book', 'Курс не нашёлся', '') };
  const L = ofCourse(d, id), r = c.data;
  if (!r) el.append(pendingCard(d, c));
  else {
    const done = L.filter((l) => l.done).length, weak = weakSkills(d.answers, id);
    el.append(card(muted(r.goal), progress(L.length ? done / L.length : 0), muted(`Пройдено ${done} из ${L.length}. ${r.status === 'finished' ? 'Программа закончена.' : `Claude держит запас: ${r.buffer_target} ${plural(r.buffer_target, 'урок', 'урока', 'уроков')}.`}`)));
    if (weak.length) el.append(caps('Что пока трудно'), h('div', { class: 'rows' }, weak.slice(0, 4).map((w) => row((r.skills.find((s) => s.id === w.skill) || { title: w.skill }).title, `ошибок ${w.wrong} из ${w.total}`))));
    for (const t of r.topics) { const ls = L.filter((l) => l.data.topic_id === t.id); el.append(caps(t.title)); if (t.summary) el.append(h('p', { class: 'muted', style: { margin: '0 6px 10px' } }, t.summary)); if (ls.length) el.append(h('div', { class: 'grid' }, ls.map(tile))); }
    const lost = L.filter((l) => !r.topics.some((t) => t.id === l.data.topic_id)); if (lost.length) el.append(caps('Ещё уроки'), h('div', { class: 'grid' }, lost.map(tile)));
    const bad = d.broken.filter((b) => b.course_id === id && b.lesson_id && !L.some((l) => l.id === b.lesson_id));
    bad.forEach((b) => el.append(card(h('h3', {}, `Урок ${Number(b.lesson_id.slice(2))} пришёл с ошибкой`), muted('Прочитать его не удалось. Остальные уроки работают.'), askFix(id, b.lesson_id, d.broken))));
    el.append(caps('Управление'), h('div', { class: 'rows' }, row('Попросить ещё уроки', '', () => moreSheet(id), { ic: 'plus' }), row(c.paused ? 'Снять с паузы' : 'Поставить на паузу', '', async () => { await tx('courses', 'readwrite', async (s) => s.courses.put({ ...(await s.courses.get(id)), paused: !c.paused })); dispatchEvent(new HashChangeEvent('hashchange')); }, { ic: c.paused ? 'play' : 'pause' })));
  }
  return { title: cName(c), back: '#/courses', el };
}
function moreSheet(id) {
  sheet((close) => { const ta = h('textarea', { 'aria-label': 'Пожелания', placeholder: 'Например: больше практики с конденсаторами' }); return [h('h3', {}, 'Ещё уроки'), muted('Напиши, на что обратить внимание. Можно оставить пустым.'), h('div', { style: { height: '10px' } }), ta, h('div', { class: 'btns' }, btn('Попросить', async () => { await requestLessons(id, { wishes: ta.value.trim() }); close(); askBackground(); const st = await sync('button'); toast(st.ok ? 'Просьба отправлена' : 'Просьба сохранена. Уйдёт, когда появится связь'); }, { kind: 'main' }))]; }, { label: 'Ещё уроки' });
}
export async function newCourse() {
  const f = {}, field = (k, label, el) => { f[k] = el; return h('label', { class: 'field' }, h('span', {}, label), el); }, say = h('p', { class: 'muted', role: 'alert' });
  const inp = (ph) => h('input', { type: 'text', placeholder: ph, maxlength: '200' });
  const el = h('div', {}, card(field('subject', 'Предмет', inp('Например, схемотехника')), field('level', 'Что уже знаешь', inp('С нуля')), field('goal', 'Чему хочешь научиться', inp('Читать схемы и собирать простые самому')), field('deadline', 'К какому сроку, если важно', h('input', { type: 'date' })), field('language', 'Язык уроков', h('select', {}, [['ru', 'Русский'], ['uk', 'Українська'], ['en', 'English']].map(([v, t]) => h('option', { value: v }, t)))), field('buffer_target', 'Сколько уроков держать в запасе', h('select', {}, [5, 6, 7, 8, 9, 10].map((n) => h('option', { value: String(n), selected: n === 7 }, n)))), field('wishes', 'Пожелания', h('textarea', { placeholder: 'Больше примеров из жизни', maxlength: '1000' })), say,
    btn('Составить курс', async () => { const v = Object.fromEntries(Object.entries(f).map(([k, x]) => [k, x.value])); if (!v.subject.trim()) { say.textContent = 'Напиши предмет.'; f.subject.focus(); return; } try { await requestCourse(v); } catch (e) { say.textContent = `Не сохранилось: ${e.message}`; return; } askBackground(); sync('button'); go('#/today'); toast(await kv('auth') ? 'Заявка сохранена и отправляется' : 'Заявка сохранена. Чтобы она ушла, настрой связь'); }, { kind: 'main', cls: 'wide' })));
  return { title: 'Новый курс', back: '#/today', el };
}

/* ---------- Сцены ---------- */

export async function scenes() {
  const { EXAMPLES } = await import('./scene-examples.js'), views = [], el = h('div', {}, h('p', { class: 'muted', style: { margin: '0 6px 14px' } }, 'Все виды 3D, которые бывают в уроках. Двигай ползунки и вращай.'));
  for (const s of EXAMPLES) { const slot = h('div', { class: 'scene' }, h('div', { class: 'stage' })); el.append(slot); lazyScene(slot, s, views); }
  return { title: 'Сцены', el, onLeave: () => views.forEach((v) => v.destroy()) };
}

/* ---------- Связь с Claude ---------- */

const STEPS = { token: 'Токен работает', repo: 'Закрытый репозиторий виден', files: 'Файлы и ветки готовы', send: 'Тестовая заявка отправлена', wait: 'Claude ответил' };
export async function connect() {
  const auth = await kv('auth'), el = h('div', {}), f = { owner: (auth && auth.owner) || guessOwner(), repo: (auth && auth.repo) || 'study-data', token: '', expires: (auth && auth.expires) || defaultExpiry() };
  const list = h('ul', { class: 'checks' }), marks = {}, tin = h('input', { type: 'password', autocomplete: 'off', placeholder: 'github_pat_…', 'aria-label': 'Токен' });
  const set = (id, st, text) => { if (!marks[id]) list.append(marks[id] = h('li', {})); marks[id].className = st; marks[id].replaceChildren(icon({ run: 'repeat', ok: 'check', fail: 'x' }[st], st === 'run' ? 'spin' : ''), h('div', {}, STEPS[id], text && h('small', {}, text))); };
  let timer = 0, gone = false;
  const wait = async () => {
    const s = await testState(); if (gone || !s) return;
    if (s.state === 'ok') { set('wait', 'ok', 'Связь работает. Можно закрыть этот экран.'); return; }
    if (s.state === 'fail') { set('wait', 'fail', s.text); return; }
    if (s.sent) { set('send', 'ok'); const old = Date.now() - s.at > 15 * 60000; set('wait', old ? 'fail' : 'run', old ? 'Пятнадцать минут тишины. Открой облачную задачу и посмотри на её текст: он должен начинаться со слов «Ты проверяешь домашку». Если там другое, нажми ниже «Скопировать текст задачи», вставь его вместо старого и запусти задачу. Если текст верный, проверь, что задача включена, видит репозиторий study-data и что не кончились лимиты.' : s.started ? 'Claude начал работу…' : 'Обычно это несколько минут. Экран можно закрыть.'); }
    timer = setTimeout(async () => { await sync('open'); wait(); }, 25000);
  };
  const run = async (token) => {
    list.replaceChildren(); for (const k of Object.keys(marks)) delete marks[k];
    const ok = await runSetup({ ...f, token }, set);
    if (ok) { tin.value = ''; set('wait', 'run', 'Жду ответа. Обычно это несколько минут, экран можно закрыть.'); wait(); }
  };
  const newToken = card(h('h3', {}, auth ? 'Новый токен' : 'Ключ для телефона'), muted('Это пропуск, по которому приложение пишет в твой закрытый репозиторий. Он хранится только на этом телефоне.'),
    h('ol', { class: 'how', style: { 'margin-top': '12px' } }, h('li', {}, 'Нажми «Создать токен». Откроется GitHub, почти всё там уже заполнено.'), h('li', {}, 'В Repository access выбери ', h('b', {}, 'Only select repositories'), ' и отметь ', h('b', {}, f.repo), '.'), h('li', {}, 'Внизу нажми ', h('b', {}, 'Generate token'), ', скопируй ключ и вернись сюда.')),
    h('div', { class: 'btns' }, h('a', { class: 'btn', href: TOKEN_LINK, target: '_blank', rel: 'noopener', style: { 'text-decoration': 'none', color: 'inherit' } }, icon('link'), h('span', {}, 'Создать токен'))),
    h('label', { class: 'field', style: { 'margin-top': '16px' } }, h('span', {}, 'Токен'), tin),
    h('div', { class: 'btns' }, btn('Вставить', async () => { try { tin.value = (await navigator.clipboard.readText()).trim(); if (tin.value) run(tin.value); } catch { toast('Нажми на поле и вставь вручную'); tin.focus(); } }, { ic: 'paste' }), btn('Подключить', () => run(tin.value), { kind: 'main' })),
    h('details', { style: { 'margin-top': '14px' } }, h('summary', { class: 'muted', style: { 'min-height': '44px', 'align-content': 'center' } }, 'Имя репозитория и срок токена'),
      [['owner', 'Имя на GitHub', 'text'], ['repo', 'Закрытый репозиторий', 'text'], ['expires', 'Токен действует до', 'date']].map(([k, t, ty]) => { const i = h('input', { type: ty, autocapitalize: 'off', autocomplete: 'off', oninput: () => { f[k] = i.value; } }); i.value = f[k]; return h('label', { class: 'field' }, h('span', {}, t), i); })));
  if (auth) {
    const st = await kv('sync_state'), bad = st && st.kind === 'auth' && !st.ok;
    el.append(h('div', { class: 'rows' }, row('Репозиторий', `${auth.owner}/${auth.repo}`), row('Токен', `…${auth.token.slice(-4)}`), auth.expires && row('Действует до', new Date(auth.expires).toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' }))));
    if (bad) el.append(card(h('h3', {}, 'Токен больше не работает'), muted('Все ответы на месте. Создай новый токен и вставь его, остальное настраивать не нужно.')), newToken, list);
    else { el.append(card(h('h3', {}, 'Проверка связи'), list, h('div', { class: 'btns' }, btn('Проверить связь', () => run(auth.token), { kind: 'main' }), btn('Заменить токен', (e) => { e.currentTarget.closest('.card').after(newToken); e.currentTarget.remove(); })))); wait(); }
  } else el.append(newToken, card(h('h3', {}, 'Что происходит'), muted('Приложение само проверит доступ, создаст нужные файлы и отправит тестовую заявку.'), list));
  el.append(caps('Облачная задача'), h('div', { class: 'rows' }, row('Открыть задачу Claude', '', () => open('https://claude.ai/code/routines', '_blank', 'noopener'), { ic: 'cloud', sub: 'claude.ai/code/routines' }), row('Скопировать текст задачи', '', async () => { try { await navigator.clipboard.writeText(await (await fetch('docs/TASK.md')).text()); toast('Текст скопирован'); } catch { toast('Не получилось скопировать'); } }, { ic: 'copy', sub: 'Вставь его в инструкции задачи вместо старого' })));
  if (auth) el.append(btn('Отключить и стереть токен', async () => { if (await ask('Стереть токен с телефона?', 'Уроки и ответы останутся. Отправка остановится, пока не вставишь новый токен.', 'Стереть', { danger: true })) { await tx('kv', 'readwrite', async (s) => { await s.kv.del('auth'); await s.kv.del('sync_state'); }); dispatchEvent(new HashChangeEvent('hashchange')); } }, { kind: 'danger', cls: 'wide' }));
  return { title: 'Связь с Claude', el, onLeave: () => { gone = true; clearTimeout(timer); } };
}

/* ---------- Настройки и данные ---------- */

export async function settingsPage(ctx) {
  const s = settings(), est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null, keep = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
  const eco = h('input', { type: 'checkbox', checked: s.eco, 'aria-label': 'Экономия батареи', onchange: () => saveSettings({ eco: eco.checked, ecoAsked: true }) });
  const el = h('div', {}, caps('Чтение'), card(readingControls()), caps('Батарея'), card(h('div', { class: 'setrow', style: { 'flex-wrap': 'nowrap' } }, h('div', {}, 'Экономия батареи', h('p', { class: 'muted' }, '3D загружается только по касанию и стоит на паузе.')), h('label', { class: 'switch' }, eco, h('i', {})))),
    caps('Приложение'), h('div', { class: 'rows' }, row('Работает без сети', ctx.offlineReady() ? 'готово' : 'загружается'), est && row('Занято места', `${(est.usage / 1048576).toFixed(1).replace('.', ',')} МБ`), row('Защита от очистки', keep ? 'включена' : 'нет', keep ? null : async () => { const ok = await navigator.storage.persist(); toast(ok ? 'Телефон не будет удалять данные сам' : 'Chrome пока не разрешил. Установи приложение на главный экран'); }), row('Версия', APP_VERSION, ctx.checkUpdate)),
    h('div', { class: 'rows' }, row('Связь с Claude', '', () => go('#/connect'), { ic: 'link' }), row('Копия данных', '', () => go('#/data'), { ic: 'data' })));
  return { title: 'Настройки', el };
}
export async function dataPage() {
  const last = await kv('last_export'), file = h('input', { type: 'file', accept: '.json,application/json', hidden: true });
  const save = async () => { try { const f = await exportAll(); if (navigator.canShare && navigator.canShare({ files: [f] }) && /Android/i.test(navigator.userAgent)) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } } download(f); toast('Копия сохранена в загрузки'); } catch (e) { toast(e.message); } };
  file.onchange = async () => {
    const f = file.files[0]; file.value = ''; if (!f) return;
    try { const o = readBackup(await f.text()), n = await importAll(o, true); if (!n.added && !n.updated) { toast('В этой копии нет ничего нового'); return; } if (await ask('Загрузить копию?', `Копия от ${when(o.exported_at)}. Добавится: ${n.added}, обновится: ${n.updated}, останется как есть: ${n.kept}. Более новое на телефоне не пострадает.`, 'Загрузить')) { await importAll(o, false); toast('Данные загружены'); } } catch (e) { toast(e.message); }
  };
  const el = h('div', {}, card(h('h3', {}, 'Сохранить копию'), muted(`Уроки, ответы, фото и разборы одним файлом. Токена в нём нет. ${last ? `Прошлая копия: ${when(last)}.` : 'Копий ещё не было.'}`), h('div', { class: 'btns' }, btn('Сохранить в файл', save, { kind: 'main', ic: 'download' }))), card(h('h3', {}, 'Загрузить копию'), muted('Перед загрузкой покажу, что изменится.'), h('div', { class: 'btns' }, btn('Выбрать файл', () => file.click(), { ic: 'data' })), file));
  return { title: 'Копия данных', el };
}
function download(f) { const u = URL.createObjectURL(f), a = h('a', { href: u, download: f.name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000); }

export function plusSheet() {
  sheet((close) => [h('h3', {}, 'Добавить'), row('Новый курс', '', () => { close(); setTimeout(() => go('#/new-course'), 60); }, { ic: 'book', sub: 'Claude составит программу' }), row('Попросить ещё уроки', '', async () => { const c = (await all('courses')).filter((x) => x.data && !x.paused); close(); setTimeout(() => (c.length === 1 ? moreSheet(c[0].id) : go('#/courses')), 260); }, { ic: 'layers' }), row('Сфотографировать решение', '', async () => { const t = homeworkOf(await load()).find((x) => x.task.kind === 'open' && x.task.allow_photo); close(); setTimeout(() => { if (t) go(`#/task/${t.course_id}/${t.lesson_id || 'f'}/${t.task.id}`); else toast('Сейчас нет заданий, где нужно фото'); }, 60); }, { ic: 'camera' })], { label: 'Добавить' });
}
export { THEMES };
