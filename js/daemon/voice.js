/* ---------------------------------------------------------------------------
 * voice.js — how the daemon speaks without words: sound and light together.
 *
 * The daemon has thoughts and feelings of its own and cannot talk. Every
 * sound it makes has a light: a stone flashes when its note sounds, a
 * remembered place flickers when it calls. No text, no speech.
 *
 *   completion hunger
 *     Everything built so far is a melody: each stone a note, in the order it
 *     was placed (in the harmonic series, not a human scale). It plays it
 *     again and again, each stone lighting up as it sounds, and the phrase
 *     always stops one note short: silence where the next stone should be.
 *     When it is hungry enough, its wish slips out in that silence: the place
 *     it wants flickers for a moment, longer the hungrier it is.
 *     Every new stone is judged out loud: four notes and four flashes, one for
 *     each thing it cares about (sweet = right, sour and a stutter of light =
 *     wrong), always in the same order, so the players can learn which is
 *     which. Accepted: the missing note sounds at last. Refused: it roars, and
 *     keeps complaining, louder and faster, until the stone is taken away
 *     (relief) or, after a while, it swallows it with a sigh and the stone
 *     stays a sour note in its melody. When it changes its mind, everything
 *     flashes and its voice slides. Left waiting, it knocks from under the
 *     ground, harder and faster, and the whole field shakes with light.
 *
 *   dataset homesickness
 *     Every material has its own sound (limestone knocks, pale stone rings like
 *     glass, brick is warm, wood clicks dry). Under everything two low tones
 *     beat against each other: the gap in its data. The places it remembers
 *     for the stone in your hand call with that stone's sound, from where they
 *     are (left / right), faster and louder as you come close. A stone locked
 *     in sounds with the echo of the room it once stood in, and the stones
 *     already found answer one by one. The two low tones come closer with every
 *     stone and meet when a memory is whole. Left alone, it goes over its old
 *     memories, stone by stone, quietly.
 *
 * Sound starts with the first click or key (browsers allow nothing earlier).
 * M switches it off and on.
 * ------------------------------------------------------------------------- */
(function (RUIN) {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const HARM = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];       // its intervals: the harmonic series
  const ROOT = 49;                                          // Hz

  // a heartbeat: deep, round, clean thumps (no noise, no buzz)
  // "lub": two merged low thumps (the two valves closing ~20 ms apart); "dub": one, a little higher
  function heartBuffer(sr, dub) {
    const len = Math.floor(sr * (dub ? 0.2 : 0.26)), d = new Float32Array(len);
    const bumps = dub ? [[0, 0.85, 0.02, 64]] : [[0, 1, 0.024, 54], [0.024, 0.75, 0.022, 50]];
    let peak = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      let x = 0;
      for (const [t0, amp, tau, f0] of bumps) {
        const u = t - t0;
        if (u < 0) continue;
        const env = (u / tau) * Math.exp(1 - u / tau);          // a soft swell and fall, no click
        const f = f0 * (0.85 + 0.15 * Math.exp(-u * 30));        // it sinks a little: depth
        const ph = 2 * Math.PI * f * u;
        // the deep tone itself is too low for small speakers: its clean overtones carry it,
        // and the ear hears the depth from them (the 'missing fundamental')
        x += amp * env * (0.3 * Math.sin(ph) + 0.8 * Math.sin(2 * ph) + 1.0 * Math.sin(3 * ph) + 0.75 * Math.sin(4 * ph) + 0.4 * Math.sin(5 * ph) + 0.15 * Math.sin(6 * ph));
      }
      d[i] = x;
      peak = Math.max(peak, Math.abs(x));
    }
    // fuller, so it carries: a gentle soft-clip raises its body without any buzz
    const K = 4.2, norm = Math.tanh(K);
    for (let i = 0; i < len; i++) d[i] = Math.tanh(K * d[i] / (peak || 1)) / norm;
    return d;
  }

  class Voice {
    constructor({ game, growth, scene }) {
      this.game = game;
      this.growth = growth;
      this.scene = scene;
      this.t = 0;
      this.queue = [];
      this.flashes = new Map();       // stone → until
      this.forced = new Map();        // ghost key → until
      this.prevOn = new Map();
      this.muted = false;
      this.quiet = 0;                 // seconds since anything happened
      this.phrase = null;
      this.nextAt = 1;
      this.callAt = new Map();
      this.unknownAt = new Map();
      this.complainAt = new Map();
      this.knockAt = 2;
      this.calmUntil = 0;
      const wake = () => this.start();
      window.addEventListener('pointerdown', wake);
      window.addEventListener('keydown', (ev) => {
        if (ev.key === 'm' || ev.key === 'M') { this.muted = !this.muted; this.applyGain(); }
        wake();
      });
      game.on((type, d) => this.event(type, d));
    }

    /* ---- the instrument -------------------------------------------------------------- */
    start() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const ctx = (this.ctx = new AC());
        this.master = ctx.createGain();
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -18; comp.ratio.value = 4;
        this.master.connect(comp); comp.connect(ctx.destination);
        // space: a dark, feeding-back delay (the room it is in)
        this.send = ctx.createGain(); this.send.gain.value = 1;
        const dl = ctx.createDelay(1.5); dl.delayTime.value = 0.29;
        const fb = ctx.createGain(); fb.gain.value = 0.42;
        const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
        this.send.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(this.master);
        // the hum of the gap in its data (homesickness) and the thin tension (hunger)
        this.drone = [0, 1].map(() => { const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 65.4; return o; });
        this.droneGain = ctx.createGain(); this.droneGain.gain.value = 0;
        const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 400;
        this.drone.forEach((o) => { o.connect(dlp); o.start(); });
        dlp.connect(this.droneGain); this.droneGain.connect(this.master);
        this.tense = ctx.createOscillator(); this.tense.type = 'sine'; this.tense.frequency.value = 1400;
        this.tenseGain = ctx.createGain(); this.tenseGain.gain.value = 0;
        this.tense.connect(this.tenseGain); this.tenseGain.connect(this.master); this.tense.start();
        this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
        const data = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
        // hunger's growl: a deep rumble that beats with its heart
        const rs = ctx.createBufferSource(); rs.buffer = this.noiseBuf; rs.loop = true;
        const rf = ctx.createBiquadFilter(); rf.type = 'lowpass'; rf.frequency.value = 95; rf.Q.value = 6;
        this.growl = ctx.createGain(); this.growl.gain.value = 0;
        rs.connect(rf); rf.connect(this.growl); this.growl.connect(this.master); rs.start();
        this.applyGain();
        // its heartbeat, built once: lub and dub (heartBuffer below)
        this.heart = [0, 1].map((k) => {
          const d = heartBuffer(ctx.sampleRate, k === 1), buf = ctx.createBuffer(1, d.length, ctx.sampleRate);
          buf.getChannelData(0).set(d);
          return buf;
        });
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    }
    applyGain() { if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.8, this.ctx.currentTime, 0.05); }
    get ok() { return this.ctx && this.ctx.state === 'running' && !this.muted; }
    out(node, pan, wet) {
      const ctx = this.ctx, p = ctx.createStereoPanner();
      p.pan.value = clamp(pan || 0, -1, 1);
      node.connect(p); p.connect(this.master);
      if (wet) { const g = ctx.createGain(); g.gain.value = wet; p.connect(g); g.connect(this.send); }
    }
    tone(f, { gain = 0.1, attack = 0.005, decay = 0.4, type = 'sine', pan = 0, wet = 0.3, delay = 0, lp = 0, glide = 0 } = {}) {
      if (!this.ok) return;
      const ctx = this.ctx, t = ctx.currentTime + delay;
      const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
      if (glide) o.frequency.exponentialRampToValueAtTime(f * glide, t + attack + decay);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
      let n = o;
      if (lp) { const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; o.connect(fl); n = fl; }
      n.connect(g); this.out(g, pan, wet);
      o.start(t); o.stop(t + attack + decay + 0.05);
    }
    noise({ gain = 0.1, dur = 0.05, freq = 1200, Q = 1, type = 'bandpass', pan = 0, wet = 0.2, delay = 0, sweep = 0 } = {}) {
      if (!this.ok) return;
      const ctx = this.ctx, t = ctx.currentTime + delay;
      const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = Q;
      if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(40, freq * sweep), t + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); this.out(g, pan, wet);
      s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
    }

    /** each material's own sound */
    stone(mat, { gain = 0.2, pan = 0, wet = 0.3, delay = 0, lp = 0 } = {}) {
      const o = { pan, wet, delay };
      switch (mat) {
        case 'pale':   // glass-like ring, two inharmonic partials
          this.tone(1318, { ...o, gain: gain * 0.5, decay: 0.9, lp });
          this.tone(3407, { ...o, gain: gain * 0.18, decay: 0.5, lp });
          break;
        case 'brick':  // warm and round
          this.tone(330, { ...o, gain: gain * 0.6, decay: 0.35, type: 'triangle', lp: lp || 1400 });
          this.tone(660, { ...o, gain: gain * 0.15, decay: 0.2, lp });
          break;
        case 'wood':   // dry click
          this.noise({ ...o, gain: gain * 0.8, dur: 0.035, freq: 3000, type: 'highpass' });
          this.tone(523, { ...o, gain: gain * 0.35, decay: 0.08, lp });
          break;
        default:       // limestone: a hollow knock
          this.tone(176, { ...o, gain: gain * 0.7, decay: 0.28, lp });
          this.noise({ ...o, gain: gain * 0.5, dur: 0.05, freq: 900, Q: 2 });
      }
    }

    /* ---- light ------------------------------------------------------------------------ */
    flash(p, dur) { if (p) this.flashes.set(p, Math.max(this.flashes.get(p) || 0, this.t + dur)); }
    glow(key, dur) { this.forced.set(key, this.t + dur); }
    later(delay, fn) { this.queue.push({ at: this.t + delay, fn }); }
    panOf(x) { return clamp(x / 0.75, -1, 1); }

    /* ---- completion hunger: the phrase that stops one note short ------------------------ */
    pitch(i) { return ROOT * HARM[i % HARM.length] * (i % HARM.length < 5 ? 2 : 1); }
    /** each stone its own note: a wandering melody over two octaves, a big step each time */
    noteOf(p) {
      if (p._note) return p._note;
      const SC = [1, 9 / 8, 5 / 4, 4 / 3, 3 / 2, 5 / 3, 15 / 8, 2, 9 / 4, 5 / 2, 8 / 3, 3, 10 / 3, 15 / 4];
      let j;
      do { j = Math.floor(Math.random() * SC.length); } while (this._lastJ != null && Math.abs(j - this._lastJ) < 3);
      this._lastJ = j;
      p._note = 196 * SC[j];
      p._timbre = ['sine', 'triangle', 'bell'][Math.floor(Math.random() * 3)];
      return p._note;
    }
    /** a note in tune, or the same note out of tune: against itself, bent and sour */
    sing(f, ok, { gain = 0.14, pan = 0, timbre = 'sine', delay = 0, len = 0.6 } = {}) {
      const type = timbre === 'bell' ? 'sine' : timbre;
      if (ok) {
        this.tone(f, { gain, decay: len, pan, wet: 0.45, type, delay });
        if (timbre === 'bell') this.tone(f * 2.76, { gain: gain * 0.25, decay: len * 0.5, pan, wet: 0.45, delay });
      } else {
        this.tone(f, { gain: gain * 0.8, decay: len, pan, wet: 0.3, type, delay });
        this.tone(f * 1.06, { gain: gain * 0.8, decay: len, pan, wet: 0.3, type, delay, glide: 0.93 });   // a semitone off, sliding: sour
        this.tone(f * 0.97, { gain: gain * 0.4, decay: len * 0.8, pan, wet: 0.3, type: 'triangle', delay, glide: 0.95 });
      }
    }
    buildPhrase() {
      const G = this.game;
      const stones = G.placed.filter((p) => !p.leaving && p.g > 0.5).slice(-8);
      this.phrase = { stones, i: 0, missing: this.pitch(G.placed.filter((p) => !p.leaving).length) };
    }
    stepHunger() {
      const G = this.game, itch = G.itch, P = this.phrase;
      if (!P) return;
      const gap = 0.36 - 0.2 * itch;
      if (P.i < P.stones.length) {
        const p = P.stones[P.i], sour = p.complain || p.scar;
        const f = this.noteOf(p);   // each stone its own note
        this.sing(f, !sour, { gain: 0.08, pan: this.panOf(p.pos[0]), timbre: p._timbre, len: 0.5 });   // a refused stone stays out of tune
        this.flash(p, sour ? 0.06 : 0.14);
        P.i++;
        this.nextAt = this.t + gap;
      } else {
        // the missing note: silence. When it is hungry its wish slips out there, for a moment
        const hint = G.ghosts.get('hint');
        // the note it longs for: it can almost hear it, muffled, far away
        if (false) this.tone(P.missing, { gain: 0.03 + 0.07 * itch, attack: 0.25, decay: 0.9, lp: 260 + 500 * itch, wet: 0.8, pan: hint ? this.panOf(hint.pos[0]) : 0 });
        if (hint && itch > 0.3) {
          this.glow('hint', 0.1 + 0.7 * (itch - 0.3));
        }
        this.phrase = null;
        this.nextAt = this.t + gap + 1.3 - 0.9 * itch;
      }
    }
    /** a stone judged out loud: one note and one flash for each thing it cares about */
    verdict(d) {
      const pan = this.panOf(d.p.pos[0]), STEP = [1, 5 / 4, 3 / 2, 2];
      const base = this.noteOf(d.p), timbre = d.p._timbre;          // this stone's own note: different every time
      d.traits.forEach((ok, k) => this.later(k * 0.17, () => {
        const f = base * STEP[k];
        if (ok) { this.sing(f, true, { pan, timbre, len: 0.5 }); this.flash(d.p, 0.13); }
        else {
          this.sing(f, false, { pan, timbre, len: 0.6 });               // the same note, out of tune
          for (let j = 0; j < 3; j++) this.later(j * 0.045, () => this.flash(d.p, 0.025));
          if (this.scene) this.scene.burst = Math.max(this.scene.burst || 0, 0.8);
        }
      }));
      this.later(0.8, () => {
        if (d.fit) {
          // accepted: the missing note, at last, and its octave below
          const f = base * 2;
          this.sing(f, true, { pan, timbre, gain: 0.2, len: 1.8 });
          this.tone(f / 2, { gain: 0.12, decay: 2.4, pan, wet: 0.5, attack: 0.05 });
          if (d.first) this.tone(ROOT, { gain: 0.2, decay: 3.5, attack: 0.1, wet: 0.7 });   // it begins
          this.flash(d.p, 0.7);
        } else {
          // refused: one long sour chord
          this.sing(base, false, { pan, timbre, gain: 0.18, len: 1.4 });
          if (this.scene) this.scene.burst = 1.6;
          this.complainAt.set(d.p, this.t + 2.2);
          if (!(this.game.soul && this.game.soul.sulks())) for (let j = 0; j < 5; j++) this.later(0.4 + j * 0.35, () => this.glow('hint', 0.22));   // this is what it meant (a sulking one will not say)
        }
      });
      this.phrase = null; this.nextAt = this.t + 2.6;
    }
    /** a refused stone still there: it demands, louder and faster */
    complainLoop() {
      const G = this.game;
      for (const [p, at] of this.complainAt) {
        if (!p.complain || p.leaving || !G.placed.includes(p)) { this.complainAt.delete(p); continue; }
        if (this.t < at) continue;
        const age = clamp(1 - (p.complainUntil - G.growth.t) / 20, 0, 1), pan = this.panOf(p.pos[0]);
        const fp = this.pitch(G.placed.indexOf(p)) / 2;
        void fp; void pan;   // (light only, no sound)
        for (let j = 0; j < 4; j++) this.later(j * 0.06, () => this.flash(p, 0.03));
        if (this.scene) this.scene.burst = Math.max(this.scene.burst || 0, 0.8 + 0.8 * age);
        this.complainAt.set(p, this.t + 2.4 - 1.5 * age);
      }
    }
    /** waiting: it knocks from under the ground, harder the hungrier it is */
    knock() {
      const G = this.game, itch = G.itch;
      if (this.calmUntil > this.t || (itch < 0.35 && G.placed.length)) return;
      if (this.t < this.knockAt) return;
      // (light only, no sound)
      if (this.scene) this.scene.burst = Math.max(this.scene.burst || 0, 0.3 + 0.9 * itch);
      if (itch > 0.8) for (const p of G.placed) if (!p.leaving) this.flash(p, 0.06);
      this.knockAt = this.t + Math.max(0.6, 3.4 - 2.8 * itch) * (0.85 + Math.random() * 0.3);
    }

    /* ---- dataset homesickness ------------------------------------------------------------ */
    memoryNow() { return this.game.memory; }
    recall(memory, gap, gain) {
      memory.slots.filter((s) => s.filled).forEach((s, k) => this.later(k * gap, () => {
        if (!s.filled || s.filled.leaving) return;
        this.stone(s.mat, { gain, pan: this.panOf(s.pos[0]), wet: 0.6, lp: 2000 });
        this.flash(s.filled, 0.22);
      }));
    }

    /* ---- what happened ------------------------------------------------------------------- */
    event(type, d) {
      this.quiet = 0;
      const pan = d.p ? this.panOf(d.p.pos[0]) : 0;
      switch (type) {
        case 'judge': this.verdict(d); if (d.fit) { this.calmUntil = this.t + 3; this.alarm = 0; } else this.alarm = 1; break;
        case 'removed': {
          if (d.p.complain) {
            // the refused stone taken away: relief, a falling sigh of light
            this.tone(this.pitch(3) , { gain: 0.12, decay: 1.4, glide: 0.75, wet: 0.6 });
            this.tone(this.pitch(5), { gain: 0.08, decay: 1.6, glide: 0.75, wet: 0.6, delay: 0.1 });
            this.calmUntil = this.t + 2.5;
          } else this.noise({ gain: 0.04, dur: 0.05, freq: 900, Q: 2 });
          this.complainAt.delete(d.p);
          this.phrase = null; this.nextAt = this.t + 1.2;
          break;
        }
        case 'absorb': {
          // never taken away: it swallows it, with a long sigh; it stays sour in the melody
          this.tone(this.pitch(this.game.placed.indexOf(d.p)), { gain: 0.06, decay: 1.8, glide: 0.7, wet: 0.6 });
          this.flash(d.p, 0.4);
          break;
        }
        case 'learn': {
          // it starts caring about one more thing: a new note joins its voice, a wave of light through the stones
          const f = ROOT * 4 * [4, 5, 6, 8][this.game.level - 1];
          this.later(1.6, () => {
            this.tone(f, { gain: 0.16, decay: 1.8, wet: 0.7, attack: 0.08 });
            this.tone(f * 1.5, { gain: 0.06, decay: 1.6, wet: 0.7, attack: 0.08, delay: 0.25 });
            this.game.placed.forEach((p, k) => this.later(k * 0.06, () => this.flash(p, 0.15)));
          });
          break;
        }
        case 'mood': {
          // it changed its mind: its voice slides, everything flashes one after another
          this.tone(ROOT * 8, { gain: 0.14, decay: 1.6, glide: 2.5, type: 'triangle', wet: 0.7 });
          this.tone(ROOT * 6, { gain: 0.12, decay: 1.8, glide: 0.4, type: 'triangle', wet: 0.7, delay: 0.2 });
          this.game.placed.forEach((p, k) => this.later(1 + k * 0.07, () => this.flash(p, 0.12)));
          if (this.scene) this.scene.burst = 1.5;
          break;
        }
        case 'fit': {
          // the missing note, at last, and its octave below
          const f = this.phrase && this.phrase.missing || this.pitch(d.p.pos[1], 7);
          this.tone(f, { gain: 0.2, decay: 1.6, pan, wet: 0.6 });
          this.tone(f / 2, { gain: 0.1, decay: 2.2, pan, wet: 0.5, attack: 0.05 });
          this.flash(d.p, 0.6);
          this.phrase = null; this.nextAt = this.t + 1.8;
          break;
        }
        case 'misfit': {
          const f = this.pitch(d.p.pos[1], 3);
          this.tone(f, { gain: 0.12, decay: 0.7, pan, type: 'sawtooth', lp: 1800 });
          this.tone(f * 1.059, { gain: 0.12, decay: 0.7, pan, type: 'sawtooth', lp: 1800 });
          this.noise({ gain: 0.08, dur: 0.25, freq: 2500, Q: 0.7, pan });
          for (let k = 0; k < 4; k++) this.later(k * 0.16, () => this.flash(d.p, 0.07));
          this.phrase = null; this.nextAt = this.t + 1.2;
          break;
        }
        case 'lock': {
          // the stone, then the echo of the room it once stood in; the stones found before answer
          this.stone(d.slot.mat, { gain: 0.3, pan, wet: 0.4 });
          for (let k = 1; k <= 3; k++) this.stone(d.slot.mat, { gain: 0.3 * Math.pow(0.45, k), pan: pan * 0.5, delay: k * 0.19, wet: 0.8, lp: 1600 / k });
          this.flash(d.p, 0.7);
          const M = this.memoryNow();
          if (M) {
            const others = M.slots.filter((s) => s.filled && s !== d.slot);
            others.forEach((s, k) => this.later(0.6 + k * 0.22, () => { this.flash(s.filled, 0.15); this.stone(s.mat, { gain: 0.06, pan: this.panOf(s.pos[0]), wet: 0.6 }); }));
          }
          break;
        }
        case 'reject': {
          this.noise({ gain: 0.18, dur: 0.6, freq: 3200, Q: 4, sweep: 0.08, pan });
          this.tone(92, { gain: 0.14, decay: 0.6, pan, type: 'sawtooth', lp: 600 });
          this.tone(97.5, { gain: 0.14, decay: 0.6, pan, type: 'sawtooth', lp: 600 });
          for (let k = 0; k < 6; k++) this.later(k * 0.12, () => this.flash(d.p, 0.05));
          break;
        }
        case 'unknown': {
          this.noise({ gain: 0.1, dur: 0.3, freq: 5000, Q: 0.8, pan });
          this.unknownAt.set(d.p, this.t + 3 + Math.random() * 3);
          break;
        }
        case 'complete': {
          // the two low tones meet; then it goes over the whole memory, stone by stone
          this.recall(d.memory, 0.3, 0.16);
          if (this.droneGain) this.droneGain.gain.setTargetAtTime(0.16, this.ctx.currentTime, 0.4);
          this.swellUntil = this.t + 3;
          break;
        }
        case 'memory': this.callAt.clear(); break;
        case 'creep': {
          // it grows by itself: a soft note rising, its new piece lights up
          this.tone(this.pitch(4), { gain: 0.12, decay: 1.6, glide: 1.5, pan, wet: 0.7, attack: 0.1 });
          this.flash(d.p, 0.8);
          break;
        }
        case 'grab': {
          // it takes a piece and moves it: one note sliding across
          this.tone(this.pitch(2), { gain: 0.12, decay: 2.0, glide: 1.33, pan, type: 'triangle', wet: 0.6, attack: 0.05 });
          this.flash(d.p, 1.8);
          break;
        }
        case 'wreck': {
          // it did not like it: soft notes falling, one after another, out of tune
          for (let k = 0; k < Math.min(5, d.n + 1); k++) this.later(k * 0.14, () => this.tone(this.pitch(6 - k) * 1.045, { gain: 0.1, decay: 1.0, glide: 0.6, pan, wet: 0.6 }));
          this.alarm = 1;
          break;
        }
      }
    }

    update(dt) {
      const G = this.game;
      if (dt > 0) this.t += dt;
      // what is due
      for (let k = this.queue.length - 1; k >= 0; k--) if (this.queue[k].at <= this.t) { const q = this.queue[k]; this.queue.splice(k, 1); q.fn(); }
      const playing = G.state === 'play' && dt > 0;
      if (this.ctx) {
        const now = this.ctx.currentTime;
        const home = playing && G.id === 'homesick', hunger = playing && G.id === 'hunger';
        // the gap in its data: two low tones beating, closer as the memory fills
        const M = G.memory;
        const left = M ? M.slots.filter((s) => !s.filled).length / M.slots.length : 1;
        const gap = this.swellUntil > this.t ? 0 : 0.004 + 0.035 * left;
        this.drone[1].frequency.setTargetAtTime(65.4 * (1 + gap), now, 0.6);
        if (!(this.swellUntil > this.t)) this.droneGain.gain.setTargetAtTime(home ? 0.07 : 0, now, 0.8);
        // the itch, as a thin high tone
        this.tense.frequency.setTargetAtTime(1200 + G.itch * 900, now, 0.3);
        this.tenseGain.gain.setTargetAtTime(0, now, 0.5);   // (no tension tone)
      }
      // its heartbeat: always there while it plays (resting), faster and stronger the hungrier
      // it is, and racing, loud, for a few seconds after a wrong move (alarm)
      this.alarm = Math.max(0, (this.alarm || 0) - Math.max(0, dt) / 5);
      const hunger = playing && G.id === 'hunger' ? (G.calm > 0 ? 0 : clamp((G.itch - 0.1) / 0.9, 0, 1)) : 0;
      const hungry = playing && G.id === 'hunger' ? Math.max(0.3, hunger, this.alarm) : 0;      // 0.3: its resting heart
      // a real heart: about 50 beats a minute at rest, 110 when hungry, up to 160 after a wrong move;
      // the "dub" always about 0.2 s after the "lub"
      const rate = 0.85 + 1.0 * hunger + 1.8 * this.alarm;                // beats per second
      this.ph = ((this.ph || 0) + Math.max(0, dt) * rate) % 1;
      const DUB = 0.06 + Math.min(0.45, 0.2 * rate);
      this.dubPh = DUB;
      const prevPh = this._prevPh ?? this.ph;
      const crossed = (a) => (prevPh < a && this.ph >= a) || (prevPh > this.ph && (this.ph >= a || prevPh < a));
      if (playing && G.id === 'hunger') {
        const loud = 0.35 + 0.65 * Math.max(hunger, this.alarm * 1.2);
        // a heartbeat as heard through a chest: a deep thud dropping in pitch, with enough of
        // its body between 100 and 250 Hz that laptop speakers play it
        const thump = (f, g, len) => {
          if (!this.ok) return;
          if (this.heart) {
            const src = this.ctx.createBufferSource(), gn = this.ctx.createGain();
            src.buffer = this.heart[f > 115 ? 1 : 0];
            gn.gain.value = Math.min(1, 0.88 + g * 1.2);       // loud: straight out, past the compressor
            src.connect(gn); gn.connect(this.ctx.destination); src.start();
            return;
          }
          this.tone(f, { gain: g, attack: 0.005, decay: len, glide: 0.58, lp: 700, wet: 0.04 });
          this.tone(f * 2, { gain: g * 0.55, attack: 0.005, decay: len * 0.7, glide: 0.6, type: 'triangle', lp: 600, wet: 0.04 });
          this.noise({ gain: g * 0.5, dur: len * 0.5, freq: 200, Q: 1.2, wet: 0 });
        };
        if (crossed(0.06)) {
          thump(110, 0.3 * loud, 0.16);                                      // lub: with the big circle
          // and the place it wants lights up, slowly and clearly, with every lub
          if (G.ghosts.get('hint')) this.glow('hint', this.alarm > 0.3 ? 0.9 / rate : 0.35 + 0.45 * G.hintStrength());
        }
        if (crossed(DUB)) thump(124, 0.2 * loud, 0.11);                       // dub: with the small one
      }
      this._prevPh = this.ph;
      if (this.scene) { this.scene.beatPh = this.ph; this.scene.dubPh = DUB; }   // the circles of light beat with it (scene.js)
      const ph = this.ph, beat = Math.exp(-Math.pow((ph - 0.06) / 0.05, 2)) + 0.6 * Math.exp(-Math.pow((ph - DUB) / 0.05, 2));
      this.beat = beat * hungry;
      // the place it wants: circles of light go out from it with every beat (scene.js)
      if (this.scene) {
        const hint = playing && G.id === 'hunger' ? G.ghosts.get('hint') : null;
        this.scene.want = hint ? { pos: hint.pos, amt: Math.min(1, Math.pow(hungry, 1.1) * (0.55 + 0.45 * G.hintStrength()) * (0.85 + 0.3 * this.beat) * (1 + 0.4 * this.alarm)) } : null;
      }
      if (!playing) { this.applyLight(); return; }
      this.quiet += dt;

      if (G.id === 'hunger') {
        if (this.t >= this.nextAt) {
          if (!this.phrase) this.buildPhrase();
          this.stepHunger();
        }
        this.complainLoop();
        this.knock();
      } else {
        // the places it remembers for the stone in your hand call, from where they are
        const hand = G.handPiece();
        for (const [key, gp] of G.ghosts) {
          if (key === 'hand') continue;
          const d = hand ? Math.hypot(gp.pos[0] - hand.pos[0], gp.pos[2] - hand.pos[2]) : 1;
          const near = Math.exp(-(d * d) / 0.012);
          const at = this.callAt.get(key);
          if (at == null) { this.callAt.set(key, this.t + 0.5 + Math.random() * 2); continue; }
          if (this.t >= at) {
            this.stone(G.hand.mat, { gain: 0.04 + 0.16 * near, pan: this.panOf(gp.pos[0]), wet: 0.7 - 0.4 * near, lp: 900 + 3000 * near });
            this.glow(key, 0.12);
            this.callAt.set(key, this.t + 2.8 - 2.3 * near + Math.random() * 0.4);
          }
        }
        // unknown data: now and then it crackles
        for (const [p, at] of this.unknownAt) {
          if (p.leaving || !G.placed.includes(p)) { this.unknownAt.delete(p); continue; }
          if (this.t >= at) { this.noise({ gain: 0.035, dur: 0.12, freq: 4500, Q: 0.8, pan: this.panOf(p.pos[0]) }); this.flash(p, 0.08); this.unknownAt.set(p, this.t + 3 + Math.random() * 4); }
        }
        // left alone, it goes over its old memories, quietly
        if (this.quiet > 14) {
          this.quiet = 0;
          const past = (G.memories || []).filter((m) => m.slots.some((s) => s.filled));
          if (past.length) this.recall(past[Math.floor(Math.random() * past.length)], 0.55, 0.07);
        }
      }
      this.applyLight();
    }

    /** sound and light together: the flashing stones and the calling places */
    applyLight() {
      for (const [p, until] of this.flashes) {
        const on = this.t < until && !p.leaving;
        p.guide = on;
        if (!on) this.flashes.delete(p);
      }
      for (const [key, until] of this.forced) {
        const gp = this.game.ghosts.get(key);
        if (!gp || this.t >= until) { this.forced.delete(key); continue; }
        gp.g = 1;
      }
    }
  }

  RUIN.Voice = Voice;
})((window.RUIN = window.RUIN || {}));
