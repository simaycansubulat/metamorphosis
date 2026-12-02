/* ---------------------------------------------------------------------------
 * The park as a scan: a point cloud of Park an der Ilm (the game's ground).
 *
 * Built once from the baked site (site-surface.js): every pixel of the park
 * becomes grains of light at its real height. The bare ground is grey-white,
 * lit by its relief; trees and bushes are fuzzy volumes of grains; the Ilm is
 * bright blue. Everything outside the park stays black. A dotted frame and a
 * few vertical numbers (like a survey) hold it in space.
 * Drawn after the TOUCH pass, depth-tested, as small square grains.
 * ------------------------------------------------------------------------- */
(function (RUIN) {
  'use strict';

  const VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec4 a_p;      // x, ground height, z, height above the ground (trees)
  layout(location = 1) in vec4 a_c;      // colour, kind + seed (kind: 0 ground, 1 plant, 2 water, 3 frame)
  uniform mat4 u_viewProj;
  uniform float u_amt, u_px, u_time, u_show, u_size;
  out vec3 v_c;
  void main() {
    float kind = floor(a_c.w), sd = fract(a_c.w);
    float y = (a_p.y + a_p.w) * u_amt;
    vec3 c = a_c.rgb;
    if (kind > 1.5 && kind < 2.5) {        // the river moves and glitters
      y += 0.0004 * sin(u_time * 1.7 + sd * 40.0 + a_p.x * 90.0);
      c *= 0.75 + 0.4 * (0.5 + 0.5 * sin(u_time * (1.5 + sd * 3.0) + sd * 60.0));
    } else if (kind > 0.5 && kind < 1.5) { // leaves breathe a little
      y += 0.00025 * sin(u_time * 0.8 + sd * 30.0);
    }
    gl_Position = u_viewProj * vec4(a_p.x, y, a_p.z, 1.0);
    gl_PointSize = clamp(u_size * u_px / gl_Position.w, 1.0, kind > 2.5 ? 1.4 : 2.4);
    v_c = c * u_show;
  }`;
  const FS = `#version 300 es
  precision highp float;
  in vec3 v_c;
  out vec4 outColor;
  void main() { outColor = vec4(v_c, 1.0); }`;

  class ParkCloud {
    constructor(scene, renderer) {
      this.scene = scene;
      this.gl = renderer.gl;
      this.prog = renderer.program(VS, FS);
      this.n = 0;
      this.built = false;
      this.show = 0;
    }

    /** read an image's pixels at w x h */
    pixels(im, w, h) {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d');
      x.drawImage(im, 0, 0, w, h);
      return x.getImageData(0, 0, w, h).data;
    }

    build() {
      const site = this.scene.site, F = site && site.surface;
      if (!F || !F.aerial.complete || !F.relief.complete || !F.aerial.naturalWidth) return false;
      const A = (this.scene.growth && this.scene.growth.A) || 1.6;
      // twice the resolution of the baked heights: HD grains
      const SS = 2, w = F.w * SS, h = F.h * SS;
      const ae = this.pixels(F.aerial, w, h), re = this.pixels(F.relief, w, h);
      const rng = new RUIN.Random(0x5ca9);
      const out = [];
      const push = (x, g, z, o, r, gg, b, kind) => out.push(x, g, z, o, r, gg, b, kind + rng.next() * 0.98);
      const H = (i, j, ch) => {                 // the baked heights (bilinear enough: nearest of the coarse grid)
        const ci = Math.min(F.w - 1, (i / SS) | 0), cj = Math.min(F.h - 1, (j / SS) | 0);
        return F.rg[(cj * F.w + ci) * 4 + ch];
      };
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, top = -1e9;
      for (let j = 0; j < h; j++) {
        for (let i = 0; i < w; i++) {
          const k = (j * w + i) * 4;
          const mask = re[k + 2] / 255;
          if (mask < 0.5) continue;               // outside the park: black
          const jx = (i + rng.next()) / w, jz = (j + rng.next()) / h;
          const x = jx * A - A / 2, z = jz - 0.5;
          const g = H(i, j, 0), obj = H(i, j, 2);
          const L = (ae[k] * 0.3 + ae[k + 1] * 0.55 + ae[k + 2] * 0.15) / 255;
          const hs = re[k] / 255, jj = h - 1 - j;   // the baked water band is mirrored north-south
          let water = re[(jj * w + i) * 4 + 1] / 255;
          if (water < 0.12) for (const [di, dj] of [[6, 0], [-6, 0], [0, 6], [0, -6], [12, 0], [-12, 0], [0, 12], [0, -12]]) {   // a halo around it
            const ii = i + di, j2 = jj + dj; if (ii < 0 || j2 < 0 || ii >= w || j2 >= h) continue;
            water = Math.max(water, Math.min(0.11, re[(j2 * w + ii) * 4 + 1] / 255 * (Math.abs(di + dj) > 8 ? 0.04 : 0.09)));
          }
          if (water > 0.12) {                      // the Ilm: dense bright blue grains, glowing at its middle
            const core = Math.min(1, water * 1.4);
            for (let q = 0; q < 3; q++) {
              const v = (0.5 + 0.5 * core) * (0.7 + 0.3 * rng.next()), c = rng.chance(0.2 + 0.3 * core) ? [0.6, 0.92, 1.0] : [0.12, 0.5, 1.0];
              push(x + (rng.next() - 0.5) * 0.0012, g, z + (rng.next() - 0.5) * 0.0012, 0.0006 * rng.next() * core, c[0] * v, c[1] * v, c[2] * v, 2);
            }
            continue;
          }
          if (obj > 0.0015) {                      // a tree crown (or a roof): a loose, fuzzy volume of grains
            const n = 1 + Math.min(4, Math.round(obj / 0.005));
            for (let q = 0; q < n; q++) {
              if (rng.next() > 0.6) continue;
              const f = Math.min(1.2, Math.max(0.15, 0.95 + (rng.next() + rng.next() - 1) * 0.6 - Math.pow(rng.next(), 3) * 0.6));
              const v = Math.min(1, 0.3 + 0.5 * L * 1.6 + 0.3 * rng.next()) * (0.35 + 0.65 * Math.min(1, f));
              push(x + (rng.next() - 0.5) * 0.0028, g, z + (rng.next() - 0.5) * 0.0028, obj * f * (0.8 + 0.5 * rng.next()), v * 0.94, v * 0.98, v, 1);
            }
            top = Math.max(top, g + obj);
            continue;
          }
          // the bare ground: lit by its relief, pocked where it is dark (like a scan)
          const v = Math.min(1, 0.06 + 0.5 * hs * hs + 0.45 * L) * (0.6 + 0.5 * rng.next());
          if (rng.next() > 0.12 + 0.75 * v) continue;
          const wb = Math.min(1, water * 9);       // near the Ilm the ground takes its blue light
          if (wb > 0.02 && rng.chance(0.6 * wb)) { const c = 0.55 + 0.4 * rng.next(); push(x, g, z, 0.0002, 0.15 * c, 0.5 * c, c, 2); continue; }
          push(x, g, z, 0, v * 0.9, v * 0.94, v, 0);
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); top = Math.max(top, g);
        }
      }
      // the frame: a dotted box around the park, and a few verticals in it
      const yb = Math.min(0, ...[0]) - 0.01, yt = top + 0.06, fc = 0.42;
      const line = (a, b) => {
        const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.round(L / 0.0012);
        for (let q = 0; q <= n; q++) { const t = q / n; push(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, 0, fc, fc, fc, 3); }
      };
      const P = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
      for (let q = 0; q < 4; q++) {
        const a = P[q], b = P[(q + 1) % 4];
        line([a[0], yb, a[1]], [b[0], yb, b[1]]);
        line([a[0], yt, a[1]], [b[0], yt, b[1]]);
        line([a[0], yb, a[1]], [a[0], yt, a[1]]);
      }
      for (const fx of [0.33, 0.66]) { const x = x0 + (x1 - x0) * fx; line([x, yb, z1], [x, yt, z1]); line([x, yt, z0], [x, yt, z1]); }
      this.box = { x0, x1, z0, z1, yb, yt };

      const gl = this.gl, data = new Float32Array(out);
      this.n = data.length / 8;
      this.vao = gl.createVertexArray();
      gl.bindVertexArray(this.vao);
      this.buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 32, 0);
      gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 32, 16);
      gl.bindVertexArray(null);
      this.built = true;
      return true;
    }

    /** after the TOUCH image, before the pieces' light */
    draw(time, dt) {
      const sc = this.scene, site = sc.site;
      const want = site && site.ok ? site.cloud || 0 : 0;
      this.show += (want - this.show) * Math.min(1, (dt || 0.016) * 1.5);
      if (this.show < 0.01 || !sc.viewProj) return;
      if (!this.built && !this.build()) return;
      const gl = this.gl, u = this.prog.u, r = sc.r;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, r.canvas.width, r.canvas.height);
      gl.useProgram(this.prog.p);
      gl.uniformMatrix4fv(u.u_viewProj, false, sc.viewProj);
      gl.uniform1f(u.u_px, gl.drawingBufferHeight * 0.5 / Math.tan(sc.fov * 0.5));
      gl.uniform1f(u.u_time, time);
      gl.uniform1f(u.u_amt, site.amount);
      gl.uniform1f(u.u_show, this.show);
      gl.uniform1f(u.u_size, 0.0008);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(this.vao);
      gl.drawArrays(gl.POINTS, 0, this.n);
      gl.bindVertexArray(null);
      gl.disable(gl.DEPTH_TEST);
    }
  }

  RUIN.ParkCloud = ParkCloud;
})((window.RUIN = window.RUIN || {}));
