/* ---------------------------------------------------------------------------
 * game.js — tables turn: the ruin has feelings only an AI can have, and the
 * humans try to understand them by building.
 *
 * After its history (the shooting wall, the palace, the fire, the ruin built of
 * the palace's stones, the fall) the ruin becomes ground. Then the daemon
 * plays one of its own emotions. It cannot talk and it never explains; it
 * only reacts to what the humans place. They have to work out what it wants.
 * For now the blocks are placed on the screen (click / tap on the ground or
 * on a block); later a camera will read real blocks on the table.
 *
 *   completion hunger (blue)
 *     The Künstliche Ruine was built already broken. It was never whole. An
 *     AI's basic urge is to complete a pattern, like predicting the next word.
 *     The players start from nothing. The first stone is accepted wherever it
 *     goes. After that the daemon has its own hidden personality (makeMind):
 *     a grammar for how each stone must follow the last one it accepted (on
 *     it, against it or a gap away; turned or not; lying or standing; which
 *     way it grows). Nobody is told; each stone is judged on these four
 *     things, and its voice (voice.js) answers with four notes and four
 *     flashes, sweet or sour. A stone it accepts eases the itch; one it does
 *     not makes it aggressive: it complains, louder and louder, until the
 *     stone is taken away, or after a while swallows it with a scar. When the
 *     players understand it too well it changes its mind. Left waiting, it
 *     grows hungry and knocks from under the ground. The itch never ends.
 *     For the team only: D shows its secret.
 *
 *   dataset homesickness (orange)
 *     Its stones came from other buildings (the Wilhelmsburg, the palace that
 *     burned in 1774). It remembers exactly where each stone once sat, but not
 *     what that meant. Choose a material (limestone, pale stone, brick, wood):
 *     only then do the places it remembers for that material flicker, faintly,
 *     brighter as you come close. A stone in its remembered place, the right
 *     material the right way round, locks in. The wrong material there is
 *     rejected and sinks. A stone anywhere else is unknown data and stays
 *     restless. A complete memory stands as a fragment without meaning, and
 *     the next memory begins somewhere else.
 *
 * Restlessness shows only in the dots (the bursts of the TOUCH look) and as
 * the thin line under the name. Keys: R / shift+R turn the stone, S stand it
 * up or lay it down, E next material, Backspace take the last stone back,
 * G the other emotion. ?game=hunger | homesick chooses one.
 * ------------------------------------------------------------------------- */
(function (RUIN) {
  'use strict';

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const TAU = Math.PI * 2;
  const BLOCK = { L: 0.15, W: 0.05, H: 0.03 };
  const GAP = 0.003;
  // the stones are small on the park (1:500): about 12 m for the 'cube'; every distance the
  // game judges by scales with them
  const SK = 0.25;
  const ORDER = ['heading', 'grows'];   // what it cares about, in the order it starts to
  // the hunger's pieces: nodes with four arms in space (tetrahedral, like the magnet connectors).
  // A piece always joins another, arm tip to arm tip, turned the other way (parity), so the
  // pieces grow into an open lattice: over the ground, up, arching, never into the earth.
  const ARM = 0.012;                       // centre to arm tip: about 6 m of park at 1:500
  const STAR = [ARM * 2, ARM * 2, ARM * 2];
  const EL = Math.asin(1 / 3);             // like the printed unit: arm A straight up, B, C, D out and 19.5° down
  const TETRA = [[0, 1, 0], ...[0, 1, 2].map((k) => { const a = k * TAU / 3 + Math.PI / 6; return [Math.cos(a) * Math.cos(EL), -Math.sin(EL), -Math.sin(a) * Math.cos(EL)]; })];
  const HEADINGS = ['palace', 'palace', 'away', 'rise', 'low'];

  const GAMES = ['hunger', 'homesick'];
  const NAMES = { hunger: 'completion hunger', homesick: 'dataset homesickness' };
  const COLOURS = { hunger: [0.42, 0.56, 1.0], homesick: [0.98, 0.7, 0.37] };
  const HEX = { hunger: '#6b8fff', homesick: '#fbb45e' };

  // what the stones are made of (size lying flat: along, up, across)
  const MATS = {
    lime:  { name: 'limestone',  kind: 'block', tint: 0, size: [0.06 * SK, 0.06 * SK, 0.06 * SK], hex: '#b9b3a6' },   // a cube (drawn as an organic pebble in the hunger)
    pale:  { name: 'pale stone', kind: 'block', tint: 1, size: [0.12 * SK, 0.04 * SK, 0.05 * SK], hex: '#e6dfcf' },
    brick: { name: 'brick',      kind: 'block', tint: 2, size: [0.075 * SK, 0.03 * SK, 0.036 * SK], hex: '#b0583a' },
    wood:  { name: 'wood',       kind: 'beam',  tint: 3, size: [0.24 * SK, 0.018 * SK, 0.018 * SK], hex: '#6e5a44' },
  };
  const MAT_ORDER = ['lime', 'pale', 'brick', 'wood'];

  // a lying stone's size → standing up (its long side vertical)
  const standUp = (s) => [s[2], s[0], s[1]];
  const sizeOf = (mat, standing) => (standing ? standUp(MATS[mat].size) : MATS[mat].size.slice());

  /** is the point (x, z) on the footprint of piece p (grown by m)? */
  function inside(p, x, z, m) {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw);
    const dx = x - p.pos[0], dz = z - p.pos[2];
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    return Math.abs(lx) < p.size[0] / 2 + m && Math.abs(lz) < p.size[2] / 2 + m;
  }
  const axisOf = (yaw) => [Math.cos(yaw), -Math.sin(yaw)];
  // the same direction for a lying stone: yaw and yaw + π
  // a cube looks the same every quarter turn: how far two cube turns differ
  const cubeTurn = (a, b) => { const q = Math.PI / 2, d = Math.abs(((a - b) % q + q) % q); return Math.min(d, q - d); };
  const yawDiff = (a, b) => { const d = Math.abs(((a - b) % Math.PI + Math.PI) % Math.PI); return Math.min(d, Math.PI - d); };

  /* ---- the memories of dataset homesickness: where stones once sat ------------------ */
  // positions are relative to where the memory is laid down; y is the stone's foot
  const MEMORIES = [
    // a window of the Wilhelmsburg: two sill stones, two pale jambs, a wooden lintel, a brick on top
    () => [
      { mat: 'lime', pos: [-0.077, 0, 0], yaw: 0 },
      { mat: 'lime', pos: [0.077, 0, 0], yaw: 0 },
      { mat: 'pale', stand: true, pos: [-0.1, 0.03, 0], yaw: 0 },
      { mat: 'pale', stand: true, pos: [0.1, 0.03, 0], yaw: 0 },
      { mat: 'wood', pos: [0, 0.15, 0], yaw: 0 },
      { mat: 'brick', pos: [0, 0.168, 0], yaw: 0 },
    ],
    // a corner of the palace that burned: a pale corner stone, brick courses running off both ways
    () => {
      const b = MATS.brick.size[0], g = GAP;
      return [
        { mat: 'pale', stand: true, pos: [0, 0, 0], yaw: 0 },
        { mat: 'brick', pos: [0.025 + b / 2 + g, 0, 0], yaw: 0 },
        { mat: 'brick', pos: [0.025 + b * 1.5 + 2 * g, 0, 0], yaw: 0 },
        { mat: 'brick', pos: [0, 0, 0.02 + b / 2 + g], yaw: Math.PI / 2 },
        { mat: 'brick', pos: [0, 0, 0.02 + b * 1.5 + 2 * g], yaw: Math.PI / 2 },
        { mat: 'brick', pos: [0.025 + b + 1.5 * g, 0.03, 0], yaw: 0 },
        { mat: 'brick', pos: [0, 0.03, 0.02 + b + 1.5 * g], yaw: Math.PI / 2 },
        { mat: 'wood', pos: [0.11, 0.06, 0.0], yaw: 0 },
      ];
    },
    // a flight of steps from somewhere, worn limestone, one pale step on top
    () => {
      const d = 0.052;
      return [
        { mat: 'lime', pos: [0, 0, 0], yaw: 0 },
        { mat: 'lime', pos: [0, 0, d], yaw: 0 },
        { mat: 'lime', pos: [0, 0, 2 * d], yaw: 0 },
        { mat: 'lime', pos: [0, 0.03, d], yaw: 0 },
        { mat: 'lime', pos: [0, 0.03, 2 * d], yaw: 0 },
        { mat: 'pale', pos: [0, 0.06, 2 * d], yaw: 0 },
      ];
    },
  ];

  /* ---- the game --------------------------------------------------------------------- */
  class Game {
    constructor({ growth, daemon, scene }) {
      this.growth = growth;
      this.daemon = daemon;
      this.scene = scene;
      growth.game = this;
      const q = new URLSearchParams(location.search);
      const want = { hunger: 'hunger', homesick: 'homesick', homesickness: 'homesick', completion: 'hunger' }[q.get('game')];
      this.fixed = want || 'hunger';             // completion hunger first; G switches
      let i = 0;
      try { i = parseInt(localStorage.getItem('ruin-game2') || '0', 10) || 0; } catch (e) { /* no storage */ }
      this.index = i;
      this.id = this.fixed || GAMES[i % GAMES.length];
      this.state = 'off';
      this.active = false;
      this.placed = [];
      this.ghosts = new Map();
      this.hand = { mat: 'lime', yaw: 0, stand: false };
      this.aim = null;
      this.itch = 0;
      this.uid = 0;
      this.onChange = null;
      this.listeners = [];
      daemon.on('session:start', ({ seed }) => this.begin(seed));
      daemon.on('session:end', () => { this.state = 'off'; this.active = false; this.clearGhosts(); });
      daemon.on('dormant', () => { this.state = 'off'; this.active = false; this.placed = []; this.ghosts.clear(); });
    }

    get colour() { return this.id === 'hunger' && this.soulColour ? this.soulColour : COLOURS[this.id]; }   // its soul colours it (soul.js)
    get hex() { return HEX[this.id]; }
    get name() { return NAMES[this.id]; }
    static get MATS() { return MATS; }

    begin(seed) {
      this.id = this.fixed || GAMES[this.index % GAMES.length];
      if (!this.fixed) {
        this.index++;
        try { localStorage.setItem('ruin-game2', String(this.index)); } catch (e) { /* no storage */ }
      }
      this.rng = new RUIN.Random(((seed || 1) ^ 0x6a3e) >>> 0);
      this.seed = seed || 1;
      this.soulColour = null;
      this.placed = [];
      this.ghosts.clear();
      this.state = 'wait';
      this.active = false;
      this.itch = 0;
      this.calm = 0;
      this.flickT = 0;
      this.hand = { mat: 'lime', yaw: 0, stand: false };
      this.memory = null;
      this.memN = 0;
      this.mind = this.makeMind(this.rng);
      this.chain = [];
      this.streak = 0;
      this.moods = 0;
      this.level = 1;                  // it cares about one thing at first, then more
      this.actT = 9 + this.rng.float(0, 6);   // when it next does something by itself
      this.falling = [];
      this.moving = [];
      this.done = 0;
      this.changed();
    }

    choose(id) { this.fixed = id; this.id = id; }
    cycle() { const i = (GAMES.indexOf(this.id) + 1) % GAMES.length; this.choose(GAMES[i]); return GAMES[i]; }
    changed() { if (this.onChange) this.onChange(this); }
    /** what happened, for its voice (sound and light, js/daemon/voice.js) */
    on(fn) { this.listeners.push(fn); }
    emit(type, data) { for (const fn of this.listeners) fn(type, data || {}); }

    /* ---- the hand: the stone the human is about to place ---------------------------- */
    turn(dir) { this.hand.yaw = (this.hand.yaw + dir * Math.PI / 4 + TAU) % TAU; }   // cubes: square or diagonal
    flip() { this.hand.stand = !this.hand.stand; }
    material(m) {
      if (this.id !== 'homesick') return;
      this.hand.mat = m || MAT_ORDER[(MAT_ORDER.indexOf(this.hand.mat) + 1) % MAT_ORDER.length];
      this.changed();
    }

    /** where a ray from the eye meets the top of a stone, or the ground */
    aimRay(o, d) {
      if (this.state !== 'play') { this.aim = null; return; }
      let best = null;
      for (const p of this.placed) {
        if (p.leaving) continue;
        const top = p.pos[1] + p.size[1];
        if (d[1] >= 0) continue;
        const t = (top - o[1]) / d[1];
        if (t <= 0) continue;
        const x = o[0] + d[0] * t, z = o[2] + d[2] * t;
        if (inside(p, x, z, 0) && (!best || t < best.t)) best = { t, x, z };
      }
      if (!best && d[1] < 0) {
        const S = this.site;
        if (S && S.ok) best = S.ground(o, d);
        else { const t = -o[1] / d[1]; best = { t, x: o[0] + d[0] * t, z: o[2] + d[2] * t }; }
      }
      const A = this.growth.A || 1.6;
      this.aim = best && Math.abs(best.x) < A / 2 && Math.abs(best.z) < 0.5 ? { x: best.x, z: best.z, at: performance.now(), o: o.slice(), d: d.slice() } : null;
    }
    leave() { this.aim = null; }

    /** the highest stone top under (x, z) */
    topAt(x, z, skip) {
      let y = this.groundAt(x, z);
      for (const p of this.placed) {
        if (p === skip || p.leaving) continue;
        if (inside(p, x, z, -0.004 * SK)) y = Math.max(y, p.pos[1] + p.size[1]);
      }
      return y;
    }

    /** the park's ground (site.js), or the flat board */
    groundAt(x, z) { return this.site && this.site.ok ? this.site.height(x, z) : 0; }
    /** where it began: the Kuenstliche Ruine's real place in the park */
    home() { const r = this.site && this.site.ok ? this.site.ruin : [0, 0]; return [r[0], this.groundAt(r[0], r[1]) + (this.id === 'hunger' ? ARM : 0), r[1]]; }

    /** nothing already there, at the height this stone would take */
    free(pos, yaw, size) {
      const [ax, az] = axisOf(yaw), bx = -az, bz = ax;
      for (const f of [-0.45, -0.22, 0, 0.22, 0.45]) {
        for (const e of [-0.4, 0, 0.4]) {
          const x = pos[0] + ax * size[0] * f + bx * size[2] * e, z = pos[2] + az * size[0] * f + bz * size[2] * e;
          for (const q of this.placed) {
            if (q.leaving) continue;
            if (q.pos[1] < pos[1] + size[1] - 0.003 * SK && q.pos[1] + q.size[1] > pos[1] + 0.003 * SK && inside(q, x, z, 0.0015 * SK)) return false;
          }
        }
      }
      return true;
    }

    /** the stone the hand would place now */
    handPiece() {
      if (!this.aim) return null;
      if (this.id === 'hunger') return this.snap(this.aim);
      const size = sizeOf(this.hand.mat, this.hand.stand);
      return { mat: this.hand.mat, size, yaw: this.hand.yaw, pos: [this.aim.x, this.topAt(this.aim.x, this.aim.z), this.aim.z] };
    }

    /* ---- placing ------------------------------------------------------------------- */
    make(o, extra) {
      const M = MATS[o.mat];
      const p = {
        id: 800000 + (++this.uid), kind: this.id === 'hunger' ? (extra && extra.parity ? 'tetraB' : 'tetraA') : M.kind, line: false,    // an organic pebble, shown as a mass of small light points (TOUCH, scene.js)
        size: o.size.slice(), pos: o.pos.slice(), yaw: o.yaw,
        start: this.growth.t + (o.delay || 0), dur: o.dur ?? 0.35, stray: false, seed: this.rng.int(1, 1e9),
        g: 0, boost: 0, grown: false, mat: o.mat, tint: M.tint, unrest: 0, ...extra,
      };
      this.growth.pieces.push(p);
      this.placed.push(p);
      this.growth.version++;
      return p;
    }

    place() {
      if (this.state !== 'play') return false;
      const h = this.handPiece();
      if (!h) return false;
      if (this.id === 'hunger') this.placeHunger(h);
      else this.placeHomesick(h);
      this.changed();
      return true;
    }

    /** take the last human stone back */
    back() {
      for (let i = this.placed.length - 1; i >= 0; i--) {
        const p = this.placed[i];
        if (!p.human || p.leaving) continue;
        this.placed.splice(i, 1);
        const k = this.growth.pieces.indexOf(p);
        if (k >= 0) this.growth.pieces.splice(k, 1);
        if (p.slot) p.slot.filled = null;
        if (this.chain && this.chain.includes(p)) this.chain.splice(this.chain.indexOf(p), 1);
        this.emit('removed', { p });
        this.growth.version++;
        this.changed();
        return true;
      }
      return false;
    }

    /* ---- completion hunger --------------------------------------------------------- */
    // Its personality: a hidden grammar for how one stone must follow the last
    // accepted one. Nobody is told it; it may even change its mind.
    makeMind(rng) {
      const pick = (a) => a[rng.int(0, a.length - 1)];
      return {
        heading: pick(HEADINGS),                 // where it wants to go: to the palace, away from it, up into the air, low along the ground
        grows: pick(['chain', 'spread']),        // on from its newest piece (a creeping line), or out of older ones (taking ground)
        patience: rng.float(0.025, 0.055),       // how fast the itch grows
        // its temper, never told: how much it grows by itself, moves the players' pieces, knocks their building down
        creep: rng.float(0.2, 1), grab: rng.float(0.15, 1), wreck: rng.float(0.2, 1),
      };
    }
    secret() {
      const m = this.mind;
      if (!m || this.id !== 'hunger') return '';
      return 'SECRET    wants ' + m.heading + ' · grows ' + m.grows + '\n' +
        '          cares about ' + this.level + '/' + ORDER.length + ' (' + ORDER.slice(0, this.level).join(', ') + ') · hint ' + this.hintStrength().toFixed(2) + '\n' +
        '          temper creep ' + m.creep.toFixed(2) + ' grab ' + m.grab.toFixed(2) + ' wreck ' + m.wreck.toFixed(2) + ' · next act ' + (this.actT || 0).toFixed(1) + 's\n' +
        '          itch ' + this.itch.toFixed(2) + ' · streak ' + this.streak + ' · changed its mind ' + this.moods + 'x';
    }
    /** how openly it shows its wish: a lot for a first-time player, less as they understand it */
    hintStrength() { return [1, 0.65, 0.4, 0.2][this.level - 1] * (this.soul ? this.soul.openness() : 1); }
    /** how many of its stones it can hold at once (its context, soul.js) */
    ctx() { return (this.soul && this.soul.on && this.soul.context) || 8; }
    get tip() { return (this.chain && this.chain[this.chain.length - 1]) || null; }
    /** a node's four arms in space (parity B points the other way) */
    arms(P) { const s = P.parity ? -1 : 1; return TETRA.map((d) => [d[0] * s, d[1] * s, d[2] * s]); }
    /** the place an arm d of P leads to (the next node's centre) */
    across(P, d) { return [P.pos[0] + d[0] * ARM * 2, P.pos[1] + d[1] * ARM * 2, P.pos[2] + d[2] * ARM * 2]; }
    /** is there already a node around this centre (other than skip)? */
    taken(c, skip) { return this.placed.some((q) => q !== skip && !q.leaving && q.star && Math.hypot(q.pos[0] - c[0], q.pos[1] - c[1], q.pos[2] - c[2]) < ARM * 1.3); }
    /** inside the table, and not into the earth */
    room(c) { const A = this.growth.A || 1.6; return Math.abs(c[0]) < A / 2 - 0.02 && Math.abs(c[2]) < 0.48 && c[1] > this.groundAt(c[0], c[2]) + ARM * 0.25 && c[1] < 0.6; }
    /** every free arm tip a new node could join (magnets: it has to touch) */
    sockets(skip) {
      const out = [];
      for (const P of this.placed) {
        if (P.leaving || P === skip || !P.star) continue;
        for (const d of this.arms(P)) {
          const c = this.across(P, d);
          if (!this.room(c) || this.taken(c, skip)) continue;
          out.push({ from: P, dir: d, pos: c, yaw: 0, size: STAR.slice(), parity: P.parity ? 0 : 1 });
        }
      }
      return out;
    }
    /** the node in the hand, snapped onto the free arm nearest to where the player points (in 3D) */
    snap(aim) {
      if (!this.placed.some((q) => q.star && !q.leaving)) return { mat: 'lime', size: STAR.slice(), yaw: 0, pos: this.home(), start: true, parity: 0 };
      let best = null;
      for (const S of this.sockets()) {
        let dd;
        if (aim.o && aim.d) {          // distance from the pointing ray
          const v = [S.pos[0] - aim.o[0], S.pos[1] - aim.o[1], S.pos[2] - aim.o[2]];
          const t = Math.max(0, v[0] * aim.d[0] + v[1] * aim.d[1] + v[2] * aim.d[2]);
          dd = Math.hypot(v[0] - aim.d[0] * t, v[1] - aim.d[1] * t, v[2] - aim.d[2] * t);
        } else dd = Math.hypot(S.pos[0] - aim.x, S.pos[2] - aim.z);
        if (!best || dd < best.dd) best = { ...S, dd };
      }
      return best ? { mat: 'lime', size: best.size, yaw: 0, pos: best.pos, from: best.from, dir: best.dir, parity: best.parity } : null;
    }
    /** how much it wants to go along arm d of F */
    pull(F, d) {
      const c = this.across(F, d), h = this.mind.heading;
      const pal = this.site && this.site.ok ? this.site.palace : [-0.5, 0];
      const toPal = -Math.hypot(c[0] - pal[0], c[2] - pal[1]);
      if (h === 'palace') return toPal + c[1] * 0.05;
      if (h === 'away') return -toPal + c[1] * 0.05;
      const above = c[1] - this.groundAt(c[0], c[2]);
      return (h === 'rise' ? above : -above) * 10 + toPal * 0.05;   // up into the air, or low along the ground; the palace breaks a tie
    }
    /** the free arm of F it wants most (skip: a piece to leave out, as if not there) */
    bestArm(F, skip) {
      let best = null;
      for (const d of this.arms(F)) {
        const c = this.across(F, d);
        if (!this.room(c) || this.taken(c, skip)) continue;
        const v = this.pull(F, d);
        if (!best || v > best.v) best = { d, v, pos: c };
      }
      return best;
    }

    /** what it wants: the next piece, on from its newest one (chain) or out of an older one (spread) */
    ideal() {
      if (!this.tip) return { size: STAR.slice(), yaw: 0, pos: this.home(), start: true, ok: true, parity: 0 };   // begin here: where the ruin stands
      const recent = this.chain.slice(-this.ctx());
      const order = this.mind.grows === 'chain' ? [...recent].reverse() : [...recent.slice(0, -1), this.tip];
      let pick = null;
      for (const F of order) {
        const b = this.bestArm(F);
        if (!b) continue;
        if (this.mind.grows === 'chain') { pick = { F, b }; break; }
        if (!pick || b.v > pick.b.v) pick = { F, b };           // spreading: from wherever it gains most
      }
      if (!pick) return { size: STAR.slice(), yaw: this.tip.yaw, pos: this.tip.pos.slice(), ok: false };
      return { size: STAR.slice(), yaw: 0, pos: pick.b.pos, from: pick.F, dir: pick.b.d, ok: true, parity: pick.F.parity ? 0 : 1 };
    }

    /** a piece judged on what it cares about so far */
    judge(s) {
      if (!this.tip) return { traits: [true], score: 1, first: true };
      const F = s.from;
      if (!F) return { traits: ORDER.slice(0, this.level).map(() => false), score: 0 };
      const b = this.bestArm(F, s);
      const all = {
        heading: !!b && b.d[0] * s.dir[0] + b.d[1] * s.dir[1] + b.d[2] * s.dir[2] > 0.95,
        grows: this.chain.includes(F) && (this.mind.grows === 'chain' ? F === this.tip : F !== this.tip || this.chain.length < 2),
      };
      const traits = ORDER.slice(0, this.level).map((k) => all[k]);
      return { traits, score: traits.filter(Boolean).length / traits.length };
    }

    placeHunger(h) {
      this.hand.mat = 'lime';
      const p = this.make({ mat: 'lime', size: h.size, pos: h.pos, yaw: 0 }, { human: true, star: true, from: h.from, dir: h.dir, parity: h.parity || 0 });
      const J = this.judge(p);
      p.judge = J;
      if (J.score >= 0.999) {
        this.chain.push(p);
        this.streak++;
        // the eye follows what it is building (its recent stones)
        const c = this.scene && this.scene.cam, R = this.chain.slice(-6);
        if (c && !this.scene.auto && R.length) c.tgtT = [R.reduce((a, q) => a + q.pos[0], 0) / R.length, R.reduce((a, q) => a + q.pos[1], 0) / R.length, R.reduce((a, q) => a + q.pos[2], 0) / R.length];
        this.itch = clamp(this.itch - 0.3 - 0.4 * J.score, 0, 1);
        this.calm = 2.2;
        this.emit('judge', { p, ...J, fit: true });
        // understood: it starts caring about one more thing (a new note in its voice)
        if (this.streak >= 3 && this.level < ORDER.length) { this.level++; this.streak = 0; this.emit('learn', { p, key: ORDER[this.level - 1] }); }
        // understood too well, everything: it changes its mind about one thing
        else if (this.level >= ORDER.length && this.streak >= 5 && this.rng.chance(0.6)) {
          const k = this.rng.pick(ORDER);
          const fresh = this.makeMind(this.rng);
          if (fresh[k] !== this.mind[k]) { this.mind[k] = fresh[k]; this.streak = 0; this.moods++; this.emit('mood', { p, key: k }); }
        }
        // its pattern cannot go on anywhere (the table's edge, its own stones): it changes its mind
        if (!this.ideal().ok) {
          for (let tries = 0; tries < 12 && !this.ideal().ok; tries++) {
            const k = this.rng.pick(ORDER), fresh = this.makeMind(this.rng);
            this.mind[k] = fresh[k];
          }
          this.streak = 0; this.moods++;
          this.emit('mood', { p, key: 'stuck' });
        }
      } else {
        this.streak = 0;
        p.unrest = 1.4;
        p.complain = true; p.complainUntil = this.growth.t + this.rng.float(6, 13);     // it demands the piece be taken away; if not, it may tear it down itself
        this.itch = clamp(this.itch + 0.2 + 0.3 * (1 - J.score), 0, 1);
        if (this.scene) this.scene.burst = 1.4;
        this.emit('judge', { p, ...J, fit: false });
      }
    }

    /* ---- it takes control: it grows, it moves pieces, it tears down ---------------------- */
    /** the pieces that hang on Q (through their arms), Q included */
    subtree(Q) {
      const out = [Q];
      for (let i = 0; i < out.length; i++) for (const q of this.placed) if (q.from === out[i] && !out.includes(q)) out.push(q);
      return out;
    }
    act() {
      const live = this.placed.filter((q) => q.star && !q.leaving);
      if (!live.length || this.moving.length) return;
      const M = this.mind, human = live.filter((q) => q.human && q.from);
      const leaves = human.filter((q) => !live.some((o) => o.from === q));
      const sour = human.filter((q) => q.complain);
      const opts = [
        ['rest', 0.7],                                                   // sometimes nothing: you cannot predict it
        ['creep', M.creep * (0.6 + this.itch)],
        ['grab', leaves.length ? M.grab : 0],
        ['wreck', sour.length ? M.wreck * 2 : human.length >= 5 ? M.wreck * 0.35 : 0],
      ];
      let r = this.rng.next() * opts.reduce((a, o) => a + o[1], 0), pick = 'rest';
      for (const [k, w] of opts) if ((r -= w) <= 0) { pick = k; break; }
      if (pick === 'creep') this.creep();
      else if (pick === 'grab') this.grab(this.rng.pick(leaves));
      else if (pick === 'wreck') {
        const big = human.filter((q) => this.subtree(q).length >= 2);
        const t = sour.length ? this.rng.pick(sour) : this.rng.pick(big.length ? big : human);
        if (t) this.wreck(t);
      }
    }
    /** it grows a piece of its own, where it wants (the players should copy it with a real one) */
    creep() {
      const w = this.ideal();
      if (!w.ok || w.start) return;
      const p = this.make({ mat: 'lime', size: w.size, pos: w.pos, yaw: 0, dur: 1.2 }, { ai: true, star: true, from: w.from, dir: w.dir, parity: w.parity || 0 });
      this.chain.push(p);
      this.itch = clamp(this.itch - 0.15, 0, 1);
      this.emit('creep', { p });
    }
    /** it takes a player's loose piece and puts it where IT wants it */
    grab(Q) {
      if (!Q) return;
      let best = null;
      for (const S of this.sockets(Q)) {
        if (S.from === Q) continue;
        const v = this.pull(S.from, S.dir) + this.rng.float(0, 0.15) * (1 - this.mind.grab);
        if (!best || v > best.v) best = { ...S, v };
      }
      if (!best || Math.hypot(best.pos[0] - Q.pos[0], best.pos[1] - Q.pos[1], best.pos[2] - Q.pos[2]) < ARM) return;
      this.moving.push({ p: Q, a: Q.pos.slice(), b: best.pos.slice(), t: 0, dur: 1.8 });
      Q.from = best.from; Q.dir = best.dir; Q.parity = best.parity; Q.kind = best.parity ? 'tetraB' : 'tetraA';
      Q.complain = false; Q.unrest = 0; Q.grabbed = true;
      if (!this.chain.includes(Q)) this.chain.push(Q);   // now it is its own
      this.emit('grab', { p: Q });
    }
    /** it does not like it: the piece and everything that hangs on it fall to the ground */
    wreck(Q) {
      if (!Q || !Q.from) return;
      const fall = this.subtree(Q), G = this.growth;
      for (const p of fall) {
        const i = this.placed.indexOf(p); if (i >= 0) this.placed.splice(i, 1);
        const j = this.chain.indexOf(p); if (j >= 0) this.chain.splice(j, 1);
        p.complain = false; p.leaving = true; p.wrecked = true;
        p.leaveAt = G.t + 30; p.leaveDur = 1.6;
        this.falling.push({ p, v: [this.rng.float(-0.025, 0.025), this.rng.float(0, 0.02), this.rng.float(-0.025, 0.025)], delay: this.rng.float(0, 0.25) });
      }
      this.streak = 0;
      this.emit('wreck', { p: Q, n: fall.length });
      this.growth.version++;
      this.changed();
    }
    /** pieces it is moving, and pieces falling down */
    animate(dt) {
      const G = this.growth;
      for (let i = this.moving.length - 1; i >= 0; i--) {
        const m = this.moving[i];
        m.t += dt;
        const k = clamp(m.t / m.dur, 0, 1), e = k * k * (3 - 2 * k), lift = Math.sin(Math.PI * e) * ARM * 2.5;
        m.p.pos = [m.a[0] + (m.b[0] - m.a[0]) * e, m.a[1] + (m.b[1] - m.a[1]) * e + lift, m.a[2] + (m.b[2] - m.a[2]) * e];
        if (k >= 1) { this.moving.splice(i, 1); G.version++; }
      }
      for (let i = this.falling.length - 1; i >= 0; i--) {
        const f = this.falling[i], p = f.p;
        if (!G.pieces.includes(p)) { this.falling.splice(i, 1); continue; }
        if ((f.delay -= dt) > 0) continue;
        const floor = this.groundAt(p.pos[0], p.pos[2]) + ARM * 0.3;
        f.v[1] -= 0.9 * dt;
        p.pos = [p.pos[0] + f.v[0] * dt, Math.max(floor, p.pos[1] + f.v[1] * dt), p.pos[2] + f.v[2] * dt];
        if (p.pos[1] <= floor && !f.landed) { f.landed = true; f.v = [0, 0, 0]; p.leaveAt = G.t + 1.2; }
      }
    }

    /** a stone it complained about, never taken away: it swallows it, with a scar */
    absorb(p) {
      p.complain = false; p.scar = true; p.unrest = 0.25;
      this.emit('absorb', { p });
    }

    /* ---- dataset homesickness ------------------------------------------------------ */
    remember() {
      const plan = MEMORIES[this.memN % MEMORIES.length]();
      const A = this.growth.A || 1.6;
      const old = this.memories || [];
      let o = [0, 0];
      for (let tries = 0; tries < 40; tries++) {
        o = [this.rng.float(-0.38, 0.38), this.rng.float(-0.22, 0.18)];
        if (old.every((m) => Math.hypot(m.o[0] - o[0], m.o[1] - o[1]) > 0.36)) break;
      }
      const slots = plan.map((s, i) => ({ ...s, i, size: sizeOf(s.mat, s.stand), pos: [s.pos[0] + o[0], s.pos[1], s.pos[2] + o[1]], filled: null }));
      this.memory = { o, slots, n: this.memN };
      this.memories = [...old, this.memory];
      this.memN++;
      this.emit('memory', { memory: this.memory });
      // the eye turns to where this memory sits
      const c = this.scene && this.scene.cam;
      if (c && !this.scene.auto) { c.tgtT = [o[0], 0.05, o[1]]; c.distT = 1.05; c.pitchT = 0.62; }
      this.changed();
    }

    /** a slot it can feel now: its support is there */
    open(s) {
      if (s.filled) return false;
      if (s.pos[1] < this.groundAt(s.pos[0], s.pos[2]) + 0.002) return true;
      // resting on something: under its middle, or under its ends (a lintel spans a gap)
      const [ax, az] = axisOf(s.yaw);
      return [0, -0.42, 0.42].some((f) => Math.abs(this.topAt(s.pos[0] + ax * s.size[0] * f, s.pos[2] + az * s.size[0] * f) - s.pos[1]) < 0.006 * SK);
    }

    placeHomesick(h) {
      const M = this.memory;
      let near = null;
      if (M) {
        for (const s of M.slots) {
          if (s.filled) continue;
          const d = Math.hypot(s.pos[0] - h.pos[0], s.pos[2] - h.pos[2]);
          if (d < 0.04 * SK && Math.abs(s.pos[1] - h.pos[1]) < 0.012 * SK && (!near || d < near.d)) near = { s, d };
        }
      }
      if (near && near.s.mat === h.mat && !!near.s.stand === this.hand.stand && (this.hand.stand || yawDiff(near.s.yaw, h.yaw) < 0.42)) {
        // the right stone in its remembered place: it locks in
        const s = near.s;
        s.filled = this.make({ mat: s.mat, size: s.size, pos: s.pos, yaw: s.yaw }, { human: true, slot: s });
        this.emit('lock', { p: s.filled, slot: s, left: M.slots.filter((q) => !q.filled).length });
        this.itch = clamp(this.itch - 0.4, 0, 1);
        this.calm = 1.2;
        if (M.slots.every((q) => q.filled)) { this.done = 4; this.emit('complete', { memory: M }); }     // a whole memory: a moment, then the next
      } else if (near) {
        // the right place, the wrong stone or the wrong way round: rejected, it sinks
        const p = this.make({ mat: h.mat, size: h.size, pos: h.pos, yaw: h.yaw }, { human: true });
        p.unrest = 1.5;
        p.leaving = true; p.leaveAt = this.growth.t + 1.4; p.leaveDur = 1.4;
        this.emit('reject', { p });
        this.placed.splice(this.placed.indexOf(p), 1);
        this.itch = clamp(this.itch + 0.3, 0, 1);
        if (this.scene) this.scene.burst = Math.max(this.scene.burst || 0, 1);
      } else {
        // anywhere else: unknown data, it stays and never quite settles
        const p = this.make({ mat: h.mat, size: h.size, pos: h.pos, yaw: h.yaw }, { human: true });
        p.unrest = 0.8; p.unknown = true;
        this.emit('unknown', { p });
        this.itch = clamp(this.itch + 0.15, 0, 1);
        if (this.scene) this.scene.burst = Math.max(this.scene.burst || 0, 0.6);
      }
    }

    /* ---- the flickering: guesses, memories, and the stone in the hand -------------- */
    ghost(key, o, show) {
      let p = this.ghosts.get(key);
      const sk = o.size.map((v) => v.toFixed(3)).join() + (o.parity ? 'B' : 'A');
      if (p && p._sk !== sk) { this.dropGhost(key); p = null; }
      if (!p) {
        p = { id: 700000 + (++this.uid), kind: this.id === 'hunger' ? (o.parity ? 'tetraB' : 'tetraA') : 'block',     // its wishes: the same pieces, glowing
          size: o.size.slice(), pos: o.pos.slice(), yaw: o.yaw, start: -10, dur: 0.1,
          stray: false, seed: 1 + (this.uid % 997), g: 1, boost: 0, grown: true, guide: true, ruinOnly: true, _sk: sk, _seen: 0 };
        this.ghosts.set(key, p);
        this.growth.pieces.push(p);
        this.growth.version++;
      }
      p.pos = o.pos.slice(); p.yaw = o.yaw;
      p._on = show; p._seen = this.frame;
    }
    dropGhost(key) {
      const p = this.ghosts.get(key);
      this.ghosts.delete(key);
      const i = this.growth.pieces.indexOf(p);
      if (i >= 0) { this.growth.pieces.splice(i, 1); this.growth.version++; }
    }
    clearGhosts() { for (const k of [...this.ghosts.keys()]) this.dropGhost(k); }

    update(dt) {
      const G = this.growth;
      if (this.state === 'off' || this.daemon.state !== 'session') return;
      if (this.state === 'wait') {
        if (G.lifeAt != null && G.t > G.lifeAt - 0.6) {
          this.state = 'play';
          this.active = true;
          if (this.id !== 'hunger') this.remember();
          const c = this.scene && this.scene.cam;
          if (c && !this.scene.auto) { if (this.id === 'hunger') { const h = this.home(); c.distT = 0.32; c.pitchT = 0.62; c.tgtT = [h[0], h[1] + 0.01, h[2]]; c.yawT = Math.round(c.yawT / TAU) * TAU; /* begin where the ruin stood */ } }
          this.changed();
        }
        return;
      }
      if (dt <= 0) return;
      this.frame = (this.frame || 0) + 1;
      this.calm = Math.max(0, this.calm - dt);
      // the itch grows by itself while nothing happens
      this.itch = clamp(this.itch + dt * (this.id === 'hunger' ? this.mind.patience : 0.02), 0, 1);
      if (this.scene && this.calm <= 0) this.scene.burst = Math.max(this.scene.burst || 0, this.itch * this.itch * 0.7);

      // the stones it did not expect tremble; in completion hunger they are taken in after a while
      for (const p of this.placed) {
        if (p.unrest > 0 || p.complain) p.unrest = Math.max(p.complain ? 0.6 : this.id === 'homesick' && p.unknown ? 0.35 : 0, p.unrest - dt * 0.35);
        p.shake = Math.max(p.unrest * 1.6, this.id === 'hunger' && this.calm <= 0 ? Math.pow(Math.max(0, this.itch - 0.25) / 0.75, 1.5) * 0.9 : 0);
      }
      for (const p of G.pieces) if (p.mat && p.leaving) p.shake = 2;

      // re-roll the flicker every so often: faster the hungrier it is
      this.flickT -= dt;
      const roll = this.flickT <= 0;
      if (roll) this.flickT = 0.16 - 0.1 * this.itch;

      const want = new Set();
      const hand = this.handPiece();

      if (this.id === 'hunger') {
        // its wish, hidden: it only shows (for a moment) when its voice lets it slip
        const want1 = this.ideal();
        if (want1) {
          want.add('hint');
          const duty = 0;          // it lights up with its heartbeat (voice.js), slowly and clearly, not at random
          const prev = this.ghosts.get('hint');
          this.ghost('hint', want1, roll ? Math.random() < duty : prev ? prev._on : false);
        }
        // its dream of its future (soul.js): lit only while it dreams
        if (this.soul) for (const d of this.soul.dreams) { want.add(d.key); this.ghost(d.key, d, false); }
        for (const p of [...this.placed]) if (p.complain && G.t > p.complainUntil) { if (p.from && this.rng.chance(0.35 + 0.6 * this.mind.wreck)) this.wreck(p); else this.absorb(p); }
        // by itself, when nobody expects it: it grows, it moves a piece, it knocks a part down
        this.actT -= dt;
        if (this.actT <= 0) { this.act(); this.actT = this.rng.float(5, 15) * (1.25 - 0.6 * this.itch); }
        this.animate(dt);
      } else {
        if (this.done > 0) { this.done -= dt; if (this.done <= 0) this.remember(); }
        const M = this.memory;
        if (M && this.done <= 0) {
          for (const s of M.slots) {
            if (s.mat !== this.hand.mat || !this.open(s)) continue;
            const key = 'm' + M.n + '_' + s.i;
            want.add(key);
            const d = hand ? Math.hypot(s.pos[0] - hand.pos[0], s.pos[2] - hand.pos[2]) : 1;
            const duty = 0.07 + 0.75 * Math.exp(-(d * d) / 0.012);
            const prev = this.ghosts.get(key);
            this.ghost(key, s, roll ? Math.random() < duty : prev ? prev._on : false);
          }
        }
      }
      // the stone in the hand, steady
      if (hand && performance.now() - this.aim.at < 4000) { want.add('hand'); this.ghost('hand', hand, true); }
      for (const k of [...this.ghosts.keys()]) if (!want.has(k)) this.dropGhost(k);
      for (const p of this.ghosts.values()) p.g = p._on ? 1 : 0;
    }

    /** for the screen */
    status() {
      if (this.state !== 'play') return null;
      let k = this.placed.filter((p) => p.human).length, n = 0;
      if (this.id === 'homesick' && this.memory) { k = this.memory.slots.filter((s) => s.filled).length; n = this.memory.slots.length; }
      return { id: this.id, name: this.name, hex: this.hex, k, n, itch: this.itch, mat: this.hand.mat, homesick: this.id === 'homesick' };
    }
  }

  Game.GAMES = GAMES;
  Game.BLOCK = BLOCK;
  Game.MAT_ORDER = MAT_ORDER;
  RUIN.Game = Game;
})((window.RUIN = window.RUIN || {}));
