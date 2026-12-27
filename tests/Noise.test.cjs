/* The noise estimate against the measurements it is built on, exact limits and hand calculations. */
const test = require('node:test');
const assert = require('node:assert/strict');
const noise = require('../assets/js/physics/noise.js'), port = require('../assets/js/physics/port.js'), airOf = require('../assets/js/physics/air.js');
const near = (a, b, e) => assert.ok(Math.abs(a - b) <= e, a + ' is not within ' + e + ' of ' + b), dB = x => 10 * Math.log10(x), air = airOf.air({ temperature: 293.15, humidity: 0, pressure: 101325 }), D = .0508, S = Math.PI * D * D / 4;
const n = 40, areas = Array(n).fill(S), pipe = U => noise.sources(Array(n).fill(U), areas, U * S, { ...air, density: 1.2, speed: 343 });
test('the edge law gives back the plain pipe of figure 4', () => {
  // Points read from the drawing: exit speed in feet per second, power level in dB re 1 pW.
  for (const [fps, L] of [[170, 70], [250, 80], [335, 88.5], [420, 94.5], [590, 105], [780, 115]]) { const s = pipe(fps * .3048).find(x => x.kind === 'edge'); near(dB((s.edge6 + s.edge8) / 1e-12), L, 2.5); }
});
test('separation follows the third power of the lost pressure', () => {
  const speeds = Array(n).fill(20); speeds[35] = 30; const s = noise.sources(speeds, areas, -20 * S, air).find(x => x.kind === 'separation'); assert.equal(s.end, 'inner'); assert.equal(s.bin, 35);
  near(s.loss / ((.5 * air.density * 100) ** 3 * D * D / (air.density ** 2 * air.speed ** 3)), 1, 1e-9);
  // Figure 11 with its growth above the cutoff must add up to the overall constant. A middle case of the experiment: 6.5 inches of mercury, a wake half as thick as the pipe.
  const jet = Math.sqrt(2 * 22000 / 1.2), top = noise.cutoff(S, { speed: 343 }); let sum = 0; for (let x = -1.5; x < 1; x += .01) { const s = 10 ** x; sum += noise.shape(s) * (1 + (s * jet / (D / 2) / top) ** 2) * .01 / Math.log10(2); } near(dB(sum / noise.LOSS), 0, 3);
});
test('resonances of the port stand out where port.js puts them, and an endless pipe has none', () => {
  const a = .0205, area = Math.PI * a * a, L = .153, duct = { segments: Array.from({ length: 20 }, () => ({ length: L / 20, area, perimeter: 2 * Math.PI * a })), outerEnd: .85 * a, innerEnd: .61 * a, flanged: true };
  const f1 = air.speed / 2 / (L + 1.46 * a), at = f => noise.gains(duct, area, f, air), g = at(f1); assert.ok(g.outer > 5 && g.inner > 5, JSON.stringify(g)); assert.ok(at(f1 * 1.5).outer < 1); near(g.outer / g.inner, 1, .15);
  // A long pipe averages to the endless one: over many resonances, power is neither gained nor lost beyond the losses.
  const long = { ...duct, segments: [{ length: 40, area, perimeter: 2 * Math.PI * a }] }; near(at.call(null, f1) && noise.gains(long, area, 3000, air).outer, 1, .15);
});
test('power grows with the sixth power of drive at low speed, and cycles are averaged as power', () => {
  const duct = { segments: [{ length: .15, area: S, perimeter: Math.PI * D }], outerEnd: .02, innerEnd: .015, flanged: true }, make = factor => noise.radiated({ moments: [{ speeds: Array(n).fill(15), flow: 15 * S }, { speeds: Array(n).fill(0), flow: 0 }], areas, duct, area: S, air, factor }), sum = r => r.power.reduce((a, b) => a + b);
  const a = make(1), b = make(2); assert.ok(a.power.every(W => W > 0)); assert.ok(a.bands.at(-1) <= noise.cutoff(S, air)); near(a.ends.outer / sum(a), 1, 1e-9); near(dB(a.places.reduce((x, y) => x + y)), dB(a.power.reduce((s, W, i) => s + W * 10 ** (noise.weighting(a.bands[i]) / 10), 0)), 1e-9);
  const whole = noise.radiated({ moments: [{ speeds: Array(n).fill(15), flow: 15 * S }], areas, duct, area: S, air }); near(sum(whole) / sum(a), 2, 1e-9);
  assert.ok(dB(sum(b) / sum(a)) > 18 && dB(sum(b) / sum(a)) < 27); // the spectrum also moves, so not exactly 18
});
test('levels, weighting and bands', () => {
  near(noise.level(1e-6, { density: 1.2, speed: 1 / 1.2 * 400 }), dB(1e-6 * 400 / (2 * Math.PI) / 4e-10), 1e-9); near(noise.level(1, air) - noise.level(1, air, 4 * Math.PI), dB(2), 1e-9);
  for (const [f, w] of [[100, -19.1], [251.19, -8.6], [1000, 0], [3981.07, 1], [10000, -2.5]]) near(noise.weighting(f), w, .06); // table of the standard
  assert.deepEqual(noise.thirds(100, 1000).map(Math.round), [100, 126, 158, 200, 251, 316, 398, 501, 631, 794, 1000]);
});
