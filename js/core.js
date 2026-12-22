// Elsewhere — core math, primitives (JS distance functions + GLSL emitters), portals.
'use strict';

// ---------- vectors (plain arrays) ----------
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: a => Math.hypot(a[0], a[1], a[2]),
  norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
  abs: a => [Math.abs(a[0]), Math.abs(a[1]), Math.abs(a[2])],
};
// 3x3 matrix, row-major array of 9
const M3 = {
  mulv: (m, v) => [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]],
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const fmt = x => { const s = (+x).toFixed(4); return s.indexOf('.') < 0 ? s + '.0' : s; };
const v3s = a => `vec3(${fmt(a[0])},${fmt(a[1])},${fmt(a[2])})`;

// ---------- primitives ----------
// Every primitive: {t, m (material id), ...}. Optional rep:[axis,spacing,count], cond:{js:()=>bool, gl:'glsl bool expr'}
const box = (c, h, m, o = {}) => Object.assign({ t: 'box', c, h, m, r: 0 }, o);
const sph = (c, r, m, o = {}) => Object.assign({ t: 'sph', c, r, m }, o);
const cyl = (c, r, hh, axis, m, o = {}) => Object.assign({ t: 'cyl', c, r, hh, axis, m }, o);
const plane = (y, m, o = {}) => Object.assign({ t: 'pln', y, m }, o);
// gable roof: ridge along x. c = centre of the base, hx = half length, w = half width (z), ht = height
const roof = (c, hx, w, ht, m, o = {}) => Object.assign({ t: 'roof', c, hx, w, ht, m }, o);

function repLocal(p, pr) {
  const q = [p[0] - pr.c[0], p[1] - pr.c[1], p[2] - pr.c[2]];
  if (pr.rep) {
    const [ax, sp, n] = pr.rep;
    const k = clamp(Math.round(q[ax] / sp), 0, n - 1);
    q[ax] -= k * sp;
  }
  return q;
}
function sdBoxJ(q, h) {
  const x = Math.abs(q[0]) - h[0], y = Math.abs(q[1]) - h[1], z = Math.abs(q[2]) - h[2];
  return Math.hypot(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, Math.max(y, z)), 0);
}
function sdTriJ(px, py, qx, qy) { // iq isosceles triangle, apex at origin, base at y=qy
  px = Math.abs(px);
  const t1 = clamp((px * qx + py * qy) / (qx * qx + qy * qy), 0, 1);
  const ax = px - qx * t1, ay = py - qy * t1;
  const t2 = clamp(px / qx, 0, 1);
  const bx = px - qx * t2, by = py - qy;
  const s = -Math.sign(qy);
  const d1 = ax * ax + ay * ay, d2 = bx * bx + by * by;
  const e1 = s * (px * qy - py * qx), e2 = s * (py - qy);
  const dx = Math.min(d1, d2), dy = Math.min(e1, e2);
  return -Math.sqrt(dx) * Math.sign(dy);
}
function primSDF(pr, p) {
  switch (pr.t) {
    case 'box': return sdBoxJ(repLocal(p, pr), pr.h) - pr.r;
    case 'sph': { const q = repLocal(p, pr); return Math.hypot(q[0], q[1], q[2]) - pr.r; }
    case 'cyl': {
      const q = repLocal(p, pr), a = pr.axis;
      const rad = a === 0 ? Math.hypot(q[1], q[2]) : a === 1 ? Math.hypot(q[0], q[2]) : Math.hypot(q[0], q[1]);
      const dx = rad - pr.r, dy = Math.abs(q[a]) - pr.hh;
      return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
    }
    case 'pln': return p[1] - pr.y;
    case 'roof': {
      const q = repLocal(p, pr);
      const d2 = sdTriJ(q[2], pr.ht - q[1], pr.w, pr.ht);
      const dx = Math.abs(q[0]) - pr.hx;
      return Math.min(Math.max(d2, dx), 0) + Math.hypot(Math.max(d2, 0), Math.max(dx, 0));
    }
  }
  return 1e9;
}
function primGL(pr) {
  let q = pr.t === 'pln' ? '' : `vec3 q = p - ${v3s(pr.c)};`;
  if (pr.rep) {
    const [ax, sp, n] = pr.rep, c = 'xyz'[ax];
    q += ` q.${c} -= ${fmt(sp)}*clamp(floor(q.${c}/${fmt(sp)}+.5),0.,${fmt(n - 1)});`;
  }
  let d;
  switch (pr.t) {
    case 'box': d = `sdBox(q, ${v3s(pr.h)})` + (pr.r ? ` - ${fmt(pr.r)}` : ''); break;
    case 'sph': d = `length(q) - ${fmt(pr.r)}`; break;
    case 'cyl': {
      const a = pr.axis, rad = a === 0 ? 'q.yz' : a === 1 ? 'q.xz' : 'q.xy', ax = 'xyz'[a];
      d = `sdCyl(length(${rad}), q.${ax}, ${fmt(pr.r)}, ${fmt(pr.hh)})`; break;
    }
    case 'pln': q = ''; d = `p.y - ${fmt(pr.y)}`; break;
    case 'roof': d = `sdRoof(q, ${fmt(pr.hx)}, ${fmt(pr.w)}, ${fmt(pr.ht)})`; break;
  }
  const body = `{ ${q} float d = ${d}; if (d < res.x) res = vec2(d, ${fmt(pr.m)}); }`;
  return pr.cond ? `if (${pr.cond.gl}) ${body}` : body;
}

// ---------- door frames & portals ----------
function axisBox(c, rr, u, n, hr, hu, hn, m) {
  const h = [0, 1, 2].map(i => Math.abs(rr[i]) * hr + Math.abs(u[i]) * hu + Math.abs(n[i]) * hn);
  return box(c, h, m);
}
// freestanding door frame. base = bottom centre of the opening on the surface.
function frame(base, u, n, w, h, t, depth, m) {
  const rr = V.cross(u, n);
  const at = (a, b) => V.add(V.add(base, V.mul(rr, a)), V.mul(u, b));
  return [
    axisBox(at(-(w / 2 + t / 2), (h + t) / 2), rr, u, n, t / 2, (h + t) / 2, depth / 2, m),
    axisBox(at(w / 2 + t / 2, (h + t) / 2), rr, u, n, t / 2, (h + t) / 2, depth / 2, m),
    axisBox(at(0, h + t / 2), rr, u, n, w / 2 + t, t / 2, depth / 2, m),
  ];
}
// a portal opening. n points to its open side (where you stand to walk into it).
const door = (cell, base, u, n, w, h) => ({ cell, c: V.add(base, V.mul(u, h / 2)), u, n, hw: w / 2, hh: h / 2 });
const opening = (cell, c, u, n, hw, hh) => ({ cell, c, u, n, hw, hh });

// transform taking points that enter P (from its open side) to points leaving Q (on its open side)
function linkXf(P, Q) {
  const k = Q.hw / P.hw;
  const Pr = V.cross(P.u, P.n), Qr = V.cross(Q.u, Q.n);
  const M = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
    M[i * 3 + j] = -Qr[i] * Pr[j] + Q.u[i] * P.u[j] - Q.n[i] * P.n[j];
  const mc = M3.mulv(M, P.c);
  const t = [Q.c[0] - k * mc[0], Q.c[1] - k * mc[1], Q.c[2] - k * mc[2]];
  return { M, k, t };
}
const xfPoint = (X, p) => { const m = M3.mulv(X.M, p); return [X.k * m[0] + X.t[0], X.k * m[1] + X.t[1], X.k * m[2] + X.t[2]]; };
const xfDir = (X, d) => M3.mulv(X.M, d);

// Builds one-way portals from a level's doors + links. links: [a, b, levelDeltaAtoB]
function buildPortals(doors, links) {
  const out = [];
  for (const [a, b, lv = 0] of links) {
    const A = doors[a], B = doors[b];
    out.push(Object.assign({}, A, { dst: B.cell, xf: linkXf(A, B), lv, on: true, id: a, to: b }));
    out.push(Object.assign({}, B, { dst: A.cell, xf: linkXf(B, A), lv: -lv, on: true, id: b, to: a }));
  }
  for (const p of out) p.r = V.cross(p.u, p.n);
  return out;
}
