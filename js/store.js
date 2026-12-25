// Правила учёбы поверх базы. Без DOM: модуль нужен и странице, и service worker.
import { tx, all, get, kv, setKv } from './db.js';
import { DAY, nowIso, newAnswerId, newCourseId, rnd } from './util.js';
import { validate, validateBlock, validateTask, validateScene, MAX_BYTES, PROTOCOL_VERSION } from '../protocol/validate.mjs';

export const DEMO_ID = 'c_demo000001';
export const INTERVALS = [1, 3, 7, 16, 35];
export const lessonKey = (c, l) => `${c}/${l}`;

let channel = null;
export function changed(type = 'changed', extra = {}) {
  try { channel ||= new BroadcastChannel('study'); channel.postMessage({ type, ...extra }); } catch { /* старый браузер */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('study', { detail: { type, ...extra } }));
}

/* ---------- Проверка точных ответов ---------- */

export function parseNumber(text) {
  const s = String(text).trim().replace(/[\s\u00a0\u202f]/g, '').replace(/[−–—]/g, '-').replace(/,/g, '.');
  const f = s.match(/^([+-]?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/);
  if (f) return Number(f[2]) === 0 ? NaN : Number(f[1]) / Number(f[2]);
  return /^[+-]?(\d+(\.\d*)?|\.\d+)(e[+-]?\d+)?$/i.test(s) ? Number(s) : NaN;
}
const norm = (s) => String(s).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim().replace(/[.!]+$/, '');
// true, false или null (ответ невозможно разобрать, например буквы вместо числа)
export function checkTask(task, value) {
  if (task.kind === 'choice') {
    const a = [...value].sort((x, y) => x - y), b = [...task.answer.correct].sort((x, y) => x - y);
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }
  if (task.kind === 'number') {
    let v = String(value).trim();
    const u = task.answer.unit;
    if (u && v.toLowerCase().endsWith(u.toLowerCase())) v = v.slice(0, -u.length);
    const n = parseNumber(v);
    return Number.isNaN(n) ? null : Math.abs(n - task.answer.value) <= task.answer.tolerance + 1e-9 * Math.max(1, Math.abs(task.answer.value));
  }
  if (task.kind === 'short') return !norm(value) ? null : task.answer.accept.some((x) => norm(x) === norm(value));
  return null;
}
export function answerText(a) {
  if (a.task.kind === 'choice') return (a.choice || []).map((i) => a.task.options[i]).join('; ');
  return a.text || '';
}

/* ---------- Ответы и повторение ---------- */

export const cardId = (course_id, lesson_id, task_id) => `${course_id}/${lesson_id || 'f'}/${task_id}`;
async function failCard(s, a, now) {
  const id = cardId(a.course_id, a.lesson_id, a.task.id);
  const old = await s.cards.get(id);
  await s.cards.put({ ...(old || { id, created_at: now }), course_id: a.course_id, lesson_id: a.lesson_id, task: a.task, skill: a.task.skill, box: 0, due_at: now + DAY, done: false });
}

// Сохраняет ответ, его фото и карточку повторения одной транзакцией.
export async function saveAnswer({ course_id, lesson_id, task, text = '', choice = [], photos = [], draftKey, now = Date.now() }) {
  const correct = task.kind === 'open' ? null : checkTask(task, task.kind === 'choice' ? choice : text);
  if (task.kind !== 'open' && correct === null) return null;
  const a = {
    id: newAnswerId(), course_id, lesson_id, task_id: task.id, task, text, choice, photos: [], correct,
    answered_at: nowIso(now), submission_id: null, reported: false, review: null, error: null,
  };
  await tx(['answers', 'photos', 'cards', 'drafts', 'followups'], 'readwrite', async (s) => {
    for (const p of photos) { await s.photos.put({ id: p.id, blob: p.blob, answer_id: a.id }); a.photos.push(p.id); }
    await s.answers.put(a);
    if (correct === false) await failCard(s, a, now);
    if (draftKey) await s.drafts.del(draftKey);
    const f = !lesson_id && await s.followups.get(task.id);
    if (f) await s.followups.put({ ...f, answered: true });
  });
  changed();
  return a;
}

export async function reviewCard(id, right, now = Date.now()) {
  await tx('cards', 'readwrite', async (s) => {
    const c = await s.cards.get(id);
    if (!c) return;
    if (!right) { c.box = 0; c.due_at = now + DAY; }
    else if (c.box >= INTERVALS.length - 1) c.done = true;
    else { c.box += 1; c.due_at = now + INTERVALS[c.box] * DAY; }
    c.last_at = now;
    await s.cards.put(c);
  });
  changed();
}
export const dueCards = (cards, now = Date.now()) => cards.filter((c) => !c.done && c.due_at <= now).sort((a, b) => a.due_at - b.due_at);

export function weakSkills(answers, course_id) {
  const m = new Map();
  for (const a of answers) {
    if (a.course_id !== course_id) continue;
    const v = a.review ? a.review.verdict : a.correct === null ? null : a.correct ? 'correct' : 'wrong';
    if (!v || v === 'unreadable') continue;
    const k = m.get(a.task.skill) || { skill: a.task.skill, wrong: 0, total: 0 };
    k.total++; if (v !== 'correct') k.wrong++;
    m.set(a.task.skill, k);
  }
  return [...m.values()].filter((k) => k.wrong > 0).sort((a, b) => b.wrong / b.total - a.wrong / a.total || b.wrong - a.wrong).slice(0, 8);
}

/* ---------- Курсы и просьбы ---------- */

export async function requestCourse(r) {
  const id = newCourseId(), now = Date.now();
  const request = { subject: r.subject.trim(), level: r.level.trim(), goal: r.goal.trim(), deadline: r.deadline || null, language: r.language, buffer_target: Number(r.buffer_target) || 7, wishes: r.wishes.trim() };
  await tx(['courses', 'requests'], 'readwrite', async (s) => {
    await s.courses.put({ id, data: null, request, created_at: now, demo: false, paused: false });
    await s.requests.put({ id: 'r_' + rnd(10), type: 'new_course', course_id: id, payload: { request }, created_at: now, immediate: true, submission_id: null, done: false, error: null });
  });
  changed();
  return id;
}
export async function requestLessons(course_id, { reason = 'student_request', wishes = '', repair_lessons = [] } = {}) {
  await tx('requests', 'readwrite', (s) => s.requests.put({
    id: 'r_' + rnd(10), type: 'more_lessons', course_id, payload: { reason, wishes, repair_lessons }, created_at: Date.now(),
    immediate: reason !== 'buffer_low', submission_id: null, done: false, error: null,
  }));
  changed();
}
export async function requestTest() {
  const echo = rnd(4);
  await tx('requests', 'readwrite', (s) => s.requests.put({ id: 'r_' + rnd(10), type: 'connection_test', course_id: null, payload: { echo }, created_at: Date.now(), immediate: true, submission_id: null, done: false, error: null }));
  changed();
  return echo;
}
// Мало непрочитанных уроков: просим ещё, но не чаще раза в 12 часов и не вдогонку к прошлой просьбе.
export async function ensureBuffer(now = Date.now()) {
  const [courses, lessons, requests] = await Promise.all([all('courses'), all('lessons'), all('requests')]);
  for (const c of courses) {
    if (c.demo || !c.data || c.paused || c.data.status !== 'active') continue;
    if (lessons.filter((l) => l.course_id === c.id && !l.done).length >= 5) continue;
    if (requests.some((r) => r.course_id === c.id && !r.done && !r.error)) continue;
    if (now - (c.last_buffer_at || 0) < 12 * 3600000) continue;
    await tx('courses', 'readwrite', async (s) => s.courses.put({ ...(await s.courses.get(c.id)), last_buffer_at: now }));
    await requestLessons(c.id, { reason: 'buffer_low' });
  }
}

/* ---------- Приём файлов ---------- */

const SOFT = /^lesson\.(scene|skills|topic_id|quiz\[\d+\]\.skill$|homework\[\d+\]\.skill$)/;

// Из испорченного урока достаём всё, что можно прочитать.
export function salvageLesson(o) {
  if (!o || typeof o !== 'object' || !/^l_\d{3}$/.test(o.id) || !/^c_[a-z0-9]{10}$/.test(o.course_id)) return null;
  const list = (v) => (Array.isArray(v) ? v : []), str = (v) => (typeof v === 'string' ? v : '');
  const L = {
    schema_version: 1, kind: 'lesson', id: o.id, course_id: o.course_id, topic_id: str(o.topic_id), order: Number.isFinite(o.order) ? o.order : Number(o.id.slice(2)), rev: Number.isInteger(o.rev) ? o.rev : 1,
    title: str(o.title) || `Урок ${Number(o.id.slice(2))}`, goal: str(o.goal), minutes: Number.isFinite(o.minutes) ? o.minutes : 20,
    skills: list(o.skills).filter((s) => typeof s === 'string'), summary: list(o.summary).filter((s) => typeof s === 'string'),
    explanation: list(o.explanation).filter((b) => !validateBlock(b).length),
    example: null, scene: null,
    mistakes: list(o.mistakes).filter((m) => m && ['wrong', 'why', 'right'].every((k) => typeof m[k] === 'string')),
    quiz: list(o.quiz).filter((t) => !validateTask(t, /^q\d+$/).length), homework: list(o.homework).filter((t) => !validateTask(t, /^h\d+$/).length),
  };
  const e = o.example;
  if (e && typeof e.prompt === 'string' && Array.isArray(e.steps)) L.example = { prompt: e.prompt, answer: str(e.answer), steps: e.steps.filter((s) => s && typeof s.text === 'string').map((s) => ({ text: s.text, why: str(s.why) })) };
  if (o.scene) L.scene = o.scene;
  return L.explanation.length || L.example || L.quiz.length || L.homework.length ? L : null;
}

const describe = (errs) => errs.slice(0, 5).map((e) => (e.path ? `${e.path}: ${e.msg}` : e.msg));

export async function putCourse(o, sha = null) {
  await tx('courses', 'readwrite', async (s) => {
    const old = await s.courses.get(o.id);
    if (old && old.data && old.data.rev > o.rev) return;
    await s.courses.put({ created_at: Date.now(), demo: false, paused: false, request: null, ...old, id: o.id, data: o, sha });
  });
}
export async function putLesson(o, { salvaged = false, sha = null } = {}) {
  await tx('lessons', 'readwrite', async (s) => {
    const key = lessonKey(o.course_id, o.id), old = await s.lessons.get(key);
    if (old && !old.salvaged && old.data.rev > o.rev) return;
    await s.lessons.put({ added_at: Date.now(), done: false, ...old, key, course_id: o.course_id, id: o.id, data: o, salvaged, sha });
  });
}

// Проверяет и раскладывает один файл. Возвращает 'ok', 'soft', 'salvaged', 'kept', 'bad', 'newer' или 'skip'.
export async function acceptFile(path, text, sha = null) {
  const breakIt = async (why, extra = {}) => {
    const m = path.match(/^courses\/([^/]+)\/lessons\/([^/.]+)\.json$/);
    await tx('broken', 'readwrite', (s) => s.broken.put({ path, sha, why: [].concat(why), at: Date.now(), course_id: m ? m[1] : null, lesson_id: m ? m[2] : null, asked: false, ...extra }));
  };
  let o;
  if (text.length > MAX_BYTES) { await breakIt('Файл слишком большой'); return 'bad'; }
  try { o = JSON.parse(text); } catch { o = null; }
  if (o && typeof o === 'object' && Number(o.schema_version) > PROTOCOL_VERSION) { await setKv('need_update', true); await breakIt('Файл создан для более новой версии приложения', { newer: true }); return 'newer'; }
  const m = path.match(/^courses\/([^/]+)\/lessons\/([^/.]+)\.json$/);
  if (m) {
    const course = await get('courses', m[1]);
    const errs = o ? validate(o, { kind: 'lesson', course: course && course.data }) : [{ path: '', msg: 'Файл оборван или это не JSON' }];
    if (o && (o.id !== m[2] || o.course_id !== m[1])) errs.push({ path: 'lesson.id', msg: 'не совпадает с именем файла' });
    const hard = errs.filter((e) => !SOFT.test(e.path));
    if (!hard.length) {
      await putLesson(o, { sha });
      if (errs.some((e) => e.path.startsWith('lesson.scene'))) { await breakIt(describe(errs), { scene: true }); return 'soft'; }
      await tx('broken', 'readwrite', (s) => s.broken.del(path));
      return 'ok';
    }
    await breakIt(describe(hard));
    if (await get('lessons', lessonKey(m[1], m[2]))) return 'kept';
    const L = o && o.id === m[2] && o.course_id === m[1] ? salvageLesson(o) : null;
    if (L) { await putLesson(L, { salvaged: true, sha }); return 'salvaged'; }
    return 'bad';
  }
  const kind = path.startsWith('courses/') ? 'course' : path.startsWith('results/') ? 'result' : 'lease';
  const errs = o ? validate(o, { kind }) : [{ path: '', msg: 'Файл оборван или это не JSON' }];
  if (errs.length) { await breakIt(describe(errs)); return 'bad'; }
  await tx('broken', 'readwrite', (s) => s.broken.del(path));
  if (kind === 'course') await putCourse(o, sha);
  if (kind === 'result') return applyResult(o, 'github');
  if (kind === 'lease') await setKv('lease', o);
  return 'ok';
}

// Раскладывает разбор по ответам. Повторный вызов ничего не удваивает.
export async function applyResult(o, via) {
  const now = Date.now();
  const out = await tx(['results', 'submissions', 'answers', 'followups', 'cards', 'requests'], 'readwrite', async (s) => {
    const sub = await s.submissions.get(o.submission_id);
    if (!sub) return 'unknown';
    const old = await s.results.get(o.submission_id);
    if (old && old.data.complete) {
      if (JSON.stringify(old.data) === JSON.stringify(o)) return 'same';
      await s.results.put({ ...old, extra: { data: o, via, at: now } });
      return 'extra';
    }
    await s.results.put({ submission_id: o.submission_id, data: o, via, at: now });
    const mine = await s.answers.by('submission', o.submission_id);
    const reqs = (await s.requests.all()).filter((r) => r.submission_id === o.submission_id);
    const itemOf = (id) => o.items.find((i) => i.item_id === id);
    const reviews = new Map(o.items.filter((i) => i.type === 'homework' && i.status === 'done').flatMap((i) => i.reviews.map((r) => [r.answer_id, r])));
    const hwItem = itemOf(sub.hw_item);
    for (const a of mine) {
      const r = reviews.get(a.id);
      if (r) {
        const first = !a.review;
        a.review = r; a.reviewed_at = now; a.error = null;
        if (r.follow_up) {
          const f = await s.followups.get(r.follow_up.id);
          if (!f) await s.followups.put({ id: r.follow_up.id, task: r.follow_up, course_id: a.course_id, answer_id: a.id, created_at: now, answered: false });
        }
        if (first && (r.verdict === 'wrong' || r.verdict === 'partial')) await failCard(s, { ...a, task: r.follow_up || a.task, lesson_id: r.follow_up ? null : a.lesson_id }, now);
      } else if (o.complete) a.error = o.error ? o.error.message : hwItem && hwItem.status === 'error' ? hwItem.message : 'Claude не вернул разбор этого ответа';
      await s.answers.put(a);
    }
    for (const r of reqs) {
      const it = itemOf(r.item_id);
      if (o.error) r.error = o.error.message;
      else if (it && it.status === 'error') r.error = it.message || 'Claude не смог выполнить просьбу';
      else if (o.complete || it) { r.done = true; r.message = it ? it.message : ''; if (it && it.echo !== undefined) r.echo_ok = it.echo === r.payload.echo; }
      await s.requests.put(r);
    }
    if (o.complete) { sub.state = o.error ? 'failed' : 'done'; sub.error = o.error ? o.error.message : null; sub.done_at = now; await s.submissions.put(sub); }
    return 'ok';
  });
  changed();
  return out;
}

// «Отправить заново» после ошибки: те же ответы уйдут новой отправкой.
export async function retryFailed(submission_id) {
  await tx(['answers', 'requests'], 'readwrite', async (s) => {
    for (const a of await s.answers.by('submission', submission_id)) if (a.error) { a.error = null; a.retry_of = submission_id; a.submission_id = null; await s.answers.put(a); }
    for (const r of await s.requests.all()) if (r.submission_id === submission_id && r.error) { r.error = null; r.retry_of = submission_id; r.submission_id = null; r.immediate = true; await s.requests.put(r); }
  });
  changed();
}

export const leaseActive = (lease, now = Date.now()) => !!lease && Date.parse(lease.expires_at) > now;
export function answerStatus(a, sub, lease) {
  if (a.error) return 'error';
  if (!sub || sub.state === 'queue') return 'saved';
  if (sub.state === 'done') return a.review ? 'checked' : 'error';
  if (sub.state === 'failed') return 'error';
  return a.review || (leaseActive(lease) && lease.submission_ids.includes(sub.id)) ? 'checking' : 'sent';
}
export const STATUS_TEXT = { saved: 'сохранено', sent: 'отправлено', checking: 'проверяется', checked: 'проверено', error: 'ошибка' };
export { kv, validateScene };
