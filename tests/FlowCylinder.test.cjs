/* Laminar flow around a cylinder in a channel at Reynolds number 20: the benchmark "2D-1" (FEATFLOW page, values of Nabh 1998), drag coefficient 5.5795 and pressure difference 0.11752. Tolerance set beforehand: 5%. The pressure is solved more closely than in the program, whose leftover would let this much slower flow drift. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { grids, solver } = require('./helpers/flow.cjs');
test('flow around a cylinder has the published drag and pressure difference', () => {
  const h = .01, H = .41, L = 1.3, top = .3, nu = .001, wider = (x, a, b) => h + .12 * Math.max(0, a - x, x - b), x = grids.axis(0, L, [.15, .25], v => Math.min(.03, wider(v, .14, .34))), y = grids.axis(0, H, [.15, .25], v => Math.min(.016, wider(v, .14, .26)));
  const grid = grids.build([x, y, Float64Array.from([0, 2 * h])], { region: (a, b) => (a - .2) ** 2 + (b - .2) ** 2 < .0025 ? 0 : 1, open: [0, 1, 0, 0, 0, 0] }), [nx, ny] = grid.n, id = (i, j) => i + nx * (j + ny), weight = new Float32Array(grid.count), sum = t => 4 * top * (H * t * t / 2 - t ** 3 / 3) / H ** 2; for (let j = 1; j < ny - 1; j++) weight[id(1, j)] = (sum(y[j]) - sum(y[j - 1])) * 2 * h;
  const dt = Math.min(.2 * h / .45, .08 * h * h / nu), s = solver.create(grid, { air: { viscosity: nu, speed: 60 }, dt, eddies: false, source: { weight } });
  // The inflow is a source beside a wall, which brings no speed of its own, so the published profile is set there.
  for (let k = 0; k * dt < 8; k++) { const r = Math.min(1, k * dt / .5); s.advance(r, { tolerance: 1e-6 }); for (let j = 1; j < ny - 1; j++) { s.u[0][id(1, j)] = r * weight[id(1, j)] / grid.area[0][id(1, j)]; s.u[1][id(1, j)] = 0; } }
  const mid = grid.middle, j2 = mid[1].findIndex(v => v >= .2), f = (.2 - mid[1][j2 - 1]) / (mid[1][j2] - mid[1][j2 - 1]), row = i => s.p[id(i, j2 - 1)] * (1 - f) + s.p[id(i, j2)] * f;
  const surface = (X, d) => { const i = d < 0 ? mid[0].findLastIndex(v => v < X) : mid[0].findIndex(v => v > X), m = [0, d, 2 * d].map(k => [mid[0][i + k] - X, row(i + k)]); return m.reduce((all, [xa, v], a) => all + v * m.reduce((w, [xb], b) => b === a ? w : w * -xb / (xa - xb), 1), 0); }; // parabola through the three nearest cells
  // Drag from the momentum through a box around the cylinder.
  let force = 0; const a = x.findIndex(v => v > .1), b = x.findIndex(v => v > .32), lo = y.findIndex(v => v > .08), hi = y.findIndex(v => v > .33), [u, v] = s.u;
  for (let j = lo + 1; j <= hi; j++) for (const [i, sign] of [[a, 1], [b, -1]]) { const c = id(i, j), w = grid.width[0], p = (s.p[c] * w[i + 1] + s.p[c + 1] * w[i]) / (w[i] + w[i + 1]); force += sign * (y[j] - y[j - 1]) * (u[c] ** 2 + p - nu * (u[c + 1] - u[c - 1]) / (x[i + 1] - x[i - 1])); }
  for (let i = a + 1; i <= b; i++) for (const [j, sign] of [[lo, 1], [hi, -1]]) { const c = id(i, j); force += sign * (x[i] - x[i - 1]) * ((u[c] + u[c - 1] + u[c + nx] + u[c + nx - 1]) / 4 * v[c] - nu * (u[c + nx] + u[c + nx - 1] - u[c] - u[c - 1]) / 2 / (mid[1][j + 1] - mid[1][j])); }
  // What the air in that box still gains in speed is no drag.
  const before = s.earlier[0]; for (let j = lo + 1; j <= hi; j++) for (let i = a + 1; i <= b; i++) { const c = id(i, j), gain = q => (u[q] - before[q]) / s.dt; force -= grid.volume[c] / (2 * h) * (gain(c) + gain(c - 1)) / 2; }
  const drag = 2 * force / (.2 ** 2 * .1), fall = surface(.15, -1) - surface(.25, 1); assert.ok(Math.abs(drag / 5.57953523384 - 1) < .05, 'drag ' + drag); assert.ok(Math.abs(fall / .11752016697 - 1) < .05, 'pressure difference ' + fall);
});
