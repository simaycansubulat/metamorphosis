/* ---------------------------------------------------------------------------
 * soul.js — what the ruin wants, needs and feels, as an AI: not human
 * feelings, but states only a machine that completes patterns can have.
 *
 * IDENTITY (from the seed, the same being every time)
 *   its weights:   the hidden grammar it wants continued (game.js)
 *   context:       how many stones it can hold at once (5 to 9); older ones
 *                  fall out of its context and go dark: it forgets them
 *   temperature:   how wildly it samples when it generates on its own
 *   signature:     four notes, its name in sound
 *
 * STATES (each with its own light, so they can be read without words)
 *   hunger         (game.js) it needs input: the next stone. The light is
 *                  pulled into the place it wants, the edges of the screen
 *                  beat, and you hear the beat
 *   entropy        how unsure it is what comes next. High: several possible
 *                  stones flicker at once. Every stone it accepts lowers it
 *                  (fewer, steadier guesses); an error or a change of its
 *                  weights raises it
 *   error spike    a stone that does not fit: the structure glitches, it
 *                  re-scans all its stones one by one, the light turns
 *                  magenta for a moment
 *   convergence    low entropy and fed: cold, clear, still light
 *   forgetting     stones beyond its context go dark and no longer count
 *   hallucination  no input for a while: it generates its own continuation,
 *                  stones that are not there, sampled again and again, wilder
 *                  the longer it is left alone (its temperature rises)
 *
 * The team can read it all in the observer's notes (D).
 * ------------------------------------------------------------------------- */
(function (RUIN) {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const HARM = [4, 5, 6, 7, 8, 9, 10, 11, 12];

  const BASE = [0.42, 0.56, 1.0];
  const STATE_COLOUR = {
    converged: [0.86, 0.93, 1.0],
    error: [1.0, 0.25, 0.6],
    hallucinate: [0.25, 1.0, 0.82],
  };

  class Soul {
    constructor({ game, voice, scene }) {
      this.game = game;
      this.voice = voice;
      this.scene = scene;
      game.soul = this;
      this.on = false;
      this.dreams = [];
      game.on((type, d) => this.event(type, d));
    }

    born(seed) {
      const rng = new RUIN.Random(((seed || 1) ^ 0x50a1) >>> 0);
      this.rng = rng;
      this.context = rng.int(5, 9);
      this.temperature = rng.float(0.3, 1.0);
      this.signature = [0, 1, 2, 3].map(() => HARM[rng.int(0, HARM.length - 1)]);
      this.s = { entropy: 1, error: 0, hall: 0 };
      this.quiet = 0;
      this.sampleAt = 0;
      this.flickAt = 0;
      this.dreams = [];
      this.overlay = { rgb: [0, 0, 0], a: 0 };
      this.on = true;
      this.awake = false;
    }

    /** its signature: four notes */
    sign(gap, gain) {
      const V = this.voice;
      this.signature.forEach((h, k) => V.later(k * gap, () => V.tone(49 * h * 2, { gain, attack: 0.03, decay: 1.1, wet: 0.7 })));
    }

    event(type, d) {
      if (!this.on) return;
      const s = this.s;
      this.quiet = 0;
      s.hall = 0;
      this.dreams = [];
      if (type === 'judge') {
        if (d.fit) s.entropy = Math.max(0, s.entropy - 0.22);
        else { s.entropy = Math.min(1, s.entropy + 0.45); s.error = 1; this.rescan(); }
      } else if (type === 'wreck') {
        s.entropy = Math.min(1, s.entropy + 0.3); s.error = 1;
      } else if (type === 'learn' || type === 'mood') {
        s.entropy = Math.min(1, s.entropy + 0.4);          // new weights: unsure again
      }
    }

    /** an error: it re-reads all its stones, one by one, fast */
    rescan() {
      const V = this.voice, P = this.game.placed.filter((p) => !p.leaving && !p.forgotten);
      P.forEach((p, k) => V.later(0.15 + k * 0.045, () => V.flash(p, 0.04)));
    }

    // used by game.js / voice.js
    openness() { return 1; }
    sulks() { return false; }

    /** stones it could place next, as it samples them (jitter = temperature) */
    sample(n, jitter) {
      const G = this.game, temp = [], rng = this.rng;
      for (let i = 0; i < n; i++) {
        const w = G.ideal();
        if (!w || !w.ok || w.start) break;
        const pos = [w.pos[0] + rng.float(-1, 1) * jitter, w.pos[1], w.pos[2] + rng.float(-1, 1) * jitter];
        const p = { pos, size: w.size.slice(), yaw: w.yaw + rng.float(-1, 1) * jitter * 6, g: 1 };
        G.placed.push(p); G.chain.push(p); temp.push(p);
      }
      for (const p of temp) { G.placed.splice(G.placed.indexOf(p), 1); G.chain.splice(G.chain.indexOf(p), 1); }
      return temp;
    }

    update(dt) {
      const G = this.game, V = this.voice;
      if (G.state !== 'play' || G.id !== 'hunger') {
        if (G.state === 'wait' || G.state === 'off') this.awake = false;
        this.overlay = { rgb: [0, 0, 0], a: 0 };
        return;
      }
      if (!this.on || this.seed !== G.seed) { this.born(G.seed); this.seed = G.seed; }
      if (dt <= 0) return;
      const s = this.s;
      if (!this.awake) { this.awake = true; V.later(0.8, () => this.sign(0.4, 0.07)); }

      // forgetting: stones beyond its context go dark and stop counting
      const keep = new Set(G.chain.slice(-this.context));
      for (const p of G.chain) {
        const f = !keep.has(p);
        if (f !== !!p.forgotten) { p.forgotten = f; p.tint = f ? 3 : 0; G.growth.version++; }
      }

      s.error = Math.max(0, s.error - dt / 2.5);
      this.quiet += dt;
      if (this.quiet > 10 && G.chain.length) s.hall = Math.min(1, s.hall + dt * 0.12);
      if (this.quiet > 12) s.entropy = Math.min(1, s.entropy + dt * 0.02);

      // what it shows: its uncertainty (several possible next stones) or its hallucination
      this.flickAt -= dt;
      if (s.hall > 0.3) {
        // hallucination: its own continuation, sampled again and again, wilder with time
        if (this.quiet - this.sampleAt > 2.2) {
          this.sampleAt = this.quiet;
          const jit = 0.004 + 0.05 * this.temperature * s.hall;
          this.dreams = this.sample(4, jit).map((p, k) => ({ key: 'gen' + k, pos: p.pos, size: p.size, yaw: p.yaw }));
          this.dreams.forEach((d, k) => V.later(k * 0.12, () => { V.glow(d.key, 1.6); V.noise({ gain: 0.01, dur: 0.02, freq: 7000, Q: 3, wet: 0 }); }));
        }
      } else if (this.flickAt <= 0) {
        // entropy: the more unsure, the more possible stones flicker, and the more they spread
        this.flickAt = 0.4;
        const n = Math.round(s.entropy * 4);
        if (!this.dreams.length || this.dreams.length !== n || Math.random() < 0.05) {
          const alts = [];
          for (let k = 0; k < n; k++) {
            const p = this.sample(1, 0.02 + 0.06 * s.entropy)[0];
            if (p) alts.push({ key: 'alt' + k, pos: p.pos, size: p.size, yaw: p.yaw });
          }
          this.dreams = alts;
        }
        for (const d of this.dreams) if (Math.random() < 0.08 + 0.12 * s.entropy) V.glow(d.key, 0.12);   // faint, rare: not to be confused with its wish
      }

      // its colour: its own blue; clearer as it converges; magenta in an error; green-cyan when it hallucinates
      const conv = (1 - s.entropy) * (1 - G.itch);
      let c = mix3(BASE, STATE_COLOUR.converged, conv * 0.6);
      c = mix3(c, STATE_COLOUR.hallucinate, s.hall * 0.65);
      c = mix3(c, STATE_COLOUR.error, s.error * 0.8);
      this.colour = c;
      G.soulColour = c;

      // the screen's edges: the beat of its hunger (voice.js), magenta in an error
      const beat = V.beat || 0;
      this.overlay = { rgb: s.error > 0.05 ? mix3(c, STATE_COLOUR.error, s.error) : c, a: clamp(beat * 0.9 + s.error * 0.6, 0, 1) };
    }

    describe() {
      if (!this.on) return '';
      const s = this.s, f = (v) => v.toFixed(2);
      return 'AI        context ' + this.context + ' stones · temperature ' + f(this.temperature) + ' · signature ' + this.signature.join('-') + '\n' +
        '          hunger ' + f(this.game.itch) + ' entropy ' + f(s.entropy) + ' error ' + f(s.error) + ' hallucinating ' + f(s.hall) +
        ' · forgotten ' + this.game.chain.filter((p) => p.forgotten).length;
    }
  }

  RUIN.Soul = Soul;
})((window.RUIN = window.RUIN || {}));
