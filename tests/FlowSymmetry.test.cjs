/* Directions must not matter to the flow solver: a mirrored box, and a bent port turned a quarter around its own axis. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { flowCase, solver, smallBox } = require('./helpers/flow.cjs');
function run(dir, steps = 24) {
  const { spec } = smallBox({ cells: 5, flow: 4e-3, angle: 60, straight: 15, dir }); spec.speed = 20; const k = flowCase.build(spec), s = solver.create(k.grid, { air: k.air, dt: 1 / spec.frequency / 200, omega: k.omega, storage: k.storage, source: k }), out = [];
  for (let i = 1; i <= steps; i++) { s.advance(Math.sin(2 * Math.PI * i / 200), { tolerance: 1e-6, most: 2000 }); out.push(flowCase.portFlow(k, s.u, 0)); } return { k, s, out };
}
test('a port bent left and one bent down pass the same flow; left and right halves mirror each other', () => {
  const down = run('Down'), left = run('Left'), top = Math.max(...down.out.map(Math.abs)); assert.ok(top > 1e-6); down.out.forEach((q, i) => assert.ok(Math.abs(q - left.out[i]) < 1e-3 * top, 'step ' + i + ': ' + q + ' and ' + left.out[i]));
  const { grid } = down.k, [nx] = grid.n, u = down.s.u[1]; let off = 0, most = 0; for (const c of down.s.faces[1]) { const i = c % nx, m = c - i + nx - 1 - i; most = Math.max(most, Math.abs(u[c])); off = Math.max(off, Math.abs(u[c] - u[m])); } assert.ok(off < 5e-3 * most, 'mirror ' + off / most);
});
