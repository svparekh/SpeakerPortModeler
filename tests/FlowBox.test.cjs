/* The flow solver on a whole box with a port, against port.js. Tolerances set beforehand, for a grid of only six cells across the bore: 3% in tuning, 15% in damping. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { flowCase, solver, portModel, smallBox } = require('./helpers/flow.cjs');
test('a box left to itself swings at its tuning and dies away as fast as the wall loss says', () => {
  const { spec, duct, mass, w } = smallBox(), k = flowCase.build(spec), steps = 120, s = solver.create(k.grid, { air: k.air, dt: 2 * Math.PI / w / steps, omega: k.omega, storage: k.storage, source: k }), q = [];
  for (let i = 1; i <= 3.5 * steps; i++) { s.advance(i < steps / 2 ? Math.sin(2 * Math.PI * i / steps) ** 2 : 0, { tolerance: 1e-4 }); q.push(flowCase.portFlow(k, s.u, 0)); }
  const zero = [], peak = []; for (let i = 72; i < q.length - 1; i++) { const [a, b, c] = [q[i - 1], q[i], q[i + 1]]; if (a * b <= 0) zero.push(i - 1 + a / (a - b)); if (Math.abs(b) > Math.abs(a) && Math.abs(b) >= Math.abs(c)) peak.push(Math.abs(b - (a - c) ** 2 / 8 / (a - 2 * b + c))); }
  const tuning = steps * (zero.length - 1) / 2 / (zero.at(-1) - zero[0]), damping = Math.log(peak[0] / peak.at(-1)) / (peak.length - 1) / Math.PI, r = portModel.portResponse(duct, w, spec.air), want = (r.impedance[0] - r.radiation) / (2 * w * mass);
  assert.ok(Math.abs(tuning - 1) < .03, 'tuning ' + tuning); assert.ok(Math.abs(damping / want - 1) < .15, 'damping ' + damping + ' instead of ' + want);
});
