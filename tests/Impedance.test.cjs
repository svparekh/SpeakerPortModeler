/* Reading measured curves and fitting driver values to an impedance curve. */
const test = require('node:test'), assert = require('node:assert/strict'), { parseCurve, freeAir, fitImpedance } = require('../assets/js/physics/impedance.js');
const near = (a, b, e) => assert.ok(Math.abs(a / b - 1) <= e, `${a} is not within ${e} of ${b}`), grid = (from, to, n) => Array.from({ length: n }, (_, i) => from * (to / from) ** (i / (n - 1)));
const curve = (d, freqs, phase = true) => freqs.map(f => { const z = freeAir(d, f); return { f, value: Math.hypot(...z), phase: phase ? Math.atan2(z[1], z[0]) * 180 / Math.PI : null }; });
const woofer = { re: 5.8, fs: 32, qms: 4.2, qes: .38, le: .0004, l2: .0009, r2: 4 }, tweeter = { re: 3.1, fs: 900, qms: 1.9, qes: 1.5, le: .00001, l2: .00003, r2: 1 };
test('free-air impedance has its textbook values at resonance and at zero frequency', () => {
  const z = freeAir({ re: 6, fs: 50, qms: 4, qes: .5 }, 50); near(z[0], 54, 1e-12); assert.ok(Math.abs(z[1]) < 1e-12); near(freeAir(woofer, 1e-6)[0], 5.8, 1e-9); // Re (1 + Qms/Qes)
  const eddy = freeAir({ re: 6, fs: 1e-3, qms: 1, qes: 1e9, l2: .001, r2: 2 * Math.PI }, 1000); near(eddy[0] - 6, Math.PI, 1e-6); near(eddy[1], Math.PI, 1e-6); // ωL2 = R2: half of R2 in each part
});
test('known values are found again, with phase, and closely with 1 percent error added', () => {
  for (const d of [woofer, tweeter]) { const fit = fitImpedance(curve(d, grid(d.fs / 10, 20000, 240))); for (const k of Object.keys(d)) near(fit[k], d[k], 1e-3); assert.ok(fit.error < 1e-5); }
  let seed = 7; const noise = () => { seed = seed * 16807 % 2147483647; return seed / 2147483647 * 2 - 1; }, rough = curve(woofer, grid(5, 5000, 300)).map(r => ({ f: r.f, value: r.value * (1 + .01 * noise()), phase: r.phase + .6 * noise() })), fit = fitImpedance(rough);
  for (const [k, e] of [['re', .005], ['fs', .005], ['qms', .01], ['qes', .01]]) near(fit[k], woofer[k], e); assert.ok(fit.error > .002 && fit.error < .02);
});
test('a file without phase still gives Fs, Re and Q, and a held Re is kept', () => {
  const fit = fitImpedance(curve(woofer, grid(5, 5000, 200), false)); for (const k of ['re', 'fs', 'qms', 'qes']) near(fit[k], woofer[k], 1e-2); assert.equal(fitImpedance(curve(woofer, grid(5, 5000, 200)), { re: 6 }).re, 6);
});
test('uneven spacing of the points does not shift the result', () => { const fit = fitImpedance(curve(woofer, [...grid(4, 60, 60), ...Array.from({ length: 900 }, (_, i) => 61 + i)])); for (const k of ['re', 'fs', 'qms', 'qes']) near(fit[k], woofer[k], 1e-3); });
test('curves that are not one driver in free air are refused or fit badly', () => {
  const freqs = grid(5, 2000, 200), boxed = curve({ ...woofer, fs: 20 }, freqs).map((r, i) => { const z = freeAir({ ...woofer, re: 1e-9, qes: 1e-9 * .38 / 5.8, le: 0, l2: 0, fs: 60 }, r.f), a = freeAir({ ...woofer, fs: 20 }, r.f), s = [a[0] + z[0], a[1] + z[1]]; return { f: r.f, value: Math.hypot(...s), phase: Math.atan2(s[1], s[0]) * 180 / Math.PI }; });
  assert.ok(fitImpedance(boxed).error > .1); // two peaks, as in a vented box
  assert.throws(() => fitImpedance(freqs.map(f => ({ f, value: 8, phase: 0 }))), /No resonance peak/); assert.throws(() => fitImpedance(curve(woofer, grid(28, 2000, 100))), /well below and above/); assert.throws(() => fitImpedance(freqs.map(f => ({ f, value: -3, phase: 0 }))), /must be positive/);
});
test('common file layouts are read, headers skipped and repeated points dropped', () => {
  const lines = Array.from({ length: 12 }, (_, i) => [20 + i, 6 + i / 10, i - 5]);
  for (const [join, end] of [[' ', '\n'], ['\t', '\r\n'], [', ', '\n'], [',', '\r'], ['    \t', '\n']]) { const list = parseCurve('* Q(ms)= 2.5\nFreq Impedance Phase\n' + lines.map(l => ' ' + l.join(join) + ' ').join(end) + end + '31 9 9'); assert.equal(list.length, 12); assert.deepEqual(list[0], { f: 20, value: 6, phase: -5 }); assert.equal(list[11].value, 7.1); }
  assert.ok(parseCurve(lines.map(l => l[0] + ' ' + l[1]).join('\n')).every(r => r.phase === null)); assert.throws(() => parseCurve('hello'), /No curve found/);
});
test('weak peaks with strong eddy currents, bad points and pure inductance are handled', () => {
  const weak = { re: 7.92, fs: 1490, qms: 1.12, qes: 3.72, le: .0002, l2: .00059, r2: 3.51 }, fit = fitImpedance(curve(weak, grid(10, 20000, 265))); for (const k of ['re', 'fs', 'qms', 'qes']) near(fit[k], weak[k], .01);
  const spoiled = curve({ ...tweeter, fs: 1500 }, grid(10, 20000, 240)); spoiled[50].value *= 2; near(fitImpedance(spoiled).fs, 1500, .02);
  const coil = fitImpedance(curve({ re: 6, fs: 40, qms: 4, qes: .5, le: .001 }, grid(4, 5000, 240))); near(coil.le + coil.l2, .001, .01); near(coil.qes, .5, .001);
});
test('decimal commas are read when another separator is used', () => { const list = parseCurve(Array.from({ length: 12 }, (_, i) => `${20 + i},5\t6,25\t-${i},5`).join('\n')); assert.deepEqual(list[2], { f: 22.5, value: 6.25, phase: -2.5 }); });
