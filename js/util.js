// Мелочи без DOM: их использует и страница, и service worker.
export const APP_VERSION = '1.0.0';
export const DAY = 86400000;

const AZ = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function rnd(n) {
  // Берём только байты меньше 252 (252 = 36 * 7), чтобы все знаки выпадали одинаково часто.
  let s = '';
  while (s.length < n) for (const b of crypto.getRandomValues(new Uint8Array(n * 2))) if (b < 252 && s.length < n) s += AZ[b % 36];
  return s;
}
export const nowIso = (t = Date.now()) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');
export const newCourseId = () => 'c_' + rnd(10);
export const newAnswerId = () => 'a_' + rnd(10);
export const newSubmissionId = (t = Date.now()) => `s_${nowIso(t).replace(/[-:]/g, '')}_${rnd(6)}`;

// SHA файла в git: SHA-1 от "blob <длина>\0" и содержимого.
export async function gitSha(bytes) {
  const head = new TextEncoder().encode(`blob ${bytes.length}\0`);
  const all = new Uint8Array(head.length + bytes.length);
  all.set(head); all.set(bytes, head.length);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export const utf8 = (s) => new TextEncoder().encode(s);
export function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
export function fromBase64(b64) {
  const s = atob(b64), out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function plural(n, one, few, many) {
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
}
