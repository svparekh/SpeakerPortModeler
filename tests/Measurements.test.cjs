/* Comparison with published measurements. Only facts (dimensions and readings) are reproduced; the sources are cited where they are used. */
const test = require('node:test'), assert = require('node:assert/strict');
const { air } = require('../assets/js/physics/air.js'), driver = require('../assets/js/physics/driver.js'), box = require('../assets/js/physics/box.js'), { flareInertia } = require('../assets/js/physics/port.js');
const { fitImpedance } = require('../assets/js/physics/impedance.js');
const room = air({ temperature: 293.15 }), FREE = .6133, FLANGED = 8 / (3 * Math.PI);
/* A round port of length L whose bore radius is y(x), x from the middle. Outside end flush in a baffle, inside end free. */
function port(y, L, n = 400) {
  const at = i => y(-L / 2 + i * L / n), segments = Array.from({ length: n }, (_, i) => { const r = (at(i) + at(i + 1)) / 2; return { length: L / n, area: Math.PI * r * r, perimeter: 2 * Math.PI * r, inertia: flareInertia((at(i + 1) - at(i)) / (L / n)) }; });
  return { segments, outerEnd: FLANGED * at(0), innerEnd: FREE * at(n), flanged: true };
}
const tuned = (duct, volume) => box.tuning({ air: room, kind: 'Ported', volume, compliance: 1, ducts: [].concat(duct) });
/* Salvatti, Button and Devantier, "Maximizing Performance from Loudspeaker Ports", AES preprint 4855 (1998), section 10: ports 120 mm long in a
   59 L box. Only the three whose shape is fully described are used; the others follow an unpublished polynomial. */
test('published tunings of straight, rounded and elliptical ports are predicted within 1.5 percent', () => {
  const half = .06, rounded = (r, b) => x => { const u = Math.abs(x) - (half - b); return u <= 0 ? r : r + b - Math.sqrt(Math.max(0, b * b - u * u)); }, ellipse = (r, R) => x => r + (R - r) * (1 - Math.sqrt(Math.max(0, 1 - (x / half) ** 2)));
  for (const [name, shape, measured] of [['S', () => .06870 / 2, 33.0], ['SR', rounded(.0661 / 2, .015), 32.9], ['EL', ellipse(.029, .06), 33.4]]) {
    const f = tuned(port(shape, .12), .059); assert.ok(Math.abs(f / measured - 1) < .015, `${name}: predicted ${f.toFixed(2)} Hz, published ${measured} Hz`);
  }
});
/* The same paper, figures 25b and 26: 120 mm ports with a 60 mm throat and circular flares. The figure gives effective area relative to the throat, so only
   the change with flare is compared; the straight port is the reference. The paper's ports had a 140 mm baffle at the inner end, taken as free here; that
   moves the gains by 0.5 % at most. Flat slices without flareInertia also pass, so this does not test that factor; the test above does. */
test('the measured gain in tuning from circular flares is followed within 4 percent', () => {
  const R = nfr => .06 / nfr, shape = nfr => x => {
    const t = Math.abs(x), b = .012; if (!nfr) return t <= .048 ? .03 : .042 - Math.sqrt(Math.max(0, b * b - (t - .048) ** 2));
    const r = R(nfr), top = .03 + r, y = top - Math.sqrt(Math.max(0, r * r - t * t)); if (nfr === 1 || t <= .048 * r / (r - b)) return y; return top - Math.sqrt((r - b) ** 2 - .048 ** 2) - Math.sqrt(Math.max(0, b * b - (t - .048) ** 2));
  };
  const straight = tuned(port(shape(0), .12), .059);
  for (const [nfr, area] of [[.125, 1.09], [.25, 1.16], [.5, 1.34], [2 / 3, 1.42], [1, 1.58]]) {
    const gain = tuned(port(shape(nfr), .12), .059) / straight; assert.ok(Math.abs(gain / Math.sqrt(area) - 1) < .04, `NFR ${nfr}: predicted ${gain.toFixed(3)}, measured ${Math.sqrt(area).toFixed(3)}`);
  }
});
/* T. Jerome, "Loudspeaker Enclosures", Physics 406 report, University of Illinois (2016). Altec 755-C in 3.158 ft³ with two 2 in × 2.5 in vents. The sealed peak
   (66.2 Hz) and the upper vented peak (72.6 Hz) are not tested: they were predicted at 80 and 84 Hz. Vas was not measured, and the author suspected
   the free-air resonance. The lower peak and the tuning depend mostly on the box and vents. */
test('a published vented box: lower impedance peak within 2 percent and tuning within 7 percent', () => {
  const d = driver.solveDriver({ fs: 66.23, qms: 2.442, qes: 1.395, re: 7.2, sd: Math.PI * .08 ** 2, vas: .04268, le: .0003 }, room), vent = port(() => .0254, .0635, 20);
  const { rows, fb } = box.sweep({ air: room, driver: d, count: 1, series: 1, kind: 'Ported', volume: 3.158 * .0283168466, compliance: 1, ducts: [vent, vent], ql: 5.301, qa: null, qp: null, sourceResistance: 0 }, { from: 15, to: 200, points: 1500 });
  const size = r => Math.hypot(...r.impedance), peak = rows.find((r, i) => i && size(r) > size(rows[i - 1]) && size(r) > size(rows[i + 1]));
  assert.ok(Math.abs(peak.f / 28.91 - 1) < .02, 'peak ' + peak.f); assert.ok(Math.abs(fb / 34.76 - 1) < .07, 'tuning ' + fb);
});
/* Dayton Audio RS100-4, the maker's data package of 2014-10-31. Its readme states: impedance in free air at 0.28 V RMS after at least 4 h of exercise; response at
   2.83 V RMS and 1 m, near-field data below 450 Hz, 1/24-octave smoothing. It does not state the baffle. The parameters come from the maker's DATS system.
   A selection of its points: [Hz, Ω, degrees] and [Hz, dB SPL]. */
const rs100 = { fs: 84.79, re: 2.96, qms: 2.55, qes: .662, sd: Math.PI * .0335 ** 2, mms: .00425 };
const rs100Impedance = [[8, 3.049, 8.416], [8.98, 3.06, 8.992], [10.079, 3.08, 10.26], [11.314, 3.11, 11.62], [12.699, 3.145, 12.98], [14.254, 3.189, 14.247], [16, 3.249, 15.972], [17.959, 3.313, 17.711], [20.159, 3.377, 19.591], [22.627, 3.485, 21.876], [25.398, 3.605, 23.852], [28.509, 3.736, 25.752], [32, 3.957, 28.407], [35.919, 4.246, 31.177], [40.317, 4.606, 33.779], [45.255, 5.136, 36.243], [50.797, 5.849, 38.204], [57.018, 6.915, 38.868], [64, 8.736, 36.846], [71.838, 11.394, 28.054], [80.635, 13.983, 9.55], [90.51, 13.628, -15.066], [101.594, 10.785, -31.447], [114.035, 8.28, -39.283], [128, 6.545, -40.647], [143.675, 5.452, -38.722], [161.27, 4.713, -35.516], [181.019, 4.23, -31.43], [203.187, 3.905, -27.4], [228.07, 3.68, -23.602], [256, 3.518, -20.035], [287.35, 3.406, -16.544], [322.54, 3.335, -13.439], [362.039, 3.286, -10.492], [406.375, 3.26, -7.786], [456.14, 3.252, -5.331], [512, 3.256, -3.036], [574.701, 3.27, -0.901], [645.08, 3.293, 1.078], [724.077, 3.323, 2.992], [812.749, 3.363, 4.75], [912.28, 3.408, 6.447], [1024, 3.455, 8.089]];
const rs100Response = [[31.6395, 64.11], [50.3906, 74.05], [80.2544, 80.46], [99.6117, 82.61], [125.71, 84.29], [161.305, 85.12], [200.212, 85.78], [248.503, 85.97], [313.611, 86.11], [402.41, 86.13], [499.471, 86.01], [630.333, 86.55], [795.481, 86.41], [1003.9, 86.42]];
test('the impedance fit gives the RS100-4 values of the maker', () => {
  const curve = rs100Impedance.map(([f, value, phase]) => ({ f, value, phase })), fit = fitImpedance(curve, { re: rs100.re }); assert.equal(fit.re, rs100.re); assert.ok(fit.error < .035, 'error ' + fit.error);
  for (const [k, most] of [['fs', .01], ['qms', .04], ['qes', .02]]) assert.ok(Math.abs(fit[k] / rs100[k] - 1) < most, k + ' ' + fit[k]);
  const free = fitImpedance(curve); assert.ok(free.error < fit.error && Math.abs(free.re / rs100.re - 1) < .04 && Math.abs(free.qes / rs100.qes - 1) < .06);
});
/* Nothing is adjusted to the response: mass, Q and Re come from the maker, inductance from the impedance curve. Below 80 Hz the measured level falls faster than any
   driver in a large baffle would: 2 dB lower at 50 Hz and about 5.5 dB at 31 Hz. The package does not say why, so that range is not tested. */
test('the predicted level of the RS100-4 is within 1.5 dB of the measurement from 80 Hz to 1 kHz', () => {
  const fit = fitImpedance(rs100Impedance.map(([f, value, phase]) => ({ f, value, phase })), { re: rs100.re }), d = driver.solveDriver({ ...rs100, le: fit.le, l2: fit.l2, r2: fit.r2 }, room);
  for (const [f, level] of rs100Response) if (f > 78) {
    const { rows } = box.sweep({ air: room, driver: d, count: 1, series: 1, kind: 'Infinite baffle', volume: 1, compliance: 1, ducts: [], ql: null, qa: null, qp: null, sourceResistance: 0 }, { voltage: 2.83, from: f, to: f * 1.001, points: 2 });
    assert.ok(Math.abs(rows[0].spl - level) < 1.5, `${f} Hz: predicted ${rows[0].spl.toFixed(1)}, measured ${level}`);
  }
});
/* Seas Prestige datasheets H1141 and H1215. Stated: free field, closed box of 7 L and 12 L, 2.83 V RMS, microphone at 0.5 m, normalized to 1 m. Parameters are from the
   July 2007 edition. The levels were read from the line graphics of the August 2006 edition, which shows the same curve but states 20 L; a Seas engineer's list of
   test cabinets (rjbaudio.com) gives 7 and 12.3 L, as in 2007. A small box in free field radiates all round, so it is 6 dB below this model's half space until the
   front starts to act as a baffle, here above 250 Hz. Below 45 Hz the measured level falls away faster, as in the RS100-4 data; the sheets do not say why. */
test('the level of two Seas woofers in closed boxes is predicted within 1 dB from 63 to 250 Hz', () => {
  for (const [name, volume, d, curve] of [
    ['L15RLY/P', .007, { fs: 44, re: 5.5, qms: 2.1, qes: .43, sd: 75e-4, mms: .0081, le: .84e-3 }, [[31.5, 65.1], [40, 68.5], [50, 72.6], [63, 76], [80, 78.4], [100, 80], [125, 81], [160, 81.6], [200, 81.9], [250, 82.7], [315, 83.4], [400, 83.4]]],
    ['CA18RNX', .0123, { fs: 35, re: 5.8, qms: 1.9, qes: .37, sd: 136e-4, mms: .014, le: 1.2e-3 }, [[31.5, 68.7], [40, 72.1], [50, 76.1], [63, 79.4], [80, 81.7], [100, 83.1], [125, 83.9], [160, 84.2], [200, 84.5], [250, 85], [315, 85.8], [400, 86]]]
  ]) for (const [f, level] of curve) if (f >= 63 && f <= 250) {
    const { rows } = box.sweep({ air: room, driver: driver.solveDriver(d, room), count: 1, series: 1, kind: 'Sealed', volume, compliance: 1, ducts: [], ql: null, qa: null, qp: null, sourceResistance: 0 }, { voltage: 2.83, from: f, to: f * 1.001, points: 2 });
    const predicted = rows[0].spl - 20 * Math.log10(2); assert.ok(Math.abs(predicted - level) < 1, `${name} at ${f} Hz: predicted ${predicted.toFixed(1)}, measured ${level}`);
  }
});
