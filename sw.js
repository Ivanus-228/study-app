// Файлы приложения для работы без сети. VERSION и FILES пишет tools/pack.mjs.
import { sync } from './js/sync.js';

const VERSION = '88f2cbf05e4f';
const FILES = ["./","app.css","manifest.webmanifest","js/app.js","js/data.js","js/db.js","js/github.js","js/rich.js","js/scene-examples.js","js/scenes.js","js/settings.js","js/setup.js","js/store.js","js/sync.js","js/task-view.js","js/ui.js","js/util.js","js/views.js","vendor/fonts/literata-cyrillic-wght-italic.woff2","vendor/fonts/literata-cyrillic-wght-normal.woff2","vendor/fonts/literata-latin-ext-wght-italic.woff2","vendor/fonts/literata-latin-ext-wght-normal.woff2","vendor/fonts/literata-latin-wght-italic.woff2","vendor/fonts/literata-latin-wght-normal.woff2","vendor/fonts/noto-serif-cyrillic-wght-italic.woff2","vendor/fonts/noto-serif-cyrillic-wght-normal.woff2","vendor/fonts/noto-serif-latin-ext-wght-italic.woff2","vendor/fonts/noto-serif-latin-ext-wght-normal.woff2","vendor/fonts/noto-serif-latin-wght-italic.woff2","vendor/fonts/noto-serif-latin-wght-normal.woff2","vendor/fonts/roboto-cyrillic-wght-normal.woff2","vendor/fonts/roboto-latin-ext-wght-normal.woff2","vendor/fonts/roboto-latin-wght-normal.woff2","vendor/fonts/roboto-mono-cyrillic-wght-normal.woff2","vendor/fonts/roboto-mono-latin-wght-normal.woff2","vendor/fonts.css","vendor/katex/fonts/KaTeX_AMS-Regular.woff2","vendor/katex/fonts/KaTeX_Caligraphic-Bold.woff2","vendor/katex/fonts/KaTeX_Caligraphic-Regular.woff2","vendor/katex/fonts/KaTeX_Fraktur-Bold.woff2","vendor/katex/fonts/KaTeX_Fraktur-Regular.woff2","vendor/katex/fonts/KaTeX_Main-Bold.woff2","vendor/katex/fonts/KaTeX_Main-BoldItalic.woff2","vendor/katex/fonts/KaTeX_Main-Italic.woff2","vendor/katex/fonts/KaTeX_Main-Regular.woff2","vendor/katex/fonts/KaTeX_Math-BoldItalic.woff2","vendor/katex/fonts/KaTeX_Math-Italic.woff2","vendor/katex/fonts/KaTeX_SansSerif-Bold.woff2","vendor/katex/fonts/KaTeX_SansSerif-Italic.woff2","vendor/katex/fonts/KaTeX_SansSerif-Regular.woff2","vendor/katex/fonts/KaTeX_Script-Regular.woff2","vendor/katex/fonts/KaTeX_Size1-Regular.woff2","vendor/katex/fonts/KaTeX_Size2-Regular.woff2","vendor/katex/fonts/KaTeX_Size3-Regular.woff2","vendor/katex/fonts/KaTeX_Size4-Regular.woff2","vendor/katex/fonts/KaTeX_Typewriter-Regular.woff2","vendor/katex/katex.min.css","vendor/katex/katex.min.js","vendor/three.js","protocol/PROTOCOL.md","protocol/validate.mjs","protocol/version.json","demo/c_shema00001/course.json","demo/c_shema00001/lessons/l_001.json","demo/c_shema00001/lessons/l_002.json","demo/c_shema00001/lessons/l_003.json","demo/c_shema00001/lessons/l_004.json","demo/c_shema00001/lessons/l_005.json","demo/c_shema00001/lessons/l_006.json","demo/c_shema00001/lessons/l_007.json","demo/index.json","icons/icon-192.png","icons/icon-512.png","icons/mask-512.png","docs/ROUTINE.md","docs/TASK.md"];
const CACHE = `study-${VERSION}`;

self.addEventListener('install', (e) => {
  // addAll принимает всё или ничего: если один файл не скачался, остаётся старая версия.
  e.waitUntil((async () => { const c = await caches.open(CACHE); await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))); })().catch(async (err) => { await caches.delete(CACHE); throw err; }));
});
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('study-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', (e) => { if (e.data === 'skip') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.href.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE), page = e.request.mode === 'navigate';
    return (await c.match(page ? './' : e.request, { ignoreSearch: true })) || fetch(e.request);
  })());
});
self.addEventListener('sync', (e) => { if (e.tag === 'study-queue') e.waitUntil(sync('bg').then((s) => { if (s && !s.ok && s.kind === 'offline') throw new Error('offline'); })); });
