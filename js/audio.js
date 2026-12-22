// Elsewhere — synthesized sound: drifting chords per world, chimes, portal breath, footsteps.
'use strict';

const Snd = {
  ctx: null, on: true, voices: [], humG: null,
  init() {
    if (this.ctx) { this.ctx.resume && this.ctx.resume(); return; }
    try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { this.ctx = null; return; }
    const c = this.ctx;
    this.out = c.createGain(); this.out.gain.value = this.on ? .9 : 0;
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 3;
    this.out.connect(comp); comp.connect(c.destination);
    this.rev = c.createConvolver(); this.rev.buffer = this.impulse(3.6);
    const rg = c.createGain(); rg.gain.value = .55; this.rev.connect(rg); rg.connect(this.out);
    this.bus = c.createGain(); this.bus.connect(this.out); this.bus.connect(this.rev);
    this.padF = c.createBiquadFilter(); this.padF.type = 'lowpass'; this.padF.frequency.value = 1100; this.padF.Q.value = .4;
    this.padF.connect(this.bus);
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = .07; lg.gain.value = 450;
    lfo.connect(lg); lg.connect(this.padF.frequency); lfo.start();
    const n = c.sampleRate * 2; this.noise = c.createBuffer(1, n, c.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    // the light's hum
    this.humG = c.createGain(); this.humG.gain.value = 0; this.humG.connect(this.bus);
    for (const [f, t] of [[523.25, 'sine'], [784.9, 'sine'], [1046.5, 'triangle']]) {
      const o = c.createOscillator(), g = c.createGain(); o.type = t; o.frequency.value = f; g.gain.value = t === 'triangle' ? .15 : .4;
      const tr = c.createOscillator(), tg = c.createGain(); tr.frequency.value = 3 + f / 400; tg.gain.value = .25;
      tr.connect(tg); tg.connect(g.gain); o.connect(g); g.connect(this.humG); o.start(); tr.start();
    }
  },
  impulse(sec) {
    const c = this.ctx, n = Math.floor(c.sampleRate * sec), b = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.8); }
    return b;
  },
  get t() { return this.ctx.currentTime; },
  mute(m) { this.on = !m; if (this.ctx) this.out.gain.setTargetAtTime(m ? 0 : .9, this.t, .1); },
  mood(freqs, vol = 1) {
    if (!this.ctx) return;
    const c = this.ctx, now = this.t;
    for (const v of this.voices) { v.g.gain.cancelScheduledValues(now); v.g.gain.setTargetAtTime(0, now, 1.2); v.o.forEach(o => o.stop(now + 6)); }
    this.voices = [];
    if (!freqs) return;
    freqs.forEach((f, i) => {
      const g = c.createGain(); g.gain.value = 0; g.connect(this.padF);
      const o1 = c.createOscillator(), o2 = c.createOscillator(); o1.type = 'sine'; o2.type = 'triangle';
      o1.frequency.value = f; o2.frequency.value = f * 1.004; o2.detune.value = 4;
      const g2 = c.createGain(); g2.gain.value = .35; o2.connect(g2); g2.connect(g); o1.connect(g);
      const w = c.createOscillator(), wg = c.createGain(); w.frequency.value = .05 + i * .031; wg.gain.value = .018 * vol;
      w.connect(wg); wg.connect(g.gain);
      o1.start(); o2.start(); w.start();
      g.gain.setTargetAtTime((.045 - i * .006) * vol, now, 1.5);
      this.voices.push({ g, o: [o1, o2, w] });
    });
  },
  hum(level) { if (this.humG) this.humG.gain.setTargetAtTime(Math.min(level, 1) * .05, this.t, .15); },
  tone(f, when, dur, vol, type = 'sine') {
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(vol, when + .012); g.gain.exponentialRampToValueAtTime(.0001, when + dur);
    o.connect(g); g.connect(this.bus); o.start(when); o.stop(when + dur + .05);
  },
  chime() {
    if (!this.ctx) return;
    const now = this.t, base = 523.25, steps = [0, 2, 4, 7, 9, 12, 16];
    steps.forEach((s, i) => { const f = base * Math.pow(2, s / 12); this.tone(f, now + i * .085, 3.2, .09); this.tone(f * 2, now + i * .085, 1.6, .025); });
  },
  noiseBurst(dur, f0, f1, vol, q = 1.2) {
    const c = this.ctx, now = this.t, s = c.createBufferSource(), bp = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; bp.type = 'bandpass'; bp.Q.value = q;
    bp.frequency.setValueAtTime(f0, now); bp.frequency.exponentialRampToValueAtTime(f1, now + dur);
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(vol, now + dur * .35); g.gain.exponentialRampToValueAtTime(.0001, now + dur);
    s.connect(bp); bp.connect(g); g.connect(this.bus); s.start(now, Math.random()); s.stop(now + dur + .1);
  },
  whoosh() {
    if (!this.ctx) return;
    this.noiseBurst(.9, 260, 2600, .16, .9);
    const now = this.t; this.tone(1568, now + .05, 1.4, .025); this.tone(2093, now + .12, 1.2, .018);
  },
  step(scale) {
    if (!this.ctx) return;
    const f = 700 / Math.pow(scale, .35);
    this.noiseBurst(.12, f * (1 + Math.random() * .3), f * .6, .045, 2.2);
  },
  thud() { if (!this.ctx) return; this.noiseBurst(.5, 140, 60, .22, 1.5); this.tone(55, this.t, .6, .12); },
  swell() {
    if (!this.ctx) return;
    this.noiseBurst(2.6, 200, 4200, .09, .6);
    const now = this.t; [261.63, 329.63, 392, 523.25].forEach((f, i) => this.tone(f, now + .6 + i * .05, 4, .05));
  },
};
