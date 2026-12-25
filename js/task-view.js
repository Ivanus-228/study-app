// Одно задание на экране: подсказки, черновик, ответ, фото, разбор.
import { h, btn, iconBtn, icon, toast, sheet } from './ui.js';
import { inline } from './rich.js';
import { get, put, del, storageError } from './db.js';
import { saveAnswer, STATUS_TEXT } from './store.js';
import { rnd } from './util.js';

export const chip = (st, text) => h('span', { class: `chip ${st}` }, text || STATUS_TEXT[st]);
const KEEP = 400 * 1024, SIDE = 1800;

// Сжимает фото: поворот по EXIF, без метаданных, до 1800 точек, цель 400 КБ.
export async function shrink(file) {
  let bmp;
  try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch { throw new Error('Это фото не открывается. Сними ещё раз'); }
  let side = SIDE, blob;
  for (const q of [0.82, 0.72, 0.6, 0.5]) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(bmp, 0, 0, c.width, c.height);
    blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
    if (!blob) throw new Error('Не получилось сжать фото');
    if (blob.size <= KEEP) break;
    if (q < 0.75) side = Math.round(side * 0.85);
  }
  bmp.close();
  return blob;
}

const urls = new Map();
export function photoUrl(id, blob) { if (!urls.has(id)) urls.set(id, URL.createObjectURL(blob)); return urls.get(id); }
export async function photoStrip(ids) {
  const out = h('div', { class: 'shots' });
  for (const id of ids) { const p = await get('photos', id); if (p) { const u = photoUrl(id, p.blob); out.append(h('button', { type: 'button', class: 'shot', 'aria-label': 'Открыть фото', onclick: () => sheet((close) => [h('img', { class: 'big', src: u, alt: 'Фото решения' }), h('div', { class: 'btns' }, btn('Закрыть', close))], { label: 'Фото' }) }, h('img', { src: u, alt: 'Фото решения' }))); } }
  return out;
}

const RESULT = { correct: ['check', 'good', 'Верно'], partial: ['bulb', 'mid', 'Частично верно'], wrong: ['x', 'badd', 'Пока неверно'], unreadable: ['camera', 'mid', 'Фото не читается'] };
export function verdictLine(v, score, photos = true) { const [ic, cls, t] = v === 'unreadable' && !photos ? ['bulb', 'mid', 'Без оценки'] : RESULT[v]; return h('div', { class: `verdict ${cls}` }, icon(ic), h('span', {}, t, score !== null && score !== undefined && v !== 'correct' ? `, ${Math.round(score * 100)}%` : '')); }

export function correctText(task) {
  if (task.kind === 'choice') return task.answer.correct.map((i) => task.options[i]).join('; ');
  if (task.kind === 'number') return `${String(task.answer.value).replace('.', ',')}${task.answer.unit ? ' ' + task.answer.unit : ''}`;
  if (task.kind === 'short') return task.answer.accept[0];
  return '';
}

// opts: course_id, lesson_id, last (прошлый ответ), n (номер), onAnswer(answer), again (можно решать снова)
export function taskView(task, opts) {
  const root = h('div', { class: 'task', id: `task-${task.id}` }), key = `${opts.scope || ''}${opts.course_id}/${opts.lesson_id || 'f'}/${task.id}`;
  const head = () => [h('div', { class: 'q' }, opts.n && h('b', {}, `${opts.n}. `), inline(task.prompt))];
  let hints = 0;
  const hintBox = h('div', {});
  const hintBtn = task.hints.length ? btn('Подсказка', () => { hintBox.append(h('div', { class: 'hint' }, inline(task.hints[hints++]))); if (hints >= task.hints.length) hintBtn.disabled = true; }, { ic: 'bulb' }) : null;

  function done(a) {
    root.replaceChildren(...head());
    if (task.kind === 'open') {
      root.append(h('div', { class: 'ans-head' }, h('div', {}, a.text ? inline(a.text) : h('span', { class: 'muted' }, 'Ответ на фото')), chip(a.status || 'saved')));
      if (a.photos.length) photoStrip(a.photos).then((s) => root.append(s));
      root.append(h('div', { class: 'sol' }, h('div', {}, h('span', { class: 'lab' }, 'Образец: сравни сам, пока Claude не проверил'), inline(task.solution || 'Образца нет')), task.rubric.length > 0 && h('div', {}, h('span', { class: 'lab' }, 'Что должно быть в ответе'), h('ul', {}, task.rubric.map((r) => h('li', {}, inline(r)))))));
      return;
    }
    if (task.kind === 'choice') root.append(...task.options.map((o, i) => h('div', { class: `opt ${task.answer.correct.length > 1 ? 'sq' : ''} ${a.choice.includes(i) ? 'sel' : ''} ${task.answer.correct.includes(i) ? 'good' : a.choice.includes(i) ? 'badd' : ''}` }, h('span', { class: 'dot' }), h('span', {}, inline(o)))));
    root.append(verdictLine(a.correct ? 'correct' : 'wrong'));
    if (task.kind !== 'choice') root.append(h('p', { class: 'muted' }, 'Твой ответ: ', a.text, a.correct ? '' : `. Верный: ${correctText(task)}`));
    if (task.solution) root.append(h('div', { class: 'sol' }, h('div', {}, inline(task.solution))));
    if (opts.again !== false && !a.correct) root.append(h('div', { class: 'btns' }, btn('Решить ещё раз', () => { edit(); }, { ic: 'repeat' })));
  }

  function edit() {
    const say = h('p', { class: 'muted', role: 'alert' });
    hintBox.replaceChildren(); hints = 0; if (hintBtn) hintBtn.disabled = false;
    let draft = { text: '', choice: [], photos: [] }, t = 0, busy = false;
    const flush = () => { clearTimeout(t); t = 0; return put('drafts', { ...draft }, key).catch(() => {}); };
    const later = () => { clearTimeout(t); t = setTimeout(flush, 500); };
    root.flush = () => (t ? flush() : null);
    const go = btn(task.kind === 'open' ? 'Сдать на проверку' : 'Проверить', submit, { kind: 'main' });
    async function submit() {
      if (busy) return;
      if (task.kind === 'choice' && !draft.choice.length) { say.textContent = 'Выбери вариант.'; return; }
      if (task.kind !== 'choice' && !draft.text.trim() && !draft.photos.length) { say.textContent = 'Сначала напиши ответ.'; return; }
      busy = true; go.disabled = true; clearTimeout(t); t = 0;
      try {
        const a = await saveAnswer({ course_id: opts.course_id, lesson_id: opts.lesson_id, task, text: draft.text.trim(), choice: draft.choice, photos: draft.photos, draftKey: key });
        if (!a) { say.textContent = 'Нужно число. Можно с запятой, точкой или дробью, например 3/4.'; return; }
        done(a); opts.onAnswer && opts.onAnswer(a);
      } catch (e) { say.textContent = storageError(e); }
      finally { busy = false; go.disabled = false; }
    }
    let body;
    if (task.kind === 'choice') {
      const many = task.answer.correct.length > 1;
      const paint = () => body.replaceChildren(many && h('p', { class: 'muted' }, 'Верных вариантов несколько.') || '', ...task.options.map((o, i) => h('button', { type: 'button', class: `opt ${many ? 'sq' : ''} ${draft.choice.includes(i) ? 'sel' : ''}`, 'aria-pressed': String(draft.choice.includes(i)), onclick: () => { draft.choice = many ? (draft.choice.includes(i) ? draft.choice.filter((x) => x !== i) : [...draft.choice, i]) : [i]; paint(); later(); } }, h('span', { class: 'dot' }), h('span', {}, inline(o)))));
      body = h('div', {}); paint(); body.paint = paint;
    } else if (task.kind === 'open') {
      const ta = h('textarea', { 'aria-label': 'Твой ответ', placeholder: 'Напиши своими словами', oninput: () => { draft.text = ta.value; later(); } });
      const shots = h('div', { class: 'shots' });
      const paint = () => { ta.value = draft.text; shots.replaceChildren(...draft.photos.map((p, i) => h('div', { class: 'shot' }, h('img', { src: photoUrl(p.id, p.blob), alt: `Фото ${i + 1}` }), iconBtn('x', 'Убрать фото', () => { draft.photos.splice(i, 1); paint(); flush(); })))); };
      const pick = async (e) => {
        const files = [...e.target.files]; e.target.value = '';
        for (const f of files) {
          if (draft.photos.length >= 4) { toast('К одному ответу можно приложить 4 фото'); break; }
          try {
            const p = { id: 'p_' + rnd(12), blob: await shrink(f) };
            const keep = files.length > 1 || await new Promise((res) => { let ok = false; sheet((close) => [h('h3', {}, 'Текст читается?'), h('img', { class: 'big', src: photoUrl(p.id, p.blob), alt: 'Снятое фото' }), h('div', { class: 'btns' }, btn('Переснять', () => { res(false); ok = true; close(); }), btn('Да, приложить', () => { res(true); ok = true; close(); }, { kind: 'main' }))], { label: 'Проверь фото' }); const w = setInterval(() => { if (ok || !document.querySelector('.veil.on')) { clearInterval(w); if (!ok) res(false); } }, 200); });
            if (keep) { draft.photos.push(p); paint(); await flush(); }
          } catch (err) { toast(err.message || storageError(err)); }
        }
      };
      const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true, onchange: pick }), gal = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: pick });
      body = h('div', {}, ta, task.allow_photo && [shots, cam, gal, h('div', { class: 'btns' }, btn('Снять тетрадь', () => cam.click(), { ic: 'camera' }), btn('Из галереи', () => gal.click(), { ic: 'image' }))]); body.paint = paint;
    } else {
      const inp = h('input', { type: 'text', inputmode: task.kind === 'number' ? 'decimal' : 'text', autocomplete: 'off', 'aria-label': 'Ответ', placeholder: task.kind === 'number' ? 'Число' : 'Ответ', oninput: () => { draft.text = inp.value; later(); }, onkeydown: (e) => { if (e.key === 'Enter') submit(); } });
      body = h('div', { class: 'withunit' }, inp, task.kind === 'number' && task.answer.unit && h('b', {}, task.answer.unit)); body.paint = () => { inp.value = draft.text; };
    }
    root.replaceChildren(...head(), body, hintBox, say, h('div', { class: 'btns' }, hintBtn, go));
    get('drafts', key).then((d) => { if (d && !t && !draft.text && !draft.choice.length && !draft.photos.length) { draft = { text: '', choice: [], photos: [], ...d }; body.paint(); } }).catch(() => {});
  }
  opts.last ? done(opts.last) : edit();
  return root;
}
export const dropDraft = (key) => del('drafts', key);
