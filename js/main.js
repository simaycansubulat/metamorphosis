/* ---------------------------------------------------------------------------
 * main.js — wiring.
 *   Daemon (body + mind)  →  Renderer (pigment)  →  Interface (threshold)
 * The daemon instance is exposed as `window.daemon` so the team can inspect
 * it from the console, e.g. daemon.describe() or daemon.on('phase', console.log).
 * ------------------------------------------------------------------------- */
(function (RUIN) {
  'use strict';

  const canvas = document.getElementById('surface');
  let renderer;
  try {
    renderer = new RUIN.Renderer(canvas);
  } catch (e) {
    console.error(e);
    const fb = document.getElementById('fallback');
    fb.hidden = false;
    const detail = document.createElement('pre');
    detail.style.cssText = 'font-size:10px;letter-spacing:0;opacity:.7;max-width:80vw;white-space:pre-wrap;text-align:left';
    detail.textContent = String(e && e.message || e).slice(0, 1200);
    fb.querySelector('p').after(detail);
    return;
  }

  const daemon = new RUIN.Daemon({ aspect: renderer.aspect });
  const clock = { held: false };
  // sound is switched off for now: no synth, no sonifier (js/sound/ stays for later)
  const synth = null;
  const sonifier = null;
  const ui = new RUIN.Interface({ daemon, canvas, clock, synth });
  const growth = new RUIN.Growth({ daemon, aspect: renderer.aspect });
  renderer.scene.growth = growth;
  const life = new RUIN.Life({ growth, daemon, aspect: renderer.aspect });
  renderer.scene.life = life;
  const story = document.getElementById('story');
  // the human, as the daemon can sense them: where the cursor is on the ground, and taps
  const ground = (ev) => renderer.scene.pick(ev.clientX, ev.clientY, canvas.getBoundingClientRect());
  canvas.addEventListener('pointermove', (ev) => { const h = ground(ev); if (h) life.pointer(h.point[0], h.point[2]); });
  canvas.addEventListener('pointerdown', (ev) => { const h = ground(ev); if (h) life.tap(h.point[0], h.point[2]); });
  let told = '';
  // the game: the ruin plays one of its own (AI) emotions; the humans build to understand it
  const game = new RUIN.Game({ growth, daemon, scene: renderer.scene });
  // the real ground: Park an der Ilm, Weimar, at 1:1000; it rises when the ruin has become ground
  const site = new RUIN.Site({ aspect: renderer.aspect });
  renderer.scene.site = site;
  game.site = site;
  growth.site = site;
  // the history is filmed close, in the park: the wall alone, the palace at the Schloss, the stones
  // flying over the park to the wall, the wall aging, its fall; then the game takes the camera
  const H = RUIN.Growth.HISTORY;
  let histShot = '';
  // the history's places get their names, pinned where they are in the park (only while it is told)
  const places = { palace: document.getElementById('place-palace'), ruin: document.getElementById('place-ruin'), ilm: document.getElementById('place-ilm') };
  // the scan's survey numbers: real coordinates and heights, pinned in the park (cloud.js)
  const scanEl = document.getElementById('scan-tags');
  let scanTagsMade = null;
  function scanTags() {
    const sc = renderer.scene, C = sc.cloud;
    const on = !!(C && C.built && C.show > 0.5 && sc.viewProj && site.ok);
    scanEl.classList.toggle('is-on', on);
    if (!on) return;
    const m = (x, z) => (226 + site.raw(x, z) * 500 / 3).toFixed(1);   // world height -> metres above sea (y = 0 at the ruin, 226 m)
    if (!scanTagsMade) {
      const B = C.box, r = site.ruin, p = site.palace;
      const list = [
        { at: [r[0], 0.02, r[1]], text: '50.97590 N\n11.33290 E\n' + m(r[0], r[1]) + ' m' },
        { at: [p[0], 0.03, p[1]], text: '50.98070 N\n11.33230 E\n' + m(p[0], p[1]) + ' m' },
        { at: [B.x0, B.yt, B.z1], text: 'PARK AN DER ILM\n1:500' },
        { at: [B.x1, B.yt, B.z0], text: 'EU-DEM 25 m\nZ x3' },
        { at: [(B.x0 + B.x1) * 0.5, B.yt, B.z1], text: (Math.abs(B.x1 - B.x0) * 500).toFixed(0) + ' m' },
      ];
      scanEl.innerHTML = list.map(() => '<span class="scan-tag"></span>').join('');
      [...scanEl.children].forEach((el, i) => { el.textContent = list[i].text; });
      scanTagsMade = list;
    }
    const rect = canvas.getBoundingClientRect(), M = sc.viewProj, amt = site.amount;
    scanTagsMade.forEach((t, i) => {
      const el = scanEl.children[i], P = [t.at[0], (t.at[1] + (i < 2 ? site.raw(t.at[0], t.at[2]) : 0)) * amt, t.at[2]];
      const x = M[0] * P[0] + M[4] * P[1] + M[8] * P[2] + M[12], y = M[1] * P[0] + M[5] * P[1] + M[9] * P[2] + M[13], w = M[3] * P[0] + M[7] * P[1] + M[11] * P[2] + M[15];
      el.style.display = w > 0 ? '' : 'none';
      if (w <= 0) return;
      el.style.left = (rect.left + (x / w * 0.5 + 0.5) * rect.width).toFixed(1) + 'px';
      el.style.top = (rect.top + (0.5 - y / w * 0.5) * rect.height).toFixed(1) + 'px';
    });
  }
  function placeLabels() {
    scanTags();
    const sc = renderer.scene, on = site.ok && growth.story && game.state === 'wait' && daemon.state === 'session' && sc.viewProj;
    const t = RUIN.Growth.storyTime(growth.t), F = on ? site.histFrames() : null;
    const show = {
      ruin: on && (t < H.palace || t > H.carry - 0.5),
      palace: on && t > H.palace - 0.3 && t < H.age,
      ilm: on && t > H.carry && t < H.age,
    };
    const rect = canvas.getBoundingClientRect(), M = sc.viewProj;
    const pin = (el, p) => {
      const x = M[0] * p[0] + M[4] * p[1] + M[8] * p[2] + M[12], y = M[1] * p[0] + M[5] * p[1] + M[9] * p[2] + M[13], w = M[3] * p[0] + M[7] * p[1] + M[11] * p[2] + M[15];
      if (w <= 0) { el.classList.remove('is-on'); return; }
      el.style.left = (rect.left + (x / w * 0.5 + 0.5) * rect.width).toFixed(1) + 'px';
      el.style.top = (rect.top + (0.5 - y / w * 0.5) * rect.height).toFixed(1) + 'px';
    };
    for (const k of Object.keys(places)) {
      places[k].classList.toggle('is-on', !!show[k]);
      if (!show[k]) continue;
      if (k === 'ruin') pin(places.ruin, [F.ruin.t[0], F.ruin.t[1] + 0.03, F.ruin.t[2]]);
      else if (k === 'palace') pin(places.palace, [F.palace.t[0], F.palace.t[1] + 0.07, F.palace.t[2]]);
      else { const x = (F.ruin.t[0] + F.palace.t[0]) / 2, z = -0.04; pin(places.ilm, [x, site.raw(x, z) + 0.01, z]); }
    }
  }
  function historyCamera() {
    const c = renderer.scene.cam;
    if (!c || renderer.scene.auto || !site.ok) return;
    if (!(growth.story && game.state === 'wait' && daemon.state === 'session')) { if (histShot) { histShot = ''; c.glide = 0; } return; }
    const t = RUIN.Growth.storyTime(growth.t), F = site.histFrames(), r = F.ruin.t, p = F.palace.t;
    const shot = t < H.palace ? 'wall' : t < H.carry ? 'palace' : t < H.carry + 3.3 ? 'carry' : 'wall2';   // back to the wall while the ruin is built, ages and falls
    site.palaceUp = 0;                                   // 1774: not today's Schloss, the Wilhelmsburg
    if (shot === histShot) return;
    if (!histShot) { c.dist = 0.16; c.tgt = [r[0], r[1] + 0.012, r[2]]; c.pitch = 0.5; }
    histShot = shot;
    c.glide = 1.4;
    if (shot === 'wall' || shot === 'wall2') { c.tgtT = [r[0], r[1] + 0.012, r[2]]; c.distT = 0.16; c.pitchT = 0.5; }
    else if (shot === 'palace') { c.tgtT = [p[0], p[1] + 0.04, p[2]]; c.distT = 0.55; c.pitchT = 0.45; }
    else { c.tgtT = [(r[0] + p[0]) / 2, 0.03, (r[2] + p[2]) / 2]; c.distT = 1.05; c.pitchT = 0.75; }
  }
  // its voice: no words, only sound and light together (M: sound off / on)
  const voice = new RUIN.Voice({ game, growth, scene: renderer.scene });
  // its soul: identity, intention, emotions (soul.js)
  const soul = new RUIN.Soul({ game, voice, scene: renderer.scene });
  ui.extraNotes = () => [soul.describe(), game.secret()].filter(Boolean).join('\n');          // D: the daemon's secret, for the team only
  const hud = { el: document.getElementById('hud'), name: document.getElementById('hud-name'), turn: document.getElementById('hud-turn'), count: document.getElementById('hud-count'), seen: '' };
  const tray = document.getElementById('tray');
  const help = document.getElementById('help');
  const pulse = document.getElementById('pulse');
  // the idea (intro card) and its signals (legend): wall text, the daemon itself never speaks
  const intro = document.getElementById('intro') || { hidden: true, addEventListener() {} }, legend = document.getElementById('legend');
  let introSeen = false, legendPinned = false;
  const closeIntro = () => { if (intro.hidden) return false; intro.hidden = true; return true; };
  window.addEventListener('keydown', (ev) => {
    if (ev.key === '?' || ev.key === 'l' || ev.key === 'L') { legendPinned = !legendPinned; legend.hidden = false; legend.classList.toggle('is-fading', !legendPinned); }
    else closeIntro();
  }, true);
  intro.addEventListener('pointerup', (ev) => { ev.stopPropagation(); closeIntro(); });
  tray.innerHTML = RUIN.Game.MAT_ORDER.map((m) => `<button type="button" data-mat="${m}" style="--m:${RUIN.Game.MATS[m].hex}">${RUIN.Game.MATS[m].name}</button>`).join('');
  tray.addEventListener('click', (ev) => { const b = ev.target.closest('button'); if (b) game.material(b.dataset.mat); });
  // aim: where the stone in the hand would go (on the ground, or on top of a stone)
  const aim = (ev) => { const { o, d } = renderer.scene.ray(ev.clientX, ev.clientY, canvas.getBoundingClientRect()); game.aimRay(o, d); };
  canvas.addEventListener('pointermove', (ev) => { if (renderer.scene.eye) aim(ev); });
  canvas.addEventListener('pointerleave', () => game.leave());
  // a tap (not a drag) on the screen places the stone
  let down = null;
  canvas.addEventListener('pointerdown', (ev) => { down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (ev) => {
    if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) < 6 && performance.now() - down.t < 450 && renderer.scene.eye && intro.hidden) { aim(ev); game.place(); }
    down = null;
  });
  window.addEventListener('keydown', (ev) => {
    if (ev.target instanceof HTMLInputElement || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === 'r' || ev.key === 'R') game.turn(ev.shiftKey ? -1 : 1);
    else if (ev.key === 's' || ev.key === 'S') game.flip();
    else if (ev.key === 'e' || ev.key === 'E') game.material();
    else if (ev.key === 'Backspace') { ev.preventDefault(); game.back(); }
    else if (ev.key === 'g' || ev.key === 'G') { game.cycle(); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'n' })); }
  });
  const view = new RUIN.View({ daemon, renderer, growth, ui, canvas, clock });
  const cameras = new RUIN.Cameras({ daemon, growth });

  window.addEventListener('resize', () => renderer.resize());

  let last = performance.now();
  let time = 0;
  function frame(now) {
    const raw = Math.min(0.05, Math.max(0, (now - last) / 1000));   // never negative: the first frame can start before init ends
    last = now;
    const dt = clock.held || document.hidden ? 0 : raw;
    time += dt;
    daemon.update(dt);
    growth.update(dt);
    life.update(dt);
    site.target = 1;                 // the park is always there: the history is told in it, the game is played on it
    historyCamera();
    placeLabels();
    if (game.state === 'play') site.palaceUp = Math.min(1, site.palaceUp + dt * 0.4);   // today's Schloss rises again
    site.real = 0;                                                                         // no photo of the park, ever: only its topography
    site.cloud = game.state === 'play' && renderer.scene.baseStyle === 6 ? 1 : 0;   // the game's ground: the park as a scan
    site.topo = (site.topo || 0) + ((game.state === 'play' ? 1 : 0) - (site.topo || 0)) * (1 - Math.exp(-dt / 0.8));   // the game: contour lines
    site.update(dt);
    game.update(dt);
    voice.update(dt);
    soul.update(dt);
    const st = game.status();
    if (st) hud.el.style.setProperty('--left', st.itch.toFixed(3));
    const key = st ? [st.id, st.k, st.n, st.mat].join() : '';
    if (key !== hud.seen) {
      hud.seen = key;
      hud.el.classList.toggle('is-on', !!st);
      tray.classList.toggle('is-on', !!(st && st.homesick));
      if (st) {
        hud.el.style.setProperty('--c', st.hex);
        hud.name.textContent = st.name;
        hud.turn.innerHTML = '';
        hud.count.textContent = st.n ? st.k + ' / ' + st.n : String(st.k);
        for (const b of tray.children) b.classList.toggle('is-on', b.dataset.mat === st.mat);
      }
    }
    // the screen's edges: its heartbeat, its breath, its withdrawal (soul.js)
    const ov = soul.overlay;
    pulse.style.opacity = ov.a.toFixed(3);
    const rgb = ov.rgb.map((v) => Math.round(v * 255)).join(',');
    if (rgb !== pulse._rgb) {
      pulse._rgb = rgb;
      pulse.style.background = `radial-gradient(ellipse at center, rgba(${rgb},0) 42%, rgba(${rgb},0.25) 72%, rgba(${rgb},0.65) 100%)`;
    }
    if (st && st.id === 'hunger' && !introSeen) { introSeen = true; legend.hidden = false; legend.classList.remove('is-fading'); }
    if (!st) introSeen = false;
    if (st && !legendPinned) legend.classList.toggle('is-fading', st.k >= 6);
    if (st) help.classList.toggle('is-on', st.k < 3 && st.id === 'hunger' && intro.hidden);
    else help.classList.remove('is-on');
    const say = growth.caption();
    if (say !== told) { told = say; if (say) story.textContent = say; story.classList.toggle('is-on', !!say); }
    ui.update(raw);
    view.update(raw);
    cameras.update(raw);
    sonifier?.update(raw);
    const t0 = performance.now();
    renderer.render(daemon, dt, time);
    renderer.measure(raw * 1000 || performance.now() - t0);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  window.daemon = daemon;
  window.RUIN.app = { daemon, renderer, ui, synth, sonifier, growth, life, game, voice, soul, view, cameras, site };
})(window.RUIN);
