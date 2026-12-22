// Elsewhere — game flow, input, chapter logic and the ending.
'use strict';
{
  const $ = id => document.getElementById(id);
  const canvas = $('c');
  const wait = s => new Promise(r => setTimeout(r, s * 1000));
  const show = (el, on) => el.classList.toggle('hidden', !on);
  let mode = 'boot', last = performance.now() / 1000, chT = 0, flags = {}, hintsShown = 0, locked = false, dragMode = false;
  let rec = [], recT = 0, ghost = null, maxCh = 0, stepIdx = 0, thudT = 0, saidTimer = 0, hintTimer = 0;
  const keys = {}, touch = { x: 0, z: 0, jump: false };

  // ---------- saving (one viewer's browser only) ----------
  const store = {
    load() { try { return JSON.parse(localStorage.getItem('elsewhere.v1') || '{}'); } catch (e) { return {}; } },
    save() { try { localStorage.setItem('elsewhere.v1', JSON.stringify({ ch: maxCh, rec })); } catch (e) { } },
  };

  // ---------- words ----------
  function say(text, dur = 5.5, dark = false) {
    const el = $('say'); el.querySelector('span').textContent = text;
    el.querySelector('span').style.color = dark ? '#2a2118' : '';
    el.querySelector('span').style.textShadow = dark ? 'none' : '';
    show(el, true); clearTimeout(saidTimer); saidTimer = setTimeout(() => show(el, false), dur * 1000);
  }
  function hint(text) {
    const el = $('hint'); el.querySelector('span').textContent = text; show(el, true);
    clearTimeout(hintTimer); hintTimer = setTimeout(() => show(el, false), 9000);
  }
  async function card(C) {
    const el = $('card'); el.querySelector('.num').textContent = C.num ? 'Chapter ' + C.num : '';
    el.querySelector('.name').textContent = C.name; show(el, true); await wait(2.3); show(el, false);
  }

  // ---------- fades ----------
  let fadeTarget = 1, fadeRate = 1, fadeDone = null;
  function fadeTo(v, sec, col) {
    if (col) G.fadeC = col;
    fadeTarget = v; fadeRate = Math.abs(v - G.fade) / Math.max(sec, .01);
    return new Promise(r => { fadeDone = r; if (G.fade === v) { fadeDone = null; r(); } });
  }
  async function compiled(ch) {
    const info = Engine.prepare(ch);
    while (!info.ready()) await wait(.05);
    return info.finish();
  }

  // ---------- chapters ----------
  async function startChapter(ch) {
    mode = 'trans';
    show($('pause'), false); show($('end'), false); show($('say'), false); show($('hint'), false); show($('touch'), true);
    if (G.fade < 1) await fadeTo(1, .9, [1, .98, .95]);
    show($('status'), true); $('status').textContent = 'Building the next place…';
    if (!(await compiled(ch))) { $('status').textContent = 'This chapter could not be drawn on this device.'; return; }
    Engine.use(ch);
    const C = CHAPTERS[ch];
    maxCh = Math.max(maxCh, Math.min(ch, 4)); store.save();
    placePlayer(C.spawn);
    G.orb = { cell: C.orb.cell, pos: C.orb.pos.slice(), r: C.orb.r, lev: C.orb.lev || 0, on: true, pulse: 0 };
    G.door = 0; G.gh.on = false; G.self = 0; G.avOn = true; G.exposure = 1; P.frozen = false;
    chT = 0; flags = {}; hintsShown = 0; stepIdx = 0;
    if (ch === 0) { rec = []; recT = 0; }
    if (C.finale) setupFinale();
    if (ch + 1 < CHAPTERS.length) Engine.prepare(ch + 1);
    Snd.mood(C.moods[Math.min(P.cell, C.moods.length - 1)]);
    card(C);
    await wait(1.2);
    mode = $('pause').classList.contains('hidden') ? 'play' : 'pause';
    fadeTo(0, 2.2);
    await wait(1.6);
    if (C.open && G.ch === ch) say(C.open);
  }
  async function collect() {
    const C = CHAPTERS[G.ch], ch = G.ch;
    mode = 'trans'; G.orb.on = false; G.flash = 1.2;
    Snd.chime(); Snd.hum(0);
    if (ch === 0) store.save();
    say(C.done, 6, true);
    await wait(.25);
    await fadeTo(1, 2.4, [1, .98, .95]);
    await wait(2.4);
    startChapter(ch + 1);
  }

  // ---------- the light, waiting ----------
  function synthPath() { // used only if chapter one was never walked on this device
    const segs = [[0, 0, 0, 1.2, 3.5, 3], [0, 1.2, 3.5, -.4, 6, 2.5], [0, -.4, 6, 0, 7.95, 2], [1, 0, .05, 0, 10.85, 5]], out = [];
    let t = 0;
    for (const [c, x0, z0, x1, z1, dur] of segs) {
      const f = V.norm([x1 - x0, 0, z1 - z0]);
      for (let s = 0; s < dur; s += .05, t += .05) { const k = s / dur; out.push([t, c, x0 + (x1 - x0) * k, 0, z0 + (z1 - z0) * k, f[0], f[2]]); }
    }
    return out;
  }
  function setupFinale() {
    P.frozen = true; G.avOn = false; G.self = 1;
    G.orb.pos = eye(); G.orb.r = .22;
    const path = rec.length > 20 ? rec : synthPath();
    const end = path[path.length - 1][0];
    ghost = { path, i: 0, t: Math.max(0, end - 40), end, walk: false, met: false };
    G.gh = { on: false, cell: 0, pos: [0, 0, 0], f: [0, 0, 1], s: 1 };
    Snd.mood(CHAPTERS[5].moods[1], .8);
  }
  function updateGhost(dt) {
    const g = ghost; if (!g || g.met) return;
    g.t += dt;
    const gp = G.gh;
    if (g.t < g.end) {
      while (g.i < g.path.length - 2 && g.path[g.i + 1][0] < g.t) g.i++;
      const a = g.path[g.i], b = g.path[g.i + 1] || a, k = clamp((g.t - a[0]) / Math.max(b[0] - a[0], 1e-3), 0, 1);
      const same = a[1] === b[1];
      gp.cell = same ? a[1] : (k < .5 ? a[1] : b[1]);
      const src = same ? null : (k < .5 ? a : b);
      gp.pos = same ? [a[2] + (b[2] - a[2]) * k, 0, a[4] + (b[4] - a[4]) * k] : [src[2], 0, src[4]];
      const f = V.norm([a[5] + (b[5] - a[5]) * k, 0, a[6] + (b[6] - a[6]) * k]); if (V.len(f) > .1) gp.f = f;
    } else { // the last few steps
      gp.cell = 1; const to = V.sub([0, 0, 12], gp.pos); to[1] = 0; const d = V.len(to);
      if (d > .01) { gp.f = V.norm(to); gp.pos = V.add(gp.pos, V.mul(gp.f, Math.min(d, 1.3 * dt))); }
    }
    gp.on = true;
    const head = V.add(gp.pos, [0, 1.35, 0]);
    if (gp.cell === 1 && !flags.crossed) { flags.crossed = true; say('They followed a light here, too.', 6); }
    if (gp.cell === 1 && V.len(V.sub(head, eye())) < 1.2) { g.met = true; ending(); }
  }
  async function ending() {
    mode = 'fin'; show($('touch'), false); Snd.chime(); Snd.swell(); G.flash = 2;
    try { document.exitPointerLock && document.exitPointerLock(); } catch (e) { }
    await fadeTo(1, 1.6, [1, .97, .92]);
    say('It was you.', 3.2, true);
    await wait(3.6);
    say('Every light you followed was you, waiting for yourself to arrive.', 5, true);
    await wait(5.4);
    Snd.mood(null); G.gh.on = false;
    show($('end'), true); mode = 'end';
  }

  // ---------- per-chapter rules ----------
  function doorSeen() {
    const e = eye(), [r, cu, cf] = camBasis(), asp = canvas.clientWidth / Math.max(canvas.clientHeight, 1);
    for (let k = -1; k <= 1; k++) for (const y of [.3, 1.1, 1.9]) for (const dz of [-.55, 0, .55]) {
      const v = V.sub([1.5, y, 8 + 30 * k + dz], e), z = V.dot(v, cf);
      if (z < .05 || V.len(v) > 16) continue;
      if (Math.abs(V.dot(v, r) / z) < FOV_TAN * asp * 1.12 + .1 && Math.abs(V.dot(v, cu) / z) < FOV_TAN * 1.12 + .1) return true;
    }
    return false;
  }
  function logic(dt, crossed) {
    const C = CHAPTERS[G.ch];
    chT += dt;
    if (!C.finale) for (; hintsShown < C.hints.length && chT > C.hints[hintsShown][0]; hintsShown++) hint(C.hints[hintsShown][1]);
    if (crossed && C.moods.length > 1) Snd.mood(C.moods[Math.min(P.cell, C.moods.length - 1)]);
    if (G.ch === 0) {
      recT += dt;
      if (!rec.length || recT - rec[rec.length - 1][0] >= .05) rec.push([+recT.toFixed(2), P.cell, +P.pos[0].toFixed(3), 0, +P.pos[2].toFixed(3), +P.f[0].toFixed(3), +P.f[2].toFixed(3)]);
      if (P.cell === 0 && P.pos[2] > 8.7 && !flags.behind) { flags.behind = true; say('Nothing behind it. Only through it.'); }
    }
    if (G.ch === 2) {
      const inDoor = P.pos[0] > 1.25 && P.pos[2] > 7.2 && P.pos[2] < 8.8;
      if (P.pos[0] > 2.15) flags.inside = true;
      const want = (flags.inside || inDoor || !doorSeen()) ? 1 : 0;
      if (want !== G.door) { G.door = want; if (G.time - thudT > 1.4) { Snd.thud(); thudT = G.time; } }
      if (chT > 14 && !flags.self) { flags.self = true; say('Who is that, ahead of you?', 4.5); }
    }
    if (G.ch === 4 && crossed) {
      if (P.lev === 1 && !flags.out) { flags.out = true; say('Did you get smaller? Or did everything else get larger?', 6); }
      else if (P.lev >= 2) say('Too far out. The light is one room further in.', 5);
      else if (P.lev < 0) say('Too far in. The light is further out.', 5);
    }
    if (C.finale) {
      if (chT > 7 && !flags.coming) { flags.coming = true; say('Someone is coming.', 5); }
      if (chT > 17 && !flags.walk) { flags.walk = true; say('Do you recognize the way they walk?', 6); }
      updateGhost(dt);
    }
    // the light
    const o = G.orb;
    if (o.on && !C.finale && o.cell === P.cell && o.lev === P.lev) {
      const d = V.len(V.sub(eye(), o.pos));
      Snd.hum(Math.pow(clamp(1.25 - d / P.s / 16, 0, 1), 2));
      if (d < o.r + .95 * P.s) collect();
    } else Snd.hum(0);
  }

  // ---------- frame loop ----------
  function frame(ts) {
    tick(ts / 1000);
    requestAnimationFrame(frame);
  }
  function tick(now, forceDt) {
    const dt = forceDt || clamp(now - last, 0, .05); last = now;
    G.time += dt;
    if (G.fade !== fadeTarget) {
      const s = Math.sign(fadeTarget - G.fade); G.fade += s * fadeRate * dt;
      if ((s > 0 && G.fade >= fadeTarget) || (s < 0 && G.fade <= fadeTarget)) { G.fade = fadeTarget; if (fadeDone) { const f = fadeDone; fadeDone = null; f(); } }
    }
    G.flash = Math.max(0, G.flash - dt * 1.1);
    G.orb.pulse = Math.sin(G.time * 2.4);
    if (mode === 'play') {
      const turn = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0);
      if (turn) look(turn * dt * 900, 0);
      const inp = {
        x: (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0) + touch.x,
        z: (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0) + touch.z,
        run: keys.ShiftLeft || keys.ShiftRight, jump: keys.Space || touch.jump,
      };
      let crossed = null;
      const n = dt > 1 / 45 ? 3 : 2;
      for (let i = 0; i < n; i++) crossed = stepPlayer(dt / n, inp) || crossed;
      if (crossed) Snd.whoosh();
      const si = Math.floor(P.bob / Math.PI); if (si !== stepIdx) { stepIdx = si; if (P.grounded) Snd.step(P.s); }
      logic(dt, crossed);
    } else if (mode === 'title') {
      look(dt * 14, 0);
    }
    if (G.ch === 5 && G.self) G.orb.pos = eye();
    if (!forceDt) Engine.adapt(dt, now);
    Engine.draw();
  }

  // ---------- input ----------
  function lock() {
    dragMode = false;
    try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => { dragMode = true; }); } catch (e) { dragMode = true; }
  }
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    show($('dot'), locked && mode === 'play');
    if (!locked && (mode === 'play' || mode === 'trans') && !dragMode && !touchMode) pause();
  });
  document.addEventListener('pointerlockerror', () => { dragMode = true; });
  let dragging = false;
  canvas.addEventListener('mousedown', () => { if (mode === 'play' && !locked) { lock(); dragging = true; } });
  window.addEventListener('mouseup', () => { dragging = false; });
  window.addEventListener('mousemove', e => { if ((locked || dragging) && mode !== 'pause' && mode !== 'end') look(e.movementX, e.movementY); });
  window.addEventListener('keydown', e => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'play') { locked ? document.exitPointerLock() : pause(); return; } if (mode === 'pause' && e.code === 'KeyP') { resume(); return; } }
    if (e.code === 'KeyM') { $('mute').click(); return; }
    keys[e.code] = true;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  });
  window.addEventListener('keyup', e => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden && mode === 'play') pause(); });

  // touch: left half walks, right half looks
  let touchMode = false;
  window.addEventListener('touchstart', () => { if (!touchMode) { touchMode = true; $('touch').style.display = 'block'; } }, { capture: true, passive: true });
  {
    const stick = $('stick'); let moveId = null, lookId = null, ox = 0, oy = 0, lx = 0, ly = 0;
    canvas.addEventListener('touchstart', e => {
      for (const t of e.changedTouches) {
        if (t.clientX < innerWidth / 2 && moveId === null) { moveId = t.identifier; ox = t.clientX; oy = t.clientY; stick.style.display = 'block'; stick.style.left = ox + 'px'; stick.style.top = oy + 'px'; }
        else if (lookId === null) { lookId = t.identifier; lx = t.clientX; ly = t.clientY; }
      }
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', e => {
      for (const t of e.changedTouches) {
        if (t.identifier === moveId) { touch.x = clamp((t.clientX - ox) / 50, -1, 1); touch.z = clamp(-(t.clientY - oy) / 50, -1, 1); }
        if (t.identifier === lookId) { look((t.clientX - lx) * 1.4, (t.clientY - ly) * 1.4); lx = t.clientX; ly = t.clientY; }
      }
      e.preventDefault();
    }, { passive: false });
    const endT = e => { for (const t of e.changedTouches) { if (t.identifier === moveId) { moveId = null; touch.x = touch.z = 0; stick.style.display = 'none'; } if (t.identifier === lookId) lookId = null; } };
    canvas.addEventListener('touchend', endT); canvas.addEventListener('touchcancel', endT);
    const jb = $('jump');
    jb.addEventListener('touchstart', e => { touch.jump = true; e.preventDefault(); }, { passive: false });
    jb.addEventListener('touchend', () => { touch.jump = false; });
    const pb = $('pauseBtn'); // touchstart, because browsers send no click while the other thumb is still walking
    pb.addEventListener('touchstart', e => { pause(); e.preventDefault(); }, { passive: false });
    pb.addEventListener('click', pause);
  }

  // ---------- menus ----------
  let pausedFrom = 'play';
  function pause() {
    if (mode !== 'play' && mode !== 'trans') return;
    pausedFrom = mode; if (mode === 'play') mode = 'pause';
    for (const k in keys) keys[k] = false;
    $('chapters').innerHTML = CHAPTERS.slice(0, maxCh + 1).filter(c => !c.finale).map((c, i) => `<button class="ghost" data-ch="${i}">${c.num}. ${c.name}</button>`).join('');
    show($('pause'), true); show($('dot'), false);
  }
  function resume() {
    show($('pause'), false);
    if (mode === 'pause') mode = 'play';
    if (!touchMode) lock();
  }
  $('resume').addEventListener('click', resume);
  $('restart').addEventListener('click', () => { if (!touchMode) lock(); startChapter(G.ch); });
  $('chapters').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; if (!touchMode) lock(); startChapter(+b.dataset.ch); });
  $('mute').addEventListener('click', () => { Snd.mute(Snd.on); $('mute').textContent = 'Sound: ' + (Snd.on ? 'on' : 'off'); });
  function begin(ch) {
    Snd.init(); if (!touchMode) lock();
    show($('title'), false);
    startChapter(ch);
  }
  $('begin').addEventListener('click', () => begin(0));
  $('cont').addEventListener('click', () => begin(maxCh));
  $('again').addEventListener('click', () => { if (!touchMode) lock(); show($('end'), false); startChapter(0); });

  // ---------- boot ----------
  async function start(data) {
    if (!Engine.init(canvas)) { $('err').style.display = 'flex'; show($('title'), false); return; }
    G.fadeC = [.027, .027, .047];
    const saved = Object.assign(store.load(), data || {});
    maxCh = saved.ch | 0; if (Array.isArray(saved.rec)) rec = saved.rec;
    window.claude?.hot?.snapshot?.(() => ({ ch: maxCh, rec }));
    requestAnimationFrame(frame);
    if (!(await compiled(0))) { $('status').textContent = 'Your graphics driver could not build this world.'; return; }
    Engine.use(0);
    placePlayer({ cell: 0, pos: [-3.2, 0, -3], f: V.norm([.3, 0, 1]) });
    G.orb = { cell: 1, pos: [0, 1.45, 12], r: .22, lev: 0, on: true, pulse: 0 };
    G.avOn = false; mode = 'title';
    fadeTo(0, 2.5);
    $('status').textContent = '';
    $('begin').disabled = false;
    if (maxCh > 0) { $('cont').style.display = ''; show($('cont'), true); $('cont').textContent = 'Continue: ' + CHAPTERS[maxCh].name; }
    for (let i = 1; i < 5; i++) { Engine.prepare(i); await wait(.4); }
  }
  // test hooks (local dev server only): advance time by hand and capture the canvas
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) window.__E = { G, P, look, eye, keys, CHAPTERS,
    get mode() { return mode; }, set mode(m) { mode = m; },
    startChapter: ch => { show($('title'), false); return startChapter(ch); },
    run(sec, dt = 1 / 30) { for (let t = 0; t < sec; t += dt) tick(performance.now() / 1000, dt); },
    async go(ch) {
      while (!G.prog) await wait(.1);
      startChapter(ch); await wait(.05);
      for (let i = 0; i < 120 && mode !== 'play'; i++) { this.run(.1); await wait(.1); }
      G.fade = 0; fadeTarget = 0; G.rs = 1; this.run(.1); return mode;
    },
    shot(n) { Engine.draw(); return fetch('/shot?n=' + n, { method: 'POST', body: canvas.toDataURL('image/png') }).then(r => r.text()); } };
  window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
