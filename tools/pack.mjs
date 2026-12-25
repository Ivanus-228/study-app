// Обновляет список файлов и версию в sw.js. Запуск после любой правки: node tools/pack.mjs
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const root = path.resolve(import.meta.dirname, '..'), take = ['index.html', 'app.css', 'manifest.webmanifest', 'js', 'vendor', 'protocol', 'demo', 'icons', 'docs/ROUTINE.md', 'docs/TASK.md'], files = [];
fs.writeFileSync(path.join(root, 'docs/ROUTINE.md'), fs.readFileSync(path.join(root, 'tools/routine-head.md'), 'utf8') + fs.readFileSync(path.join(root, 'protocol/PROTOCOL.md'), 'utf8'));
const walk = (p) => { const f = path.join(root, p); if (fs.statSync(f).isDirectory()) fs.readdirSync(f).sort().forEach((n) => walk(`${p}/${n}`)); else files.push(p); };
take.forEach(walk);
const hash = crypto.createHash('sha256');
let size = 0;
for (const f of files) { const b = fs.readFileSync(path.join(root, f)); size += b.length; hash.update(f).update(b); }
const sw = path.join(root, 'sw.js'); let s = fs.readFileSync(sw, 'utf8');
hash.update(s.replace(/const VERSION = .*\nconst FILES = .*\n/, ''));
const list = ['./', ...files.filter((f) => f !== 'index.html')];
s = s.replace(/const VERSION = .*/, `const VERSION = '${hash.digest('hex').slice(0, 12)}';`).replace(/const FILES = .*/, `const FILES = ${JSON.stringify(list)};`);
fs.writeFileSync(sw, s);
console.log(`Файлов: ${list.length}, ${(size / 1048576).toFixed(2)} МБ`);
