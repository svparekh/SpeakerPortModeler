/* The physics behind the airflow view against exact solutions. */
const test = require('node:test'), assert = require('node:assert/strict'), { wallGrid, wallLayer, layerSpeed, eddies, decay, spreading } = require('../assets/js/physics/airflow.js');
const near = (a, b, e, what = '') => assert.ok(Math.abs(a - b) <= e, `${what} ${a} is not within ${e} of ${b}`);
/* Flow of a point source of strength 4π. */
const source = (p, s) => { const d = p.map((x, i) => x - s[i]), r = Math.hypot(...d); return d.map(x => x / r ** 3); };
test('a wall acts as the mirror image of the flow', () => {
  const grid = wallGrid({ min: [-2, -2, 0], max: [2, 2, 3], cells: [32, 32, 24], solid: () => false, closed: [[false, false], [false, false], [true, false]] }), at = [.1, 0, .8], field = grid.field();
  grid.solve(field, grid.faces.map(f => -source(f.at, at)[f.axis]), 300);
  for (const p of [[.6, .3, .1], [0, .9, .5], [-.7, -.2, .02], [1, 0, 1]]) { const got = grid.sample(field.faces, ...p, [0, 0, 0]), image = source(p, [.1, 0, -.8]); got.forEach((x, i) => near(x, image[i], .07, `${p} axis ${i}`)); }
});
test('no air crosses walls or an object, and what enters a sealed box is spread evenly', () => {
  const block = (x, y, z) => Math.abs(x - 5) < 1 && Math.abs(y - 4) < 1 && z < 3;
  const grid = wallGrid({ min: [0, 0, 0], max: [10, 8, 6], cells: [20, 16, 12], solid: block, closed: [[true, true], [true, true], [true, true]] }), field = grid.field(), [h] = grid.h;
  const through = grid.faces.map(f => f.axis === 0 && f.at[0] === 0 && f.at[1] < 2 && f.at[2] < 2 ? 3 : 0), volume = (20 * 16 * 12 - 4 * 4 * 6) * h ** 3; grid.solve(field, through, 400);
  grid.faces.forEach((f, i) => assert.equal(field.faces[f.axis][f.face], through[i])); assert.equal(grid.faces.filter(f => f.at[0] === 4).length, 4 * 6);
  const v = field.faces; for (const [i, j, k] of [[0, 0, 0], [3, 9, 2], [10, 2, 8], [19, 15, 11], [7, 7, 1]]) {
    const net = v[0][i + 1 + 21 * (j + 16 * k)] - v[0][i + 21 * (j + 16 * k)] + v[1][i + 20 * (j + 1 + 17 * k)] - v[1][i + 20 * (j + 17 * k)] + v[2][i + 20 * (j + 16 * (k + 1))] - v[2][i + 20 * (j + 16 * k)]; near(net / h, -12 / volume, 2e-3);
  }
  // It is compressed there. Across the middle, above and beside the block, flows what is still to fill the far half.
  let flux = 0; for (let j = 0; j < 16; j++) for (let k = 0; k < 12; k++) flux += v[0][10 + 21 * (j + 16 * k)] * h * h; near(flux, 6, .05);
});
test('a sealed pocket next to the flow stays calm', () => {
  const grid = wallGrid({ min: [0, 0, 0], max: [8, 4, 4], cells: [16, 8, 8], solid: x => Math.abs(x - 5) < .5, closed: [[false, true], [true, true], [true, true]] }), field = grid.field();
  grid.solve(field, grid.faces.map(f => f.at[1] === 0 && f.at[0] < 4 ? 1 : 0), 300); assert.ok(Math.abs(field.faces[0][2 + 17 * 27]) > .1);
  assert.deepEqual(grid.sample(field.faces, 7, 2, 2, [1, 1, 1]), [0, 0, 0]);
});
test('the laminar layer solves the equation of motion with air at rest on the wall', () => {
  const nu = 15, w = 300, layer = wallLayer(2000, w, nu), T = .01, e = 1e-3; assert.equal(layer.turbulent, false); near(layer.thickness, Math.sqrt(.1), 1e-12);
  near(layerSpeed(layer, 0, 1), 0, 1e-12); near(layerSpeed(layer, 20 * layer.thickness, 1), Math.sin(1), 1e-8);
  const u = (y, t) => layerSpeed(layer, y, w * t); // u' = ν u″ + U'
  for (const y of [.1, .3, .8]) near((u(y, T + 1e-6) - u(y, T - 1e-6)) / 2e-6, nu * (u(y + e, T) - 2 * u(y, T) + u(y - e, T)) / e ** 2 + w * Math.cos(w * T), .01);
});
test('a fast layer turns turbulent and thicker', () => {
  const nu = 15, w = 300, slow = wallLayer(24000, w, nu), fast = wallLayer(40000, w, nu); assert.ok(!slow.turbulent && fast.turbulent); near(fast.re, 40000 * Math.sqrt(.1) / 15, 1e-9);
  assert.ok(fast.thickness > 5 * slow.thickness); assert.ok(fast.friction / 40000 > .03 && fast.friction / 40000 < .07); assert.equal(layerSpeed(fast, 0, 1), 0); near(layerSpeed(fast, 10, 1), Math.sin(1), 1e-12);
});
test('eddies have the set strength in every direction, no net flow, and are the curl of their potential', () => {
  const mean = [0, 0, 0], square = [0, 0, 0], n = 40000, out = Array(6), frac = x => x - Math.floor(x);
  for (let i = 1; i <= n; i++) { eddies(40 * frac(i * .8191725134), 40 * frac(i * .6710436067), 40 * frac(i * .5497004779), 0, i % 7, out); for (let k = 0; k < 3; k++) { mean[k] += out[k] / n; square[k] += out[k] ** 2 / n; } }
  near(square[0] + square[1] + square[2], 3, .06); square.forEach(x => near(x, 1, .3)); mean.forEach(x => near(x, 0, .05));
  const e = 1e-3, at = [.3, -.7, .2], v = Array.from(eddies(...at, .4, 3, out)), d = (axis, k) => { const p = [...at], m = [...at]; p[axis] += e; m[axis] -= e; return (eddies(...p, .4, 3, Array(6))[3 + k] - eddies(...m, .4, 3, Array(6))[3 + k]) / (2 * e); };
  near(v[0], d(1, 2) - d(2, 1), 2e-3); near(v[1], d(2, 0) - d(0, 2), 2e-3); near(v[2], d(0, 1) - d(1, 0), 2e-3);
});
test('the difference between two points follows the two-thirds law of turbulence', () => {
  // Kolmogorov: mean square difference ∝ distance^(2/3) between the largest and the smallest eddies.
  const spread = r => { let sum = 0; const n = 20000, a = Array(6), b = Array(6), f = x => x - Math.floor(x); for (let i = 1; i <= n; i++) { const p = [30 * f(i * .8191725134), 30 * f(i * .6710436067), 30 * f(i * .5497004779)], z = 2 * f(i * .618034) - 1, t = i * 2.4, s = Math.sqrt(1 - z * z); eddies(...p, 0, 1, a); eddies(p[0] + r * s * Math.cos(t), p[1] + r * s * Math.sin(t), p[2] + r * z, 0, 1, b); for (let k = 0; k < 3; k++) sum += (a[k] - b[k]) ** 2 / n; } return sum; };
  near(Math.log(spread(.24) / spread(.06)) / Math.log(4), 2 / 3, .2);
});
test('turbulence decays by its own equation', () => {
  const R = 40, rate = k => .5 * (2 * k / 3) ** 1.5 / (.3 * R); let k = 4e6; const n = 20000, dt = .02 / n; for (let i = 0; i < n; i++) { const mid = k - rate(k) * dt / 2; k -= rate(mid) * dt; }
  near(decay(4e6, R, .02) / k, 1, 1e-6); assert.equal(decay(0, R, 1), 0); assert.equal(spreading(0, R), 0); near(spreading(1.5e6, R), .09 * 2.25e12 / rate(1.5e6), 1e-6);
});
