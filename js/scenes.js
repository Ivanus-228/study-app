// 3D-сцены по данным. Каждый строитель получает параметры и возвращает { group, labels, tick, view, box }.
// Координаты уроков: x вправо, y вглубь, z вверх.
import * as T from '../vendor/three.js';
import { compileExpr, getPath, FORMULA_SCENES, validateScene } from '../protocol/validate.mjs';
import { h, icon, iconBtn } from './ui.js';
import { inline } from './rich.js';

const PAL = ['#9FB2FF', '#FFD59A', '#7FD8C4', '#F29BB2', '#C9A6FF', '#8FD3FF', '#F0A26B', '#B7E07A'];
const DIM = '#5B6596';
const V = (x, y, z) => new T.Vector3(x, y, z);
export const fmt = (n, d) => {
  if (!Number.isFinite(n)) return '—';
  const a = Math.abs(n), k = d ?? (a >= 100 ? 0 : a >= 10 ? 1 : a >= 1 ? 2 : 3);
  return String(Number(n.toFixed(k))).replace('.', ',').replace('-', '−');
};
const mat = (color, o = {}) => new T.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...o });
const flat = (color, o = {}) => new T.MeshBasicMaterial({ color, ...o });

function tube(pts, r, material, sides = 7) {
  const P = pts.filter((p, i) => !i || p.distanceToSquared(pts[i - 1]) > 1e-12), n = P.length;
  if (n < 2) return new T.Group();
  const pos = [], nor = [], idx = [];
  const t = V(0, 0, 0), a = V(0, 0, 0), b = V(0, 0, 0), q = V(0, 0, 0);
  a.set(0, 0, 1);
  for (let i = 0; i < n; i++) {
    t.copy(P[Math.min(i + 1, n - 1)]).sub(P[Math.max(i - 1, 0)]).normalize();
    a.addScaledVector(t, -a.dot(t));
    if (a.lengthSq() < 1e-6) { a.set(1, 0, 0).addScaledVector(t, -t.x); if (a.lengthSq() < 1e-6) a.set(0, 1, 0).addScaledVector(t, -t.y); }
    a.normalize(); b.crossVectors(t, a);
    for (let k = 0; k < sides; k++) {
      const w = (k / sides) * Math.PI * 2;
      q.copy(a).multiplyScalar(Math.cos(w)).addScaledVector(b, Math.sin(w));
      nor.push(q.x, q.y, q.z); pos.push(P[i].x + q.x * r, P[i].y + q.y * r, P[i].z + q.z * r);
      if (i) { const c = i * sides + k, d = i * sides + ((k + 1) % sides); idx.push(c - sides, d - sides, c, d - sides, d, c); }
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return new T.Mesh(g, material);
}
const seg = (a, b, r, m) => tube([a, b], r, m);
function ball(p, r, m, s = 20) { const o = new T.Mesh(new T.SphereGeometry(r, s, Math.round(s * 0.7)), m); o.position.copy(p); return o; }
function arrow(a, b, color, r = 0.04) {
  const g = new T.Group(), d = b.clone().sub(a), L = d.length(), m = mat(color);
  if (L < 1e-6) return g;
  const head = Math.min(r * 6, L * 0.45), e = b.clone().addScaledVector(d, -head / L);
  g.add(seg(a, e, r, m));
  const c = new T.Mesh(new T.ConeGeometry(r * 2.6, head, 16), m);
  c.position.copy(a).addScaledVector(d, 1 - head / 2 / L);
  c.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
  return g.add(c), g;
}
function lines(pairs, color, opacity = 1) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pairs.flatMap((p) => [p.x, p.y, p.z]), 3));
  return new T.LineSegments(g, new T.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
}
const box3 = (a, b) => new T.Box3(a, b);
function niceStep(span) { const p = 10 ** Math.floor(Math.log10(span / 4)); return [1, 2, 5, 10].map((k) => k * p).find((s) => span / s <= 6); }
function ticks([a, b]) { const s = niceStep(b - a), out = []; for (let v = Math.ceil(a / s - 1e-9) * s; v <= b + s * 1e-6; v += s) out.push(Math.abs(v) < s * 1e-6 ? 0 : v); return out; }
const subst = (s, env) => String(s).replace(/\{([A-Za-z_]\w*)\}/g, (m, k) => (k in env ? fmt(env[k]) : m));

function axes3(group, labels, R, names = ['x', 'y', 'z']) {
  const dirs = [V(1, 0, 0), V(0, 1, 0), V(0, 0, 1)];
  dirs.forEach((d, i) => { group.add(arrow(V(0, 0, 0), d.clone().multiplyScalar(R), DIM, R * 0.006)); labels.push({ pos: d.clone().multiplyScalar(R * 1.07), text: names[i], dim: true }); });
}

/* ---------- Строители ---------- */

const B = {
  function_plot(p, { ex, env, uses }) {
    const g = new T.Group(), labels = [], [x0, x1] = p.x, [y0, y1] = p.y;
    const W = 6, H = 4.4, X = (x) => ((x - x0) / (x1 - x0) - 0.5) * W, Y = (y) => ((y - y0) / (y1 - y0) - 0.5) * H, at = (x, y, d = 0) => V(X(x), -d, Y(y));
    const grid = [], tx = ticks(p.x), ty = ticks(p.y);
    tx.forEach((x) => { grid.push(at(x, y0), at(x, y1)); labels.push({ pos: at(x, y0).add(V(0, 0, -0.2)), text: fmt(x), dim: true }); });
    ty.forEach((y) => { grid.push(at(x0, y), at(x1, y)); labels.push({ pos: at(x0, y).add(V(-0.22, 0, 0)), text: fmt(y), dim: true }); });
    g.add(lines(grid, DIM, 0.45));
    if (y0 <= 0 && y1 >= 0) g.add(arrow(at(x0, 0), at(x1, 0).add(V(0.25, 0, 0)), '#8A94C4', 0.014));
    if (x0 <= 0 && x1 >= 0) g.add(arrow(at(0, y0), at(0, y1).add(V(0, 0, 0.25)), '#8A94C4', 0.014));
    const curves = p.curves.map((c, i) => ({ c, f: ex(c.expr), m: mat(PAL[i % PAL.length], { emissive: PAL[i % PAL.length], emissiveIntensity: 0.25 }), g: new T.Group(), i }));
    const draw = (t) => {
      for (const q of curves) {
        q.g.children.forEach((m) => m.geometry && m.geometry.dispose()); q.g.clear();
        const N = 260; let run = [], last = null;
        const flush = () => { if (run.length > 1) q.g.add(tube(run, 0.035, q.m)); run = []; };
        for (let k = 0; k <= N; k++) {
          const x = x0 + ((x1 - x0) * k) / N, y = q.f({ ...env, x, t });
          const ok = Number.isFinite(y), inside = ok && y >= y0 && y <= y1;
          // Разрыв функции не соединяем, а выход за край доводим до границы.
          if (last && ok && last.ok && Math.abs(y - last.y) > (y1 - y0) * 3) flush();
          else if (last && ok && last.ok && inside !== last.inside) {
            const edge = (inside ? last.y : y) > y1 ? y1 : y0, u = (edge - last.y) / (y - last.y);
            run.push(at(last.x + (x - last.x) * u, edge, 0.02 + q.i * 0.02));
            if (!inside) flush();
          }
          if (inside) run.push(at(x, y, 0.02 + q.i * 0.02)); else if (!ok) flush();
          last = { ok, inside, x, y };
        }
        flush();
      }
    };
    draw(0);
    curves.forEach((q) => g.add(q.g));
    const legend = p.curves.map((c, i) => ({ text: subst(c.label, env), color: PAL[i % PAL.length] })).filter((c) => c.text);
    p.points.forEach((q) => { g.add(ball(at(q.x, q.y, 0.05), 0.085, mat('#FFFFFF'))); labels.push({ pos: at(q.x, q.y, 0.05).add(V(0.12, 0, 0.22)), text: q.label }); });
    return { group: g, labels, legend, view: [0.05, -1, 0.06], box: box3(V(-W / 2 - 0.45, -0.1, -H / 2 - 0.35), V(W / 2 + 0.3, 0.1, H / 2 + 0.3)), tick: uses('t') ? draw : null };
  },
  surface(p, { ex, env, uses }) {
    const g = new T.Group(), labels = [], [x0, x1] = p.x, [y0, y1] = p.y, N = 56, S = 5 / Math.max(x1 - x0, y1 - y0), f = ex(p.expr);
    const pos = new Float32Array((N + 1) ** 2 * 3), col = new Float32Array(pos.length), idx = [];
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j; idx.push(a, a + N + 1, a + 1, a + 1, a + N + 1, a + N + 2); }
    const geo = new T.BufferGeometry(); geo.setIndex(idx);
    geo.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
    const lo = new T.Color('#4059D6'), mid = new T.Color('#9FB2FF'), hi = new T.Color('#FFD59A'), c = new T.Color();
    let scale = null, zmin = 0, zmax = 1;
    const draw = (t) => {
      const zs = new Float64Array((N + 1) ** 2); let a = Infinity, b = -Infinity;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        let z = f({ ...env, x: x0 + ((x1 - x0) * i) / N, y: y0 + ((y1 - y0) * j) / N, t });
        if (!Number.isFinite(z)) z = NaN; else { a = Math.min(a, z); b = Math.max(b, z); }
        zs[i * (N + 1) + j] = z;
      }
      if (!(b > a)) { b = (Number.isFinite(a) ? a : 0) + 1; a = Number.isFinite(a) ? a - 1 : -1; }
      if (scale === null) { scale = Math.min(S, 3.2 / (b - a)); zmin = a; zmax = b; }
      const P = geo.attributes.position.array, C = geo.attributes.color.array;
      for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
        const k = i * (N + 1) + j, z = Number.isNaN(zs[k]) ? zmin : zs[k], u = Math.min(1, Math.max(0, (z - zmin) / (zmax - zmin)));
        P[k * 3] = (x0 + ((x1 - x0) * i) / N - (x0 + x1) / 2) * S; P[k * 3 + 1] = (y0 + ((y1 - y0) * j) / N - (y0 + y1) / 2) * S; P[k * 3 + 2] = (z - (zmin + zmax) / 2) * scale;
        u < 0.5 ? c.lerpColors(lo, mid, u * 2) : c.lerpColors(mid, hi, u * 2 - 1);
        C[k * 3] = c.r; C[k * 3 + 1] = c.g; C[k * 3 + 2] = c.b;
      }
      geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
    };
    draw(0);
    g.add(new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.6 })));
    const w = ((x1 - x0) * S) / 2, d = ((y1 - y0) * S) / 2, z = (-(zmax - zmin) * scale) / 2 - 0.15;
    g.add(arrow(V(-w, -d, z), V(w + 0.3, -d, z), '#8A94C4', 0.016), arrow(V(-w, -d, z), V(-w, d + 0.3, z), '#8A94C4', 0.016), arrow(V(-w, -d, z), V(-w, -d, -z + 0.3), '#8A94C4', 0.016));
    labels.push({ pos: V(w + 0.45, -d, z), text: `x: ${fmt(x0)}…${fmt(x1)}`, dim: true }, { pos: V(-w, d + 0.45, z), text: `y: ${fmt(y0)}…${fmt(y1)}`, dim: true }, { pos: V(-w, -d, -z + 0.45), text: `z: ${fmt(zmin)}…${fmt(zmax)}`, dim: true });
    return { group: g, labels, view: [0.9, -1.15, 0.85], tick: uses('t') ? draw : null };
  },
  trajectory(p, { ex, env }) {
    const g = new T.Group(), labels = [], [fx, fy, fz] = [p.x, p.y, p.z].map(ex), [t0, t1] = p.t, N = 240, raw = [];
    for (let i = 0; i <= N; i++) { const t = t0 + ((t1 - t0) * i) / N, v = V(fx({ ...env, t }), fy({ ...env, t }), fz({ ...env, t })); if ([v.x, v.y, v.z].every(Number.isFinite)) raw.push(v); }
    const b = new T.Box3().setFromPoints([...raw, V(0, 0, 0)]), size = b.getSize(V(0, 0, 0)), S = 5 / Math.max(size.x, size.y, size.z, 1e-6);
    const map = (v) => v.clone().multiplyScalar(S);
    axes3(g, labels, Math.max(1.2, Math.min(5.4, Math.max(size.x, size.y, size.z) * S * 1.05)));
    if (p.trace) g.add(tube(raw.map(map), 0.035, mat(PAL[0], { emissive: PAL[0], emissiveIntensity: 0.25 })));
    const dot = ball(map(raw[0] || V(0, 0, 0)), 0.16, mat(PAL[1], { emissive: PAL[1], emissiveIntensity: 0.3 })); g.add(dot);
    const span = t1 - t0, real = Math.min(8, Math.max(2, span));
    const tick = (s) => { const t = t0 + (((s % (real + 0.8)) / real) * span > span ? span : ((s % (real + 0.8)) / real) * span); const v = V(fx({ ...env, t }), fy({ ...env, t }), fz({ ...env, t })); if ([v.x, v.y, v.z].every(Number.isFinite)) dot.position.copy(map(v)); };
    return { group: g, labels, view: [0.45, -1.2, 0.5], tick };
  },
  solid(p) {
    const g = new T.Group(), labels = [], q = p.size, body = mat(PAL[0], { transparent: true, opacity: p.section === null ? 0.92 : 0.38, side: T.DoubleSide, depthWrite: p.section === null });
    let geo, H, cut;
    const up = (x) => x.rotateX(Math.PI / 2); // ось цилиндра и конуса вверх по z
    const k = p.section ?? 0;
    const poly = (n, r) => { const s = new T.Shape(); for (let i = 0; i < n; i++) { const w = (i / n) * 2 * Math.PI + Math.PI / n; s[i ? 'lineTo' : 'moveTo'](r * Math.cos(w), r * Math.sin(w)); } s.closePath(); return s; };
    const disc = (r) => new T.CircleGeometry(Math.max(r, 1e-4), 64);
    if (p.shape === 'box') { H = q.c; geo = new T.BoxGeometry(q.a, q.b, q.c); cut = () => new T.PlaneGeometry(q.a, q.b); }
    if (p.shape === 'sphere') { H = 2 * q.r; geo = new T.SphereGeometry(q.r, 48, 32); cut = () => disc(Math.sqrt(Math.max(0, q.r ** 2 - (k * H - q.r) ** 2))); }
    if (p.shape === 'cylinder') { H = q.h; geo = up(new T.CylinderGeometry(q.r, q.r, q.h, 64)); cut = () => disc(q.r); }
    if (p.shape === 'cone') { H = q.h; geo = up(new T.ConeGeometry(q.r, q.h, 64)); cut = () => disc(q.r * (1 - k)); }
    if (p.shape === 'pyramid' || p.shape === 'prism') {
      H = q.h; const R = q.a / 2 / Math.sin(Math.PI / q.n), top = p.shape === 'prism' ? R : 0, pts = [];
      const ring = (r, z) => Array.from({ length: q.n }, (_, i) => { const w = (i / q.n) * 2 * Math.PI + Math.PI / q.n; return [r * Math.cos(w), r * Math.sin(w), z]; });
      const a = ring(R, -H / 2), b = ring(top, H / 2);
      for (let i = 0; i < q.n; i++) { const j = (i + 1) % q.n; pts.push(...a[i], ...a[j], ...b[i]); if (top) pts.push(...a[j], ...b[j], ...b[i], ...b[i], ...b[j], 0, 0, H / 2); pts.push(...a[j], ...a[i], 0, 0, -H / 2); }
      geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); geo.computeVertexNormals();
      const r = p.shape === 'prism' ? R : R * (1 - k); cut = () => new T.ShapeGeometry(poly(q.n, Math.max(r, 1e-4)));
    }
    if (p.shape === 'torus') { H = 2 * q.r; geo = new T.TorusGeometry(q.R, q.r, 28, 72); cut = () => { const d = Math.sqrt(Math.max(0, q.r ** 2 - (k * H - q.r) ** 2)); return new T.RingGeometry(Math.max(0, q.R - d), q.R + d, 72); }; }
    geo.computeBoundingSphere(); const S = 2.4 / geo.boundingSphere.radius;
    const inner = new T.Group(); inner.scale.setScalar(S); g.add(inner);
    inner.add(new T.Mesh(geo, body));
    if (p.edges) inner.add(new T.LineSegments(new T.EdgesGeometry(geo, 25), new T.LineBasicMaterial({ color: '#E8EAF8' })));
    if (p.section !== null) {
      const z = -H / 2 + k * H, m = new T.Mesh(cut(), mat(PAL[1], { side: T.DoubleSide, emissive: PAL[1], emissiveIntensity: 0.25 })); m.position.z = z; inner.add(m);
    }
    labels.push({ pos: V(0, 0, (H / 2) * S + 0.35), text: Object.entries(q).map(([a, b]) => `${a} = ${fmt(b)}`).join(', ') });
    return { group: g, labels, view: [0.8, -1.2, 0.6] };
  },
  vectors(p) {
    const g = new T.Group(), labels = [], all = p.vectors.map((v) => [V(...v.from), V(...v.to)]);
    const sum = all.reduce((s, [a, b]) => s.add(b).sub(a), V(0, 0, 0));
    const M = Math.max(1e-6, ...all.flat().flatMap((v) => [Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)]), ...(p.show_sum ? [Math.abs(sum.x), Math.abs(sum.y), Math.abs(sum.z)] : [])), S = 2.8 / M;
    axes3(g, labels, 3.2);
    all.forEach(([a, b], i) => { const A = a.multiplyScalar(S), C = b.multiplyScalar(S); g.add(arrow(A, C, PAL[i % PAL.length], 0.05)); labels.push({ pos: A.clone().lerp(C, 0.6).add(V(0, 0, 0.24)), text: p.vectors[i].label, color: PAL[i % PAL.length] }); });
    if (p.show_sum) { const e = sum.multiplyScalar(S); g.add(arrow(V(0, 0, 0), e, '#FFFFFF', 0.065)); labels.push({ pos: e.clone().add(V(0, 0, 0.28)), text: 'сумма' }); }
    return { group: g, labels, view: [0.9, -1.1, 0.7] };
  },
  forces(p) {
    const g = new T.Group(), labels = [], a = (p.incline_deg * Math.PI) / 180, M = Math.max(1e-6, ...p.forces.map((f) => f.value));
    const n = V(-Math.sin(a), 0, Math.cos(a)), L = 5;
    let c = V(0, 0, 0);
    if (p.body === 'block') {
      if (a > 0.001) {
        const s = new T.Shape(); s.moveTo(0, 0); s.lineTo(L * Math.cos(a), 0); s.lineTo(L * Math.cos(a), L * Math.sin(a)); s.closePath();
        const m = new T.Mesh(new T.ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: false }), mat('#3A4478')); m.rotation.x = Math.PI / 2; m.position.set(-(L * Math.cos(a)) / 2, 0.8, -(L * Math.sin(a)) / 2); g.add(m);
        labels.push({ pos: V(-(L * Math.cos(a)) / 2 + 0.95, -0.85, -(L * Math.sin(a)) / 2 + 0.2), text: `${fmt(p.incline_deg)}°`, dim: true });
      } else { const m = new T.Mesh(new T.BoxGeometry(L, 1.6, 0.2), mat('#3A4478')); m.position.z = -0.1; g.add(m); }
      c = n.clone().multiplyScalar(0.45);
      const b = new T.Mesh(new T.BoxGeometry(1.3, 0.9, 0.9), mat(PAL[0])); b.position.copy(c); b.rotation.y = -a; g.add(b);
    } else g.add(ball(c, 0.2, mat(PAL[0])));
    p.forces.forEach((f, i) => {
      const w = (f.angle_deg * Math.PI) / 180, d = V(Math.cos(w), 0, Math.sin(w)), len = (f.value / M) * 2.3, o = c.clone().add(V(0, p.body === 'block' ? -0.95 : 0, 0)), e = o.clone().addScaledVector(d, len);
      if (f.value <= 0) return;
      g.add(arrow(o, e, PAL[(i + 1) % PAL.length], 0.055)); labels.push({ pos: e.clone().addScaledVector(d, 0.3), text: `${f.label} = ${fmt(f.value)}`, color: PAL[(i + 1) % PAL.length] });
    });
    
    return { group: g, labels, view: [0.18, -1, 0.16] };
  },
  orbit(p) {
    const g = new T.Group(), labels = [], M = Math.max(...p.bodies.map((b) => b.a * (1 + b.e))), S = 3 / M, moving = [];
    const c = ball(V(0, 0, 0), p.center.radius * S, mat(PAL[1], { emissive: PAL[1], emissiveIntensity: 0.6 }), 32); g.add(c); labels.push({ pos: V(0, 0, p.center.radius * S + 0.25), text: p.center.label });
    p.bodies.forEach((b, i) => {
      const at = (E) => V(b.a * (Math.cos(E) - b.e), b.a * Math.sqrt(1 - b.e ** 2) * Math.sin(E), 0).multiplyScalar(S), color = PAL[(i * 2) % PAL.length === 1 ? 2 : (i * 2) % PAL.length];
      g.add(tube(Array.from({ length: 121 }, (_, k) => at((k / 120) * 2 * Math.PI)), 0.012, flat(DIM)));
      const o = ball(at(0), Math.max(b.radius * S, 0.06), mat(color)); g.add(o);
      const lb = { pos: V(0, 0, 0), text: b.label }; labels.push(lb); moving.push({ b, o, lb, at });
    });
    const tick = (s) => moving.forEach(({ b, o, lb, at }) => { const m = (2 * Math.PI * s) / b.period; let E = m; for (let k = 0; k < 8; k++) E -= (E - b.e * Math.sin(E) - m) / (1 - b.e * Math.cos(E)); o.position.copy(at(E)); lb.pos.copy(o.position).add(V(0, 0, Math.max(b.radius * S, 0.06) + 0.2)); });
    tick(0);
    return { group: g, labels, view: [0, -1, 0.75], tick };
  },
  wave(p) {
    const g = new T.Group(), labels = [], k = (2 * Math.PI) / p.wavelength, w = k * p.speed;
    if (p.mode === 'interference') {
      const L = Math.max(4 * p.wavelength, p.gap * 1.6), S = 5 / L, A = p.amplitude, N = 64, H = Math.min(0.55, A * S);
      const src = [V(-p.gap / 2, -L * 0.42, 0), V(p.gap / 2, -L * 0.42, 0)], geo = new T.PlaneGeometry(5, 5, N, N), col = new Float32Array((N + 1) ** 2 * 3); geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
      const lo = new T.Color('#31409A'), hi = new T.Color('#FFD59A'), c = new T.Color(), P = geo.attributes.position, C = geo.attributes.color;
      const tick = (t) => {
        for (let i = 0; i < P.count; i++) { let z = 0; for (const s of src) z += Math.sin(k * Math.hypot(P.getX(i) / S - s.x, P.getY(i) / S - s.y) - w * t); z /= 2; P.setZ(i, z * H); c.lerpColors(lo, hi, z / 2 + 0.5); C.setXYZ(i, c.r, c.g, c.b); }
        P.needsUpdate = C.needsUpdate = true; geo.computeVertexNormals();
      };
      tick(0); g.add(new T.Mesh(geo, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.5 })));
      src.forEach((s, i) => { const o = ball(V(s.x * S, s.y * S, 0.25), 0.1, mat('#FFFFFF')); g.add(o); labels.push({ pos: V(s.x * S, s.y * S, 0.55), text: `источник ${i + 1}` }); });
      return { group: g, labels, view: [0.25, -1, 0.95], tick, box: box3(V(-2.6, -2.6, -0.6), V(2.6, 2.6, 0.7)) };
    }
    const W = 6, L = 3 * p.wavelength, S = W / L, N = 48, lon = p.mode === 'longitudinal', A = lon ? Math.min(p.amplitude, p.wavelength / 7) * S : Math.min(1.5, p.amplitude * S), items = [];
    const rows = lon ? [-0.5, -0.25, 0, 0.25, 0.5] : [0], m1 = mat(PAL[0]), m2 = mat(PAL[1], { emissive: PAL[1], emissiveIntensity: 0.3 });
    rows.forEach((r) => rows.forEach((q) => { if (!lon && (r || q)) return; for (let i = 0; i <= N; i++) { const mark = i === Math.round(N / 2) && !r && !q; const o = ball(V(0, 0, 0), mark ? 0.12 : lon ? 0.055 : 0.07, mark ? m2 : m1, mark ? 16 : 8); g.add(o); items.push({ o, x: (i / N - 0.5) * W, y: r, z: q }); } }));
    const tick = (t) => items.forEach(({ o, x, y, z }) => { const s = Math.sin((k * (x + W / 2)) / S - w * t); lon ? o.position.set(x + A * s, y, z) : o.position.set(x, 0, A * s); });
    tick(0);
    const z0 = lon ? -0.95 : -A - 0.35, lw = p.wavelength * S;
    g.add(arrow(V(0, 0, z0), V(-lw / 2, 0, z0), '#8A94C4', 0.014), arrow(V(0, 0, z0), V(lw / 2, 0, z0), '#8A94C4', 0.014)); labels.push({ pos: V(0, 0, z0 - 0.22), text: `длина волны ${fmt(p.wavelength)}` });
    if (!lon) { g.add(arrow(V(-W / 2 - 0.3, 0, 0), V(-W / 2 - 0.3, 0, A), '#8A94C4', 0.014)); labels.push({ pos: V(-W / 2 - 0.3, 0, A + 0.22), text: `A = ${fmt(p.amplitude)}` }); }
    return { group: g, labels, view: [0.12, -1, lon ? 0.35 : 0.12], tick, box: box3(V(-W / 2 - 0.5, -0.5, z0 - 0.3), V(W / 2 + 0.3, 0.5, Math.max(A, 0.6) + 0.3)) };
  },
  molecule(p) {
    const COL = { H: '#F2F4FF', C: '#6B7280', N: '#6E8BFF', O: '#FF6B6B', F: '#9BE564', Cl: '#5FD068', Br: '#B5533C', I: '#9B5DE5', S: '#FFD93D', P: '#FFA14A', Na: '#B18CFF', K: '#8E6BD8', Ca: '#7FD88F', Mg: '#6FCF97', Fe: '#E07A3F', Cu: '#D98E5F', Si: '#D8B98A', B: '#FFB5A7', Al: '#BFC6D1' }, RAD = { H: 0.25, C: 0.38, N: 0.36, O: 0.35, F: 0.33, S: 0.46, P: 0.46, Cl: 0.45, Na: 0.52, K: 0.6, Si: 0.48 };
    const g = new T.Group(), labels = [], pts = p.atoms.map((a) => V(...a.pos)), c = new T.Box3().setFromPoints(pts).getCenter(V(0, 0, 0)); pts.forEach((v) => v.sub(c));
    const S = 2.2 / Math.max(1, ...pts.map((v) => v.length() + 0.4)); pts.forEach((v) => v.multiplyScalar(S));
    p.atoms.forEach((a, i) => { const r = (RAD[a.el] || 0.45) * S; g.add(ball(pts[i], r, mat(COL[a.el] || '#C9A6FF', { roughness: 0.35 }), 28)); if (p.atoms.length <= 40) labels.push({ pos: pts[i], text: a.el, ink: true }); });
    const m = mat('#AEB6D9');
    p.bonds.forEach(([i, j, n]) => { const d = pts[j].clone().sub(pts[i]), o = V(0, 0, 1).cross(d); if (o.lengthSq() < 1e-6) o.set(1, 0, 0); o.normalize(); for (let k = 0; k < n; k++) { const s = o.clone().multiplyScalar((k - (n - 1) / 2) * 0.17 * S); g.add(seg(pts[i].clone().add(s), pts[j].clone().add(s), (n > 1 ? 0.05 : 0.08) * S, m)); } });
    return { group: g, labels, view: [0.25, -1, 0.3] };
  },
  lattice(p) {
    const base = { sc: [[0, 0, 0]], bcc: [[0, 0, 0], [0.5, 0.5, 0.5]], fcc: [[0, 0, 0], [0.5, 0.5, 0], [0.5, 0, 0.5], [0, 0.5, 0.5]] };
    base.diamond = [...base.fcc, ...base.fcc.map((v) => v.map((x) => x + 0.25))];
    base.nacl = [...base.fcc.map((v) => [...v, 0]), ...base.fcc.map(([x, y, z]) => [x + 0.5, y, z, 1])];
    const g = new T.Group(), n = p.repeat, S = 3.4 / n, seen = new Map(), near = { sc: 1, bcc: Math.sqrt(3) / 2, fcc: Math.SQRT1_2, nacl: 0.5, diamond: Math.sqrt(3) / 4 }[p.cell];
    for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) for (let k = -1; k <= n; k++) for (const b of base[p.cell]) { const q = [b[0] + i, b[1] + j, b[2] + k]; if (q.every((x) => x > -1e-6 && x < n + 1e-6)) seen.set(q.map((x) => x.toFixed(2)).join(), { v: V(...q).addScalar(-n / 2).multiplyScalar(S), kind: b[3] || 0 }); }
    const at = [...seen.values()], M = new T.Matrix4();
    [0, 1].forEach((kind) => { const a = at.filter((x) => x.kind === kind); if (!a.length) return; const im = new T.InstancedMesh(new T.SphereGeometry(near * S * (kind ? 0.2 : 0.29), 18, 12), mat(kind ? PAL[1] : PAL[0]), a.length); a.forEach((x, i) => im.setMatrixAt(i, M.makeTranslation(x.v.x, x.v.y, x.v.z))); g.add(im); });
    const pairs = []; for (let i = 0; i < at.length; i++) for (let j = 0; j < i; j++) if (Math.abs(at[i].v.distanceTo(at[j].v) / S - near) < 0.02) pairs.push(at[i].v, at[j].v);
    g.add(lines(pairs, '#7C87BD', 0.8));
    return { group: g, labels: [], view: [0.75, -1.2, 0.55] };
  },
  layers(p) {
    const g = new T.Group(), labels = [], total = p.layers.reduce((s, l) => s + l.thickness, 0), S = 2.5 / total;
    if (p.shape === 'stack') {
      let z = -(total * S * 1.2) / 2;
      p.layers.forEach((l) => { const t = l.thickness * S * 1.2, m = new T.Mesh(new T.BoxGeometry(3.4, 2.2, t * 0.96), mat(l.color)); m.position.z = z + t / 2; g.add(m); labels.push({ pos: V(1.75, -1.1, z + t / 2), text: l.label, side: true }); z += t; });
      return { group: g, labels, view: [0.65, -1.2, 0.4], box: box3(V(-1.9, -1.2, -1.6), V(2.6, 1.2, 1.6)) };
    }
    let r0 = 0; const cyl = p.shape === 'cylinder', H = 3.2, open = p.cut ? 1.5 * Math.PI : 2 * Math.PI, n = p.layers.length;
    p.layers.forEach((l, i) => {
      const r = r0 + l.thickness * S, m = mat(l.color, { side: T.DoubleSide, transparent: !p.cut && i < n - 1 ? false : !p.cut, opacity: p.cut ? 1 : i === n - 1 ? 0.35 : 0.6 });
      // Вырез смотрит на зрителя: четверть между −y и +x.
      if (cyl) { const c = new T.CylinderGeometry(r, r, H, 64, 1, true, Math.PI / 2, open); c.rotateX(Math.PI / 2); const q = new T.Mesh(c, m); g.add(q); const ring = (z) => { const o = new T.Mesh(new T.RingGeometry(r0, r, 64, 1, 0, open), m); o.position.z = z; return o; }; g.add(ring(H / 2), ring(-H / 2)); }
      else { const s = new T.SphereGeometry(r, 56, 36, Math.PI, open); s.rotateX(Math.PI / 2); g.add(new T.Mesh(s, m)); }
      if (p.cut) {
        const face = () => (cyl ? new T.PlaneGeometry(r - r0, H).translate((r + r0) / 2, 0, 0) : new T.RingGeometry(r0, r, 48, 1, -Math.PI / 2, Math.PI));
        const f1 = new T.Mesh(face(), m), f2 = new T.Mesh(face(), m); f1.rotation.x = Math.PI / 2; f2.rotation.set(Math.PI / 2, 0, 0); const w = new T.Group(); w.add(f2); w.rotation.z = -Math.PI / 2; g.add(f1, w);
      }
      const mid = (r0 + r) / 2, a = cyl ? 0 : ((i + 0.5) / n - 0.5) * 1.5;
      labels.push({ pos: p.cut ? (cyl ? V(mid, -0.03, H / 2 - 0.3 - i * 0.42) : V(mid * Math.cos(a), -0.03, mid * Math.sin(a))) : V(0, -mid, 0), text: l.label });
      r0 = r;
    });
    return { group: g, labels, view: [0.75, -1.05, 0.42] };
  },
  network(p) {
    const g = new T.Group(), labels = [], n = p.nodes.length, ix = new Map(p.nodes.map((a, i) => [a.id, i])), E = p.edges.map((e) => [ix.get(e[0]), ix.get(e[1]), e[2]]), pos = [];
    if (p.layout === 'timeline') p.nodes.forEach((a, i) => pos.push(V(n > 1 ? (i / (n - 1) - 0.5) * 5.6 : 0, 0, (i % 2 ? -1 : 1) * 0.55)));
    else if (p.layout === 'layers') { const lv = [...new Set(p.nodes.map((a) => a.group))].sort((a, b) => a - b), by = lv.map((q) => p.nodes.filter((a) => a.group === q)); p.nodes.forEach((a) => { const L = lv.indexOf(a.group), row = by[L], i = row.indexOf(a); pos.push(V(row.length > 1 ? (i / (row.length - 1) - 0.5) * Math.min(5.6, row.length * 1.7) : 0, 0, lv.length > 1 ? (0.5 - L / (lv.length - 1)) * 3.6 : 0)); }); }
    else {
      for (let i = 0; i < n; i++) { const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), w = i * 2.39996; pos.push(V(r * Math.cos(w), r * Math.sin(w), y).multiplyScalar(2)); }
      const d = V(0, 0, 0), k = 3.2 / Math.cbrt(n);
      for (let s = 0; s < 220; s++) { const F = pos.map(() => V(0, 0, 0)); for (let i = 0; i < n; i++) for (let j = 0; j < i; j++) { d.copy(pos[i]).sub(pos[j]); const L = Math.max(0.05, d.length()); d.multiplyScalar((k * k) / L / L); F[i].add(d); F[j].sub(d); } for (const [a, b] of E) { d.copy(pos[b]).sub(pos[a]); d.multiplyScalar(d.length() / k); F[a].add(d); F[b].sub(d); } const st = 0.25 * (1 - s / 220); pos.forEach((v, i) => v.addScaledVector(F[i], Math.min(1, st / Math.max(1e-6, F[i].length())))); }
      const c = pos.reduce((s, v) => s.add(v), V(0, 0, 0)).divideScalar(n); pos.forEach((v) => v.sub(c)); const M = 2.5 / Math.max(1e-6, ...pos.map((v) => v.length())); pos.forEach((v) => v.multiplyScalar(M));
    }
    const groups = [...new Set(p.nodes.map((a) => a.group))], R = n > 25 ? 0.13 : 0.2;
    p.nodes.forEach((a, i) => { const c = PAL[groups.indexOf(a.group) % PAL.length]; g.add(ball(pos[i], R, mat(c, { emissive: c, emissiveIntensity: 0.2 }))); labels.push({ pos: pos[i].clone().add(V(0, 0, p.layout === 'timeline' && i % 2 ? -R - 0.2 : R + 0.2)), text: a.label }); });
    E.forEach(([a, b, t]) => { if (a === b) return; const d = pos[b].clone().sub(pos[a]).normalize(); g.add(arrow(pos[a].clone().addScaledVector(d, R), pos[b].clone().addScaledVector(d, -R), '#7C87BD', 0.018)); if (t) labels.push({ pos: pos[a].clone().lerp(pos[b], 0.5), text: t, dim: true }); });
    return { group: g, labels, view: p.layout === 'force' ? [0.4, -1, 0.35] : [0.08, -1, 0.1] };
  },
  bars(p) {
    const g = new T.Group(), labels = [], R = p.rows.length, C = p.cols.length, step = 5 / Math.max(C, R * 0.8), top = Math.max(...p.values.flat(), 0), low = Math.min(...p.values.flat(), 0), S = 2.8 / Math.max(1e-9, top - low), X = (c) => (c - (C - 1) / 2) * step, Y = (r) => (r - (R - 1) / 2) * step * 0.9, z0 = -1.4 - low * S;
    g.add(lines([V(X(0) - step * 0.6, Y(0) - step * 0.6, z0), V(X(C - 1) + step * 0.6, Y(0) - step * 0.6, z0), V(X(0) - step * 0.6, Y(0) - step * 0.6, z0), V(X(0) - step * 0.6, Y(R - 1) + step * 0.6, z0)], '#8A94C4'));
    p.values.forEach((row, r) => row.forEach((v, c) => { const H = Math.max(0.01, Math.abs(v) * S), m = new T.Mesh(new T.BoxGeometry(step * 0.58, step * 0.5, H), mat(PAL[(R > 1 ? r : c) % PAL.length])); m.position.set(X(c), Y(r), z0 + (Math.sign(v) * H) / 2); g.add(m); labels.push({ pos: V(X(c), Y(r), z0 + v * S + (v < 0 ? -0.2 : 0.2)), text: `${fmt(v)}${p.unit ? ' ' + p.unit : ''}` }); }));
    p.cols.forEach((t, c) => labels.push({ pos: V(X(c), Y(0) - step * 0.75, z0 - 0.12), text: t, dim: true }));
    if (R > 1) p.rows.forEach((t, r) => labels.push({ pos: V(X(C - 1) + step * 0.75, Y(r), z0), text: t, dim: true }));
    return { group: g, labels, view: [0.45, -1.2, 0.5] };
  },
  circuit(p, { ex, env, uses }) {
    const g = new T.Group(), labels = [], P = (q, d = 0) => V(q[0], -d, q[1]), ink = mat('#C8D0F5', { emissive: '#8791C4', emissiveIntensity: 0.25 }), body = mat('#3C4780', { emissive: '#2A3365', emissiveIntensity: 0.35 }), W = 0.035, ends = new Map(), glows = [];
    const touch = (q) => ends.set(q.join(), (ends.get(q.join()) || 0) + 1);
    const text = (pos, s, extra) => { const v = subst(s, env); if (v) labels.push({ pos, text: v, ...extra }); };
    for (const q of p.parts) {
      if (q.kind === 'ground') { const a = P(q.at), l = (y, w) => g.add(seg(a.clone().add(V(-w, 0, y)), a.clone().add(V(w, 0, y)), W, ink)); touch(q.at); g.add(seg(a, a.clone().add(V(0, 0, -0.3)), W, ink)); l(-0.3, 0.32); l(-0.42, 0.2); l(-0.54, 0.09); text(a.clone().add(V(0.6, 0, -0.42)), q.label); continue; }
      const a = P(q.from), b = P(q.to), u = b.clone().sub(a), L = u.length(); u.normalize(); const v = V(-u.z, 0, u.x), c = a.clone().lerp(b, 0.5);
      const at = (x, y, d = 0) => c.clone().addScaledVector(u, x).addScaledVector(v, y).add(V(0, -d, 0)), ln = (...pts) => g.add(tube(pts, W, ink));
      const side = Math.abs(u.x) > 0.5 ? V(0, 0, 0.55) : V(0.32, 0, 0);
      if (q.kind !== 'npn' && q.kind !== 'nmos') { touch(q.from); touch(q.to); }
      const leads = (k) => { if (L / 2 > k) { ln(a, at(-k, 0)); ln(at(k, 0), b); } };
      const put = (extra = 0) => text(c.clone().add(side).add(Math.abs(u.x) > 0.5 ? V(0, 0, extra) : V(extra, 0, 0)), q.label, Math.abs(u.x) > 0.5 ? {} : { side: true });
      if (q.kind === 'wire') { ln(a, b); if (q.label) put(-0.2); }
      if (q.kind === 'resistor') { leads(0.55); const m = new T.Mesh(new T.BoxGeometry(1.1, 0.22, 0.42), body); m.position.copy(c); m.quaternion.setFromUnitVectors(V(1, 0, 0), u); g.add(m); const e = new T.LineSegments(new T.EdgesGeometry(m.geometry), new T.LineBasicMaterial({ color: '#C8D0F5' })); e.position.copy(m.position); e.quaternion.copy(m.quaternion); g.add(e); put(); }
      if (q.kind === 'capacitor') { leads(0.12); for (const s of [-0.12, 0.12]) g.add(tube([at(s, -0.38), at(s, 0.38)], W * 1.7, ink)); put(0.05); }
      if (q.kind === 'battery') { leads(0.1); g.add(tube([at(-0.1, -0.2), at(-0.1, 0.2)], W * 2.2, ink), tube([at(0.1, -0.42), at(0.1, 0.42)], W * 1.2, mat(PAL[1], { emissive: PAL[1], emissiveIntensity: 0.4 }))); labels.push({ pos: at(0.34, 0.28), text: '+', color: PAL[1] }, { pos: at(-0.34, 0.28), text: '−' }); const s = Math.abs(u.x) > 0.5 ? V(0, 0, 0.7) : V(-0.62, 0, 0); text(c.clone().add(s), q.label, Math.abs(u.x) > 0.5 ? {} : { left: true }); }
      if (q.kind === 'inductor') { leads(0.6); const pts = []; for (let i = 0; i <= 64; i++) { const x = -0.6 + (1.2 * i) / 64, w = ((i / 16) % 1) * Math.PI; pts.push(at(x, Math.sin(w) * 0.26)); } g.add(tube(pts, W, ink)); put(); }
      if (q.kind === 'diode' || q.kind === 'led') {
        leads(0.26); const s = new T.Shape(); s.moveTo(-0.26, -0.3); s.lineTo(-0.26, 0.3); s.lineTo(0.26, 0); s.closePath();
        const lit = q.kind === 'led', m = new T.Mesh(new T.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: false }), lit ? mat('#C4483E', { emissive: '#FF5B4A', emissiveIntensity: 0.1 }) : body); m.rotation.x = Math.PI / 2; const w = new T.Group(); w.add(m); m.position.y = 0.07; w.position.copy(c); w.rotation.y = -Math.atan2(u.z, u.x); g.add(w); ln(at(0.26, -0.3), at(0.26, 0.3));
        if (lit) { for (const d of [0, 0.22]) g.add(arrow(at(-0.05 + d, 0.36), at(0.17 + d, 0.68), PAL[1], 0.018)); if (q.glow !== undefined) glows.push({ f: ex(q.glow), m: m.material, at: c, col: '#FF5B4A' }); }
        put(lit ? 0.35 : 0);
      }
      if (q.kind === 'lamp') { leads(0.36); const r = new T.Mesh(new T.TorusGeometry(0.36, W, 10, 40), ink); r.position.copy(c); r.rotation.x = Math.PI / 2; g.add(r); const k = 0.25; ln(at(-k, -k), at(k, k)); ln(at(-k, k), at(k, -k)); if (q.glow !== undefined) { const d = new T.Mesh(new T.CircleGeometry(0.34, 32), mat('#4A4530', { emissive: '#FFD27A', emissiveIntensity: 0, side: T.DoubleSide })); d.position.copy(c).add(V(0, 0.03, 0)); d.rotation.x = Math.PI / 2; g.add(d); glows.push({ f: ex(q.glow), m: d.material, at: c, col: '#FFD27A' }); } put(); }
      if (q.kind === 'switch') { leads(0.4); g.add(ball(at(-0.4, 0), 0.07, ink, 12), ball(at(0.4, 0), 0.07, ink, 12)); g.add(tube([at(-0.4, 0), q.closed ? at(0.4, 0.03) : at(0.32, 0.42)], W * 1.3, mat(PAL[1]))); put(q.closed ? 0 : 0.05); }
      if (q.kind === 'meter') { leads(0.36); const r = new T.Mesh(new T.TorusGeometry(0.36, W, 10, 40), ink); r.position.copy(c); r.rotation.x = Math.PI / 2; g.add(r); text(c, q.label); }
      if (q.kind === 'npn' || q.kind === 'nmos') {
        // from: коллектор или сток, to: эмиттер или исток, base сбоку.
        const base = P(q.base), dx = Math.sign(base.x - c.x) || -1, X = (x, z) => c.clone().add(V(dx * x, 0, z)), up = Math.sign(a.z - b.z) || 1; [q.from, q.to, q.base].forEach(touch);
        const r = new T.Mesh(new T.TorusGeometry(0.55, W * 0.8, 10, 48), ink); r.position.copy(X(0.12, 0)); r.rotation.x = Math.PI / 2; g.add(r);
        if (q.kind === 'npn') { ln(a, X(0, 0.42 * up), X(0.3, 0.14 * up)); g.add(arrow(X(0.3, -0.14 * up), X(0, -0.42 * up), PAL[1], 0.03)); ln(X(0, -0.42 * up), b); g.add(tube([X(0.3, 0.32), X(0.3, -0.32)], W * 1.8, ink)); ln(X(0.3, 0), V(base.x, 0, c.z), base); }
        else { ln(a, X(0, 0.26 * up), X(0.24, 0.26 * up)); ln(X(0.24, -0.26 * up), X(0, -0.26 * up), b); for (const z of [0.26, 0, -0.26]) g.add(tube([X(0.24, z - 0.09), X(0.24, z + 0.09)], W * 1.4, ink)); g.add(arrow(X(0, 0), X(0.22, 0), PAL[1], 0.022)); ln(X(0, 0), X(0, -0.26 * up)); g.add(tube([X(0.36, 0.32), X(0.36, -0.32)], W * 1.4, ink)); ln(X(0.36, 0), V(base.x, 0, c.z), base); }
        text(X(-0.62, 0), q.label, dx < 0 ? { side: true } : { left: true });
      }
    }
    for (const [k, n] of ends) if (n > 2) g.add(ball(P(k.split(',').map(Number)), 0.09, ink, 14));
    for (const q of glows) { q.halo = new T.Mesh(new T.SphereGeometry(0.62, 20, 14), flat(q.col, { transparent: true, opacity: 0, depthWrite: false })); q.halo.position.copy(q.at); g.add(q.halo); }
    const shine = (t) => glows.forEach((q) => { const k = q.f({ ...env, t }), a = Number.isFinite(k) ? Math.min(1, Math.max(0, k)) : 0; q.m.emissiveIntensity = 0.08 + a * 1.6; q.halo.material.opacity = a * 0.34; });
    shine(0);
    let tick = null;
    const box = new T.Box3().setFromPoints(p.parts.flatMap((q) => (q.kind === 'ground' ? [P(q.at), P(q.at).add(V(0, 0, -0.55))] : [P(q.from), P(q.to), ...(q.base ? [P(q.base)] : [])]))).expandByVector(V(0.75, 0.1, 0.6));
    if (p.flow) {
      const pts = p.flow.path.map((q) => P(q, 0.09)), len = [0]; for (let i = 1; i < pts.length; i++) len.push(len[i - 1] + pts[i].distanceTo(pts[i - 1]));
      const total = len.at(-1), n = Math.min(60, Math.max(3, Math.round(total / 0.62))), f = ex(p.flow.speed), dots = Array.from({ length: n }, () => ball(V(0, 0, 0), 0.075, flat(PAL[1]), 10)); dots.forEach((d) => g.add(d));
      let s = 0, last = 0;
      tick = (t) => {
        let v = f({ ...env, t }); v = Number.isFinite(v) ? Math.max(-6, Math.min(6, v)) : 0; s += v * Math.min(0.1, Math.max(0, t - last)); last = t;
        dots.forEach((d, i) => { const x = (((s + (i * total) / n) % total) + total) % total; let k = 1; while (k < len.length - 1 && len[k] < x) k++; d.position.copy(pts[k - 1]).lerp(pts[k], (x - len[k - 1]) / Math.max(1e-9, len[k] - len[k - 1])); d.visible = Math.abs(v) > 1e-3; });
        shine(t);
      };
      tick(0);
    } else if (uses('t')) tick = shine;
    return { group: g, labels, view: [0.1, -1, 0.1], box, tick };
  },
};

/* ---------- Показ сцены ---------- */

export const stats = { frames: 0 }; // нужен проверкам: за экраном кадры не рисуются

export class SceneView {
  constructor(scene, { eco = false } = {}) {
    this.scene = scene; this.eco = eco; this.active = false; this.visible = false; this.paused = eco; this.time = 0; this.dead = false;
    this.params = structuredClone(scene.params); this.vars = {};
    const formula = !!FORMULA_SCENES[scene.type];
    for (const c of scene.controls) formula ? (this.vars[c.param] = c.value) : this.set(c.param, c.value);
    this.formula = formula;
    this.stage = h('div', { class: 'stage' });
    this.meters = h('div', { class: 'meters' });
    this.legend = h('div', { class: 'meters' });
    this.el = h('div', { class: 'scene' }, this.stage, h('div', { class: 'sbody' },
      scene.title && h('h4', {}, inline(scene.title)), scene.look_for && h('p', {}, inline(scene.look_for)), this.legend, this.meters,
      scene.controls.map((c) => {
        const out = h('output', {}, fmt(c.value)), id = `sl-${Math.random().toString(36).slice(2)}`;
        const inp = h('input', { type: 'range', id, min: String(c.min), max: String(c.max), step: String(c.step), oninput: () => { const v = Number(inp.value); out.textContent = fmt(v); formula ? (this.vars[c.param] = v) : this.set(c.param, v); this.dirty = true; this.wake(); } });
        inp.value = String(c.value);
        return h('div', { class: 'slider' }, h('label', { for: id }, inline(c.label)), out, inp);
      })));
    this.io = new IntersectionObserver((e) => { this.visible = e.at(-1).isIntersecting; this.visible ? this.start() : this.stop(); }, { rootMargin: '80px' });
    this.io.observe(this.stage);
    this.onVis = () => (document.hidden ? this.stop() : this.visible && this.start());
    document.addEventListener('visibilitychange', this.onVis);
    this.ro = new ResizeObserver(() => { this.resize(); this.wake(); }); this.ro.observe(this.stage);
  }
  set(path, v) { const k = path.split('.'), last = k.pop(), o = k.length ? getPath(this.params, k.join('.')) : this.params; if (o && typeof o === 'object') o[last] = this.scene.type === 'lattice' ? Math.round(v) : v; }
  init() {
    if (this.gl || this.dead) return;
    this.canvas = h('canvas', { 'aria-label': this.scene.fallback_text || this.scene.title || '3D-сцена', role: 'img' });
    this.gl = new T.WebGLRenderer({ canvas: this.canvas, antialias: !this.eco, alpha: true, powerPreference: this.eco ? 'low-power' : 'default' });
    this.gl.setPixelRatio(this.eco ? 1 : Math.min(devicePixelRatio, 2));
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.fail('Телефон освободил память видеокарты.', true); });
    this.world = new T.Scene(); this.root = new T.Group(); this.root.rotation.x = -Math.PI / 2; this.world.add(this.root);
    this.world.add(new T.HemisphereLight('#E6EBFF', '#2A2F55', 2.1)); const sun = new T.DirectionalLight('#FFFFFF', 1.9); this.cam = new T.PerspectiveCamera(38, 1, 0.05, 200); sun.position.set(2, 4, 5); this.cam.add(sun); this.world.add(this.cam);
    this.labelBox = h('div', { class: 'labels', 'aria-hidden': 'true' });
    this.tap = h('button', { type: 'button', class: 'tap', onclick: () => this.engage(true) }, h('span', {}, 'Коснись, чтобы вращать'));
    this.playBtn = iconBtn(this.paused ? 'play' : 'pause', 'Пауза или движение', () => { this.paused = !this.paused; this.playBtn.replaceChildren(icon(this.paused ? 'play' : 'pause')); this.wake(); });
    this.doneBtn = h('button', { type: 'button', class: 'btn', onclick: () => this.engage(false) }, 'Готово'); this.doneBtn.hidden = true;
    this.tools = h('div', { class: 'tools' }, this.doneBtn, this.playBtn, iconBtn('reset', 'Вернуть вид', () => this.home()));
    this.stage.replaceChildren(this.canvas, this.labelBox, this.tap, this.tools);
    this.orbit = new T.OrbitControls(this.cam, this.canvas); this.orbit.enablePan = false; this.orbit.enableDamping = false; this.orbit.enabled = false; this.canvas.style.touchAction = 'pan-y';
    this.orbit.addEventListener('change', () => this.wake());
    this.rebuild(true); this.resize(); this.home();
  }
  engage(on) { this.active = on; this.orbit.enabled = on; this.canvas.style.touchAction = on ? 'none' : 'pan-y'; this.tap.hidden = on; this.tap.style.display = on ? 'none' : ''; this.doneBtn.hidden = !on; }
  rebuild(first = false) {
    const env = { ...this.vars }, src = [];
    const ex = (s) => { const c = compileExpr(s); src.push(c); return c.eval; };
    const uses = (n) => src.some((c) => c.names.has(n));
    const o = B[this.scene.type](this.params, { ex, env, uses });
    if (this.content) this.dispose(this.content.group);
    this.root.clear(); this.root.add(o.group); this.content = o; this.dirty = false;
    if (o.tick) o.tick(this.time);
    this.playBtn.hidden = !o.tick;
    if (first) { this.root.updateMatrixWorld(true); const b = o.box ? o.box.clone() : new T.Box3().setFromObject(o.group).applyMatrix4(new T.Matrix4().makeRotationX(Math.PI / 2)); for (const l of o.labels) { const w = String(l.text).length * 0.12; b.expandByPoint(l.pos.clone().add(V(l.left ? 0 : l.side ? w : w / 2, 0, 0))); b.expandByPoint(l.pos.clone().add(V(l.side ? 0 : l.left ? -w : -w / 2, 0, 0))); } this.frame = b; }
    this.labelBox.replaceChildren(...o.labels.map((l) => { l.el = h('span', { class: `lb${l.dim ? ' dim' : ''}` }, l.text); if (l.color) l.el.style.color = l.color; if (l.ink) { l.el.style.color = '#0B0E1C'; l.el.style.textShadow = 'none'; l.el.style.fontWeight = '700'; } return l.el; }));
    this.legend.replaceChildren(...(o.legend || []).map((l) => { const d = h('div', {}, inline(l.text)); d.style.color = l.color; return d; }));
    if (this.params.readings && this.scene.type === 'circuit') this.meters.replaceChildren(...this.params.readings.map((r) => { let v; try { v = compileExpr(r.expr).eval({ ...env, t: this.time }); } catch { v = NaN; } return h('div', {}, r.label, h('b', {}, `${fmt(v)} ${r.unit}`)); }));
  }
  home() {
    const c = this.frame.getCenter(V(0, 0, 0)), s = this.frame.getSize(V(0, 0, 0)), d = V(...this.content.view).normalize(), asp = this.cam.aspect || 1;
    const tan = Math.tan((this.cam.fov * Math.PI) / 360), right = V(-d.y, d.x, 0).normalize(), up = V(0, 0, 0).crossVectors(d, right).normalize().multiplyScalar(-1);
    // Подбираем расстояние так, чтобы все восемь углов рамки попали в кадр.
    let dist = 0.1;
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) { const q = V((x * s.x) / 2, (y * s.y) / 2, (z * s.z) / 2), depth = q.dot(d); dist = Math.max(dist, depth + Math.abs(q.dot(right)) / (tan * asp), depth + Math.abs(q.dot(up)) / tan); }
    dist *= 1.14;
    const w = (v) => V(v.x, v.z, -v.y); // поворот корня
    this.orbit.target.copy(w(c)); this.cam.position.copy(w(c.clone().addScaledVector(d, dist))); this.cam.near = dist / 60; this.cam.far = dist * 12; this.cam.updateProjectionMatrix();
    this.orbit.minDistance = dist * 0.25; this.orbit.maxDistance = dist * 3; this.orbit.update(); this.wake();
  }
  resize() {
    if (!this.gl || this.dead) return;
    const w = this.stage.clientWidth, H = this.stage.clientHeight; if (!w || !H) return;
    const first = !this.w; this.w = w; this.H = H; this.gl.setSize(w, H, false); this.cam.aspect = w / H; this.cam.updateProjectionMatrix(); if (first) this.home();
  }
  start() {
    if (this.dead) return;
    if (!this.gl) {
      if (this.eco && !this.allowed) { this.stage.replaceChildren(h('button', { type: 'button', class: 'load tap', onclick: () => { this.allowed = true; this.start(); } }, h('span', {}, 'Показать 3D'))); return; }
      try { this.init(); } catch (e) { this.fail(e && e.message); return; }
    }
    this.running = true; this.wake();
  }
  stop() { this.running = false; if (this.raf) cancelAnimationFrame(this.raf); this.raf = 0; this.last = 0; }
  wake() { if (this.running && !this.raf && !this.dead) this.raf = requestAnimationFrame((t) => this.draw(t)); }
  draw(now) {
    this.raf = 0;
    if (!this.running || this.dead) return;
    try {
      const moving = this.content.tick && !this.paused;
      if (moving) { this.time += this.last ? Math.min(0.05, (now - this.last) / 1000) : 0; this.last = now; } else this.last = 0;
      if (this.dirty) this.rebuild();
      else if (moving) this.content.tick(this.time);
      this.gl.render(this.world, this.cam); stats.frames++;
      const p = V(0, 0, 0); this.root.updateMatrixWorld();
      for (const l of this.content.labels) {
        p.copy(l.pos).applyMatrix4(this.root.matrixWorld).project(this.cam);
        const x = ((p.x + 1) / 2) * this.w, y = ((1 - p.y) / 2) * this.H;
        l.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(${l.side ? '0' : l.left ? '-100%' : '-50%'},-50%)`; l.el.style.opacity = p.z > 1 ? '0' : '1';
      }
      if (moving) this.wake();
    } catch (e) { this.fail(e && e.message); }
  }
  dispose(g) { g.traverse((o) => { if (o.geometry) o.geometry.dispose(); for (const m of [].concat(o.material || [])) m.dispose(); }); }
  fail(why, again = false) {
    this.stop(); this.release();
    this.stage.replaceChildren(h('div', { class: 'load' }, h('div', {}, this.scene.fallback_text || 'Эту сцену не удалось показать.', again && h('div', {}, h('button', { type: 'button', class: 'btn', onclick: () => { this.dead = false; this.start(); } }, 'Показать снова')))));
    this.dead = true; this.why = why;
  }
  release() {
    if (this.content) this.dispose(this.content.group); if (this.orbit) this.orbit.dispose();
    if (this.gl) { this.gl.dispose(); this.gl.forceContextLoss(); } this.gl = this.content = this.orbit = null; this.w = 0;
  }
  destroy() { this.stop(); this.dead = true; this.io.disconnect(); this.ro.disconnect(); document.removeEventListener('visibilitychange', this.onVis); this.release(); }
}

export function brokenScene(scene) { return validateScene(scene).length > 0; }
