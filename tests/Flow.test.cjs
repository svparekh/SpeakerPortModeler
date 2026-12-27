/* The flow solver against exact solutions. Tolerances were set before the comparison: 1% in flow and 5% in loss for the tube, second order on smooth flow, 0.5% for the closed box. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { grids, solver, flowCase, even, smallBox, air } = require('./helpers/flow.cjs');
const complex = require('../assets/js/physics/complex.js'), { mul, div, sub, scale, abs, arg } = complex;
const near = (a, b, tolerance, what = '') => assert.ok(Math.abs(a - b) <= tolerance, what + ' ' + a + ' is not within ' + tolerance + ' of ' + b);

/* J₀ and J₁ of a complex argument, power series. */
function bessel(m, z) { let term = m ? scale(z, .5) : [1, 0], sum = term.slice(); const q = scale(mul(z, z), -.25); for (let k = 1; k < 120; k++) { term = scale(mul(term, q), 1 / (k * (k + m))); sum = [sum[0] + term[0], sum[1] + term[1]]; } return sum; }
/* Flow through a round tube of radius 1 for an acceleration cos ωt: πa²/(iω) (1 − 2J₁(z)/(z J₀(z))), z = i^(3/2) α (Womersley 1955). */
function womersley(alpha, w) { const z = [alpha * Math.cos(.75 * Math.PI), alpha * Math.sin(.75 * Math.PI)]; return scale(div(sub([1, 0], scale(div(bessel(1, z), mul(z, bessel(0, z))), 2)), [0, w]), Math.PI); }
function tube(alpha, n, steps, cycles) {
  const w = 2 * Math.PI, L = 1.0001, grid = grids.build([even(-L, L, n), even(-L, L, n), even(0, .5, 3)], { region: (x, y) => x * x + y * y < 1 ? 1 : 0, open: [0, 0, 0, 0, 1, 1] }), s = solver.create(grid, { air: { viscosity: w / alpha ** 2, speed: 300 }, dt: 1 / steps, omega: w, eddies: false, force: t => [0, 0, Math.cos(w * t)] }), layer = s.faces[2].filter(c => Math.floor(c / grid.n[0] / grid.n[1]) === 2); let a = 0, b = 0;
  for (let k = 0; k < cycles * steps; k++) { s.advance(0); if (k < (cycles - 1) * steps) continue; const Q = layer.reduce((sum, c) => sum + grid.area[2][c] * s.u[2][c], 0); a += 2 * Q * Math.cos(w * s.time) / steps; b += 2 * Q * Math.sin(w * s.time) / steps; } return [a, -b];
}
for (const [alpha, n, steps, cycles] of [[20, 12, 200, 6], [40, 10, 100, 8], [100, 10, 100, 8]]) test('oscillating flow in a tube, Womersley number ' + alpha, () => {
  const got = tube(alpha, n, steps, cycles), exact = womersley(alpha > 25 ? 25 : alpha, 2 * Math.PI), want = alpha > 25 ? (() => { const q = [alpha / Math.SQRT2, alpha / Math.SQRT2], x = div([1, 0], q); return scale(div([1 - 2 * x[0] + 1 / alpha ** 2 * 0, -2 * x[1]], [0, 2 * Math.PI]), Math.PI); })() : exact; // wide tubes: J₁/J₀ → i, off by about 1/α²
  near(abs(got) / abs(want), 1, .01, 'flow'); const loss = z => div([1, 0], z)[0]; near(loss(got) / loss(want), 1, .05, 'loss');
});
test('friction at a wall joins the two known limits', () => {
  // Thick layer: twice the viscosity over the depth. Thin layer: √(ων/2) per area, both in step and out of step.
  const nu = 1.5e-5, g = 400; near(solver.layerOf(nu, 0, g)[0] / (2 * nu * g * g), 1, 1e-12); near(solver.layerOf(nu, 1e-3, g)[0] / (2 * nu * g * g), 1, 1e-2);
  const w = 1e6, [pull, mass] = solver.layerOf(nu, w, g), thin = Math.sqrt(w * nu / 2) * g; near(pull / thin, 1, .01); near(mass * w / thin, 1, .01);
  // In between, against the profile e^(−qy) added up numerically.
  const w2 = 2 * Math.PI * 40, q = Math.sqrt(w2 / (2 * nu)), Y = 1 / g, n = 20000; let mean = [0, 0]; for (let i = 0; i < n; i++) { const y = Y * (i + .5) / n, e = Math.exp(-q * y); mean = [mean[0] + (1 - e * Math.cos(q * y)) / n, mean[1] + e * Math.sin(q * y) / n]; }
  const want = scale(div([nu * q, nu * q], mean), g), got = solver.layerOf(nu, w2, g); near(got[0] / want[0], 1, 1e-6); near(got[1] * w2 / want[1], 1, 1e-6);
});
/* Error of a decaying Taylor–Green vortex after half a second. */
function vortex(n, viscosity, cfl = .2) {
  const L = Math.PI, grid = grids.build([even(0, L, n), even(0, L, n), even(0, .3, 1)], { region: () => 1, slip: true }), steps = Math.round(.5 / (cfl * L / n)), s = solver.create(grid, { air: { viscosity, speed: 200 }, dt: .5 / steps, eddies: false });
  const exact = (a, c, t) => { const i = c % grid.n[0], j = Math.floor(c / grid.n[0]) % grid.n[1], e = Math.exp(-2 * viscosity * t), { axes, middle } = grid; return a === 0 ? Math.sin(axes[0][i]) * Math.cos(middle[1][j]) * e : -Math.cos(middle[0][i]) * Math.sin(axes[1][j]) * e; };
  for (const a of [0, 1]) for (const c of s.faces[a]) { s.u[a][c] = exact(a, c, 0); s.earlier[a][c] = exact(a, c, -s.dt); } for (let k = 0; k < steps; k++) s.advance(0, { tolerance: 1e-6, most: 2000 });
  let off = 0, all = 0; for (const a of [0, 1]) for (const c of s.faces[a]) { const x = exact(a, c, s.time); off += (s.u[a][c] - x) ** 2; all += x * x; } return Math.sqrt(off / all);
}
test('a decaying vortex: small error, falling with the square of the cell size', () => {
  for (const nu of [.02, 1e-4]) { const [a, b] = [16, 48].map(n => vortex(n, nu)); assert.ok(b < 4e-4, 'error ' + b); assert.ok(Math.log(a / b) / Math.log(3) > 1.8, 'order ' + Math.log(a / b) / Math.log(3)); }
});
test('a piston in a closed box: exact pressure, and second order in time', () => {
  const run = steps => {
    const grid = grids.build([even(0, .2, 6), even(0, .2, 6), even(0, .3, 8)], { region: () => 1 }), weight = new Float32Array(grid.count), w = 2 * Math.PI * 40, c = 343; for (const c of [1, 2, 3, 4, 5, 6].flatMap(i => [1, 2, 3, 4, 5, 6].map(j => i + 8 * (j + 8)))) weight[c] = 1e-4 / 36;
    const s = solver.create(grid, { air: { viscosity: 1.5e-5, speed: c }, dt: 1 / 40 / steps, omega: w, source: { weight } }); let worst = 0; for (let k = 1; k <= steps; k++) { s.advance(1 - Math.cos(w * k / 40 / steps), { tolerance: 1e-6, most: 2000 }); const t = s.time, want = c * c * 1e-4 / .012 * (t - Math.sin(w * t) / w); let sum = 0; for (const i of s.cells) sum += s.p[i] * grid.volume[i]; worst = Math.max(worst, Math.abs(sum / .012 - want)); }
    return worst / (c * c * 1e-4 / .012 / 40);
  };
  const [a, b] = [50, 200].map(run); assert.ok(b < .005, 'error ' + b); assert.ok(Math.log(a / b) / Math.log(4) > 1.8, 'order ' + Math.log(a / b) / Math.log(4));
});
test('air is neither lost nor made: cones, ports, leak and stored air balance in each step', () => {
  const { spec } = smallBox({ cells: 5, flow: 1e-3 }); spec.ql = 5; const k = flowCase.build(spec), dt = 1 / spec.frequency / 200, s = solver.create(k.grid, { air: k.air, dt, omega: k.omega, storage: k.storage, source: k }), { grid } = k, C = flowCase; let old = 0, older = 0, storedMost = 0;
  const inBox = c => grid.label[c] === C.CABINET, { beta, leak } = k.storage(C.CABINET);
  for (let i = 1; i <= 40; i++) {
    s.advance(Math.sin(2 * Math.PI * i / 200), { tolerance: 1e-6, most: 2000 }); let sum = 0, stored = 0; for (const c of s.cells) if (inBox(c)) { stored += s.p[c] * grid.volume[c]; for (let a = 0; a < 3; a++) { if (!inBox(c + grid.stride[a])) sum += grid.area[a][c] * s.u[a][c]; if (!inBox(c - grid.stride[a])) sum -= grid.area[a][c - grid.stride[a]] * s.u[a][c - grid.stride[a]]; } }
    const change = beta / spec.air.speed ** 2 * (3 * stored - 4 * old + older) / (2 * dt), given = 1e-3 * Math.sin(2 * Math.PI * i / 200); storedMost = Math.max(storedMost, Math.abs(given)); near(given - sum - change - leak * stored, 0, 2e-4 * storedMost, 'step ' + i); [older, old] = [old, stored];
  }
});
