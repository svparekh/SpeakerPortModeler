/* One whole run on the processor: the worker's own code, from the design to the frames. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { smallBox, flowCase } = require('./helpers/flow.cjs');
const run = require('../assets/js/solver/worker.js');
test('a run ends in the steady swing that the exact port model gives, with frames that hold it', async () => {
  const { spec, duct, mass, w } = smallBox({ cells: 5, flow: 2e-5 }); spec.frequency *= .7; let told = 0; const r = await run.solve(spec, { longest: 3, tell: () => told++ }); assert.equal(r.cycles, 3); assert.ok(told > 0); assert.equal(r.frames.length, run.FRAMES);
  // Below the tuning, losses hardly matter: U = q / (1 − (f/fb)²), and the guided start has the swing there after the first two cycles. Tolerance set beforehand: 6%, for 3% in tuning on this coarse grid.
  const amplitude = Math.hypot(...r.flow[0]), want = 2e-5 / (1 - .49); assert.ok(Math.abs(amplitude / want - 1) < .06, 'flow ' + amplitude / want);
  // Air this fast moves as a plug, so the middle of the bore has the speed flow / area.
  const i = 24, f = r.frames[i], [nx, ny] = r.edges.map(e => e.length - 1), cell = (k, x) => r.edges[k].findIndex(e => e > x + 1e-6) - 1, c = cell(0, 0) + nx * (cell(1, .06) + ny * cell(2, .1)), speed = f.data[4 * c + 2] / 32767 * f.top; assert.ok(Math.abs(speed / (r.flows[0][i] / r.area[0]) - 1) < .08, 'frame ' + speed / (r.flows[0][i] / r.area[0]));
  assert.equal(await run.solve(spec, { gate: async () => true }), null);
});
test('the guided start leads a simple box straight into its steady swing', () => {
  const { spec, mass, w } = smallBox({ flow: 1e-3 }), drive = flowCase.drive(spec), n = 2000, air = spec.air, C = spec.volume / (air.density * air.speed ** 2), S = Math.PI * .012 ** 2, h = 1 / spec.frequency / n; let p = 0, U = 0; const peaks = []; // with a loss a third higher than guessed
  for (let c = 0; c < 6; c++) { let most = 0; for (let i = 0; i < n; i++) { U += h / mass * (p - .5 * air.density * .8 * Math.abs(U) * U / S ** 2); p += h / C * (1e-3 * drive(c + (i + .5) / n) - U); most = Math.max(most, Math.abs(U)); } peaks.push(most); }
  assert.ok(Math.abs(peaks[2] / peaks[5] - 1) < .12, peaks.join()); for (const x of [2.3, 5.8]) assert.ok(Math.abs(drive(x) - Math.sin(2 * Math.PI * x)) < 1e-12);
});
test('the worker says what it runs on, takes the processor when there is no card, and stops when asked', async () => {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm'), folder = path.join(__dirname, '../assets/js/solver'), { spec } = smallBox({ cells: 4, flow: 2e-5 });
  for (const { useGpu, open, device } of [{ useGpu: false, device: 'Processor' }, { useGpu: true, open: async () => null, device: 'Processor' }]) {
    const sent = [], scope = vm.createContext({ console, performance, setTimeout, navigator: { gpu: {} }, postMessage: m => { sent.push(m); if (m.type === 'started') scope.onmessage({ data: { type: 'cancel' } }); } }), load = f => vm.runInContext(fs.readFileSync(path.join(folder, f), 'utf8'), scope, { filename: f });
    scope.importScripts = (...files) => files.forEach(load); load('worker.js'); if (open) scope.SPM.flowGpu.open = open; await scope.onmessage({ data: { type: 'solve', spec, useGpu } }); assert.deepEqual(sent.map(m => m.type), ['started', 'cancelled'], sent.at(-1).message); assert.equal(sent[0].device, device);
  }
});
