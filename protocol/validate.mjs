// Проверка файлов по протоколу, версия 1. Один файл, без зависимостей.
// В браузере: import { validate } from './validate.mjs'
// В Node: node validate.mjs <файлы или папки>

export const PROTOCOL_VERSION = 1;
export const MAX_BYTES = 200 * 1024;

export const RE = {
  course: /^c_[a-z0-9]{10}$/,
  submission: /^s_\d{8}T\d{6}Z_[a-z0-9]{6}$/,
  lesson: /^l_\d{3}$/,
  item: /^i\d+$/,
  answer: /^a_[a-z0-9]{10}$/,
  quiz: /^q\d+$/,
  homework: /^h\d+$/,
  followup: /^f_[a-z0-9]{6}_\d+$/,
  time: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/,
  date: /^\d{4}-\d{2}-\d{2}$/,
};

/* ---------- Формулы: свой разбор, без eval ---------- */

const FUNCS = {
  sin: [1, Math.sin], cos: [1, Math.cos], tan: [1, Math.tan],
  asin: [1, Math.asin], acos: [1, Math.acos], atan: [1, Math.atan],
  sqrt: [1, Math.sqrt], abs: [1, Math.abs], exp: [1, Math.exp],
  ln: [1, Math.log], log10: [1, Math.log10], floor: [1, Math.floor],
  min: [2, Math.min], max: [2, Math.max],
};
const CONSTS = { pi: Math.PI, e: Math.E };
export const RESERVED = new Set([...Object.keys(FUNCS), ...Object.keys(CONSTS), 'x', 'y', 't']);

// Возвращает { names, eval(env) }. Бросает Error с понятным текстом.
export function compileExpr(src) {
  if (typeof src !== 'string' || !src.trim()) throw new Error('пустая формула');
  if (src.length > 400) throw new Error('формула длиннее 400 знаков');
  const toks = [];
  const re = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|\.\d+)|([A-Za-z_][A-Za-z0-9_]*)|([-+*/^(),]))/y;
  let i = 0;
  while (i < src.length) {
    if (/^\s*$/.test(src.slice(i))) break;
    re.lastIndex = i;
    const m = re.exec(src);
    if (!m) throw new Error(`непонятный знак «${src.slice(i).trim()[0]}» в формуле «${src}»`);
    i = re.lastIndex;
    if (m[1] !== undefined) toks.push({ n: parseFloat(m[1]) });
    else if (m[2] !== undefined) toks.push({ id: m[2] });
    else toks.push({ op: m[3] });
  }
  let p = 0, depth = 0;
  const names = new Set();
  const isOp = (o) => toks[p] && toks[p].op === o;
  const need = (o) => { if (!isOp(o)) throw new Error(`не хватает «${o}» в формуле «${src}»`); p++; };
  const enter = () => { if (++depth > 60) throw new Error('формула слишком вложенная'); };
  function sum() {
    enter();
    let a = product();
    while (isOp('+') || isOp('-')) {
      const o = toks[p++].op, l = a, r = product();
      a = o === '+' ? (v) => l(v) + r(v) : (v) => l(v) - r(v);
    }
    depth--;
    return a;
  }
  function product() {
    let a = unary();
    while (isOp('*') || isOp('/')) {
      const o = toks[p++].op, l = a, r = unary();
      a = o === '*' ? (v) => l(v) * r(v) : (v) => l(v) / r(v);
    }
    return a;
  }
  function unary() {
    enter();
    let f;
    if (isOp('-')) { p++; const u = unary(); f = (v) => -u(v); }
    else if (isOp('+')) { p++; f = unary(); }
    else f = power();
    depth--;
    return f;
  }
  function power() {
    const b = atom();
    if (isOp('^')) { p++; const x = unary(); return (v) => Math.pow(b(v), x(v)); }
    return b;
  }
  function atom() {
    const t = toks[p++];
    if (!t) throw new Error(`формула «${src}» обрывается`);
    if (t.n !== undefined) return () => t.n;
    if (t.op === '(') { const a = sum(); need(')'); return a; }
    if (t.id !== undefined) {
      if (Object.hasOwn(FUNCS, t.id)) {
        const [arity, fn] = FUNCS[t.id];
        need('(');
        const args = [sum()];
        while (isOp(',')) { p++; args.push(sum()); }
        need(')');
        if (args.length !== arity) throw new Error(`у функции ${t.id} должно быть аргументов: ${arity}`);
        return arity === 1 ? (v) => fn(args[0](v)) : (v) => fn(args[0](v), args[1](v));
      }
      if (isOp('(')) throw new Error(`неизвестная функция «${t.id}» (знак умножения обязателен)`);
      if (Object.hasOwn(CONSTS, t.id)) { const c = CONSTS[t.id]; return () => c; }
      names.add(t.id);
      const id = t.id;
      return (v) => v[id];
    }
    throw new Error(`лишний знак «${t.op}» в формуле «${src}»`);
  }
  const f = sum();
  if (p < toks.length) throw new Error(`лишнее в конце формулы «${src}» (знак умножения обязателен)`);
  return { names, eval: f };
}

/* ---------- Маленькие помощники ---------- */

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isStr = (v) => typeof v === 'string';

class Ctx {
  constructor() { this.errors = []; }
  err(path, msg) { this.errors.push({ path, msg }); return false; }
  str(o, k, path, { empty = true, nul = false } = {}) {
    const v = o[k];
    if (nul && v === null) return true;
    if (!isStr(v)) return this.err(`${path}.${k}`, v === undefined ? 'нет поля' : 'должна быть строка');
    if (!empty && !v.trim()) return this.err(`${path}.${k}`, 'пустая строка');
    return true;
  }
  num(o, k, path, { min = -Infinity, max = Infinity, int = false, nul = false } = {}) {
    const v = o[k];
    if (nul && v === null) return true;
    if (!isNum(v)) return this.err(`${path}.${k}`, v === undefined ? 'нет поля' : 'должно быть число');
    if (int && !Number.isInteger(v)) return this.err(`${path}.${k}`, 'должно быть целое число');
    if (v < min || v > max) return this.err(`${path}.${k}`, `число вне границ ${min}..${max}`);
    return true;
  }
  bool(o, k, path) { return typeof o[k] === 'boolean' || this.err(`${path}.${k}`, 'должно быть true или false'); }
  arr(o, k, path, { min = 0, max = 1000 } = {}) {
    const v = o[k];
    if (!Array.isArray(v)) return this.err(`${path}.${k}`, v === undefined ? 'нет поля' : 'должен быть массив');
    if (v.length < min) return this.err(`${path}.${k}`, `нужно элементов не меньше ${min}`);
    if (v.length > max) return this.err(`${path}.${k}`, `элементов больше ${max}`);
    return true;
  }
  strs(o, k, path, opt) {
    if (!this.arr(o, k, path, opt)) return false;
    return o[k].every((s, i) => isStr(s) || this.err(`${path}.${k}[${i}]`, 'должна быть строка'));
  }
  id(o, k, re, path) { return (isStr(o[k]) && re.test(o[k])) || this.err(`${path}.${k}`, `неверный ID: ${JSON.stringify(o[k])}`); }
  one(o, k, list, path) { return list.includes(o[k]) || this.err(`${path}.${k}`, `должно быть одно из: ${list.join(', ')}`); }
  time(o, k, path) { return (isStr(o[k]) && RE.time.test(o[k]) && !Number.isNaN(Date.parse(o[k]))) || this.err(`${path}.${k}`, 'неверное время'); }
  vec(v, n, path) { return (Array.isArray(v) && v.length === n && v.every(isNum)) || this.err(path, `нужно ${n} числа`); }
  range(o, k, path) {
    if (!this.vec(o[k], 2, `${path}.${k}`)) return false;
    return o[k][0] < o[k][1] || this.err(`${path}.${k}`, 'начало должно быть меньше конца');
  }
}

function controlChars(c, v, path) {
  if (isStr(v)) {
    if (/[\u0000-\u0009\u000b-\u001f]/.test(v)) c.err(path, 'управляющий символ в строке: похоже, испорчена формула LaTeX (нужна двойная косая черта)');
  } else if (Array.isArray(v)) v.forEach((x, i) => controlChars(c, x, `${path}[${i}]`));
  else if (isObj(v)) for (const k of Object.keys(v)) controlChars(c, v[k], path ? `${path}.${k}` : k);
}

/* ---------- Сцены ---------- */

const SOLIDS = {
  box: ['a', 'b', 'c'], sphere: ['r'], cylinder: ['r', 'h'], cone: ['r', 'h'],
  pyramid: ['n', 'a', 'h'], prism: ['n', 'a', 'h'], torus: ['R', 'r'],
};
export const FORMULA_SCENES = { function_plot: ['x', 't'], surface: ['x', 'y', 't'], trajectory: ['t'], circuit: ['t'] };

const SCENES = {
  function_plot(c, p, P, expr) {
    if (c.arr(p, 'curves', P, { min: 1, max: 8 })) p.curves.forEach((q, i) => {
      if (!isObj(q)) return c.err(`${P}.curves[${i}]`, 'должен быть объект');
      expr(q.expr, `${P}.curves[${i}].expr`); c.str(q, 'label', `${P}.curves[${i}]`);
    });
    c.range(p, 'x', P); c.range(p, 'y', P);
    if (c.arr(p, 'points', P, { max: 40 })) p.points.forEach((q, i) => {
      const at = `${P}.points[${i}]`;
      if (!isObj(q)) return c.err(at, 'должен быть объект');
      c.num(q, 'x', at); c.num(q, 'y', at); c.str(q, 'label', at);
    });
  },
  surface(c, p, P, expr) { expr(p.expr, `${P}.expr`); c.range(p, 'x', P); c.range(p, 'y', P); },
  trajectory(c, p, P, expr) {
    for (const k of ['x', 'y', 'z']) expr(p[k], `${P}.${k}`);
    c.range(p, 't', P); c.bool(p, 'trace', P);
  },
  solid(c, p, P) {
    if (!c.one(p, 'shape', Object.keys(SOLIDS), P)) return;
    if (!isObj(p.size)) return c.err(`${P}.size`, 'должен быть объект');
    for (const k of SOLIDS[p.shape]) c.num(p.size, k, `${P}.size`, k === 'n' ? { min: 3, max: 40, int: true } : { min: 1e-6, max: 1e6 });
    c.num(p, 'section', P, { min: 0, max: 1, nul: true }); c.bool(p, 'edges', P);
  },
  vectors(c, p, P) {
    if (c.arr(p, 'vectors', P, { min: 1, max: 20 })) p.vectors.forEach((v, i) => {
      const at = `${P}.vectors[${i}]`;
      if (!isObj(v)) return c.err(at, 'должен быть объект');
      c.vec(v.from, 3, `${at}.from`); c.vec(v.to, 3, `${at}.to`); c.str(v, 'label', at);
    });
    c.bool(p, 'show_sum', P);
  },
  forces(c, p, P) {
    c.one(p, 'body', ['block', 'point'], P); c.num(p, 'incline_deg', P, { min: 0, max: 80 });
    if (c.arr(p, 'forces', P, { min: 1, max: 12 })) p.forces.forEach((v, i) => {
      const at = `${P}.forces[${i}]`;
      if (!isObj(v)) return c.err(at, 'должен быть объект');
      c.str(v, 'label', at); c.num(v, 'value', at, { min: 0 }); c.num(v, 'angle_deg', at);
    });
  },
  orbit(c, p, P) {
    if (!isObj(p.center)) c.err(`${P}.center`, 'должен быть объект');
    else { c.str(p.center, 'label', `${P}.center`); c.num(p.center, 'radius', `${P}.center`, { min: 1e-6 }); }
    if (c.arr(p, 'bodies', P, { min: 1, max: 12 })) p.bodies.forEach((v, i) => {
      const at = `${P}.bodies[${i}]`;
      if (!isObj(v)) return c.err(at, 'должен быть объект');
      c.str(v, 'label', at); c.num(v, 'a', at, { min: 1e-6 }); c.num(v, 'e', at, { min: 0, max: 0.95 });
      c.num(v, 'period', at, { min: 0.1 }); c.num(v, 'radius', at, { min: 1e-6 });
    });
  },
  wave(c, p, P) {
    c.one(p, 'mode', ['transverse', 'longitudinal', 'interference'], P);
    c.num(p, 'amplitude', P, { min: 0, max: 100 }); c.num(p, 'wavelength', P, { min: 0.05, max: 1000 });
    c.num(p, 'speed', P); c.num(p, 'gap', P, { min: 0, max: 1000 });
  },
  molecule(c, p, P) {
    if (!c.arr(p, 'atoms', P, { min: 1, max: 200 })) return;
    p.atoms.forEach((v, i) => {
      const at = `${P}.atoms[${i}]`;
      if (!isObj(v)) return c.err(at, 'должен быть объект');
      if (!/^[A-Z][a-z]?$/.test(v.el || '')) c.err(`${at}.el`, 'нужен символ элемента, например O или Na');
      c.vec(v.pos, 3, `${at}.pos`);
    });
    if (c.arr(p, 'bonds', P, { max: 400 })) p.bonds.forEach((b, i) => {
      const at = `${P}.bonds[${i}]`;
      if (!c.vec(b, 3, at)) return;
      const n = p.atoms.length;
      if (![b[0], b[1]].every((k) => Number.isInteger(k) && k >= 0 && k < n) || b[0] === b[1]) c.err(at, 'нет атома с таким номером');
      if (![1, 2, 3].includes(b[2])) c.err(at, 'кратность связи: 1, 2 или 3');
    });
  },
  lattice(c, p, P) { c.one(p, 'cell', ['sc', 'bcc', 'fcc', 'nacl', 'diamond'], P); c.num(p, 'repeat', P, { min: 1, max: 4, int: true }); },
  layers(c, p, P) {
    c.one(p, 'shape', ['sphere', 'cylinder', 'stack'], P); c.bool(p, 'cut', P);
    if (c.arr(p, 'layers', P, { min: 1, max: 12 })) p.layers.forEach((v, i) => {
      const at = `${P}.layers[${i}]`;
      if (!isObj(v)) return c.err(at, 'должен быть объект');
      c.str(v, 'label', at); c.str(v, 'note', at); c.num(v, 'thickness', at, { min: 1e-6 });
      if (!/^#[0-9a-fA-F]{6}$/.test(v.color || '')) c.err(`${at}.color`, 'цвет вида #RRGGBB');
    });
  },
  network(c, p, P) {
    c.one(p, 'layout', ['force', 'layers', 'timeline'], P);
    if (!c.arr(p, 'nodes', P, { min: 1, max: 60 })) return;
    const ids = new Set();
    p.nodes.forEach((v, i) => {
      const at = `${P}.nodes[${i}]`;
      if (!isObj(v)) return c.err(at, 'должен быть объект');
      if (c.str(v, 'id', at, { empty: false })) { if (ids.has(v.id)) c.err(`${at}.id`, 'повторяется'); ids.add(v.id); }
      c.str(v, 'label', at); c.num(v, 'group', at);
    });
    if (c.arr(p, 'edges', P, { max: 200 })) p.edges.forEach((v, i) => {
      const at = `${P}.edges[${i}]`;
      if (!Array.isArray(v) || v.length !== 3 || !v.every(isStr)) return c.err(at, 'нужно [от, к, подпись]');
      if (!ids.has(v[0]) || !ids.has(v[1])) c.err(at, 'нет узла с таким id');
    });
  },
  bars(c, p, P) {
    const a = c.strs(p, 'rows', P, { min: 1, max: 12 }), b = c.strs(p, 'cols', P, { min: 1, max: 12 });
    c.str(p, 'unit', P);
    if (!c.arr(p, 'values', P, { min: 1, max: 12 }) || !a || !b) return;
    if (p.values.length !== p.rows.length) c.err(`${P}.values`, 'строк не столько, сколько в rows');
    p.values.forEach((r, i) => c.vec(r, p.cols.length, `${P}.values[${i}]`));
  },
  circuit(c, p, P, expr) {
    const pt = (v, path) => c.vec(v, 2, path);
    if (c.arr(p, 'parts', P, { min: 1, max: 60 })) {
      unique(c, p.parts, `${P}.parts`);
      p.parts.forEach((v, i) => {
        const at = `${P}.parts[${i}]`;
        if (!isObj(v)) return c.err(at, 'должен быть объект');
        c.str(v, 'id', at, { empty: false }); c.str(v, 'label', at);
        if (!c.one(v, 'kind', CIRCUIT_PARTS, at)) return;
        if (v.kind === 'ground') return pt(v.at, `${at}.at`);
        if (pt(v.from, `${at}.from`) && pt(v.to, `${at}.to`) && v.from[0] === v.to[0] && v.from[1] === v.to[1]) c.err(at, 'from и to совпадают');
        if (v.kind === 'npn' || v.kind === 'nmos') pt(v.base, `${at}.base`);
        if (v.kind === 'switch') c.bool(v, 'closed', at);
        if (v.glow !== undefined) expr(v.glow, `${at}.glow`);
      });
    }
    if (p.flow !== null) {
      if (!isObj(p.flow)) c.err(`${P}.flow`, 'должен быть объект или null');
      else { if (c.arr(p.flow, 'path', `${P}.flow`, { min: 2, max: 60 })) p.flow.path.forEach((v, i) => pt(v, `${P}.flow.path[${i}]`)); expr(p.flow.speed, `${P}.flow.speed`); }
    }
    if (c.arr(p, 'readings', P, { max: 6 })) p.readings.forEach((v, i) => {
      const at = `${P}.readings[${i}]`;
      if (!isObj(v)) return c.err(at, 'должен быть объект');
      c.str(v, 'label', at); c.str(v, 'unit', at); expr(v.expr, `${at}.expr`);
    });
  },
};
export const CIRCUIT_PARTS = ['wire', 'resistor', 'capacitor', 'inductor', 'battery', 'diode', 'led', 'lamp', 'switch', 'meter', 'ground', 'npn', 'nmos'];
export const SCENE_TYPES = Object.keys(SCENES);

export function getPath(o, path) { return String(path).split('.').reduce((a, k) => (a !== null && typeof a === 'object' && Object.hasOwn(a, k) ? a[k] : undefined), o); }

function vScene(c, s, P) {
  if (!isObj(s)) return c.err(P, 'должен быть объект или null');
  for (const k of ['title', 'look_for', 'fallback_text']) c.str(s, k, P);
  if (!isStr(s.type) || !Object.hasOwn(SCENES, s.type)) return c.err(`${P}.type`, `неизвестный тип сцены: ${JSON.stringify(s.type)}`);
  if (!isObj(s.params)) return c.err(`${P}.params`, 'должен быть объект');
  const formula = FORMULA_SCENES[s.type];
  const names = new Set();
  if (c.arr(s, 'controls', P, { max: 8 })) s.controls.forEach((q, i) => {
    const at = `${P}.controls[${i}]`;
    if (!isObj(q)) return c.err(at, 'должен быть объект');
    c.str(q, 'label', at);
    const ok = ['min', 'max', 'step', 'value'].map((k) => c.num(q, k, at)).every(Boolean);
    if (ok && !(q.min < q.max)) c.err(at, 'min должен быть меньше max');
    if (ok && !(q.step > 0)) c.err(at, 'step должен быть больше нуля');
    if (ok && (q.value < q.min || q.value > q.max)) c.err(at, 'value вне границ');
    if (!c.str(q, 'param', at, { empty: false })) return;
    if (formula) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(q.param) || RESERVED.has(q.param)) c.err(`${at}.param`, `имя «${q.param}» занято или неверно`);
      names.add(q.param);
    } else if (!isNum(getPath(s.params, q.param))) c.err(`${at}.param`, `в params нет числа по пути «${q.param}»`);
  });
  const expr = (src, path) => {
    try {
      for (const n of compileExpr(src).names) if (!formula.includes(n) && !names.has(n)) c.err(path, `неизвестная переменная «${n}»: для неё нет ползунка`);
    } catch (e) { c.err(path, e.message); }
  };
  SCENES[s.type](c, s.params, `${P}.params`, expr);
}

/* ---------- Задания, курс, урок ---------- */

export const TASK_KINDS = ['choice', 'number', 'short', 'open'];

function vTask(c, t, P, idRe, skills) {
  if (!isObj(t)) return c.err(P, 'должен быть объект');
  c.id(t, 'id', idRe, P);
  c.str(t, 'prompt', P, { empty: false }); c.str(t, 'solution', P); c.strs(t, 'hints', P);
  c.num(t, 'difficulty', P, { min: 1, max: 3, int: true });
  if (c.str(t, 'skill', P, { empty: false }) && skills && !skills.has(t.skill)) c.err(`${P}.skill`, `в курсе нет навыка «${t.skill}»`);
  if (!c.one(t, 'kind', TASK_KINDS, P)) return;
  const a = t.answer;
  if (t.kind === 'open') {
    c.bool(t, 'allow_photo', P); c.strs(t, 'rubric', P);
    if (a !== null) c.err(`${P}.answer`, 'для open должен быть null');
    return;
  }
  if (!isObj(a)) return c.err(`${P}.answer`, 'должен быть объект');
  if (t.kind === 'choice') {
    const ok = c.strs(t, 'options', P, { min: 2, max: 12 });
    if (c.arr(a, 'correct', `${P}.answer`, { min: 1 }) && ok) {
      if (!a.correct.every((i) => Number.isInteger(i) && i >= 0 && i < t.options.length)) c.err(`${P}.answer.correct`, 'номер вне списка options');
      if (new Set(a.correct).size !== a.correct.length) c.err(`${P}.answer.correct`, 'номера повторяются');
    }
  } else if (t.kind === 'number') {
    c.num(a, 'value', `${P}.answer`); c.num(a, 'tolerance', `${P}.answer`, { min: 0 }); c.str(a, 'unit', `${P}.answer`);
  } else c.strs(a, 'accept', `${P}.answer`, { min: 1 });
}

function vBlock(c, b, P) {
  if (!isObj(b)) return c.err(P, 'должен быть объект');
  if (!c.one(b, 'type', ['p', 'h', 'note', 'list', 'formula', 'code', 'table'], P)) return;
  if (['p', 'h', 'note'].includes(b.type)) c.str(b, 'text', P);
  else if (b.type === 'list') c.strs(b, 'items', P);
  else if (b.type === 'formula') c.str(b, 'tex', P);
  else if (b.type === 'code') { c.str(b, 'lang', P); c.str(b, 'text', P); }
  else if (c.strs(b, 'head', P) && c.arr(b, 'rows', P)) b.rows.forEach((r, i) => {
    if (!Array.isArray(r) || !r.every(isStr)) c.err(`${P}.rows[${i}]`, 'должен быть массив строк');
    else if (r.length !== b.head.length) c.err(`${P}.rows[${i}]`, 'число ячеек не равно числу заголовков');
  });
}

function unique(c, list, P) {
  const seen = new Set();
  for (const t of list) if (isObj(t)) { if (seen.has(t.id)) c.err(P, `ID ${t.id} повторяется`); seen.add(t.id); }
}

const KINDS = {
  course(c, o) {
    c.id(o, 'id', RE.course, 'course'); c.num(o, 'rev', 'course', { min: 1, int: true });
    c.str(o, 'title', 'course', { empty: false });
    for (const k of ['subject', 'level', 'goal', 'author_notes']) c.str(o, k, 'course');
    c.str(o, 'language', 'course', { empty: false });
    if (o.deadline !== null && !(isStr(o.deadline) && RE.date.test(o.deadline))) c.err('course.deadline', 'дата вида 2026-12-25 или null');
    c.num(o, 'buffer_target', 'course', { min: 5, max: 10, int: true });
    c.one(o, 'status', ['active', 'paused', 'finished'], 'course'); c.time(o, 'updated_at', 'course');
    const ids = new Set();
    if (c.arr(o, 'skills', 'course', { min: 1 })) o.skills.forEach((s, i) => {
      if (!isObj(s)) return c.err(`course.skills[${i}]`, 'должен быть объект');
      c.str(s, 'id', `course.skills[${i}]`, { empty: false }); c.str(s, 'title', `course.skills[${i}]`); ids.add(s.id);
    });
    if (c.arr(o, 'topics', 'course', { min: 1 })) {
      unique(c, o.topics, 'course.topics');
      o.topics.forEach((t, i) => {
        const P = `course.topics[${i}]`;
        if (!isObj(t)) return c.err(P, 'должен быть объект');
        c.str(t, 'id', P, { empty: false }); c.str(t, 'title', P); c.str(t, 'summary', P); c.num(t, 'planned_lessons', P, { min: 0, int: true });
        if (c.strs(t, 'skills', P)) t.skills.forEach((s) => ids.has(s) || c.err(`${P}.skills`, `нет навыка «${s}»`));
      });
    }
  },
  lesson(c, o, opt) {
    const course = opt.course, skills = course && Array.isArray(course.skills) ? new Set(course.skills.map((s) => s.id)) : null;
    c.id(o, 'id', RE.lesson, 'lesson'); c.id(o, 'course_id', RE.course, 'lesson');
    c.num(o, 'order', 'lesson', { min: 0 }); c.num(o, 'rev', 'lesson', { min: 1, int: true }); c.num(o, 'minutes', 'lesson', { min: 1, max: 240 });
    c.str(o, 'title', 'lesson', { empty: false }); c.str(o, 'goal', 'lesson'); c.str(o, 'topic_id', 'lesson', { empty: false });
    if (course) {
      if (course.id !== o.course_id) c.err('lesson.course_id', 'не совпадает с курсом');
      if (Array.isArray(course.topics) && !course.topics.some((t) => t.id === o.topic_id)) c.err('lesson.topic_id', `в курсе нет темы «${o.topic_id}»`);
    }
    if (c.strs(o, 'skills', 'lesson') && skills) o.skills.forEach((s) => skills.has(s) || c.err('lesson.skills', `в курсе нет навыка «${s}»`));
    c.strs(o, 'summary', 'lesson');
    if (c.arr(o, 'explanation', 'lesson', { min: 1 })) o.explanation.forEach((b, i) => vBlock(c, b, `lesson.explanation[${i}]`));
    if (!isObj(o.example)) c.err('lesson.example', 'должен быть объект');
    else {
      c.str(o.example, 'prompt', 'lesson.example'); c.str(o.example, 'answer', 'lesson.example');
      if (c.arr(o.example, 'steps', 'lesson.example')) o.example.steps.forEach((s, i) => {
        const P = `lesson.example.steps[${i}]`;
        if (!isObj(s)) return c.err(P, 'должен быть объект');
        c.str(s, 'text', P); c.str(s, 'why', P);
      });
    }
    if (c.arr(o, 'mistakes', 'lesson')) o.mistakes.forEach((m, i) => {
      if (!isObj(m)) return c.err(`lesson.mistakes[${i}]`, 'должен быть объект');
      for (const k of ['wrong', 'why', 'right']) c.str(m, k, `lesson.mistakes[${i}]`);
    });
    for (const [k, re] of [['quiz', RE.quiz], ['homework', RE.homework]]) if (c.arr(o, k, 'lesson')) {
      unique(c, o[k], `lesson.${k}`);
      o[k].forEach((t, i) => vTask(c, t, `lesson.${k}[${i}]`, re, skills));
    }
    if (o.scene === undefined) c.err('lesson.scene', 'нет поля (может быть null)');
    else if (o.scene !== null) vScene(c, o.scene, 'lesson.scene');
  },
  submission(c, o) {
    c.id(o, 'id', RE.submission, 'submission'); c.time(o, 'created_at', 'submission'); c.str(o, 'app_version', 'submission');
    if (o.retry_of !== null) c.id(o, 'retry_of', RE.submission, 'submission');
    if (c.arr(o, 'progress', 'submission')) o.progress.forEach((p, i) => {
      const P = `submission.progress[${i}]`;
      if (!isObj(p)) return c.err(P, 'должен быть объект');
      c.id(p, 'course_id', RE.course, P); c.strs(p, 'done_lessons', P);
      if (c.arr(p, 'weak_skills', P)) p.weak_skills.forEach((s, j) => {
        const Q = `${P}.weak_skills[${j}]`;
        if (!isObj(s)) return c.err(Q, 'должен быть объект');
        c.str(s, 'skill', Q); c.num(s, 'wrong', Q, { min: 0 }); c.num(s, 'total', Q, { min: 0 });
      });
    });
    if (!c.arr(o, 'items', 'submission', { min: 1 })) return;
    const ids = new Set(), photos = new Set();
    o.items.forEach((it, i) => {
      const P = `submission.items[${i}]`;
      if (!isObj(it)) return c.err(P, 'должен быть объект');
      if (c.id(it, 'item_id', RE.item, P)) { if (ids.has(it.item_id)) c.err(P, 'item_id повторяется'); ids.add(it.item_id); }
      if (!c.one(it, 'type', ['homework', 'new_course', 'more_lessons', 'connection_test'], P)) return;
      if (it.type === 'connection_test') c.str(it, 'echo', P);
      if (it.type === 'new_course') {
        c.id(it, 'course_id', RE.course, P);
        const r = it.request;
        if (!isObj(r)) c.err(`${P}.request`, 'должен быть объект');
        else {
          c.str(r, 'subject', `${P}.request`, { empty: false }); c.str(r, 'language', `${P}.request`);
          for (const k of ['level', 'goal', 'wishes']) c.str(r, k, `${P}.request`);
          c.num(r, 'buffer_target', `${P}.request`, { min: 5, max: 10 });
          if (r.deadline !== null && !(isStr(r.deadline) && RE.date.test(r.deadline))) c.err(`${P}.request.deadline`, 'дата или null');
        }
      }
      if (it.type === 'more_lessons') {
        c.id(it, 'course_id', RE.course, P); c.one(it, 'reason', ['buffer_low', 'student_request', 'repair'], P);
        c.str(it, 'wishes', P);
        if (c.strs(it, 'repair_lessons', P) && it.reason === 'repair' && !it.repair_lessons.length) c.err(`${P}.repair_lessons`, 'пустой список');
      }
      if (it.type === 'homework') {
        if (c.arr(it, 'answers', P)) it.answers.forEach((a, j) => {
          const Q = `${P}.answers[${j}]`;
          if (!isObj(a)) return c.err(Q, 'должен быть объект');
          c.id(a, 'answer_id', RE.answer, Q); c.id(a, 'course_id', RE.course, Q); c.str(a, 'task_id', Q, { empty: false });
          if (a.lesson_id !== null) c.id(a, 'lesson_id', RE.lesson, Q);
          c.str(a, 'text', Q); c.time(a, 'answered_at', Q);
          if (c.strs(a, 'photos', Q)) a.photos.forEach((n) => {
            if (!/^[\w.-]+$/.test(n)) c.err(`${Q}.photos`, `плохое имя файла: ${n}`);
            if (photos.has(n)) c.err(`${Q}.photos`, `имя ${n} повторяется`); photos.add(n);
          });
          const t = a.task_snapshot;
          if (!isObj(t)) c.err(`${Q}.task_snapshot`, 'должен быть объект');
          else { c.str(t, 'kind', `${Q}.task_snapshot`); c.str(t, 'prompt', `${Q}.task_snapshot`); c.str(t, 'skill', `${Q}.task_snapshot`); c.strs(t, 'rubric', `${Q}.task_snapshot`); }
        });
        c.arr(it, 'local_attempts', P, { max: 5000 });
      }
    });
  },
  issue_pointer(c, o) {
    c.id(o, 'submission_id', RE.submission, 'issue'); c.str(o, 'branch', 'issue'); c.str(o, 'path', 'issue'); c.strs(o, 'files', 'issue', { min: 1 });
    if (o.path !== `inbox/${o.submission_id}/submission.json`) c.err('issue.path', 'не совпадает с submission_id');
  },
  result(c, o) {
    c.id(o, 'submission_id', RE.submission, 'result'); c.time(o, 'processed_at', 'result'); c.bool(o, 'complete', 'result');
    if (o.error !== null) {
      if (!isObj(o.error)) c.err('result.error', 'должен быть объект или null');
      else { c.str(o.error, 'code', 'result.error'); c.str(o.error, 'message', 'result.error'); }
    }
    if (!c.arr(o, 'items', 'result', { min: o.error || o.complete === false ? 0 : 1 })) return;
    o.items.forEach((it, i) => {
      const P = `result.items[${i}]`;
      if (!isObj(it)) return c.err(P, 'должен быть объект');
      c.id(it, 'item_id', RE.item, P); c.one(it, 'status', ['done', 'error'], P); c.str(it, 'message', P);
      if (!c.one(it, 'type', ['homework', 'new_course', 'more_lessons', 'connection_test'], P) || it.status === 'error') return;
      if (it.type === 'connection_test') c.str(it, 'echo', P);
      if (it.type === 'new_course' || it.type === 'more_lessons') { c.id(it, 'course_id', RE.course, P); c.strs(it, 'lessons_added', P); }
      if (it.type === 'homework' && c.arr(it, 'reviews', P)) it.reviews.forEach((r, j) => {
        const Q = `${P}.reviews[${j}]`;
        if (!isObj(r)) return c.err(Q, 'должен быть объект');
        c.id(r, 'answer_id', RE.answer, Q);
        if (c.one(r, 'verdict', ['correct', 'partial', 'wrong', 'unreadable'], Q)) {
          if (r.verdict === 'unreadable') { if (r.score !== null) c.err(`${Q}.score`, 'при unreadable должен быть null'); }
          else c.num(r, 'score', Q, { min: 0, max: 1 });
        }
        for (const k of ['what_is_right', 'error_location', 'error_reason', 'correct_solution', 'skill', 'photo_note']) c.str(r, k, Q);
        if (r.follow_up === undefined) c.err(`${Q}.follow_up`, 'нет поля (может быть null)');
        else if (r.follow_up !== null) vTask(c, r.follow_up, `${Q}.follow_up`, RE.followup, null);
      });
    });
  },
  lease(c, o) {
    c.str(o, 'holder', 'lease', { empty: false }); c.time(o, 'started_at', 'lease'); c.time(o, 'expires_at', 'lease'); c.strs(o, 'submission_ids', 'lease');
  },
};

// Главная функция. Возвращает массив ошибок [{ path, msg }]. Пустой массив: всё верно.
export function validate(o, opt = {}) {
  const c = new Ctx();
  if (!isObj(o)) { c.err('', 'в файле должен быть один объект JSON'); return c.errors; }
  if (o.schema_version !== PROTOCOL_VERSION) { c.err('schema_version', `версия ${JSON.stringify(o.schema_version)}, а нужна ${PROTOCOL_VERSION}`); return c.errors; }
  if (!isStr(o.kind) || !Object.hasOwn(KINDS, o.kind)) { c.err('kind', `неизвестный вид: ${JSON.stringify(o.kind)}`); return c.errors; }
  if (opt.kind && o.kind !== opt.kind) { c.err('kind', `ожидался ${opt.kind}`); return c.errors; }
  controlChars(c, o, '');
  KINDS[o.kind](c, o, opt);
  return c.errors;
}
export function validateScene(s) { const c = new Ctx(); controlChars(c, s, 'scene'); vScene(c, s, 'scene'); return c.errors; }
export function validateTask(t, idRe = /./) { const c = new Ctx(); controlChars(c, t, 'task'); vTask(c, t, 'task', idRe, null); return c.errors; }
export function validateBlock(b) { const c = new Ctx(); controlChars(c, b, 'block'); vBlock(c, b, 'block'); return c.errors; }

/* ---------- Запуск из командной строки ---------- */

async function cli(args) {
  const fs = await import('node:fs'), path = await import('node:path');
  const files = [];
  const walk = (p) => {
    const s = fs.statSync(p);
    if (s.isDirectory()) fs.readdirSync(p).filter((n) => n !== '.git' && n !== 'node_modules').forEach((n) => walk(path.join(p, n)));
    else if (p.endsWith('.json') && path.basename(p) !== 'version.json') files.push(p);
  };
  let bad = 0;
  for (const a of args) { try { walk(a); } catch { console.error(`${a}: файл не найден`); bad++; } }
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    let o, errs = [];
    try { o = JSON.parse(text); } catch (e) { errs = [{ path: '', msg: `это не JSON: ${e.message}` }]; }
    if (o) {
      const opt = {};
      const cf = path.join(path.dirname(f), '..', 'course.json');
      if (o.kind === 'lesson' && fs.existsSync(cf)) { try { opt.course = JSON.parse(fs.readFileSync(cf, 'utf8')); } catch { /* сообщит проверка самого курса */ } }
      errs = validate(o, opt);
      if (Buffer.byteLength(text) > MAX_BYTES) errs.push({ path: '', msg: 'файл больше 200 КБ' });
      const base = path.basename(f, '.json');
      if (o.kind === 'lesson' && base !== o.id) errs.push({ path: 'lesson.id', msg: `не совпадает с именем файла ${base}` });
      if (o.kind === 'result' && base !== o.submission_id) errs.push({ path: 'result.submission_id', msg: `не совпадает с именем файла ${base}` });
    }
    if (errs.length) { bad++; for (const e of errs) console.error(`ОШИБКА ${f}: ${e.path ? e.path + ': ' : ''}${e.msg}`); }
    else console.log(`верно ${f}`);
  }
  console.log(`Проверено файлов: ${files.length}, с ошибками: ${bad}`);
  if (bad || !files.length) process.exitCode = 1;
}

// Без await на верхнем уровне: этот файл загружает и service worker, там он запрещён.
if (typeof process !== 'undefined' && process.versions && process.versions.node && process.argv[1]) {
  (async () => {
    const { pathToFileURL } = await import('node:url');
    const { realpathSync } = await import('node:fs');
    if (import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) await cli(process.argv.slice(2));
  })();
}
