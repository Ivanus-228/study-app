// IndexedDB: одна база, пронумерованные миграции.
// Миграция идёт в одной транзакции: если она упала, браузер сам возвращает старую базу целиком.
const NAME = 'study';

export const MIGRATIONS = [
  (db) => { // 1
    db.createObjectStore('kv');
    db.createObjectStore('courses', { keyPath: 'id' });
    db.createObjectStore('lessons', { keyPath: 'key' }).createIndex('course', 'course_id');
    const a = db.createObjectStore('answers', { keyPath: 'id' });
    a.createIndex('submission', 'submission_id');
    a.createIndex('course', 'course_id');
    db.createObjectStore('photos', { keyPath: 'id' });
    db.createObjectStore('requests', { keyPath: 'id' });
    db.createObjectStore('submissions', { keyPath: 'id' });
    db.createObjectStore('results', { keyPath: 'submission_id' });
    db.createObjectStore('followups', { keyPath: 'id' });
    db.createObjectStore('cards', { keyPath: 'id' });
    db.createObjectStore('drafts');
    db.createObjectStore('broken', { keyPath: 'path' });
    db.createObjectStore('shas');
  },
];
export const STORES = ['kv', 'courses', 'lessons', 'answers', 'photos', 'requests', 'submissions', 'results', 'followups', 'cards', 'drafts', 'broken', 'shas'];

let opening = null;
export function openDb() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const rq = indexedDB.open(NAME, MIGRATIONS.length);
    rq.onupgradeneeded = (e) => {
      try { for (let v = e.oldVersion; v < MIGRATIONS.length; v++) MIGRATIONS[v](rq.result, rq.transaction); }
      catch (err) { rq.transaction.abort(); reject(err); }
    };
    rq.onsuccess = () => {
      const db = rq.result;
      db.onversionchange = () => { db.close(); opening = null; };
      db.onclose = () => { opening = null; };
      resolve(db);
    };
    rq.onerror = () => { opening = null; reject(rq.error); };
    rq.onblocked = () => reject(new Error('Закрой другие вкладки приложения и открой его снова'));
  });
  return opening;
}

const wrap = (rq) => new Promise((res, rej) => { rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });

// Успех сообщаем только после oncomplete: до этого запись ещё может не попасть на диск.
export async function tx(stores, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode, mode === 'readwrite' ? { durability: 'strict' } : undefined);
    let out;
    const s = {};
    for (const n of [].concat(stores)) {
      const o = t.objectStore(n);
      s[n] = {
        get: (k) => wrap(o.get(k)), all: () => wrap(o.getAll()), keys: () => wrap(o.getAllKeys()),
        put: (v, k) => wrap(k === undefined ? o.put(v) : o.put(v, k)), del: (k) => wrap(o.delete(k)), clear: () => wrap(o.clear()),
        by: (ix, k) => wrap(o.index(ix).getAll(k)),
      };
    }
    t.oncomplete = () => resolve(out);
    t.onabort = () => reject(t.error || new Error('Запись отменена'));
    t.onerror = () => {};
    Promise.resolve(fn(s)).then((v) => { out = v; }, (e) => { try { t.abort(); } catch { /* уже закрыта */ } reject(e); });
  });
}
export const get = (st, k) => tx(st, 'readonly', (s) => s[st].get(k));
export const all = (st) => tx(st, 'readonly', (s) => s[st].all());
export const by = (st, ix, k) => tx(st, 'readonly', (s) => s[st].by(ix, k));
export const put = (st, v, k) => tx(st, 'readwrite', (s) => s[st].put(v, k));
export const del = (st, k) => tx(st, 'readwrite', (s) => s[st].del(k));
export const kv = (k) => get('kv', k);
export const setKv = (k, v) => put('kv', v, k);

export function storageError(e) {
  if (e && (e.name === 'QuotaExceededError' || /quota/i.test(e.message || ''))) return 'На телефоне кончилось место. Освободи немного памяти и нажми ещё раз: текст остался на экране.';
  return `Не получилось сохранить: ${(e && e.message) || e}. Текст остался на экране, попробуй ещё раз.`;
}
