/* Parts of the airflow view that are not specific to a port: how walls turn a flow, how surfaces slow the air next to them, and fine turbulence.
   Works in any consistent units (the view uses mm and s). Air is incompressible here.
   Walls: potential flow on a coarse grid, so no air crosses a surface. A surface at an angle to the grid is followed in steps of one cell.
   Turbulence: random eddies with a chosen strength and the k^(−5/3) energy spectrum, down to 1/32 of the largest. Their statistics are realistic,
   the individual eddies are not a prediction. This is not CFD: flow separation from bodies is not calculated. */
(function (root) {
  'use strict';
  /* A block of nx × ny × nz cells from min to max. solid(x, y, z) tells whether a cell is filled. closed holds [low, high] per axis: true where the
     edge of the block is a wall, false where the air goes on, taken as undisturbed there. */
  function wallGrid({ min, max, cells, solid, closed }) {
    const h = cells.map((n, a) => (max[a] - min[a]) / n), stride = [1, cells[0], cells[0] * cells[1]], count = stride[2] * cells[2];
    // Velocities sit on the cell faces, one array per axis, with one more face than cells along that axis.
    const shape = [0, 1, 2].map(a => cells.map((n, b) => n + (a === b))), step = shape.map(n => [1, n[0], n[0] * n[1]]), empty = () => shape.map(n => new Float32Array(n[0] * n[1] * n[2]));
    const open = new Uint8Array(count), at = [0, 0, 0], valid = shape.map(n => new Uint8Array(n[0] * n[1] * n[2])), faces = [], list = [];
    const each = visit => { for (at[2] = 0; at[2] < cells[2]; at[2]++) for (at[1] = 0; at[1] < cells[1]; at[1]++) for (at[0] = 0; at[0] < cells[0]; at[0]++) visit(at[0] + at[1] * stride[1] + at[2] * stride[2]); };
    each(c => { if (!solid(...at.map((i, a) => min[a] + (i + .5) * h[a]))) { open[c] = 1; list.push(c); } });
    // near: the six neighbours of a cell, −1 across a wall and −2 at an open edge. faces: every wall face an open cell touches.
    const near = new Int32Array(6 * count).fill(-1), total = new Float32Array(count);
    each(c => {
      if (!open[c]) return;
      for (let a = 0; a < 3; a++) for (let side = 0; side < 2; side++) {
        const edge = at[a] === (side ? cells[a] - 1 : 0), other = c + (side ? 1 : -1) * stride[a], f = at.reduce((sum, i, b) => sum + (i + (a === b && side)) * step[a][b], 0); valid[a][f] = 1;
        if (edge ? !closed[a][side] : open[other]) { near[6 * c + 2 * a + side] = edge ? -2 : other; total[c] += (edge ? 2 : 1) / h[a] ** 2; }
        else faces.push({ axis: a, face: f, cell: c, sign: side ? 1 : -1, at: at.map((i, b) => min[b] + (i + (a === b ? side : .5)) * h[b]) });
      }
    });
    // Separate pockets of air. One without an open edge cannot take in or give off air, so a net inflow counts as even compression.
    const pocket = new Int32Array(count).fill(-1), pockets = [];
    for (const start of list) {
      if (pocket[start] >= 0) continue;
      const id = pockets.length, stack = [start], p = { size: 0, sealed: true }; pockets.push(p); pocket[start] = id;
      while (stack.length) { const c = stack.pop(); p.size++; for (let k = 0; k < 6; k++) { const o = near[6 * c + k]; if (o === -2) p.sealed = false; else if (o >= 0 && pocket[o] < 0) { pocket[o] = id; stack.push(o); } } }
    }
    const order = Int32Array.from(list), relax = 2 / (1 + Math.sin(Math.PI / Math.max(...cells)));
    /* Finds the flow ∇φ whose velocity through wall face i is through[i], along its axis. field = { phi, faces } is improved in place by the given
       number of sweeps, so a slowly changing flow needs few. */
    function solve(field, through, sweeps) {
      const { phi } = field, push = new Float32Array(count), extra = pockets.map(() => 0);
      faces.forEach((f, i) => { const inflow = f.sign * through[i] / h[f.axis]; push[f.cell] += inflow; extra[pocket[f.cell]] += inflow; });
      for (const c of order) { const p = pockets[pocket[c]]; if (p.sealed) push[c] -= extra[pocket[c]] / p.size; }
      const [gx, gy, gz] = h.map(x => 1 / x ** 2);
      for (let n = 0; n < sweeps; n++) for (let i = 0; i < order.length; i++) {
        const c = order[i], k = 6 * c, t = total[c]; if (!t) continue;
        const a = near[k], b = near[k + 1], d = near[k + 2], e = near[k + 3], f = near[k + 4], g = near[k + 5];
        const sum = ((a >= 0 ? phi[a] : 0) + (b >= 0 ? phi[b] : 0)) * gx + ((d >= 0 ? phi[d] : 0) + (e >= 0 ? phi[e] : 0)) * gy + ((f >= 0 ? phi[f] : 0) + (g >= 0 ? phi[g] : 0)) * gz;
        phi[c] += relax * ((sum + push[c]) / t - phi[c]);
      }
      each(c => {
        if (!open[c]) return;
        for (let a = 0; a < 3; a++) {
          const f = at[0] * step[a][0] + at[1] * step[a][1] + at[2] * step[a][2], low = near[6 * c + 2 * a], high = near[6 * c + 2 * a + 1];
          if (low === -2) field.faces[a][f] = 2 * phi[c] / h[a];
          if (high !== -1) field.faces[a][f + step[a][a]] = high === -2 ? -2 * phi[c] / h[a] : (phi[high] - phi[c]) / h[a];
        }
      });
      faces.forEach((f, i) => field.faces[f.axis][f.face] = through[i]);
    }
    /* Velocity at a point from values on the faces, linear between them. Zero outside the block. Faces inside solids are left out. */
    function sample(values, x, y, z, out) {
      const p = [(x - min[0]) / h[0], (y - min[1]) / h[1], (z - min[2]) / h[2]]; out[0] = out[1] = out[2] = 0;
      for (let a = 0; a < 3; a++) if (!(p[a] >= 0 && p[a] <= cells[a])) return out;
      for (let a = 0; a < 3; a++) {
        const [, sy, sz] = step[a], n = shape[a], v = values[a], ok = valid[a];
        const px = Math.min(Math.max(p[0] - (a === 0 ? 0 : .5), 0), n[0] - 1), py = Math.min(Math.max(p[1] - (a === 1 ? 0 : .5), 0), n[1] - 1), pz = Math.min(Math.max(p[2] - (a === 2 ? 0 : .5), 0), n[2] - 1);
        const i = Math.min(px | 0, n[0] - 2), j = Math.min(py | 0, n[1] - 2), k = Math.min(pz | 0, n[2] - 2), fx = px - i, fy = py - j, fz = pz - k, base = i + j * sy + k * sz; let sum = 0, weight = 0;
        for (let c = 0; c < 8; c++) { const f = base + (c & 1) + (c & 2 ? sy : 0) + (c & 4 ? sz : 0), w = (c & 1 ? fx : 1 - fx) * (c & 2 ? fy : 1 - fy) * (c & 4 ? fz : 1 - fz); if (ok[f]) { sum += w * v[f]; weight += w; } }
        out[a] = weight > 1e-6 ? sum / weight : 0;
      }
      return out;
    }
    return { min, h, cells, faces, open, valid, solve, sample, empty, field: () => ({ phi: new Float32Array(count), faces: empty() }) };
  }
  /* The layer of slowed air on a smooth wall under a flow that swings with amplitude speed. Laminar: Stokes' solution, thickness √(2ν/ω). Above a layer
     Reynolds number of 550: a turbulent layer, with the friction velocity and thickness of Fredsøe and Deigaard's fits. */
  function wallLayer(speed, omega, viscosity) {
    const laminar = Math.sqrt(2 * viscosity / omega), re = speed * laminar / viscosity;
    if (re < 550) return { turbulent: false, thickness: laminar, friction: 0, re };
    const stroke = speed / omega, big = speed * stroke / viscosity;
    return { turbulent: true, thickness: .086 * stroke * big ** -.11, friction: speed * Math.sqrt(.035 * big ** -.16 / 2), re };
  }
  /* Speed at distance y from the wall as a share of the swing's amplitude, where the free flow is sin(phase). */
  function layerSpeed(layer, y, phase) {
    const eta = Math.max(0, y) / layer.thickness;
    return layer.turbulent ? Math.sin(phase) * Math.min(1, eta) ** (1 / 7) : Math.sin(phase) - Math.exp(-eta) * Math.sin(phase - eta);
  }
  /* Eddies as a sum of plane waves (kinematic simulation). Lengths are in units of the scale R of the disturbance; the largest eddies have wavelength 2R. */
  const largest = Math.PI, modeCount = 24, modes = Array.from({ length: modeCount }, (_, i) => {
    const frac = x => x - Math.floor(x), ratio = 32 ** (1 / modeCount), lo = largest * ratio ** i, k = lo * Math.sqrt(ratio), unit = (z, turn) => { const s = Math.sqrt(1 - z * z); return [s * Math.cos(turn), s * Math.sin(turn), z]; };
    // Directions spread evenly over the sphere, in an order unrelated to size.
    const e = unit(2 * frac((i + .5) * .6180339887) - 1, 2 * Math.PI * frac(i * .7548776662)), helper = Math.abs(e[2]) < .9 ? [0, 0, 1] : [1, 0, 0], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let d = cross(e, helper); const size = Math.hypot(...d); d = d.map(x => x / size); const f = cross(e, d), turn = 2 * Math.PI * frac(i * .5698402910); d = d.map((x, j) => x * Math.cos(turn) + f[j] * Math.sin(turn));
    const share = (lo ** (-2 / 3) - (lo * ratio) ** (-2 / 3)) / (largest ** (-2 / 3) * (1 - 32 ** (-2 / 3))), speed = Math.sqrt(6 * share), c = cross(e, d);
    // An eddy turns over in the time its own speed takes to cross it; half that rate is customary.
    return [...e.map(x => x * k), ...c.map(x => -x * speed), ...d.map(x => x * speed / k), .5 * Math.cbrt(largest) * k ** (2 / 3), 2 * Math.PI * frac(i * .3247179572)];
  }), table = Float64Array.from(modes.flat());
  /* One turn of a sine in steps, read with linear interpolation: within 3 × 10⁻⁷, and much faster than Math.sin for the view's many eddies. */
  const turn = 4096, sine = Float64Array.from({ length: turn + 1 }, (_, i) => Math.sin(2 * Math.PI * i / turn)), perRadian = turn / (2 * Math.PI);
  /* Fills out with the velocity (0–2), with unit mean square along each axis, and with the potential it is the curl of (3–5). clock is time in units of
     R over the turbulent speed; seed picks an independent set of eddies. */
  function eddies(x, y, z, clock, seed, out) {
    let a = 0, b = 0, c = 0, d = 0, e = 0, f = 0;
    for (let i = 0; i < table.length; i += 11) {
      const phase = table[i] * x + table[i + 1] * y + table[i + 2] * z + table[i + 9] * clock + table[i + 10] * (1 + seed), place = phase * perRadian, whole = Math.floor(place), part = place - whole, n = whole & (turn - 1), m = (n + turn / 4) & (turn - 1);
      const s = sine[n] + part * (sine[n + 1] - sine[n]), t = sine[m] + part * (sine[m + 1] - sine[m]);
      a += table[i + 3] * s; b += table[i + 4] * s; c += table[i + 5] * s; d += table[i + 6] * t; e += table[i + 7] * t; f += table[i + 8] * t;
    }
    out[0] = a; out[1] = b; out[2] = c; out[3] = d; out[4] = e; out[5] = f; return out;
  }
  /* Kinetic energy per unit mass after dt. It decays at ½u³/L with u² = 2k/3 and L = 0.3 R, the integral scale of the spectrum above; solved exactly. */
  function decay(k, scale, dt) { const u = Math.sqrt(2 * k / 3); return k / (1 + u * dt / (6 * integralScale * scale)) ** 2; }
  const integralScale = .3;
  /* How fast turbulence spreads: the eddy viscosity 0.09 k²/ε. */
  function spreading(k, scale) { const u = Math.sqrt(2 * k / 3); return k ? .09 * k * k / (.5 * u ** 3 / (integralScale * scale)) : 0; }
  const api = { wallGrid, wallLayer, layerSpeed, eddies, decay, spreading, modes: table };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).airflow = api;
})(globalThis);
