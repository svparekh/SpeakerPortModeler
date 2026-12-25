/* Sound around a free-standing box: limits that follow from theory, and one published measurement. */
const test = require('node:test'), assert = require('node:assert/strict'), { freeStanding } = require('../assets/js/physics/diffraction.js');
const box = require('../assets/js/physics/box.js'), driver = require('../assets/js/physics/driver.js'), { air } = require('../assets/js/physics/air.js');
const K = f => 2 * Math.PI * f / 343.4, dB = z => 20 * Math.log10(2 * Math.hypot(...z)), cabinet = { w: .225, h: .423, d: .227 }; // dB against free field: 6 is a large wall
const front = [[0, 0, 0]], low = [[.02, -.12, 0]], back = [[0, .1, -.227]];
test('a small box radiates like a point in free space from any place on it', () => {
  for (const g of freeStanding(cabinet, [front, low, back], K(1000))) { assert.ok(Math.abs(dB(g(K(5)))) < .01); assert.ok(Math.abs(dB(g(K(30)))) < .05); }
});
test('a front many wavelengths wide acts as a large wall, and the back is in shadow', () => {
  const [g, r] = freeStanding({ w: 1.2, h: 1.7, d: .3 }, [[[.1, .15, 0]], [[.2, .3, -.3]]], K(1000)); let sum = 0;
  for (let f = 500; f <= 1000; f += 10) { sum += Math.hypot(...g(K(f))) ** 2 / 51; assert.ok(dB(r(K(f))) < dB(g(K(f)))); } assert.ok(Math.abs(10 * Math.log10(sum)) < 1, 'mean ' + 10 * Math.log10(sum));
});
test('the result does not depend on the elements chosen, nor on the range solved', () => {
  const sources = [front, low, back], usual = freeStanding(cabinet, sources, K(1000)), fine = freeStanding(cabinet, sources, K(1000), .024), short = freeStanding(cabinet, sources, K(500), .034);
  for (let f = 20; f <= 1000; f += 35) usual.forEach((g, i) => { assert.ok(Math.abs(dB(g(K(f))) - dB(fine[i](K(f)))) < .25, f + ' Hz, source ' + i); if (f < 500) assert.ok(Math.abs(dB(g(K(f))) - dB(short[i](K(f)))) < .15); });
});
test('sources past the edge and frequencies past the range are refused', () => {
  assert.throws(() => freeStanding(cabinet, [[[.2, 0, 0]]], K(1000)), /past the edge/); assert.throws(() => freeStanding(cabinet, [front], K(100))[0](K(200)), RangeError); assert.throws(() => freeStanding({ w: 0, h: 1, d: 1 }, [front], 1), RangeError);
});
/* T. Skogberg, "Loudspeaker Cabinet Diffraction", Technical University of Denmark (2006), figure 45: a 200 × 340 mm panel in an anechoic room, level against free
   field, read off the plot. Its thickness is not stated; 20 mm is assumed. The whole curve is tested in Physics.validation.test.cjs. */
test('the highest gain of a published panel is predicted within 1.1 dB', () => {
  const panel = { w: .2, h: .34, d: .02 }, top = g => { let most = -Infinity; for (let f = 600; f <= 1000; f += 10) most = Math.max(most, dB(g(K(f)))); return most; };
  const [centre, below] = freeStanding(panel, [front, [[0, -.085, 0]]], K(1000)); assert.ok(Math.abs(top(centre) - 10.8) < 1.1, 'centre ' + top(centre)); assert.ok(Math.abs(top(below) - 9.8) < 2, 'below ' + top(below));
});
/* Without a leak: far below resonance a leak nearly cancels the cone, and then the path between them counts too. */
test('a free-standing closed box is 6 dB below the wall at low frequencies and keeps everything else', () => {
  const room = air({ temperature: 293.15, pressure: 101325, humidity: .5 }), d = driver.solveDriver({ fs: 45, re: 5.6, qms: 4, qes: .45, sd: .0085, vas: .012, le: .0005 }, room);
  const [cone, rest] = freeStanding(cabinet, [front, [[0, 0, -.227]]], K(1000) * 1.01), system = { air: room, driver: d, count: 1, series: 1, kind: 'Sealed', volume: .015, compliance: 1, ducts: [], ql: null, qa: null, qp: null, sourceResistance: 0 };
  const wall = box.sweep(system).rows, free = box.sweep({ ...system, space: { cone, rest, ports: [] } }).rows;
  assert.ok(Math.abs(free[0].spl - wall[0].spl + 20 * Math.log10(2)) < .02); wall.forEach((r, i) => { assert.equal(free[i].excursionPeak, r.excursionPeak); assert.equal(free[i].splWall, r.spl); });
});
