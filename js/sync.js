// Отправка и получение. Одна дорога для страницы и service worker, под общим замком.
import { tx, all, get, kv, setKv } from './db.js';
import { APP_VERSION, newSubmissionId, nowIso, gitSha, utf8, toBase64, sleep } from './util.js';
import { GitHub, GhError } from './github.js';
import { acceptFile, applyResult, changed, ensureBuffer, weakSkills } from './store.js';
import { validate } from '../protocol/validate.mjs';

const MIN = 60000, HOUR = 60 * MIN;
export const RULES = { quiet: 3 * MIN, between: 20 * MIN, hold: 6 * HOUR, late: 12 * HOUR, nudge: 6 * HOUR, maxPhotos: 12 };
export const auth = () => kv('auth');
export const client = async () => { const a = await auth(); return a && a.token ? new GitHub(a) : null; };

/* ---------- Сборка отправки ---------- */

// Можно ли собирать новую отправку сейчас. Возвращает { go, until, count }.
export async function plan({ force = false, now = Date.now() } = {}) {
  const [answers, requests, subs, last] = await Promise.all([all('answers'), all('requests'), all('submissions'), kv('last_build_at')]);
  const open = answers.filter((a) => a.task.kind === 'open' && !a.submission_id && !a.error);
  const reqs = requests.filter((r) => !r.submission_id && !r.error);
  const count = open.length + reqs.length;
  if (!count) return { go: false, count, until: null };
  if (force || reqs.some((r) => r.immediate)) return { go: true, count, until: null };
  const times = [...open.map((a) => Date.parse(a.answered_at)), ...reqs.map((r) => r.created_at)];
  let until = Math.max(...times) + (open.length ? RULES.quiet : 0);
  if (last) until = Math.max(until, last + RULES.between);
  if (subs.some((s) => s.state === 'queue' || s.state === 'sent')) until = Math.max(until, Math.min(...times) + RULES.hold);
  return { go: now >= until, count, until: now >= until ? null : until };
}

// Одной транзакцией замораживает ответы и просьбы в отправку с новым ID.
export async function buildSubmission(now = Date.now()) {
  return tx(['answers', 'requests', 'submissions', 'courses', 'lessons', 'kv'], 'readwrite', async (s) => {
    const answers = await s.answers.all(), requests = await s.requests.all();
    const waiting = answers.filter((a) => a.task.kind === 'open' && !a.submission_id && !a.error).sort((a, b) => a.answered_at.localeCompare(b.answered_at));
    const reqs = requests.filter((r) => !r.submission_id && !r.error).sort((a, b) => a.created_at - b.created_at);
    const open = [];
    let n = 0;
    for (const a of waiting) { if (open.length && n + a.photos.length > RULES.maxPhotos) break; open.push(a); n += a.photos.length; }
    if (!open.length && !reqs.length) return null;
    const local = answers.filter((a) => a.task.kind !== 'open' && !a.reported);
    const id = newSubmissionId(now), items = [], photos = [];
    let hw = null;
    if (open.length || local.length) {
      hw = 'i1';
      items.push({
        item_id: hw, type: 'homework',
        answers: open.map((a) => ({
          answer_id: a.id, course_id: a.course_id, lesson_id: a.lesson_id, task_id: a.task_id,
          task_snapshot: { kind: a.task.kind, prompt: a.task.prompt, skill: a.task.skill, rubric: a.task.rubric || [] },
          text: a.text, answered_at: a.answered_at,
          photos: a.photos.map((pid) => { const name = `photo-${String(photos.length + 1).padStart(2, '0')}.jpg`; photos.push({ name, photo_id: pid, uploaded: false }); return name; }),
        })),
        local_attempts: local.map((a) => ({ course_id: a.course_id, lesson_id: a.lesson_id, task_id: a.task_id, correct: a.correct, answer: a.task.kind === 'choice' ? a.choice.map((i) => a.task.options[i]).join('; ') : a.text, answered_at: a.answered_at })),
      });
    }
    for (const r of reqs) {
      r.item_id = `i${items.length + 1}`;
      items.push({ item_id: r.item_id, type: r.type, ...(r.course_id ? { course_id: r.course_id } : {}), ...r.payload });
    }
    const lessons = await s.lessons.all();
    const progress = (await s.courses.all()).filter((c) => c.data).map((c) => ({
      course_id: c.id, done_lessons: lessons.filter((l) => l.course_id === c.id && l.done).map((l) => l.id).sort(), weak_skills: weakSkills(answers, c.id),
    }));
    const retry = [...new Set([...open, ...reqs].map((x) => x.retry_of).filter(Boolean))];
    const body = { schema_version: 1, kind: 'submission', id, created_at: nowIso(now), app_version: APP_VERSION, retry_of: retry[0] || null, progress, items };
    const bad = validate(body);
    if (bad.length) throw new Error(`Отправка не прошла проверку: ${bad[0].path}: ${bad[0].msg}`);
    for (const a of open) { a.submission_id = id; await s.answers.put(a); }
    for (const a of local) { a.reported = true; await s.answers.put(a); }
    for (const r of reqs) { r.submission_id = id; await s.requests.put(r); }
    const sub = { id, created_at: now, json: JSON.stringify(body), photos, json_uploaded: false, hw_item: hw, answer_ids: open.map((a) => a.id), state: 'queue', issue: null, sent_at: null, error: null, tries: 0, retry_at: 0 };
    await s.submissions.put(sub);
    await s.kv.put(now, 'last_build_at');
    return { ...sub, more: waiting.length > open.length };
  });
}

/* ---------- Отправка ---------- */

const patchSub = (id, p) => tx('submissions', 'readwrite', async (s) => { const o = { ...(await s.submissions.get(id)), ...p }; await s.submissions.put(o); return o; });

async function upload(gh, path, bytes, message) {
  const b64 = toBase64(bytes), sha = await gitSha(bytes);
  for (let i = 0; ; i++) {
    try { await gh.putFile(path, 'inbox', b64, message); return; }
    catch (e) {
      if (e.kind !== 'invalid' && e.kind !== 'conflict') throw e;
      const there = await gh.fileSha(path, 'inbox');
      if (there === sha) return; // прошлая попытка дошла, просто ответ потерялся
      if (there) { await gh.putFile(path, 'inbox', b64, message, there); return; }
      if (i >= 4) throw e;
      await sleep(400 * 2 ** i);
    }
  }
}

export const issueTitle = (id) => `[study] ${id}`;
export async function sendSubmission(gh, sub) {
  const dir = `inbox/${sub.id}`;
  for (const p of sub.photos) {
    if (p.uploaded) continue;
    const ph = await get('photos', p.photo_id);
    if (!ph) throw new GhError('local', 'На телефоне не нашлось фото из этой отправки');
    await upload(gh, `${dir}/${p.name}`, new Uint8Array(await ph.blob.arrayBuffer()), `Фото ${p.name}`);
    p.uploaded = true;
    await patchSub(sub.id, { photos: sub.photos });
  }
  if (!sub.json_uploaded) {
    await upload(gh, `${dir}/submission.json`, utf8(sub.json), `Отправка ${sub.id}`);
    sub = await patchSub(sub.id, { json_uploaded: true });
  }
  const title = issueTitle(sub.id);
  let issue = await gh.findIssue(title);
  if (!issue) {
    const ptr = { schema_version: 1, kind: 'issue_pointer', submission_id: sub.id, branch: 'inbox', path: `${dir}/submission.json`, files: ['submission.json', ...sub.photos.map((p) => p.name)] };
    issue = await gh.createIssue(title, JSON.stringify(ptr));
  }
  await tx('submissions', 'readwrite', async (s) => {
    const o = await s.submissions.get(sub.id);
    await s.submissions.put({ ...o, issue, sent_at: Date.now(), state: o.state === 'queue' ? 'sent' : o.state, error: null, tries: 0, retry_at: 0 });
  });
  changed();
}

/* ---------- Получение ---------- */

const WANT = /^(courses\/c_[a-z0-9]{10}\/course\.json|courses\/c_[a-z0-9]{10}\/lessons\/l_\d{3}\.json|results\/s_\d{8}T\d{6}Z_[a-z0-9]{6}\.json|state\/lease\.json)$/;
const rank = (p) => (p.endsWith('course.json') ? 0 : p.includes('/lessons/') ? 1 : p.startsWith('results/') ? 2 : 3);

export async function receive(gh) {
  const head = await gh.branchSha('claude/data');
  if (!head) throw new GhError('setup', 'В закрытом репозитории нет ветки claude/data. Пройди мастер настройки ещё раз');
  if (head === await kv('remote_commit')) return { files: 0 };
  const files = await gh.tree(head);
  if (!files.has('state/lease.json')) { await setKv('lease', null); await tx('shas', 'readwrite', (s) => s.shas.del('state/lease.json')); }
  const mine = new Set((await all('submissions')).map((s) => s.id));
  let n = 0;
  for (const path of [...files.keys()].filter((p) => WANT.test(p)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))) {
    const sha = files.get(path);
    if (path.startsWith('results/') && !mine.has(path.slice(8, -5))) continue;
    if (await get('shas', path) === sha) continue;
    const r = await acceptFile(path, new TextDecoder().decode(await gh.blob(sha)), sha);
    // Файл новее приложения не отмечаем: после обновления он должен скачаться снова.
    if (r !== 'newer') await tx('shas', 'readwrite', (s) => s.shas.put(sha, path));
    n++; changed();
  }
  await setKv('remote_commit', (await kv('need_update')) ? null : head);
  return { files: n };
}

/* ---------- Общий запуск ---------- */

const backoff = (n) => Math.min(30 * MIN, 30000 * 2 ** n) * (0.8 + Math.random() * 0.4);

async function pass(reason) {
  const gh = await client();
  if (!gh) return { ok: false, kind: 'setup', message: 'Связь с Claude ещё не настроена' };
  const force = reason === 'button', hold = await kv('rate_until');
  if (hold && hold > Date.now()) return { ok: false, kind: 'rate', message: 'GitHub просит подождать', until: hold };
  await ensureBuffer();
  let firstError = null;
  const send = async (sub) => {
    try { await sendSubmission(gh, sub); return true; }
    catch (e) {
      const k = e.kind || 'local', tries = (sub.tries || 0) + 1;
      if (k === 'rate') await setKv('rate_until', e.until);
      await patchSub(sub.id, { tries, retry_at: Date.now() + backoff(tries - 1), error: k === 'offline' ? null : e.message });
      firstError ||= e;
      if (k === 'local') return true; // с другими отправками всё может быть в порядке
      return false;
    }
  };
  let alive = true;
  for (const sub of (await all('submissions')).filter((s) => s.state === 'queue').sort((a, b) => a.created_at - b.created_at)) {
    if (reason === 'tick' && sub.retry_at > Date.now()) { alive = false; break; }
    if (!(await send(sub))) { alive = false; break; }
  }
  while (alive && (await plan({ force })).go) {
    const sub = await buildSubmission();
    if (!sub) break;
    changed();
    alive = await send(sub);
    if (!sub.more) break;
  }
  if (firstError && !['local', 'forbidden'].includes(firstError.kind)) throw firstError;
  await receive(gh);
  if (firstError) throw firstError;
  return { ok: true };
}

let running = null;
// reason: open, online, button, tick, bg
export function sync(reason = 'tick') {
  if (running) return reason === 'button' ? running.then(() => sync('button')) : running;
  running = navigator.locks.request('study-sync', reason === 'button' ? {} : { ifAvailable: true }, async (lock) => {
    if (!lock) return { ok: true, busy: true };
    let st;
    try { st = await pass(reason); }
    catch (e) { st = { ok: false, kind: e.kind || 'local', message: e.message, detail: e.detail || '', area: e.area || null, until: e.until || null }; }
    st.at = Date.now();
    if (st.ok) st.last_ok = st.at; else st.last_ok = ((await kv('sync_state')) || {}).last_ok || null;
    await setKv('sync_state', st);
    changed('sync');
    return st;
  }).finally(() => { running = null; });
  return running;
}

export async function askBackground() {
  try { const r = await navigator.serviceWorker.ready; if (r.sync) await r.sync.register('study-queue'); } catch { /* браузер не умеет: отправим при открытии */ }
}
export { applyResult };
