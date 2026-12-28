/* Unsteady air flow on the grid of flow-grid.js: air of constant density in the momentum equation, with its springiness kept in the pressure equation, so that the air in a box compresses and a port finds its own
   tuning. Plain version that runs in Node and without WebGPU; the shaders in solver/flow-gpu.js follow it line by line and are checked against it.
     ∂u/∂t + ∇·(uu) = −∇p + ∇·((ν + νₜ)∇u) − wall friction − (σ/ρ)u in damping material,   ∇·u = −(β/c²) ∂p/∂t − λp + sources.   p is pressure over density.
   Second order in time: backward differences over three times, with advection and friction extrapolated from the last two steps. Second order in space, limited (Koren) against overshoot. Eddy viscosity: WALE (Nicoud & Ducros 1999).
   Friction at walls is implicit. Small cut cells move with a neighbour, see flow-grid.js. */
(function (root) {
  'use strict';
  /* air: { viscosity: kinematic, speed: of sound }. omega: angular frequency of the drive, for the layer along walls; 0 for steady flow. eddies: turn the eddy viscosity on.
     filling: { cells: 1 where damping material lies, pull: its flow resistivity over the density of air } or null. storage(label): { beta, leak }, a factor on the springiness and the share of p that leaks per second and unit of pressure. source: { weight: Float32Array, m³/s for a drive of 1 }. force: acceleration at a time, for tests. */
  /* Pull of the wall per speed, and mass that the layer adds, both per volume of air, for a wall area over volume of g. */
  function layerOf(viscosity, omega, g) {
    if (!omega) return [2 * viscosity * g * g, 0]; const x = Math.sqrt(omega / (2 * viscosity)) / g; if (x < 1e-3) return [2 * viscosity * g * g, 2 / 3 * viscosity * g * g * x / omega]; // q = (1 + i)x over the depth
    const e = Math.exp(-x), er = 1 - e * Math.cos(x), ei = e * Math.sin(x), dr = 1 - (er + ei) / (2 * x), di = -(ei - er) / (2 * x), all = dr * dr + di * di, k = viscosity * g * g * x; return [k * (dr + di) / all, k * (dr - di) / all / omega];
  }
  function create(grid, { air: { viscosity, speed }, dt, omega = 0, eddies = true, storage = () => ({ beta: 1, leak: 0 }), source = null, force = null, filling = null }) {
    const { count, stride, n, area, space, volume, width, drag, host, label } = grid, three = () => [0, 1, 2].map(() => new Float32Array(count));
    let u = three(), before = three(), last = three(), p = new Float32Array(count), p1 = new Float32Array(count), p2 = new Float32Array(count), step = 0, time = 0; const now = three(), eddy = new Float32Array(count), right = new Float32Array(count), diagonal = new Float32Array(count), link = three(), stores = new Float32Array(count), leaks = new Float32Array(count);
    const inner = new Uint8Array(count), cells = [], faces = [[], [], []], [nx, ny, nz] = n, forces = new Float32Array(count), room = new Float32Array(count), rates = new Float32Array(count), held = three().map(x => x.fill(1)), yields = three().map(x => x.fill(1));
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) { const c = i + nx * (j + ny * k); inner[c] = 1; if (label[c]) cells.push(c); }
    for (let a = 0; a < 3; a++) for (let c = 0; c < count; c++) if (area[a][c] > 0) faces[a].push(c);
    // Drag of the damping material on each face, by the share of the air on both sides that lies in it.
    const soaked = c => filling?.cells[c] ? volume[c] : 0, fibers = faces.map((f, a) => { const out = new Float32Array(filling ? count : 0); if (filling) for (const c of f) { const m = c + stride[a], all = volume[c] + volume[m]; if (all) out[c] = filling.pull * (soaked(c) + soaked(m)) / all; } return out; });
    const walls = faces.map((f, a) => f.filter(c => drag[a][c] > 0 || fibers[a][c] > 0)), small = faces.map((f, a) => f.filter(c => host[a][c])), hosts = small.map((f, a) => { const to = new Int32Array(count); for (const c of f) { const w = host[a][c] - 1; to[c] = c + (w & 1 ? 1 : -1) * stride[w >> 1]; } return to; });
    const layer = walls.map((f, a) => { const out = new Float32Array(2 * count); for (const c of f) { if (!drag[a][c]) continue; const [pull, mass] = layerOf(viscosity, omega, drag[a][c]); out[2 * c] = pull; out[2 * c + 1] = mass; } return out; });
    const red = [[], []]; for (const c of cells) { const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / nx / ny); red[(i + j + k) % 2].push(c); }
    const sets = red.map(x => Int32Array.from(x)); let radius = 0;
    for (const c of cells) { const s = storage(label[c]); stores[c] = volume[c] * s.beta / speed ** 2; leaks[c] = volume[c] * s.leak; }
    function prepare() {
      const t = 2 * dt / 3; radius = 0; for (let a = 0; a < 3; a++) for (const c of faces[a]) link[a][c] = area[a][c] * t / space[a][c];
      for (const c of cells) { let sum = 0; for (let a = 0; a < 3; a++) sum += link[a][c] + link[a][c - stride[a]]; const own = 1.5 * stores[c] / dt + leaks[c]; diagonal[c] = sum + own; radius = Math.max(radius, sum / (sum + own)); }
    }
    prepare();
    const wide = (a, c) => a === 0 ? width[0][c % nx] : a === 1 ? width[1][Math.floor(c / nx) % ny] : width[2][Math.floor(c / nx / ny)];
    /* Value carried through a face from the upwind side: up and up2 upwind of it, down behind it. */
    function carried(up2, up, down) { const d = down - up; if (d === 0) return up; const r = (up - up2) / d; return up + .5 * Math.max(0, Math.min(2 * r, (1 + 2 * r) / 3, 2)) * d; }
    function turbulence() {
      if (!eddies) return; const g = new Float64Array(9), [ux, uy, uz] = [1, nx, nx * ny];
      for (const c of cells) {
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { // ∂u_a/∂x_b in the middle of the cell
          const v = u[a], s = stride[a], t = stride[b]; if (a === b) { g[4 * a] = (v[c] - v[c - s]) / wide(a, c); continue; }
          const own = v[c] + v[c - s], hi = label[c + t] ? v[c + t] + v[c + t - s] : own, lo = label[c - t] ? v[c - t] + v[c - t - s] : own, h = wide(b, c), up = (h + wide(b, c + t)) / 2, dn = (h + wide(b, c - t)) / 2; g[3 * a + b] = .5 * (hi - lo) / (up + dn);
        }
        let ss = 0, dd = 0, trace = 0; const q = (i, j) => g[3 * i] * g[j] + g[3 * i + 1] * g[3 + j] + g[3 * i + 2] * g[6 + j]; trace = (q(0, 0) + q(1, 1) + q(2, 2)) / 3;
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { const s = (g[3 * i + j] + g[3 * j + i]) / 2, d = (q(i, j) + q(j, i)) / 2 - (i === j ? trace : 0); ss += s * s; dd += d * d; }
        const size = Math.cbrt(volume[c]), low = ss ** 2.5 + dd ** 1.25; eddy[c] = low > 1e-30 ? (.325 * size) ** 2 * dd ** 1.5 / low : 0;
      }
    }
    /* Everything but the pressure, as acceleration, into now. */
    function accelerate() {
      turbulence(); const f = force ? force(time) : null;
      for (let a = 0; a < 3; a++) {
        const v = u[a], s = stride[a], A = area[a], out = now[a];
        for (const c of faces[a]) {
          const m = c + s, low = !inner[c], high = !inner[m]; const uc = v[c], vol = (volume[c] + volume[m]) / 2; let flow = 0, rate = 0;
          for (let b = 0; b < 3; b++) {
            const t = stride[b], B = area[b], w = u[b];
            for (const way of [1, -1]) {
              const q = c + way * t; if (q < 0 || q >= count) continue; let through, area2, dist, nu;
              if (a === b) { const mid = way > 0 ? m : c; if (low || high) continue; through = way * .5 * (A[c] * v[c] + A[q] * v[q]); dist = wide(a, mid); area2 = volume[mid] / dist; nu = eddy[mid]; }
              else { const g = way > 0 ? c : q, e = low ? g + s : g, o = high ? g : g + s; through = way * .5 * (B[e] * w[e] + B[o] * w[o]); area2 = .5 * (B[e] + B[o]); dist = (wide(b, c) + wide(b, q)) / 2; nu = .25 * (eddy[c] + eddy[m] + eddy[q] + eddy[q + s]); }
              if (!area2) continue;
              const vq = v[q]; let value; if (through > 0) { const r = c - way * t; value = carried(r >= 0 && r < count && A[r] > 0 ? v[r] : uc, uc, vq); } else { const r = q + way * t; value = carried(r >= 0 && r < count && A[r] > 0 ? v[r] : vq, vq, uc); }
              if (A[q] > 0 || a === b) { const d = (viscosity + nu) * area2 / dist; flow += d * (vq - uc); rate += 2 * d; } flow -= through * (value - uc); if (through > 0) rate += through; else rate -= through;
            }
          }
          forces[c] = flow; room[c] = vol; rates[c] = rate;
        }
        for (const c of small[a]) { const t = hosts[a][c]; forces[t] += forces[c]; room[t] += room[c]; rates[t] += rates[c]; }
        for (const c of faces[a]) if (!host[a][c]) out[c] = forces[c] / Math.max(room[c], dt * rates[c] / 1.2) + (f ? f[a] : 0);
        for (const c of small[a]) out[c] = out[hosts[a][c]];
      }
    }
    /* Friction at walls, for the coming step: how much of a push each face still follows. The mean speed over the depth Y = volume / wall area belongs to an oscillating layer e^(−qy) with q = (1 + i)/δ, so the wall pulls with
       νq / (1 − (1 − e^(−qY))/(qY)) times it: a part in step with the speed, and a part in step with its change. The turbulent law takes over when it is stronger (Werner & Wengle 1991). */
    function friction() {
      const s = 2 * dt / 3;
      for (let a = 0; a < 3; a++) {
        const [b, d] = [0, 1, 2].filter(k => k !== a), v = u[a], old = before[a], fast = (k, e) => { let sum = 0, m = 0; for (const c of [e, e - stride[k], e + stride[a], e + stride[a] - stride[k]]) if (area[k][c] > 0) { sum += 2 * u[k][c] - before[k][c]; m++; } return m ? sum / m : 0; };
        for (const c of walls[a]) {
          const g = drag[a][c], thin = viscosity * g, here = Math.hypot(2 * v[c] - old[c], fast(b, c), fast(d, c)); let pull = layer[a][2 * c]; if (here > 69.74 * thin) pull = Math.max(pull, g * (7.20213 * thin ** (8 / 7) + .1376936 * thin ** (1 / 7) * here) ** 1.75 / here); if (filling) pull += fibers[a][c];
          const mass = 1 + layer[a][2 * c + 1]; held[a][c] = mass / (mass + s * pull); yields[a][c] = 1 / (mass + s * pull);
        }
        for (const c of walls[a]) link[a][c] = area[a][c] * s * yields[a][c] / space[a][c];
      }
      for (const c of cells) { let sum = 0; for (let a = 0; a < 3; a++) sum += link[a][c] + link[a][c - stride[a]]; diagonal[c] = sum + 1.5 * stores[c] / dt + leaks[c]; }
    }
    /* Small pieces also take the mean velocity of their group before the pressure acts. With only the acceleration in common, a piece had nothing to slow it and could run away. */
    function join(a, v) { const s = stride[a], size = c => (volume[c] + volume[c + s]) / 2; for (const c of small[a]) { const t = hosts[a][c]; forces[t] = 0; room[t] = 0; } for (const c of small[a]) { const t = hosts[a][c]; if (!room[t]) { room[t] = size(t); forces[t] = size(t) * v[t]; } room[t] += size(c); forces[t] += size(c) * v[c]; } for (const c of small[a]) { const t = hosts[a][c]; v[c] = v[t] = forces[t] / room[t]; } }
    /* One step. drive: flow of the sources at the end of it. Returns { sweeps, residual: largest leftover flow of a cell over the largest flow through one }. */
    function advance(drive = 0, { tolerance = 1e-5, most = 400 } = {}) {
      accelerate(); friction(); const fresh = step === 0;
      for (let a = 0; a < 3; a++) for (const c of faces[a]) { const f = 2 * now[a][c] - (fresh ? now[a][c] : last[a][c]); before[a][c] = held[a][c] * (4 * u[a][c] - before[a][c]) / 3 + 2 * dt / 3 * yields[a][c] * f; last[a][c] = now[a][c]; }
      for (let a = 0; a < 3; a++) join(a, before[a]);
      [u, before] = [before, u]; for (const c of cells) { p2[c] = 2 * p[c] - p1[c]; } [p, p1, p2] = [p2, p, p1]; // p is now a guess, p1 the last pressure and p2 the one before
      let largest = 1e-30;
      for (const c of cells) { let sum = 0, size = 0; for (let a = 0; a < 3; a++) { const s = stride[a], x = area[a][c] * u[a][c], y = area[a][c - s] * u[a][c - s]; sum += x - y; size = Math.max(size, Math.abs(x), Math.abs(y)); } right[c] = (source ? source.weight[c] * drive : 0) - sum + stores[c] * (4 * p1[c] - p2[c]) / (2 * dt); largest = Math.max(largest, size, source ? Math.abs(source.weight[c] * drive) : 0); }
      const [lx, ly, lz] = link, [sx, sy, sz] = stride, r2 = radius * radius; let factor = 1, sweeps = 0, residual = Infinity;
      while (sweeps < most) {
        const check = sweeps % 8 === 7; residual = check ? 0 : residual;
        for (const set of sets) {
          for (let i = 0; i < set.length; i++) { const c = set[i], left = right[c] + lx[c] * p[c + sx] + lx[c - sx] * p[c - sx] + ly[c] * p[c + sy] + ly[c - sy] * p[c - sy] + lz[c] * p[c + sz] + lz[c - sz] * p[c - sz] - diagonal[c] * p[c]; p[c] += factor * left / diagonal[c]; if (check && left > residual) residual = left; else if (check && -left > residual) residual = -left; }
          factor = sweeps === 0 && set === sets[0] ? 1 / (1 - r2 / 2) : 1 / (1 - r2 * factor / 4); // Chebyshev acceleration; the radius follows from the grid
        }
        sweeps++; if (check && residual <= tolerance * largest) break;
      }
      const t = 2 * dt / 3; for (let a = 0; a < 3; a++) { const s = stride[a], v = u[a], gap = space[a], y = yields[a]; for (const c of faces[a]) v[c] -= t * y[c] * (p[c + s] - p[c]) / gap[c]; }
      step++; time += dt; return { sweeps, residual: residual / largest };
    }
    /* Largest share of its cell that air crosses in one step, over all faces. */
    function courant() { let most = 0; for (const c of cells) { let sum = 0; for (let a = 0; a < 3; a++) sum += Math.max(Math.abs(u[a][c]), Math.abs(u[a][c - stride[a]])) / wide(a, c); most = Math.max(most, sum); } return most * dt; }
    /* Goes on with half the time step: the step before is replaced by the state halfway. */
    function halve() { for (let a = 0; a < 3; a++) for (const c of faces[a]) before[a][c] = (u[a][c] + before[a][c]) / 2; for (const c of cells) p1[c] = (p[c] + p1[c]) / 2; dt /= 2; prepare(); }
    return { advance, courant, halve, cells, faces, get u() { return u; }, get earlier() { return before; }, get p() { return p; }, get time() { return time; }, get dt() { return dt; }, eddy, right, diagonal, get radius() { return radius; } };
  }
  const api = { create, layerOf };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).flowSolver = api;
})(globalThis);
