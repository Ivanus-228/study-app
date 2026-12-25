// Запросы к GitHub. Любая неудача превращается в GhError с понятным видом.
const API = 'https://api.github.com';

export class GhError extends Error {
  constructor(kind, message, extra = {}) { super(message); this.name = 'GhError'; this.kind = kind; Object.assign(this, extra); }
}
export const RETRYABLE = new Set(['offline', 'server', 'rate', 'conflict']);

export class GitHub {
  constructor({ owner, repo, token }) {
    this.base = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
    this.token = token;
  }
  async raw(method, path, { body, accept = 'application/vnd.github+json', timeout = 30000 } = {}) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeout);
    let res, buf;
    try {
      res = await fetch(API + path, {
        method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'follow', signal: ac.signal,
        headers: { Accept: accept, Authorization: `Bearer ${this.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      buf = new Uint8Array(await res.arrayBuffer());
    } catch {
      throw new GhError('offline', 'Нет связи с GitHub');
    } finally { clearTimeout(timer); }
    if (res.ok) return { res, buf };
    const text = new TextDecoder().decode(buf);
    let msg = '';
    try { msg = JSON.parse(text).message || ''; } catch {
      if (res.status < 500) throw new GhError('offline', 'Вместо GitHub ответила чужая страница. Возможно, Wi-Fi просит войти');
    }
    const h = (k) => res.headers.get(k);
    const area = /\/issues\b/.test(path) ? 'Issues' : 'Contents', ex = { status: res.status, detail: msg, area };
    if (res.status === 401) throw new GhError('auth', 'Токен не работает: истёк или отозван', ex);
    if (res.status === 429 || (res.status === 403 && (h('x-ratelimit-remaining') === '0' || /rate limit/i.test(msg)))) {
      const reset = Number(h('x-ratelimit-reset')) * 1000;
      throw new GhError('rate', 'GitHub просит подождать', { ...ex, until: reset > Date.now() ? reset : Date.now() + 60000 });
    }
    if (res.status === 403) throw new GhError('forbidden', `У токена нет права ${area}: Read and write`, ex);
    if (res.status === 404) throw new GhError('notfound', 'GitHub не видит этот репозиторий или файл', ex);
    if (res.status === 409) throw new GhError('conflict', 'GitHub занят другой записью', ex);
    if (res.status === 422) throw new GhError('invalid', 'GitHub не принял запрос', ex);
    if (res.status >= 500) throw new GhError('server', 'GitHub временно не отвечает', ex);
    throw new GhError('other', `GitHub ответил кодом ${res.status}`, ex);
  }
  async json(method, path, opt) {
    const { buf } = await this.raw(method, path, opt);
    if (!buf.length) return null;
    try { return JSON.parse(new TextDecoder().decode(buf)); } catch { throw new GhError('offline', 'Вместо GitHub ответила чужая страница. Возможно, Wi-Fi просит войти'); }
  }
  repo() { return this.json('GET', this.base); }
  async branchSha(branch) {
    try { return (await this.json('GET', `${this.base}/git/ref/heads/${branch}`)).object.sha; }
    catch (e) { if (e.kind === 'notfound') return null; throw e; }
  }
  createBranch(branch, sha) { return this.json('POST', `${this.base}/git/refs`, { body: { ref: `refs/heads/${branch}`, sha } }); }
  async tree(sha) {
    const t = await this.json('GET', `${this.base}/git/trees/${sha}?recursive=1`);
    return new Map(t.tree.filter((x) => x.type === 'blob').map((x) => [x.path, x.sha]));
  }
  async blob(sha) { return (await this.raw('GET', `${this.base}/git/blobs/${sha}`, { accept: 'application/vnd.github.raw+json', timeout: 60000 })).buf; }
  async fileSha(path, branch) {
    try { return (await this.json('GET', `${this.base}/contents/${path}?ref=${encodeURIComponent(branch)}`)).sha; }
    catch (e) { if (e.kind === 'notfound') return null; throw e; }
  }
  putFile(path, branch, base64, message, sha) {
    return this.json('PUT', `${this.base}/contents/${path}`, { timeout: 90000, body: { message, branch, content: base64, ...(sha ? { sha } : {}) } });
  }
  async findIssue(title) {
    const list = await this.json('GET', `${this.base}/issues?state=all&sort=created&direction=desc&per_page=100`);
    const hit = list.find((i) => i.title === title && !i.pull_request);
    return hit ? hit.number : null;
  }
  async createIssue(title, body) { return (await this.json('POST', `${this.base}/issues`, { body: { title, body } })).number; }
}
