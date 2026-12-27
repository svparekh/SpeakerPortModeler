/* Air speed by section: limits, which sections a port has, and equal flow through all of them. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { rate } = require('../assets/js/physics/port-speed.js'), shape = require('../assets/js/geometry/port-shape.js');
const port = more => ({ name: 'Port', section: 'Round', r: 20, rw: 40, rh: 20, flare: 0, inside: 1, outside: 1, shape: 'Smooth', straight: 50, innerStraight: 30, angle: 0, radius: 40, dir: 'Down', thick: 3, x: 0, h: 60, shift: 0, ...more });
test('levels change exactly at 10 and 17 m/s, and a wide error says so', () => {
  assert.deepEqual([0, 9.999, 10, 16.999, 17, 60].map(speed => rate({ speed }).name), ['Low', 'Low', 'Moderate', 'Moderate', 'High', 'High']);
  assert.equal(rate({ speed: 9, high: 10 }).may, ''); assert.equal(rate({ speed: 9.5, high: 10 }).may, 'Moderate'); assert.equal(rate({ speed: 14, high: 25 }).may, 'High'); assert.equal(rate({ speed: 20, high: 50 }).may, '');
});
test('a solution raises a section with the reason, and never lowers it', () => {
  const jet = rate({ speed: 5, local: 18, mean: 5 }); assert.equal(jet.name, 'High'); assert.match(jet.why, /leaves the wall/); assert.equal(rate({ speed: 12, local: 18, mean: 15 }).name, 'Moderate'); // close to the average: no separation
  assert.deepEqual([24.9, 25, 35].map(noise => rate({ speed: 1, noise }).name), ['Low', 'Moderate', 'High']); assert.match(rate({ speed: 1, noise: 30 }).why, /30 dB\(A\)/); assert.equal(rate({ speed: 20, noise: 0, local: 1, mean: 1 }).name, 'High'); assert.equal(rate({ speed: 20, noise: 60 }).why, '');
});
test('a port lists only the sections it has, and the same air flows through each', () => {
  const list = p => shape.sections(p).map(s => s.name); assert.deepEqual(list(port()), ['Inside end', 'Throat', 'Outside end']);
  const p = port({ flare: 20, inside: 1.5, outside: 2, angle: 90, edgeInside: 'Radius', edgeInsideLength: 5 }); assert.deepEqual(list(p), ['Inside end', 'Inside flare', 'Throat', 'Bend', 'Outside flare', 'Outside end']); assert.deepEqual(list(port({ flare: 20, outside: 2 })), ['Inside end', 'Throat', 'Outside flare', 'Outside end']);
  const of = shape.sectionOf(p, 40), L = shape.portLength(p); assert.equal(of[0], 'Outside end'); assert.equal(of[39], 'Inside end'); assert.equal(of.filter(n => n === 'Bend').length, Math.round(40 * 20 * Math.PI / L)); assert.equal(new Set(of).size, 6); assert.deepEqual(new Set(shape.sectionOf(port(), 40)), new Set(['Outside end', 'Throat', 'Inside end']));
  const s = Object.fromEntries(shape.sections(p).map(x => [x.name, x])), throat = Math.PI * 400; for (const n of ['Throat', 'Bend', 'Inside flare', 'Outside flare']) assert.ok(Math.abs(s[n].area / throat - 1) < 1e-9, n);
  assert.ok(Math.abs(s['Outside end'].area / (4 * throat) - 1) < 1e-9); assert.ok(s['Inside end'].area > throat && s['Inside end'].area < shape.mouths(p)[0].area);
});
