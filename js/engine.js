// Elsewhere — renderer, player physics and portal travel.
'use strict';

const G = {
  gl: null, canvas: null, ext: null, buf: null,
  cache: {}, prog: null, L: null, portals: [], ch: 0,
  orb: { cell: 0, pos: [0, 0, 0], r: .2, lev: 0, on: false, pulse: 0 },
  gh: { on: false, cell: 0, pos: [0, 0, 0], f: [0, 0, 1], s: 1 },
  avOn: true, door: 0, fade: 1, fadeC: [1, 1, 1], flash: 0, self: 0, exposure: 1,
  rs: .62, frameTimes: [], lastAdapt: 0, time: 0,
};
const P = { cell: 0, pos: [0, 0, 0], r: [-1, 0, 0], u: [0, 1, 0], f: [0, 0, 1], pitch: 0, vel: [0, 0, 0], s: 1, lev: 0, grounded: false, bob: 0, eyeH: 1.6, frozen: false };
const FOV_TAN = Math.tan(34 * Math.PI / 180);
const UNIFORMS = ['uRes', 'uTime', 'uZero', 'uCamPos', 'uCamRot', 'uCam', 'uPN', 'uPA', 'uPB', 'uPR', 'uPU', 'uPM', 'uOrb', 'uOrbI',
  'uAvP', 'uAvR', 'uAvI', 'uGhP', 'uGhR', 'uGhI', 'uDoor', 'uFx', 'uFadeC'];

const Engine = {
  init(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) return false;
    G.gl = gl; G.canvas = canvas;
    G.ext = gl.getExtension('KHR_parallel_shader_compile');
    G.buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, G.buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return true;
  },
  // starts compiling a chapter's shader (non-blocking where the browser allows it)
  prepare(ch) {
    const C = CHAPTERS[ch], key = C.build.name;
    if (G.cache[key]) return G.cache[key];
    const gl = G.gl, L = C.build();
    const mk = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const vs = mk(gl.VERTEX_SHADER, VERT), fs = mk(gl.FRAGMENT_SHADER, buildFrag(L));
    const p = gl.createProgram();
    gl.attachShader(p, vs); gl.attachShader(p, fs); gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    const info = { key, L, p, vs, fs, loc: null, failed: false };
    info.ready = () => !G.ext || gl.getProgramParameter(p, G.ext.COMPLETION_STATUS_KHR);
    info.finish = () => {
      if (info.loc || info.failed) return !info.failed;
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
        console.error('Shader error', key, gl.getShaderInfoLog(fs), gl.getProgramInfoLog(p));
        info.failed = true; return false;
      }
      info.loc = {}; for (const u of UNIFORMS) info.loc[u] = gl.getUniformLocation(p, u);
      return true;
    };
    G.cache[key] = info;
    return info;
  },
  // makes a prepared chapter current (call once its shader is ready)
  use(ch) {
    const info = Engine.prepare(ch);
    if (!info.finish()) return false;
    G.ch = ch; G.prog = info; G.L = info.L;
    G.portals = buildPortals(G.L.doors, G.L.links);
    const gl = G.gl, loc = info.loc;
    gl.useProgram(info.p);
    const A = new Float32Array(MAXP * 4), B = new Float32Array(MAXP * 4), R = new Float32Array(MAXP * 4), U = new Float32Array(MAXP * 4);
    G.portals.forEach((p, i) => {
      A.set([...p.c, p.cell], i * 4); B.set([...p.n, p.dst], i * 4);
      R.set([...p.r, p.hw * 1.015], i * 4); U.set([...p.u, p.hh * 1.015], i * 4);
    });
    gl.uniform1i(loc.uPN, G.portals.length);
    gl.uniform4fv(loc.uPA, A); gl.uniform4fv(loc.uPB, B); gl.uniform4fv(loc.uPR, R); gl.uniform4fv(loc.uPU, U);
    Engine.uploadPortalXf();
    return true;
  },
  uploadPortalXf() {
    const M = new Float32Array(MAXP * 16);
    G.portals.forEach((p, i) => {
      const X = p.xf, o = i * 16;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) M[o + c * 4 + r] = X.k * X.M[r * 3 + c];
      M[o + 12] = X.t[0]; M[o + 13] = X.t[1]; M[o + 14] = X.t[2];
      M[o + 3] = X.k; M[o + 7] = p.lv; M[o + 11] = p.on ? 1 : 0; M[o + 15] = 1;
    });
    G.gl.uniformMatrix4fv(G.prog.loc.uPM, false, M);
  },
  resize() {
    const c = G.canvas, dpr = Math.min(window.devicePixelRatio || 1, 2);
    let w = Math.max(64, Math.round(c.clientWidth * dpr * G.rs)), h = Math.max(48, Math.round(c.clientHeight * dpr * G.rs));
    const cap = 1.3e6;
    if (w * h > cap) { const k = Math.sqrt(cap / (w * h)); w = Math.round(w * k); h = Math.round(h * k); }
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  },
  adapt(dt, now) {
    const ft = G.frameTimes; ft.push(dt); if (ft.length > 40) ft.shift();
    if (now - G.lastAdapt < 1.6 || ft.length < 20) return;
    const avg = ft.reduce((a, b) => a + b, 0) / ft.length;
    if (avg > 1 / 36 && G.rs > .3) { G.rs = Math.max(.3, G.rs * .84); G.lastAdapt = now; ft.length = 0; }
    else if (avg < 1 / 57 && G.rs < 1) { G.rs = Math.min(1, G.rs * 1.08); G.lastAdapt = now; ft.length = 0; }
  },
  draw() {
    const gl = G.gl, info = G.prog; if (!info) return;
    Engine.resize();
    const loc = info.loc, c = G.canvas;
    gl.viewport(0, 0, c.width, c.height);
    gl.uniform2f(loc.uRes, c.width, c.height);
    gl.uniform1f(loc.uTime, G.time);
    gl.uniform1i(loc.uZero, 0);
    const [r, cu, cf] = camBasis();
    const e = V.add(eye(), V.mul(P.u, Math.sin(P.bob) * .035 * P.s));
    gl.uniform3fv(loc.uCamPos, e);
    gl.uniformMatrix3fv(loc.uCamRot, false, [...r, ...cu, ...cf]);
    gl.uniform4f(loc.uCam, P.cell, P.s, FOV_TAN, P.lev);
    const o = G.orb;
    gl.uniform4f(loc.uOrb, o.pos[0], o.pos[1], o.pos[2], o.r);
    gl.uniform4f(loc.uOrbI, o.cell, o.lev, o.on ? 1 : 0, o.pulse);
    const inv = (f, u) => { const x = V.cross(u, f); return [x[0], u[0], f[0], x[1], u[1], f[1], x[2], u[2], f[2]]; };
    gl.uniform3fv(loc.uAvP, V.add(P.pos, V.mul(P.u, Math.abs(Math.sin(P.bob)) * .03 * P.s)));
    gl.uniformMatrix3fv(loc.uAvR, false, inv(P.f, P.u));
    gl.uniform4f(loc.uAvI, P.s, P.cell, G.avOn ? 1 : 0, 0);
    const g = G.gh;
    gl.uniform3fv(loc.uGhP, g.pos);
    gl.uniformMatrix3fv(loc.uGhR, false, inv(g.f, [0, 1, 0]));
    gl.uniform4f(loc.uGhI, g.s, g.cell, g.on ? 1 : 0, 0);
    gl.uniform4f(loc.uDoor, G.door, 0, 0, 0);
    gl.uniform4f(loc.uFx, G.fade, G.self, G.flash, G.exposure);
    gl.uniform3fv(loc.uFadeC, G.fadeC);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  },
};

// ---------- player ----------
function eye() { return V.add(P.pos, V.mul(P.u, P.eyeH * P.s)); }
function camBasis() {
  const c = Math.cos(P.pitch), s = Math.sin(P.pitch);
  return [P.r, V.sub(V.mul(P.u, c), V.mul(P.f, s)), V.add(V.mul(P.f, c), V.mul(P.u, s))];
}
function orthonormal() {
  P.u = V.norm(P.u);
  P.f = V.norm(V.sub(P.f, V.mul(P.u, V.dot(P.f, P.u))));
  P.r = V.cross(P.f, P.u);
}
function placePlayer(sp) {
  P.cell = sp.cell; P.pos = sp.pos.slice(); P.u = [0, 1, 0]; P.f = sp.f.slice(); orthonormal();
  P.pitch = 0; P.vel = [0, 0, 0]; P.s = 1; P.lev = 0; P.grounded = false; P.bob = 0;
}
function look(dx, dy) {
  const a = dx * .0023;
  P.f = V.add(V.mul(P.f, Math.cos(a)), V.mul(P.r, Math.sin(a)));
  orthonormal();
  P.pitch = clamp(P.pitch - dy * .0023, -1.45, 1.45);
}
function worldSDF(p) {
  let d = 1e9;
  for (const pr of G.L.cells[P.cell].prims) {
    if (pr.cond && !pr.cond.js()) continue;
    const x = primSDF(pr, p); if (x < d) d = x;
  }
  return d;
}
function sdfGrad(p) {
  const h = .004 * P.s;
  return V.norm([worldSDF([p[0] + h, p[1], p[2]]) - worldSDF([p[0] - h, p[1], p[2]]),
    worldSDF([p[0], p[1] + h, p[2]]) - worldSDF([p[0], p[1] - h, p[2]]),
    worldSDF([p[0], p[1], p[2] + h]) - worldSDF([p[0], p[1], p[2] - h])]);
}
const BODY = [[.35, .35], [.9, .33], [1.42, .3]];
function collide() {
  let g = false;
  for (let it = 0; it < 4; it++) {
    let moved = false;
    for (const [hgt, r0] of BODY) {
      const rad = r0 * P.s, c = V.add(P.pos, V.mul(P.u, hgt * P.s)), d = worldSDF(c);
      if (d < rad) {
        const n = sdfGrad(c);
        P.pos = V.add(P.pos, V.mul(n, rad - d + 1e-5 * P.s));
        const vn = V.dot(P.vel, n); if (vn < 0) P.vel = V.sub(P.vel, V.mul(n, vn));
        if (V.dot(n, P.u) > .55) g = true;
        moved = true;
      }
    }
    if (!moved) break;
  }
  if (!g && V.dot(P.vel, P.u) <= .05 * P.s) {
    const c = V.add(P.pos, V.mul(P.u, .35 * P.s));
    if (worldSDF(c) < .38 * P.s) g = true;
  }
  P.grounded = g;
}
function crossPortals(e0, e1) {
  let hit = null, bt = 2;
  for (const p of G.portals) {
    if (!p.on || p.cell !== P.cell) continue;
    const d0 = V.dot(V.sub(e0, p.c), p.n), d1 = V.dot(V.sub(e1, p.c), p.n);
    if (d0 >= 0 && d1 < 0) {
      const t = d0 / (d0 - d1), h = V.sub(V.add(e0, V.mul(V.sub(e1, e0), t)), p.c);
      if (Math.abs(V.dot(h, p.r)) <= p.hw * 1.015 && Math.abs(V.dot(h, p.u)) <= p.hh * 1.015 && t < bt) { bt = t; hit = p; }
    }
  }
  if (!hit) return null;
  const X = hit.xf;
  P.pos = xfPoint(X, P.pos);
  P.vel = V.mul(xfDir(X, P.vel), X.k);
  P.f = xfDir(X, P.f); P.u = xfDir(X, P.u); orthonormal();
  P.s *= X.k; P.lev += hit.lv; P.cell = hit.dst;
  return hit;
}
// one physics step; returns the portal crossed, if any
function stepPlayer(dt, inp) {
  if (P.frozen) { P.vel = [0, 0, 0]; return null; }
  const s = P.s, sp = (inp.run ? 7.4 : 4.2) * s;
  let x = inp.x, z = inp.z; const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l; }
  const wish = V.add(V.mul(P.f, z * sp), V.mul(P.r, x * sp));
  let vu = V.dot(P.vel, P.u), vh = V.sub(P.vel, V.mul(P.u, vu));
  vh = V.lerp(vh, wish, 1 - Math.exp(-(P.grounded ? 12 : 2.8) * dt));
  vu -= 16 * s * dt;
  if (inp.jump && P.grounded) { vu = 4.4 * s; P.grounded = false; }
  vu = Math.max(vu, -26 * s);
  P.vel = V.add(vh, V.mul(P.u, vu));
  const e0 = eye();
  P.pos = V.add(P.pos, V.mul(P.vel, dt));
  collide();
  const moving = V.len(vh) / s;
  if (P.grounded && moving > .5) P.bob += dt * moving * 2.1; else P.bob *= .9;
  return crossPortals(e0, eye());
}
