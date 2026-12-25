// Мастер настройки: проверяет токен и репозиторий, кладёт протокол, создаёт ветки, шлёт тест.
import { all, kv, setKv } from './db.js';
import { GitHub, GhError } from './github.js';
import { gitSha, toBase64, nowIso, DAY } from './util.js';
import { requestTest, leaseActive } from './store.js';
import { sync } from './sync.js';

export const guessOwner = () => { const m = location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i); return m ? m[1] : ''; };
export const TOKEN_LINK = 'https://github.com/settings/personal-access-tokens/new?name=study-phone&description=Drift+Study&expires_in=366&contents=write&issues=write';
export const defaultExpiry = () => new Date(Date.now() + 365 * DAY).toISOString().slice(0, 10);
const PROTO = ['PROTOCOL.md', 'validate.mjs', 'version.json'];

export async function putProtocol(gh, branch) {
  let n = 0;
  for (const f of PROTO) {
    const bytes = new Uint8Array(await (await fetch(`protocol/${f}`)).arrayBuffer()), path = `protocol/${f}`;
    const there = await gh.fileSha(path, branch);
    if (there === await gitSha(bytes)) continue;
    await gh.putFile(path, branch, toBase64(bytes), `Протокол: ${f}`, there || undefined); n++;
  }
  return n;
}

const WHY = {
  auth: 'Токен не подошёл. Создай новый кнопкой выше и вставь его целиком: он начинается с github_pat_.',
  offline: 'Нет связи с GitHub. Проверь интернет и нажми ещё раз.', server: 'GitHub временно не отвечает. Попробуй через пару минут.', rate: 'GitHub просит подождать. Попробуй через несколько минут.',
};
// onStep(id, state, text). state: run, ok, fail.
export async function runSetup({ owner, repo, token, expires }, onStep) {
  let step = 'token';
  const fail = (text) => { onStep(step, 'fail', text); return false; };
  try {
    token = token.trim(); owner = owner.trim(); repo = repo.trim();
    onStep(step, 'run');
    if (!/^(github_pat_|ghp_)\w{20,}$/.test(token)) return fail(WHY.auth);
    const gh = new GitHub({ owner, repo, token });
    let info;
    try { info = await gh.repo(); } catch (e) {
      if (e.kind !== 'notfound') throw e;
      onStep(step, 'ok'); step = 'repo';
      return fail(`Токен не видит ${owner}/${repo}. При создании токена выбери Only select repositories и отметь ${repo}. Или проверь имя ниже.`);
    }
    onStep(step, 'ok'); step = 'repo'; onStep(step, 'run');
    if (!info.private) return fail('Этот репозиторий открытый, его видят все. Выбери закрытый. Я ничего туда не записал.');
    if (info.has_issues === false) return fail('В репозитории выключены Issues. Включи их в Settings репозитория, раздел Features.');
    const head = await gh.branchSha(info.default_branch);
    if (!head) return fail('В репозитории нет ни одного файла. Добавь README и нажми ещё раз.');
    onStep(step, 'ok'); step = 'files'; onStep(step, 'run');
    await putProtocol(gh, info.default_branch);
    const base = await gh.branchSha(info.default_branch);
    for (const b of ['inbox', 'claude/data']) if (!(await gh.branchSha(b))) { try { await gh.createBranch(b, base); } catch (e) { if (e.kind !== 'invalid') throw e; } }
    await setKv('auth', { owner: info.owner.login, repo: info.name, token, expires: expires || null, saved_at: nowIso() });
    await setKv('rate_until', null);
    onStep(step, 'ok'); step = 'send'; onStep(step, 'run');
    await setKv('test_echo', await requestTest());
    const st = await sync('button');
    if (!st.ok) throw new GhError(st.kind, st.message, { detail: st.detail });
    onStep(step, 'ok');
    return true;
  } catch (e) {
    if (e.kind === 'forbidden' || e.kind === 'notfound') return fail(step === 'send' ? 'У токена нет права Issues: Read and write. Создай новый токен по кнопке выше.' : 'У токена нет права Contents: Read and write. Создай новый токен по кнопке выше.');
    return fail(WHY[e.kind] || `Не получилось: ${e.message}${e.detail ? ` (${e.detail})` : ''}`);
  }
}

export async function testState() {
  const echo = await kv('test_echo');
  if (!echo) return null;
  const r = (await all('requests')).find((q) => q.type === 'connection_test' && q.payload.echo === echo);
  if (!r) return null;
  if (r.error) return { state: 'fail', text: r.error };
  if (r.done) return r.echo_ok ? { state: 'ok', at: r.created_at } : { state: 'fail', text: 'Ответ пришёл, но проверочное слово не совпало. Нажми «Проверить связь» ещё раз.' };
  const sub = r.submission_id && (await all('submissions')).find((s) => s.id === r.submission_id), lease = await kv('lease');
  return { state: 'wait', sent: !!(sub && sub.issue), started: !!sub && leaseActive(lease) && lease.submission_ids.includes(sub.id), at: r.created_at };
}
