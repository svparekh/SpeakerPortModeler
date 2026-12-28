/* The airflow view: running the solver from the page, and the replay of what it returns. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, near, textOf, findButton, solveFlow, madeUpFlow, airflowButton } = require('./helpers/app.cjs');
const { reader, tracers, duration, span, STEPS, TRAIL } = require('../assets/js/view/flow-replay.js');
const solution = speed => madeUpFlow({ ports: [{}], frequency: 40 }, speed);

test('the replay reads speed and pressure at any place and moment', () => {
  const r = reader(solution(10)), v = [0, 0, 0, 0]; assert.ok(r.sample(.01, .2, .3, STEPS / 4, v)); near(v[2], 10, .01); near(v[0], 0); near(v[3], 50, .01); // 16384 of 32767, of 100
  r.sample(.01, .2, .3, 12.5 / 48 * STEPS, v); near(v[2], (10 * Math.sin(2 * Math.PI * 12 / 48) + 10 * Math.sin(2 * Math.PI * 13 / 48)) / 2, .01); assert.ok(!r.sample(5, .2, .3, 0, v)); assert.deepEqual(v, [0, 0, 0, 0]);
  // Halfway to a solid cell the speed is halved, the pressure is not.
  const s = solution(10), n = 12; for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) s.open[7 + n * (j + n * k)] = 0; const w = reader(s); assert.ok(w.sample(.0499, .2, .3, STEPS / 4, v)); near(v[2], 5, .05); near(v[3], 50, .01); assert.ok(!w.sample(.06, .2, .3, 0, v));
});
test('tracers drift as far as the flow carries them', () => {
  const t = tracers(solution(2)), out = new Float32Array(200 * TRAIL * 4), all = []; for (let step = 1000; step <= 1000 + STEPS / 2; step += 40) { t.draw(out, step, 0, 200); all.push(Array.from({ length: 200 }, (_, i) => [...out.slice(4 * i * TRAIL, 4 * i * TRAIL + 4)])); }
  let checked = 0; const w = 2 * Math.PI * 40, x = step => -2000 * Math.cos(2 * Math.PI * step / STEPS) / w; // mm
  for (let i = 0; i < 200; i++) for (let k = 1; k < all.length; k++) { const [a, b] = [all[k - 1][i], all[k][i]]; if (Math.min(a[2], b[2]) < -780 || Math.max(a[2], b[2]) > 180 || Math.abs(a[0] - b[0]) > 1e-3 || Math.floor(a[3]) < 100 || Math.floor(b[3]) < 100) continue; near(-(b[2] - a[2]), x(1000 + 40 * k) - x(1000 + 40 * (k - 1)), .05); checked++; } assert.ok(checked > 500);
});
test('a moment looks the same at every playback speed, and after a jump', () => {
  const draw = path => { const t = tracers(solution(10)), out = new Float32Array(300 * TRAIL * 4); for (const s of path) t.draw(out, s, 0, 300); return out; }, end = 700, slow = [], fast = []; for (let s = 500; s <= end; s++) slow.push(s, s); for (let s = 500; s <= end; s += 20) fast.push(s);
  const one = draw(slow); assert.deepEqual(draw(fast), one); assert.deepEqual(draw([end]), one); assert.deepEqual(draw([end + 90, end]), one); assert.ok(one.some(x => x));
});
test('the time estimate follows the measured speeds', () => {
  const times = [{ cells: 3e5, ms: 6 }, { cells: 1.1e6, ms: 14 }]; near(duration(times, 7e5, 1000, [5, 9])[0], 5 * 10, 1e-9); near(duration(times, 2.2e6, 1000, [5, 9])[1], 9 * 28, 1e-9); assert.equal(duration(null, 1e6, 1000, [5, 9]), null); assert.equal(span([50, 80]), '50 to 80 s'); assert.equal(span([60, 600]), '60 s to 10 min');
});
test('Run solver sends the design, shows progress, and can be paused and cancelled', () => {
  const a = makeApp({ asOpened: true }), v = a.flow.view, status = () => a.document.getElementById('solverStatus').textContent, legend = a.document.getElementById('flowLegend'); assert.ok(v.on && !v.running); assert.match(textOf(legend), /time not measured yet/);
  const bar = a.document.getElementById('playback'), run = findButton(bar, 'Run solver'); run.onclick(); const [worker] = a.workers, [{ type, spec }] = worker.sent; assert.equal(type, 'solve'); assert.equal(spec.cells, 10); near(spec.frequency, a.calculate().fb); near(spec.cones[0].flow, 2 * Math.PI * spec.frequency * .0094 * a.SPM.box.respond(a.response.last.result.system, spec.frequency, 2.83).excursionPeak, 1e-9); // Sd of the W5-1138SMF, 94 cm²
  assert.match(status(), /Preparing/); worker.onmessage({ data: { type: 'progress', cycle: 2.5, change: NaN, steps: 500, seconds: 20, cells: 1e6, top: 9, residual: 1e-4 } }); assert.match(status(), /Cycle 3, about \d+ s left/); const small = a.document.getElementById('solverProgress'); assert.equal(small.hidden, false); assert.ok(small.value > .3 && small.value < .6);
  assert.equal(run.textContent, 'Pause solver'); run.onclick(); assert.equal(worker.sent.at(-1).type, 'pause'); assert.equal(run.textContent, 'Resume solver'); run.onclick(); assert.equal(worker.sent.at(-1).type, 'resume');
  findButton(legend, 'Cancel').onclick(); assert.equal(worker.sent.at(-1).type, 'cancel'); worker.onmessage({ data: { type: 'cancelled' } }); assert.ok(!v.busy && !v.result); assert.equal(run.textContent, 'Run solver'); assert.equal(small.hidden, true);
  run.onclick(); worker.onmessage({ data: { type: 'error', message: 'Not enough graphics memory.' } }); assert.match(textOf(legend), /Not enough graphics memory/); assert.ok(!v.busy && worker.ended);
});
test('a solution is shown with its errors and grows old with the design, not with its color or name', () => {
  const a = makeApp(); solveFlow(a); const v = a.flow.view, out = () => textOf(a.document.getElementById('flowOut')); assert.ok(v.running && !v.stale); assert.match(out(), /Reynolds number/); assert.match(out(), /10(\.0)? m\/s ±/); assert.match(out(), /1.00 million/);
  const stored = JSON.parse(a.stored.get('flowSpeed')); assert.deepEqual(Object.values(stored)[0], [{ cells: 1e6, ms: 15 }]);
  a.state.port.color = '#123456'; a.state.port.name = 'Vent'; a.refresh(); assert.ok(!v.stale); a.state.box.w += 10; a.refresh(); assert.ok(v.stale && v.running); assert.match(out(), /Out of date/); a.state.box.w -= 10; a.refresh(); assert.ok(!v.stale);
});
test('the view says why it cannot run, and can be switched off', () => {
  const a = makeApp({ asOpened: true }), legend = a.document.getElementById('flowLegend'), v = a.flow.view; for (const s of a.state.speakers) s.active = false; a.refresh(); assert.match(textOf(legend), /No speaker drives the box/); assert.match(a.flowProblem(10).error, /No speaker drives the box/); a.flow.run(); assert.equal(a.workers.length, 0);
  a.state.speakers[0].active = true; a.refresh(); assert.equal(a.flowProblem(10).error, undefined); airflowButton(a).onclick(); assert.ok(legend.hidden && !v.on); airflowButton(a).onclick(); assert.ok(!legend.hidden && v.on);
});
test('pause, step, moment and reset act on the replay', () => {
  const a = makeApp(); solveFlow(a); const v = a.flow.view, p = v.panel; findButton(p.body, 'Pause').onclick(); assert.ok(v.paused); const at = v.step; a.flow.advance(performance.now() + 50); assert.equal(v.step, at); findButton(p.body, 'Step').onclick(); assert.equal(v.step, at + STEPS / 48); findButton(p.body, 'Play').onclick();
  v.step = v.part = 0; v.last = 0; a.flow.advance(100); const t = v.step + v.part; near(t, .1 * v.result.frequency * STEPS / v.slow, 1e-6); v.slow = 1000; v.last = 0; a.flow.advance(100); near(v.step + v.part - t, t / 10, 1e-6); v.count = 100; findButton(p.body, 'Reset').onclick(); assert.equal(v.count, 2400); assert.equal(v.slow, 100);
});
