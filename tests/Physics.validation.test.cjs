/* Independent verification of assets/js/physics. Every reference below is derived here from textbook theory in a formulation other than the
   module's: Laplace-domain polynomials, a nodal matrix solve, reflection coefficients, exact Bessel functions, Runge-Kutta time integration, power sums.
   Agreement verifies the equations against theory. It is not validation against measurements of real loudspeakers. */
const test = require('node:test');
const assert = require('node:assert/strict');
const units = require('../assets/js/physics/units.js');
const { air: makeAir, saturation } = require('../assets/js/physics/air.js');
const driver = require('../assets/js/physics/driver.js');
const port = require('../assets/js/physics/port.js'), { portResponse, portMass, flowNumbers } = port;
const box = require('../assets/js/physics/box.js');

const PI = Math.PI;
/* Relative comparison; throws on NaN too. */
function near(actual, expected, relative, what = 'value') {
  assert.ok(Math.abs(actual - expected) <= relative * Math.abs(expected), `${what}: got ${actual}, expected ${expected} within ${relative * 100} %, off by ${((actual / expected - 1) * 100).toPrecision(3)} %`);
}
function within(actual, expected, absolute, what = 'value') { assert.ok(Math.abs(actual - expected) <= absolute, `${what}: got ${actual}, expected ${expected} within ${absolute}`); }
const report = (t, name, worst) => t.diagnostic(`${name}: worst deviation ${worst.toExponential(2)}`);

/* The test's own complex type, so that an error in complex.js cannot cancel out. */
class C {
  constructor(re, im = 0) { this.re = re; this.im = im; }
  static of(x) { return x instanceof C ? x : Array.isArray(x) ? new C(x[0], x[1]) : new C(x); }
  plus(y) { y = C.of(y); return new C(this.re + y.re, this.im + y.im); }
  minus(y) { y = C.of(y); return new C(this.re - y.re, this.im - y.im); }
  times(y) { y = C.of(y); return new C(this.re * y.re - this.im * y.im, this.re * y.im + this.im * y.re); }
  over(y) { y = C.of(y); const d = y.re ** 2 + y.im ** 2; return new C((this.re * y.re + this.im * y.im) / d, (this.im * y.re - this.re * y.im) / d); }
  get size() { return Math.hypot(this.re, this.im); }
  get angle() { return Math.atan2(this.im, this.re); }
  root() { const r = Math.sqrt(this.size), a = this.angle / 2; return new C(r * Math.cos(a), r * Math.sin(a)); }
  exp() { const e = Math.exp(this.re); return new C(e * Math.cos(this.im), e * Math.sin(this.im)); }
  log() { return new C(Math.log(this.size), this.angle); }
}
const j = new C(0, 1), offBy = (a, b) => C.of(a).minus(b).size / C.of(b).size;

/* Dense complex solve with partial pivoting. */
function solve(A, b) {
  const n = b.length; A = A.map((row, i) => [...row.map(C.of), C.of(b[i])]);
  for (let k = 0; k < n; k++) {
    let best = k; for (let i = k + 1; i < n; i++) if (A[i][k].size > A[best][k].size) best = i;
    [A[k], A[best]] = [A[best], A[k]];
    for (let i = k + 1; i < n; i++) if (A[i][k].size > 0) { const m = A[i][k].over(A[k][k]); for (let q = k; q <= n; q++) if (A[k][q].size > 0) A[i][q] = A[i][q].minus(m.times(A[k][q])); }
  }
  const x = Array(n);
  for (let i = n - 1; i >= 0; i--) { let s = A[i][n]; for (let q = i + 1; q < n; q++) s = s.minus(A[i][q].times(x[q])); x[i] = s.over(A[i][i]); }
  return x;
}

const room = makeAir({ temperature: 293.15, pressure: 101325, humidity: .5 });
/* Air without losses, to isolate wave behaviour from boundary-layer behaviour. */
const ideal = { ...room, viscosity: 1e-16 };
/* An invented driver, not a product: numbers only need to be self-consistent. */
const data = { fs: 32, re: 5.6, qms: 4.2, qes: .38, sd: .0214, mms: .031 };
const S = r => PI * r * r;
const tube = (r, length, outerEnd = .85 * r, innerEnd = .61 * r, flanged = true) => ({ segments: [{ length, area: S(r), perimeter: 2 * PI * r }], outerEnd, innerEnd, flanged });
const system = (over = {}, air = room, d = data) => ({ air, driver: driver.solveDriver(d, air), count: 1, series: 1, kind: 'Sealed', volume: .03, compliance: 1, ducts: [], ql: null, qa: null, qp: null, sourceResistance: 0, ...over });
/* One frequency through the public sweep, so the module chooses its own loss reference. */
const at = (sys, f, voltage = 2.83) => box.sweep(sys, { from: f, to: f * 1.01, points: 2, voltage }).rows[0];

/* ---------- Units ---------- */

test('units match exact definitions and reject dimensional errors', () => {
  near(units.convert(1, 'in', 'mm'), 25.4, 1e-14); near(units.convert(1, 'ft³', 'L'), 28.316846592, 1e-13); near(units.convert(180, '°', 'rad'), PI, 1e-14);
  within(units.toSI(20, '°C'), 293.15, 1e-10); within(units.fromSI(273.15, '°C'), 0, 1e-10); near(units.toSI(1.5, 'mm/N'), 1.5e-3, 1e-14); near(units.toSI(1013.25, 'hPa'), 101325, 1e-14);
  for (const u of Object.keys(units.units)) within(units.fromSI(units.toSI(7.3, u), u), 7.3, 1e-9, 'round trip ' + u);
  for (const [a, b] of [['L', 'cm²'], ['V', 'W'], ['H', 'Ω'], ['mm/N', 'N·s/m'], ['Hz', 'rad'], ['Pa', 'm/s']]) assert.throws(() => units.convert(1, a, b), /different quantities/);
  assert.throws(() => units.toSI(1, 'furlong'), /Unknown unit/); assert.throws(() => units.toSI(1, 'toString'), /Unknown unit/);
});

test('unit dimensions satisfy the physical laws that connect them', () => {
  const d = u => units.units[u][1], sum = (...xs) => xs.reduce((a, b) => a.map((x, i) => x + b[i])), neg = a => a.map(x => -x), eq = (a, b, why) => a.forEach((x, i) => assert.ok(x === b[i] || x + b[i] === 0 && x === 0, why));
  const newton = [1, 1, -2, 0, 0];
  eq(sum(d('V'), d('A')), d('W'), 'P = VI'); eq(sum(d('A'), d('Ω')), d('V'), 'V = IR'); eq(sum(d('Ω'), d('s')), d('H'), 'L = Rt'); eq(sum(d('T·m'), d('A')), newton, 'F = Bl i'); eq(sum(d('T·m'), d('m/s')), d('V'), 'e = Bl v');
  eq(sum(d('m/N'), newton), d('m'), 'x = CF'); eq(sum(d('N·s/m'), d('m/s')), newton, 'F = Rv'); eq(sum(d('Pa'), d('m²')), newton, 'F = pS'); eq(sum(d('K/W'), d('W')), d('K'), 'dT = R P'); eq(sum(d('L/s'), d('s')), d('m³'), 'V = Qt'); eq(d('Hz'), neg(d('s')), 'f = 1/t'); eq(d('N·s/m'), d('kg/s'), 'damping');
});

test('RMS and peak conversions invert each other and match a sampled sine', () => {
  const n = 1000; let sum = 0; for (let i = 0; i < n; i++) sum += (3 * Math.sin(2 * PI * i / n)) ** 2;
  near(units.peakToRms(3), Math.sqrt(sum / n), 1e-12); near(units.rmsToPeak(Math.sqrt(sum / n)), 3, 1e-12);
});

/* ---------- Air ---------- */

/* CIPM-2007 (Picard et al., Metrologia 45, 2008), 400 ppm CO2. Its own uncertainty is 22 ppm for 15-27 °C; outside that it is an extrapolation. */
function cipmDensity(T, p, h) {
  const t = T - 273.15, psv = Math.exp(1.2378847e-5 * T * T - 1.9121316e-2 * T + 33.93711047 - 6.3431645e3 / T), f = 1.00062 + 3.14e-8 * p + 5.6e-7 * t * t, x = h * f * psv / p;
  const Z = 1 - p / T * (1.58123e-6 - 2.9331e-8 * t + 1.1043e-10 * t * t + (5.707e-6 - 2.051e-8 * t) * x + (1.9898e-4 - 2.376e-6 * t) * x * x) + (p / T) ** 2 * (1.83e-11 - .765e-8 * x * x);
  return { rho: p * .02896546 / (Z * 8.314472 * T) * (1 - x * (1 - .01801528 / .02896546)), x };
}
/* Cramer, JASA 93 (1993) 2510, eq. 15. Range: 0-30 °C, 75-102 kPa, water mole fraction to 0.06. */
function cramerSpeed(T, p, x, co2 = 4e-4) {
  const t = T - 273.15;
  return 331.5024 + .603055 * t - .000528 * t * t + (51.471935 + .1495874 * t - .000782 * t * t) * x + (-1.82e-7 + 3.73e-8 * t - 2.93e-10 * t * t) * p + (-85.20931 - .228525 * t + 5.91e-5 * t * t) * co2 - 2.835149 * x * x - 2.15e-13 * p * p + 29.179762 * co2 * co2 + .000486 * x * p * co2;
}

test('air density and sound speed match CIPM-2007 and Cramer within the claimed 0.1 percent', t => {
  let dRho = 0, dC = 0;
  for (let c = 0; c <= 30; c += 5) for (const h of [0, .5, 1]) for (const p of [98000, 101325, 102000]) {
    const T = 273.15 + c, a = makeAir({ temperature: T, pressure: p, humidity: h }), ref = cipmDensity(T, p, h);
    dRho = Math.max(dRho, Math.abs(a.density / ref.rho - 1)); dC = Math.max(dC, Math.abs(a.speed / cramerSpeed(T, p, ref.x) - 1));
  }
  report(t, 'density, 0-30 °C', dRho); report(t, 'speed, 0-30 °C', dC);
  assert.ok(dRho <= .001, 'density ' + dRho); assert.ok(dC <= .001, 'speed ' + dC);
});

test('air density keeps the claimed 0.1 percent up to 50 °C', t => {
  let worst = 0, where = '';
  for (let c = 30; c <= 50; c += 5) for (const h of [0, .5, 1]) { const T = 273.15 + c, off = Math.abs(makeAir({ temperature: T, humidity: h }).density / cipmDensity(T, 101325, h).rho - 1); if (off > worst) { worst = off; where = `${c} °C, ${h * 100} % RH`; } }
  // 0.02 % is added to the claim, because CIPM-2007 is extrapolated above 27 °C.
  report(t, 'density, 30-50 °C, at ' + where, worst); assert.ok(worst <= .0012, worst + ' at ' + where);
});

test('air viscosity and saturation pressure match published values', () => {
  // Dry air at 1 atm, Lemmon and Jacobsen (2004) / Kadoya (1985): 17.2, 18.2, 19.1 µPa·s near 0, 20, 40 °C. Rounded tables differ by up to 1 %.
  for (const [c, mu] of [[0, 17.2e-6], [20, 18.2e-6], [40, 19.1e-6]]) near(makeAir({ temperature: 273.15 + c, humidity: 0 }).viscosity, mu, .01, `viscosity at ${c} °C`);
  // Saturation pressure of water, IAPWS-95 steam tables.
  for (const [c, p] of [[.01, 611.66], [20, 2339.3], [25, 3169.9], [40, 7384.9], [50, 12352]]) near(saturation(273.15 + c), p, .001, `saturation at ${c} °C`);
});

test('humidity lowers viscosity by about 1 percent at most at room temperature', t => {
  // Wilke's mixture rule; water vapour at 20 °C about 9.7 µPa·s.
  const mix = (x1, m1, M1, m2, M2) => { const x2 = 1 - x1, phi = (a, A, b, B) => (1 + Math.sqrt(a / b) * (B / A) ** .25) ** 2 / Math.sqrt(8 * (1 + A / B)); return x1 * m1 / (x1 + x2 * phi(m1, M1, m2, M2)) + x2 * m2 / (x2 + x1 * phi(m2, M2, m1, M1)); };
  const drop = h => 1 - mix(h * 2339 / 101325, 9.7e-6, 18.015, 18.2e-6, 28.966) / 18.2e-6; report(t, '50 % RH at 20 °C', drop(.5)); report(t, 'saturated air at 20 °C', drop(1));
  // The header says under 1 %. Wilke gives slightly more at saturation, but the rule itself is only good to about 1 %, so this does not settle it.
  assert.ok(drop(.5) > 0 && drop(.5) < .01); assert.ok(drop(1) < .015);
});

test('air rejects impossible conditions', () => {
  for (const bad of [{ temperature: 20 }, { temperature: NaN }, { pressure: 1013 }, { humidity: 50 }, { humidity: -.1 }]) assert.throws(() => makeAir(bad), RangeError);
});

/* ---------- Driver data ---------- */

test('driver parameters are recovered from first principles', () => {
  // Build data from chosen physical constants, then see that the module returns them.
  const mms = .025, cms = 9e-4, bl = 8.1, rms = 1.3, re = 6.1, sd = .0137, w = 1 / Math.sqrt(mms * cms), fs = w / (2 * PI), qms = Math.sqrt(mms / cms) / rms, qes = Math.sqrt(mms / cms) * re / bl ** 2;
  const vas = 1.4 * 101325 * sd * sd * cms; // adiabatic bulk modulus is gamma P; dry air
  const dry = makeAir({ humidity: 0 }), base = { fs, re, qms, qes, sd };
  for (const mass of [{ mms }, { cms }, { vas }]) {
    const d = driver.solveDriver({ ...base, ...mass }, dry);
    near(d.mms, mms, 1e-12); near(d.cms, cms, 1e-12); near(d.vas, vas, 1e-12); near(d.bl, bl, 1e-12); near(d.rms, rms, 1e-12); near(d.qts, 1 / (1 / qms + 1 / qes), 1e-12);
  }
});

test('contradictory driver data is flagged and consistent data is not', () => {
  const d = driver.solveDriver(data, room), full = { ...data, cms: d.cms, vas: d.vas, bl: d.bl, rms: d.rms, qts: d.qts };
  assert.deepEqual(driver.solveDriver(full, room).checks.map(c => c.level), Array(5).fill('ok'));
  for (const k of ['cms', 'vas', 'bl', 'rms', 'qts']) for (const [factor, level] of [[1.04, 'ok'], [.9, 'warn'], [1.1, 'warn'], [1.3, 'bad'], [10, 'bad']]) {
    assert.equal(driver.solveDriver({ ...full, [k]: full[k] * factor }, room).checks.find(c => c.key === k).level, level, `${k} x ${factor}`);
  }
  // A Vas typed in litres and an area typed in cm² must not pass.
  assert.equal(driver.solveDriver({ ...full, vas: d.vas * 1000 }, room).checks.find(c => c.key === 'vas').level, 'bad');
  assert.ok(driver.solveDriver({ ...full, sd: data.sd * 1e4 }, room).checks.some(c => c.level === 'bad'));
  assert.equal(driver.solveDriver({ ...data, xmax: .01, xmech: .005 }, room).checks[0].level, 'bad');
});

test('missing or invalid driver data is rejected', () => {
  for (const k of ['fs', 're', 'qms', 'qes', 'sd', 'mms']) { const part = { ...data }; delete part[k]; assert.throws(() => driver.solveDriver(part, room), new RegExp('Missing.*' + k)); }
  for (const bad of [{ fs: 0 }, { re: -4 }, { qes: NaN }, { sd: Infinity }, { mms: '0.03' }, { le: -1e-3 }, { bl: 0 }]) assert.throws(() => driver.solveDriver({ ...data, ...bad }, room), RangeError);
});

test('semi-inductance matches a parallel admittance sum', () => {
  const d = { re: 5, le: 2e-4, l2: 9e-4, r2: 7 };
  for (const f of [20, 500, 5000, 20000]) { const w = 2 * PI * f, y = new C(1).over(new C(0, w * d.l2)).plus(1 / d.r2), z = new C(d.re, w * d.le).plus(new C(1).over(y)); assert.ok(offBy(driver.electrical(d, w), z) < 1e-12); }
});

test('reference efficiency matches Small and the passband level', () => {
  const d = driver.solveDriver(data, room), eta = 4 * PI ** 2 * d.fs ** 3 * d.vas / (room.speed ** 3 * d.qes); near(d.efficiency, eta, 1e-12);
  // 1 W into Re: hemisphere of 1 m radius carries the power, p²/(rho c) 2 pi = eta.
  const spl = 10 * Math.log10(eta * room.density * room.speed / (2 * PI) / 4e-10), row = at(system({ kind: 'Infinite baffle' }), 50 * d.fs, Math.sqrt(d.re));
  within(row.spl, spl, .02, 'passband SPL'); // At 50 fs the high-pass is within 1/50² of its limit.
});

/* ---------- Closed box ---------- */

test('closed box follows the second-order high-pass with fc and Qtc', t => {
  const sys = system(), d = sys.driver, alpha = d.vas / sys.volume, fc = d.fs * Math.sqrt(1 + alpha), qtc = d.qts * Math.sqrt(1 + alpha), c = box.closedBox(sys);
  near(c.fc, fc, 1e-12); near(c.qtc, qtc, 1e-12);
  const pass = 2.83 * d.bl * d.sd * room.density / (2 * PI * d.re * d.mms); let worst = 0;
  for (const f of [5, 20, fc / 2, fc, 2 * fc, 300]) { const s = new C(0, f / fc), G = s.times(s).over(s.times(s).plus(s.over(qtc)).plus(1)); worst = Math.max(worst, offBy(at(sys, f).far, G.times(pass))); }
  report(t, 'complex response', worst); assert.ok(worst < 1e-10);
});

test('closed box impedance peak is Re times one plus Qmc over Qec', () => {
  const sys = system(), d = sys.driver, k = Math.sqrt(1 + d.vas / sys.volume), z = C.of(at(sys, d.fs * k).impedance);
  near(z.re, d.re * (1 + d.qms * k / (d.qes * k)), 1e-10); within(z.im, 0, 1e-8); assert.ok(z.size > C.of(at(sys, d.fs * k * 1.02).impedance).size && z.size > C.of(at(sys, d.fs * k * .98).impedance).size);
});

test('closed box Qtc includes the source resistance that the response includes', () => {
  // Small defines total Q with every resistance of the source loop. Qtc is read off the response itself: |G| at fc equals Qtc.
  const sys = system({ sourceResistance: 2 }), d = sys.driver, fc = box.closedBox(sys).fc, k = fc / d.fs, qes = d.qes * (d.re + 2) / d.re, qtc = k / (1 / d.qms + 1 / qes);
  const pass = 2.83 * d.bl * d.sd * room.density / (2 * PI * (d.re + 2) * d.mms), simulated = C.of(at(sys, fc).far).size / pass;
  near(simulated, qtc, 1e-10, 'Q of the simulated response'); near(box.closedBox(sys).qtc, qtc, 1e-10, 'reported qtc');
});

test('time integration reproduces peak excursion, RMS level and phase', t => {
  const sys = system({ qa: null }, room, { ...data, le: 8e-4 }), d = sys.driver, f = 45, w = 2 * PI * f, K = 1 / d.cms + room.density * room.speed ** 2 * d.sd ** 2 / sys.volume, Vp = 2.83 * Math.SQRT2;
  const slope = (time, [i, x, v]) => [(Vp * Math.cos(w * time) - d.re * i - d.bl * v) / d.le, v, (d.bl * i - d.rms * v - K * x) / d.mms], steps = 400, h = 1 / f / steps, move = (y, k, a) => y.map((q, n) => q + a * k[n]);
  let y = [0, 0, 0], peak = 0, square = 0, current = 0;
  for (let n = 0; n < 60 * steps; n++) { // 60 cycles: the slowest transient has decayed by far more than 1e-6
    const time = n * h, a = slope(time, y), b = slope(time + h / 2, move(y, a, h / 2)), c = slope(time + h / 2, move(y, b, h / 2)), e = slope(time + h, move(y, c, h));
    y = y.map((q, m) => q + h / 6 * (a[m] + 2 * b[m] + 2 * c[m] + e[m]));
    if (n >= 59 * steps) { peak = Math.max(peak, Math.abs(y[1])); const accel = slope(time + h, y)[2]; square += (room.density * d.sd * accel / (2 * PI)) ** 2; current += y[0] ** 2; }
  }
  const row = at(sys, f); near(row.excursionPeak, peak, 1e-4); near(C.of(row.current).size, Math.sqrt(current / steps), 1e-5); within(row.spl, 10 * Math.log10(square / steps / 4e-10), 1e-3);
  report(t, 'excursion', Math.abs(row.excursionPeak / peak - 1));
});

/* ---------- Tubes ---------- */

/* Exact thermoviscous functions for a circular tube (Kirchhoff, Zwikker-Kosten): F = 2 J1(z) / (z J0(z)), z² = -2j a², a = radius / sqrt(2 nu / w).
   Power series in q = a²/2 with 400-bit fixed point, because the terms cancel by up to e^90. */
function wallFunction(a) {
  const bits = 400n, one = 1n << bits, q = BigInt(Math.round(a * a / 2 * 2 ** 32)); // q in 32-bit fixed point
  let t0 = one, t1 = one; const s0 = [one, 0n], s1 = [one, 0n];
  for (let n = 1n; ; n++) {
    t0 = (t0 * q >> 32n) / (n * n); t1 = (t1 * q >> 32n) / (n * (n + 1n)); if (t0 === 0n && t1 === 0n) break;
    const k = Number(n % 4n), sign = k < 2 ? 1n : -1n; s0[k % 2] += sign * t0; s1[k % 2] += sign * t1; // (jq)^n
  }
  const size = x => (x < 0n ? -x : x).toString(2).length, shift = BigInt(Math.max(0, Math.max(...[...s0, ...s1].map(size)) - 400)), num = x => Number(x >> shift);
  return new C(num(s1[0]), num(s1[1])).over(new C(num(s0[0]), num(s0[1])));
}
/* Series impedance and shunt admittance per metre of an exact tube. */
function exactTube(r, w, a) {
  const x = r / Math.sqrt(2 * a.viscosity / (a.density * w)), Fv = wallFunction(x), Ft = wallFunction(x * Math.sqrt(a.prandtl));
  return { series: new C(0, w * a.density / S(r)).over(new C(1).minus(Fv)), shunt: new C(0, w * S(r) / (a.density * a.speed ** 2)).times(Ft.times(a.gamma - 1).plus(1)), x };
}

test('uniform tube impedance matches the closed-form lossless result', t => {
  let worst = 0;
  for (const flanged of [true, false]) for (const f of [15, 60, 400, 1500]) {
    const r = .03, L = .21, d = tube(r, L, .025, .018, flanged), w = 2 * PI * f, k = w / ideal.speed, Zc = ideal.density * ideal.speed / S(r);
    // Radiation of a small source: k²/(2 pi) rho c in half space, k²/(4 pi) rho c in full space. Then a reflection coefficient, not hyperbolic functions.
    const load = new C(ideal.density * ideal.speed * k * k / ((flanged ? 2 : 4) * PI), Zc * k * .025), G = load.minus(Zc).over(load.plus(Zc)).times(new C(0, -2 * k * L).exp());
    worst = Math.max(worst, offBy(portResponse(d, w, ideal).impedance, new C(1).plus(G).over(new C(1).minus(G)).times(Zc).plus(new C(0, Zc * k * .018))));
  }
  report(t, 'input impedance', worst); assert.ok(worst < 1e-5); // the residual viscosity of 1e-16 Pa·s leaves about 1e-6
});

test('tube resonances sit at half waves of the end-corrected length', () => {
  const r = .025, L = .3, d1 = .85 * r, d2 = .61 * r, d = tube(r, L, d1, d2), X = f => portResponse(d, 2 * PI * f, ideal).impedance[1], half = ideal.speed / (2 * (L + d1 + d2));
  for (const n of [1, 2]) {
    let lo = half * n * .9, hi = half * n * 1.1; assert.ok(X(lo) < 0 && X(hi) > 0, 'reactance rises through a resonance');
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (X(m) < 0) lo = m; else hi = m; }
    // Treating an end correction as a mass, not a length of tube, changes the resonance by order (k delta)³/3 over n pi: under 0.5 % here.
    near(lo, half * n, .005, 'resonance ' + n);
  }
});

test('viscothermal attenuation matches exact Bessel functions in a 20 mm radius tube', t => {
  const r = .02;
  for (const f of [20, 50, 100, 200, 500]) {
    const w = 2 * PI * f, l = .5 * room.speed / w, u = portResponse({ segments: Array(2).fill({ length: l, area: S(r), perimeter: 2 * PI * r }), outerEnd: 0, innerEnd: 0, flanged: true }, w, room).flows.map(C.of);
    // On a uniform line u(-l) + u(+l) = 2 cosh(G l) u(0) for any load, which gives the propagation constant without knowing the module's impedance.
    const ch = u[0].plus(u[2]).over(u[1]).over(2), G = ch.plus(ch.times(ch).minus(1).root()).log().over(l), e = exactTube(r, w, room), exact = e.series.times(e.shunt).root();
    const alpha = Math.abs(G.re), beta = Math.abs(G.im); t.diagnostic(`${f} Hz: radius ${e.x.toFixed(0)} layers, attenuation ${((alpha / exact.re - 1) * 100).toFixed(3)} %, phase constant ${((beta / exact.im - 1) * 100).toFixed(4)} %`);
    // The wide-tube limit drops the curvature term, a relative error of order (layer / radius).
    near(alpha, exact.re, 1 / e.x, `attenuation at ${f} Hz`); near(beta, exact.im, 1 / e.x ** 2, `phase constant at ${f} Hz`);
  }
  // Kirchhoff's published wide-tube result as a check on the Bessel reference itself.
  const w = 2 * PI * 500, e = exactTube(r, w, room), wide = Math.sqrt(w * room.viscosity / (2 * room.density)) / (r * room.speed) * (1 + (room.gamma - 1) / Math.sqrt(room.prandtl)); near(e.series.times(e.shunt).root().re, wide, .02);
});

test('stated limit of boundary layers up to a tenth of the port is quantified', t => {
  const w = 2 * PI * 20, layer = Math.sqrt(2 * room.viscosity / (room.density * w)), r = 5 * layer; // layer = a tenth of the diameter
  const l = .5 * room.speed / w, u = portResponse({ segments: Array(2).fill({ length: l, area: S(r), perimeter: 2 * PI * r }), outerEnd: 0, innerEnd: 0, flanged: true }, w, room).flows.map(C.of), ch = u[0].plus(u[2]).over(u[1]).over(2);
  const alpha = Math.abs(ch.plus(ch.times(ch).minus(1).root()).log().re / l), e = exactTube(r, w, room), off = alpha / e.series.times(e.shunt).root().re - 1; t.diagnostic(`attenuation error at the limit ${(off * 100).toFixed(1)} %`);
  assert.ok(Math.abs(off) < .15); // the error should be of the order of layer / radius = 20 %, no more
});

test('stepped taper converges to the exact conical horn', t => {
  const r1 = .045, r2 = .025, L = .25, f = 350, w = 2 * PI * f, k = w / ideal.speed, d1 = .03, error = N => {
    const segments = Array.from({ length: N }, (_, i) => { const r = r1 + (r2 - r1) * (i + .5) / N; return { length: L / N, area: S(r), perimeter: 2 * PI * r }; });
    // Webster in a cone: p = (A e^(-jkx) + B e^(jkx)) / x from the apex, U = -S p' / (jw rho). x falls from the outer mouth inward.
    const slope = (r1 - r2) / L, x1 = r1 / slope, x2 = r2 / slope, wave = (x, s) => { const p = new C(0, s * k * x).exp().over(x); return { p, u: p.times(new C(-1 / x, s * k)).times(-1).over(new C(0, w * ideal.density)) }; };
    const S1 = segments[0].area, load = new C(w * w * ideal.density / (2 * PI * ideal.speed), w * ideal.density * d1 / S1), [a1, b1, a2, b2] = [wave(x1, -1), wave(x1, 1), wave(x2, -1), wave(x2, 1)];
    // Outward flow is along +x. Mouth: p = load U.
    const B = a1.u.times(S(r1)).times(load).minus(a1.p).over(b1.p.minus(b1.u.times(S(r1)).times(load))), Z = a2.p.plus(b2.p.times(B)).over(a2.u.plus(b2.u.times(B)).times(S(r2)));
    return offBy(portResponse({ segments, outerEnd: d1, innerEnd: 0, flanged: true }, w, ideal).impedance, Z);
  };
  const coarse = error(40), fine = error(160); t.diagnostic(`40 segments ${coarse.toExponential(2)}, 160 segments ${fine.toExponential(2)}`);
  assert.ok(fine < 1e-4); assert.ok(coarse / fine > 12, 'second-order convergence, a factor 16');
  const segments = Array.from({ length: 80 }, (_, i) => ({ length: L / 80, area: S(r1 + (r2 - r1) * (i + .5) / 80), perimeter: 1 })); near(portMass({ segments, outerEnd: 0, innerEnd: 0 }, room), room.density * L / (PI * r1 * r2), 1e-4, 'acoustic mass of a cone');
});

test('flow numbers and the oscillating boundary layer follow their definitions', () => {
  const r = .035, w = 2 * PI * 25, U = 12, n = flowNumbers(U, w, S(r), 2 * PI * r, room), nu = room.viscosity / room.density;
  // Stokes' second problem: amplitude falls to 1/e over this thickness. nu u'' = jw u with u = e^(-(1+j) y / layer).
  near(new C(1, 1).over(n.layer).times(new C(1, 1).over(n.layer)).times(nu).im, w, 1e-12);
  near(n.diameter, 2 * r, 1e-12); near(n.mach, U / room.speed, 1e-14); near(n.reynolds, U * 2 * r / nu, 1e-12);
  // Hydraulic diameter of a 100 x 20 mm slot is 4A/P = 33.33 mm.
  near(flowNumbers(1, w, .002, .24, room).diameter, 1 / 30, 1e-12);
  // Integrate |u| over a half cycle for the peak-to-peak stroke.
  let stroke = 0; const m = 2000; for (let i = 0; i < m; i++) stroke += U * Math.sin(PI * (i + .5) / m) * PI / w / m; near(n.stroke, stroke / (2 * r), 1e-5);
  // The amplitude (stroke-radius) Reynolds number U²/(w nu) is half the square of the boundary-layer one, so 550 is the familiar 1.5e5 for smooth-wall waves.
  near(n.layerReynolds ** 2 / 2, U * U / (w * nu), 1e-12); near(550 ** 2 / 2, 1.5e5, .01); near(n.rms, U / Math.sqrt(2), 1e-14);
});

/* ---------- Vented box ---------- */

const vented = (over = {}, air = room, d = data) => system({ kind: 'Ported', volume: .06, ducts: [tube(.05, .06)], ...over }, air, d);
/* Small (1973), fourth-order denominator with leakage loss, in powers of s: D(s) = 1 + a1 s + a2 s² + a3 s³ + a4 s⁴ and response s⁴ a4 / D. */
function small(sys) {
  const d = sys.driver, volume = sys.volume * sys.compliance, M = sys.ducts.reduce((sum, p) => sum + S(Math.sqrt(p.segments[0].area / PI)) / (p.segments[0].length + p.outerEnd + p.innerEnd), 0), wb = sys.air.speed * Math.sqrt(M / volume);
  const TB = 1 / wb, TS = 1 / (2 * PI * d.fs), alpha = d.vas / volume, QL = sys.ql ?? Infinity, QT = d.qts;
  const a = [1, TB / QL + TS / QT, TB ** 2 * (1 + alpha) + TB * TS / (QL * QT) + TS ** 2, TB ** 2 * TS / QT + TB * TS ** 2 / QL, TB ** 2 * TS ** 2];
  const poly = (c, s) => c.reduceRight((sum, x) => sum.times(s).plus(x), new C(0)), slope = a.slice(1).map((x, i) => x * (i + 1));
  return { fb: wb / (2 * PI), G: w => { const s = new C(0, w); return s.times(s).times(s).times(s).times(a[4]).over(poly(a, s)); }, delay: w => { const s = new C(0, w); return poly(slope, s).over(poly(a, s)).re; } };
}

/* The same box at an eighth of the frequency: 64 times the compliances, same masses and port. Everything Small leaves out in a port shrinks with
   frequency (radiation loss as f, the air spring inside the port as f²), so the full model must converge on his lumped one. */
const slow = { ...data, fs: data.fs / 8 };

test('vented box converges on Small fourth-order response in the low-frequency limit', t => {
  for (const ql of [null, 7]) {
    const worst = [[vented({ ql }), 1], [vented({ ql, volume: .06 * 64 }, ideal, slow), 8]].map(([sys, down]) => {
      const ref = small(sys), d = sys.driver, pass = 2.83 * d.bl * d.sd * room.density / (2 * PI * d.re * d.mms); let off = 0;
      near(box.tuning(sys), ref.fb, 1e-12, 'tuning');
      for (let f = 10; f <= 200; f *= 1.03) off = Math.max(off, Math.abs(at(sys, f / down).spl - 20 * Math.log10(ref.G(2 * PI * f / down).size * pass / 2e-5))); return off;
    });
    t.diagnostic(`QL ${ql}: worst ${worst[0].toFixed(3)} dB at 10-200 Hz with port losses, ${worst[1].toFixed(3)} dB at an eighth of the frequency without wall loss`);
    // Radiation gives this port Q = 108 at 54 Hz and the walls about 370, which dents a lossless peak by several tenths of a dB. An eighth of the frequency gives Q = 860.
    assert.ok(worst[0] < .7, worst[0] + ' dB'); assert.ok(worst[1] < .1, worst[1] + ' dB');
  }
});

test('vented box impedance minimum and excursion minimum fall at the tuning', t => {
  const least = (rows, value) => rows.reduce((a, b) => value(b) < value(a) ? b : a).f, scan = sys => { const fb = small(sys).fb; return box.sweep(sys, { from: fb * .75, to: fb * 1.25, points: 1601 }).rows; };
  for (const ql of [100, 10]) {
    const sys = vented({ ql }), fb = small(sys).fb, rows = scan(sys), z = least(rows, r => C.of(r.impedance).size), x = least(rows, r => r.excursionPeak); t.diagnostic(`QL ${ql}: tuning ${fb.toFixed(2)}, impedance minimum ${z.toFixed(2)}, excursion minimum ${x.toFixed(2)} Hz`);
    near(x, fb, .01, 'excursion minimum'); if (ql === 100) near(z, fb, .015, 'impedance minimum');
    // With real leakage the minimum of |Z| sits below fb. Lumped circuit: Zm + Sd² / (jwC + 1/R + 1/(jwM)).
    const d = sys.driver, Cb = sys.volume / (room.density * room.speed ** 2), wb = 2 * PI * fb, lumped = rows.map(({ f }) => { const s = new C(0, 2 * PI * f), y = s.times(Cb).plus(wb * Cb / ql).plus(new C(wb * wb * Cb).over(s)), zm = s.times(d.mms).plus(d.rms).plus(new C(1 / d.cms).over(s)).plus(new C(d.sd ** 2).over(y)); return { f, size: new C(d.bl ** 2).over(zm).plus(d.re).size }; });
    near(z, least(lumped, r => r.size), .01, 'impedance minimum of the lumped circuit');
  }
  const sys = vented({ ql: 10 }), fb = small(sys).fb; assert.ok(at(sys, fb).excursionPeak < .25 * at(sys, fb / 2).excursionPeak);
});

test('group delay matches the analytic derivative', t => {
  const sealed = system(), c = box.closedBox(sealed), w0 = 2 * PI * c.fc; let worst = 0;
  for (const f of [10, 30, 60, 150, 400]) { const w = 2 * PI * f, exact = w0 / c.qtc * (w0 ** 2 + w ** 2) / ((w0 ** 2 - w ** 2) ** 2 + (w0 * w / c.qtc) ** 2); worst = Math.max(worst, Math.abs(at(sealed, f).delay / exact - 1)); }
  report(t, 'closed box', worst); assert.ok(worst < 1e-6); // central difference with a step of 1e-4: order 1e-8 times the curvature
  const sys = vented({ ql: 7, volume: .06 * 64 }, ideal, slow), ref = small(sys); worst = 0; for (let f = 15 / 8; f <= 100 / 8; f *= 1.05) worst = Math.max(worst, Math.abs(at(sys, f).delay / ref.delay(2 * PI * f) - 1));
  report(t, 'vented box against Small in the low-frequency limit', worst); assert.ok(worst < .01);
});

/* The full network as one matrix. Unknowns: source current, cone velocity, box pressure, pressure across the air spring, then the ladder of every port:
   flow in each half-cell inductor and pressure at each node. Wall losses use the exact Bessel functions. Positive flow is out of the box. */
function nodal(sys, f, voltage, cells = 40) {
  const { driver: d, air: a, count: n, series } = sys, w = 2 * PI * f, parallel = n / series, w0 = 2 * PI * small(sys).fb, Cb = sys.volume * sys.compliance / (a.density * a.speed ** 2), x = [], rows = [], rhs = [];
  const unknown = () => x.push(0) - 1, equation = (terms, value = 0) => { rows.push(terms); rhs.push(value); };
  const i = unknown(), v = unknown(), p = unknown(), spring = unknown();
  equation([[i, new C(d.re, w * d.le).times(series / parallel).plus(sys.sourceResistance)], [v, series * d.bl]], voltage);
  equation([[i, d.bl / parallel], [v, new C(-d.rms, -(w * d.mms - 1 / (w * d.cms)))], [p, d.sd]]); // box overpressure pushes the cone out
  const Ra = sys.qa === null ? 0 : 1 / (w0 * Cb * sys.qa), Yl = sys.ql === null ? 0 : w0 * Cb / sys.ql;
  // Volume leaving the box: cone, ports and leak, all supplied by expansion: flow out = -jw C p_spring. Absorption: p = p_spring + Ra (flow in).
  equation([[p, 1], [spring, new C(-1, -w * Cb * Ra)]]);
  const balance = [[v, n * d.sd], [p, Yl], [spring, new C(0, w * Cb)]]; equation(balance);
  const ports = sys.ducts.map(duct => {
    const s = duct.segments[0], r = Math.sqrt(s.area / PI), { series: Z, shunt: Y } = exactTube(r, w, a), h = s.length / cells, m = a.density / s.area, Rp = sys.qp === null ? 0 : w0 * m * (s.length + duct.outerEnd + duct.innerEnd) / sys.qp;
    const u = Array.from({ length: cells + 1 }, unknown), q = Array.from({ length: cells }, unknown); balance.push([u[0], 1]); // mid-cell pressures between flows at the edges
    const Rr = a.density * w * w / ((duct.flanged ? 2 : 4) * PI * a.speed);
    equation([[p, 1], [q[0], -1], [u[0], Z.times(-h / 2).minus(new C(Rp, w * m * duct.innerEnd))]]);
    for (let k = 1; k < cells; k++) equation([[q[k - 1], 1], [q[k], -1], [u[k], Z.times(-h)]]);
    equation([[q[cells - 1], 1], [u[cells], Z.times(-h / 2).minus(new C(Rr, w * m * duct.outerEnd))]]);
    for (let k = 0; k < cells; k++) equation([[u[k], 1], [u[k + 1], -1], [q[k], Y.times(-h)]]);
    return { u, q, Z, Y, h, Rp, Rr };
  });
  const A = rows.map(terms => { const row = Array(x.length).fill(0).map(() => new C(0)); for (const [k, value] of terms) row[k] = row[k].plus(value); return row; }), y = solve(A, rhs);
  const flowOut = y[v].times(n * d.sd).plus(y[p].times(Yl)).plus(ports.reduce((sum, q) => sum.plus(y[q.u[cells]]), new C(0)));
  const wall = ports.reduce((sum, { u, q, Z, Y, h }) => sum + u.reduce((t, k, m) => t + y[k].size ** 2 * Z.re * h * (m === 0 || m === cells ? .5 : 1), 0) + q.reduce((t, k) => t + y[k].size ** 2 * Y.re * h, 0), 0);
  return { impedance: new C(voltage).over(y[i]), velocity: y[v], pressure: y[p], inner: ports.map(q => y[q.u[0]]), outer: ports.map(q => y[q.u[cells]]), far: flowOut.times(new C(0, w * a.density / (2 * PI))), wall, ports, Ra, Yl };
}

test('vented box with all losses matches an independent nodal solve', t => {
  const cases = [{ ql: 12 }, { qa: 30 }, { qp: 40 }, { ql: 9, qa: 25, qp: 35, sourceResistance: .4 }, { ql: 9, qa: 25, qp: 35, count: 4, series: 2, volume: .2, compliance: 1.2, ducts: [tube(.05, .15), tube(.03, .1, .02, .018, false)] }];
  let worst = 0;
  for (const c of cases) for (const f of [12, 30, 42, 60, 150, 600, 1000]) {
    const sys = vented({ ducts: [tube(.04, .18)], ...c }, room, { ...data, le: 6e-4 }), a = at(sys, f), b = nodal(sys, f, 2.83);
    const all = [offBy(a.impedance, b.impedance), offBy(a.velocity, b.velocity), offBy(a.pressure, b.pressure), offBy(a.far, b.far), ...a.portFlows.flatMap((p, k) => [offBy(p.inner, b.inner[k]), offBy(p.outer, b.outer[k])])]; worst = Math.max(worst, ...all);
    // 0.5 %: 40-cell ladder (under 0.1 %) and the module's wide-tube wall loss.
    assert.ok(Math.max(...all) < .005, `${JSON.stringify(c)} at ${f} Hz: ${all.map(x => x.toExponential(1))}`);
  }
  report(t, 'impedance, velocity, pressure, flows, far field', worst);
});

test('electrical input power equals the sum of every loss', t => {
  let worst = 0;
  for (const f of [15, 40, 80, 300]) {
    const sys = vented({ ducts: [tube(.04, .18), tube(.03, .12)], ql: 9, qa: 25, qp: 35, sourceResistance: .3, count: 2, series: 2, volume: .1 }, room, { ...data, le: 6e-4 }), d = sys.driver, a = at(sys, f), b = nodal(sys, f, 2.83);
    const Cb = sys.volume / (room.density * room.speed ** 2), w0 = 2 * PI * small(sys).fb, I = C.of(a.current).size, compress = C.of(a.coneFlow).plus(a.portFlows.reduce((sum, p) => sum.plus(p.inner), new C(0))).plus(a.leakFlow).size;
    const parts = { source: I ** 2 * .3, coils: a.coilPower, suspension: 2 * d.rms * C.of(a.velocity).size ** 2, leak: C.of(a.pressure).size ** 2 * w0 * Cb / 9, absorption: compress ** 2 / (w0 * Cb * 25) };
    parts.portExtra = a.portFlows.reduce((sum, p, k) => sum + C.of(p.inner).size ** 2 * b.ports[k].Rp, 0); parts.radiation = a.portFlows.reduce((sum, p, k) => sum + C.of(p.outer).size ** 2 * b.ports[k].Rr, 0); parts.walls = b.wall;
    const total = Object.values(parts).reduce((x, y) => x + y), off = Math.abs(total / a.inputPower - 1); worst = Math.max(worst, off);
    near(total, a.inputPower, 2e-4, `${f} Hz ${JSON.stringify(parts)}`); near(a.inputPower, 2.83 ** 2 * new C(1).over(a.impedance).re, 1e-12); // only the wall term is taken from the exact-Bessel ladder
  }
  report(t, 'power balance', worst);
});

test('losses at high air speed: the resistance, the balance with the flow, and the power they take', () => {
  // What a sine flow loses per cycle to ½ρK|u|u, by direct summation, against the resistance.
  const K = .7, area = S(.02), Q = .03, n = 20000; let lost = 0; for (let i = 0; i < n; i++) { const u = Q * Math.sin(2 * PI * (i + .5) / n) / area; lost += .5 * room.density * K * Math.abs(u) * u * u * area / n; }
  near(port.lossResistance(K, area, Q, room), lost / (Q * Q / 2), 1e-6); near(port.lossFactor(port.lossResistance(K, area, Q, room), area, Q, room), K, 1e-12);
  const ducts = [tube(.02, .18), tube(.015, .12)], losses = [{ factor: .6, area: S(.02) }, { factor: 1.1, area: S(.015) }], base = { ducts, ql: 9, qa: 25, qp: 35, volume: .03 };
  assert.deepEqual(at(vented({ ...base, losses: losses.map(l => ({ ...l, factor: 0 })) }), 40), at(vented(base), 40)); let quiet = 0;
  for (const f of [15, 30, 40, 55, 120]) for (const volts of [.01, 2.83, 40]) {
    const sys = vented({ ...base, losses }), d = sys.driver, a = at(sys, f, volts), plain = at(vented(base), f, volts), w0 = 2 * PI * small(sys).fb, Cb = sys.volume / (room.density * room.speed ** 2); assert.ok(a.settled);
    a.portFlows.forEach((p, k) => near(p.extra - plain.portFlows[k].extra, port.lossResistance(losses[k].factor, losses[k].area, Math.SQRT2 * C.of(p.inner).size, room), 1e-5));
    const compress = C.of(a.coneFlow).plus(a.portFlows.reduce((sum, p) => sum.plus(p.inner), new C(0))).plus(a.leakFlow).size, open = a.portFlows.reduce((sum, p, k) => sum + C.of(p.inner).size ** 2 * (p.extra + port.portResponse(ducts[k], a.w, room).impedance[0]), 0);
    near(a.coilPower + d.rms * C.of(a.velocity).size ** 2 + C.of(a.pressure).size ** 2 * w0 * Cb / 9 + compress ** 2 / (w0 * Cb * 25) + open, a.inputPower, 1e-6, f + ' Hz at ' + volts + ' V');
    if (f === 40) { const less = C.of(a.portFlow).size / C.of(plain.portFlow).size; if (volts === .01) quiet = less; else assert.ok(less < quiet); }
  }
  assert.ok(quiet > .99);
});

test('duct is passive and its two-port is reciprocal', () => {
  // Reciprocity: outlet flow per inlet pressure with the outlet loaded equals the same with the taper reversed and loads exchanged.
  const w = 2 * PI * 220, radii = [.05, .04, .032, .027], make = (rs, a, b) => ({ segments: rs.map(r => ({ length: .06, area: S(r), perimeter: 2 * PI * r })), outerEnd: a, innerEnd: b, flanged: true });
  // Determinant of the chain matrix must be 1: recover A, B, C, D from two loads (the outer end correction is the only free load).
  const probe = end => { const r = portResponse(make(radii, end, 0), w, room), p = new C(1).over(r.outer), u = C.of(r.inner).times(p), z = new C(r.radiation, w * room.density * end / S(radii[0])); return { p, u, z }; }, [a, b] = [probe(.01), probe(.3)];
  const A = a.p.minus(b.p).over(a.z.minus(b.z)), B = a.p.minus(A.times(a.z)), Cc = a.u.minus(b.u).over(a.z.minus(b.z)), D = a.u.minus(Cc.times(a.z));
  assert.ok(A.times(D).minus(B.times(Cc)).minus(1).size < 1e-9);
  for (const f of [10, 100, 700, 1500]) assert.ok(portResponse(make(radii, .03, .02), 2 * PI * f, room).impedance[0] > 0, 'positive resistance');
});

test('port air speed is a peak value taken from RMS flow', () => {
  const sys = vented({ ql: 10 }), f = 45, row = at(sys, f, 10), b = nodal(sys, f, 10), rms = Math.max(b.inner[0].size, b.outer[0].size) / S(.05); near(row.flows[0].peak, rms * Math.SQRT2, .003); near(row.flows[0].rms, rms, .003);
  // SPL uses RMS pressure: far field of the total flow at 1 m in half space.
  within(row.spl, 20 * Math.log10(b.far.size / 2e-5), .02); near(at(sys, f, 20).flows[0].peak, 2 * row.flows[0].peak, 1e-10);
});

/* ---------- Groups of drivers ---------- */

test('driver groups equal one equivalent driver', t => {
  let worst = 0; const base = { ...data, le: 7e-4, l2: 1e-3, r2: 9 };
  for (const [n, s] of [[2, 1], [2, 2], [4, 2], [6, 3]]) for (const f of [15, 33, 47, 90, 700]) {
    // n cones move together: n times mass, area, damping, 1/n compliance; electrically s/p of one coil. Qs and fs are unchanged.
    const k = s * s / n, one = { ...base, mms: n * data.mms, sd: n * data.sd, re: k * data.re, le: k * base.le, l2: k * base.l2, r2: k * base.r2 }, over = { volume: .06 * n, ql: 8, sourceResistance: .5 };
    const a = at(vented({ ...over, count: n, series: s }, room, base), f), b = at(vented(over, room, one), f); worst = Math.max(worst, offBy(a.impedance, b.impedance), offBy(a.far, b.far), Math.abs(a.excursionPeak / b.excursionPeak - 1), Math.abs(a.inputPower / b.inputPower - 1), Math.abs(a.coilPower / b.coilPower - 1));
  }
  report(t, 'groups', worst); assert.ok(worst < 1e-10);
  // Two in parallel at the same voltage, no shared box: +6 dB, half the impedance.
  const x = at(system({ kind: 'Infinite baffle' }), 200), y = at(system({ kind: 'Infinite baffle', count: 2 }), 200); within(y.spl - x.spl, 20 * Math.log10(2), 1e-9); near(C.of(y.impedance).size, C.of(x.impedance).size / 2, 1e-12);
});

/* ---------- Filling, cutoff, invalid input ---------- */

test('filling factor acts as a larger volume in closed and vented boxes', () => {
  near(box.closedBox(system({ compliance: 1.25 })).fc, box.closedBox(system({ volume: .0375 })).fc, 1e-12); near(box.tuning(vented({ compliance: 1.21 })), box.tuning(vented()) / 1.1, 1e-12);
});

test('cutoff finds the closed-form minus 3 dB point', () => {
  const sys = system(), c = box.closedBox(sys), d = sys.driver, q = 1 / c.qtc ** 2 - 2, f3 = c.fc * Math.sqrt((q + Math.sqrt(q * q + 4)) / 2), pass = 20 * Math.log10(2.83 * d.bl * d.sd * room.density / (2 * PI * d.re * d.mms) / 2e-5);
  near(box.cutoff(box.sweep(sys).rows, pass - 10 * Math.log10(2), 1000), f3, .001);
});

test('invalid enclosure input is rejected', () => {
  for (const bad of [{ kind: 'Horn' }, { volume: 0 }, { volume: NaN }, { compliance: 1.5 }, { count: 3, series: 2 }, { count: 0 }, { ql: 0 }, { qa: -5 }, { qp: NaN }]) assert.throws(() => box.sweep(vented(bad)), RangeError, JSON.stringify(bad));
  assert.throws(() => box.sweep(vented({ ducts: [] })), RangeError);
});

test('negative or missing source resistance is rejected', () => {
  for (const sourceResistance of [-1, NaN, undefined]) assert.throws(() => box.sweep(system({ sourceResistance })), Error, String(sourceResistance));
});

test('impossible port dimensions are rejected', () => {
  for (const [r, L] of [[.05, -.1], [.05, NaN], [0, .1]]) assert.throws(() => box.sweep(vented({ ducts: [tube(r, L)] })), Error, `radius ${r}, length ${L}`);
});

/* ---------- Passive radiator ---------- */

const unloaded = { fs: 22, qms: 6, sd: .034, mms: .09 }; // invented, before added mass
const drone = (over = {}, box = {}) => system({ kind: 'Passive radiator', volume: .06, radiator: driver.solveRadiator({ ...unloaded, ...over }, room), ...box });

test('passive radiator values follow from an oscillator, by mass or by volume', () => {
  const r = driver.solveRadiator({ ...unloaded, added: .15, count: 2 }, room), k = .09 * (2 * PI * 22) ** 2; // spring rate of the unloaded unit
  near(r.cms, 1 / k, 1e-12); near(r.mms, .24, 1e-12); near(r.fs, Math.sqrt(k / .24) / (2 * PI), 1e-12);
  near(r.rms, Math.sqrt(k * .09) / 6, 1e-12); // Q = sqrt(k m) / R, unchanged by the added mass
  // Vas is the air volume whose spring rate on Sd equals the suspension's: rho c² Sd² / V = k.
  const byVolume = driver.solveRadiator({ fs: 22, qms: 6, sd: .034, vas: room.density * room.speed ** 2 * .034 ** 2 / k, added: .15, count: 2 }, room); for (const key of ['cms', 'mms', 'rms', 'fs']) near(byVolume[key], r[key], 1e-12, key);
  for (const bad of [{ fs: 0 }, { qms: NaN }, { sd: -1 }, { mms: Infinity }, { added: -.01 }, { added: NaN }, { count: 0 }, { count: 1.5 }]) assert.throws(() => driver.solveRadiator({ ...unloaded, ...bad }, room), RangeError, JSON.stringify(bad));
  for (const key of ['fs', 'qms', 'sd', 'mms']) assert.throws(() => driver.solveRadiator({ ...unloaded, [key]: null }, room), /Missing/);
});

/* Every radiator is its own unknown. Unknowns: source current, cone velocity, box pressure, pressure across the air spring, radiator velocities.
   Velocities are positive out of the box, which box overpressure drives. */
function droneSolve(sys, f, voltage) {
  const { driver: d, radiator: r, count: n, series } = sys, w = 2 * PI * f, parallel = n / series, Cb = sys.volume * sys.compliance / (room.density * room.speed ** 2), total = r.count;
  const w0 = Math.sqrt((total * r.sd ** 2 / Cb + 1 / r.cms) / r.mms), Ra = sys.qa === null ? 0 : 1 / (w0 * Cb * sys.qa), Yl = sys.ql === null ? 0 : w0 * Cb / sys.ql, size = 4 + total, row = terms => { const x = Array(size).fill(0); for (const [k, v] of terms) x[k] = v; return x; }, own = Array.from({ length: total }, (_, k) => 4 + k);
  const A = [
    row([[0, new C(d.re, w * d.le).times(series / parallel).plus(sys.sourceResistance)], [1, series * d.bl]]),
    row([[0, d.bl / parallel], [1, new C(-d.rms, 1 / (w * d.cms) - w * d.mms)], [2, d.sd]]),
    row([[2, 1], [3, new C(-1, -w * Cb * Ra)]]), row([[1, n * d.sd], [2, Yl], [3, new C(0, w * Cb)], ...own.map(k => [k, r.sd])]),
    ...own.map(k => row([[2, r.sd], [k, new C(-r.rms, 1 / (w * r.cms) - w * r.mms)]]))];
  const x = solve(A, [voltage, ...Array(size - 1).fill(0)]), coneFlow = x[1].times(n * d.sd), out = own.reduce((sum, k) => sum.plus(x[k].times(r.sd)), new C(0)), far = coneFlow.plus(out).plus(x[2].times(Yl)).times(new C(0, w * room.density / (2 * PI)));
  const lost = x[0].size ** 2 * (sys.sourceResistance + d.re * series / parallel) + n * d.rms * x[1].size ** 2 + own.reduce((sum, k) => sum + r.rms * x[k].size ** 2, 0) + Yl * x[2].size ** 2 + Ra * (w * Cb * x[3].size) ** 2;
  return { w0, impedance: new C(voltage).over(x[0]), velocity: x[1], pressure: x[2], out, far, travel: x[4].size * Math.SQRT2 / w, lost };
}

test('passive radiator box matches an independent solve with one unknown per radiator, and its losses add up', t => {
  let worst = 0, power = 0;
  const cases = [[{}, {}], [{ added: .15, count: 2 }, { ql: 9, qa: 25 }], [{ added: .05, count: 3 }, { ql: 12, qa: 40, count: 4, series: 2, sourceResistance: .4, volume: .15, compliance: 1.2 }]];
  for (const [r, b] of cases) for (const f of [8, 15, 22, 31, 45, 90, 400]) {
    const sys = drone(r, { driver: driver.solveDriver({ ...data, le: 6e-4 }, room), ...b }), a = at(sys, f), x = droneSolve(sys, f, 2.83); near(box.tuning(sys), x.w0 / (2 * PI), 1e-12, 'tuning');
    worst = Math.max(worst, offBy(a.impedance, x.impedance), offBy(a.velocity, x.velocity), offBy(a.pressure, x.pressure), offBy(a.portFlow, x.out), offBy(a.far, x.far), Math.abs(a.radiatorPeak / x.travel - 1)); power = Math.max(power, Math.abs(x.lost / a.inputPower - 1));
    within(a.spl, 20 * Math.log10(x.far.size / 2e-5), 1e-8);
  }
  report(t, 'impedance, flows, far field, travel', worst); report(t, 'power', power); assert.ok(worst < 1e-9); assert.ok(power < 1e-9);
});

test('passive radiator tuning is the free vibration with the cone blocked', () => {
  // With the cone held by an enormous mass, the box pressure per volt peaks where radiator, box spring and suspension resonate.
  const sys = drone({ added: .1, count: 2, qms: 500 }), fb = box.tuning(sys), blocked = { ...sys, driver: { ...sys.driver, mms: 1e9 } }, rows = box.sweep(blocked, { from: fb * .98, to: fb * 1.02, points: 801 }).rows;
  near(rows.reduce((a, b) => C.of(b.portFlow).size > C.of(a.portFlow).size ? b : a).f, fb, 1e-4); assert.ok(fb > sys.radiator.fs);
});

test('passive radiator limits: immovable is a closed box, a slack suspension is a port, and its own resonance cancels the cone', () => {
  const closed = system({ volume: .06 }); for (const f of [15, 40, 120]) within(at(drone({ mms: 1e6 }), f).spl, at(closed, f).spl, 1e-5);
  // Same acoustic mass m / (n S²) in a port short enough to have no air spring, without wall loss. Radiation resistance is the port's only extra; it is under 1e-3 of the reactance here.
  const mass = .2, area = .034, length = 1e-3, wide = room.density * length * area ** 2 / mass, duct = { segments: [{ length, area: wide, perimeter: 1e-9 }], outerEnd: 0, innerEnd: 0, flanged: true };
  const slack = drone({ fs: 1e-3, qms: 1e6, mms: mass }), port = system({ kind: 'Ported', volume: .06, ducts: [duct] }, ideal); near(box.tuning(slack), box.tuning(port), 1e-6);
  for (const f of [8, 12, 60, 150]) { within(at(slack, f).spl, at(port, f).spl, .02); assert.ok(offBy(at(slack, f).impedance, at(port, f).impedance) < .005); }
  // At its free-air resonance a radiator without loss moves as much air as the cone, in opposition; above the tuning it moves with the cone.
  const sharp = drone({ qms: 1e5, added: .1 }), own = at(sharp, sharp.radiator.fs), above = at(sharp, box.tuning(sharp) * 1.5); assert.ok(own.spl < own.splCone - 60); near(own.splPort, own.splCone, 1e-4);
  const angle = r => C.of(r.portFlow).over(r.coneFlow).angle; near(Math.abs(angle(own)), PI, 1e-3); assert.ok(Math.abs(angle(above)) < .1 && above.spl > above.splCone);
});

/* ---------- Flares ---------- */

const { flareInertia } = require('../assets/js/physics/port.js');

/* Potential flow through a round duct R(x) that opens into a baffled half space, as acoustic mass / density. Four-node ring elements; the grid outside follows
   oblate spheroidal coordinates, which fit the mouth disc and baffle, and the far field is closed with the disc's exact potential. */
function ductMass(R, L, scale) {
  const nx = 40 * scale, nr = 8 * scale, nz = 16 * scale, reach = 6, a = R(L), m = nr + 1, turn = Array.from({ length: m }, (_, k) => k / nr * PI / 2), nodes = [];
  for (let i = 0; i <= nx; i++) { const x = L * (1 - (1 - i / nx) ** 1.6); for (const q of turn) nodes.push([x, Math.sin(q) * R(x)]); }
  for (let i = 1; i <= nz; i++) { const xi = Math.sinh(reach * (i / nz) ** 1.3); for (const q of turn) nodes.push([L + a * xi * Math.cos(q), a * Math.hypot(1, xi) * Math.sin(q)]); }
  const N = nodes.length, W = m + 2, K = new Float64Array(N * W), g = 1 / Math.sqrt(3), corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < nx + nz; i++) for (let k = 0; k < nr; k++) {
    const e = [i * m + k, (i + 1) * m + k, (i + 1) * m + k + 1, i * m + k + 1];
    for (const s of [-g, g]) for (const t of [-g, g]) {
      const ds = corners.map(([p, q]) => p * (1 + q * t) / 4), dt = corners.map(([p, q]) => q * (1 + p * s) / 4), sum = (f, c) => e.reduce((total, n, z) => total + f[z] * nodes[n][c], 0);
      const xs = sum(ds, 0), xt = sum(dt, 0), rs = sum(ds, 1), rt = sum(dt, 1), J = xs * rt - xt * rs, r = sum(corners.map(([p, q]) => (1 + p * s) * (1 + q * t) / 4), 1);
      const gx = ds.map((d, z) => (d * rt - dt[z] * rs) / J), gr = ds.map((d, z) => (dt[z] * xs - d * xt) / J);
      for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) if (e[p] >= e[q]) K[e[p] * W + e[p] - e[q]] += 2 * PI * r * J * (gx[p] * gx[q] + gr[p] * gr[q]);
    }
  }
  // Potential 1 at the inlet, 0 at the outer shell. The flow is the reaction at the inlet.
  const x = new Float64Array(N), keep = K.slice(), last = N - m, fixed = n => n < m || n >= last, value = n => n < m ? 1 : 0;
  for (let p = 0; p < N; p++) for (let q = Math.max(0, p - W + 1); q <= p; q++) { const v = K[p * W + p - q]; if (fixed(p) || fixed(q)) { if (!fixed(p)) x[p] -= v * value(q); else if (!fixed(q)) x[q] -= v * value(p); K[p * W + p - q] = p === q ? 1 : 0; } }
  for (let p = 0; p < N; p++) if (fixed(p)) x[p] = value(p);
  for (let p = 0; p < N; p++) for (let q = Math.max(0, p - W + 1); q <= p; q++) { let s = K[p * W + p - q]; for (let k = Math.max(0, p - W + 1); k < q; k++) s -= K[p * W + p - k] * K[q * W + q - k]; K[p * W + p - q] = p === q ? Math.sqrt(s) : s / K[q * W]; }
  for (let p = 0; p < N; p++) { for (let k = Math.max(0, p - W + 1); k < p; k++) x[p] -= K[p * W + p - k] * x[k]; x[p] /= K[p * W]; }
  for (let p = N - 1; p >= 0; p--) { for (let k = p + 1; k < Math.min(N, p + W); k++) x[p] -= K[k * W + k - p] * x[k]; x[p] /= K[p * W]; }
  let flow = 0; for (let p = 0; p < N; p++) for (let q = Math.max(0, p - W + 1); q <= p; q++) flow += keep[p * W + p - q] * (p === q ? 1 : 2) * x[p] * x[q];
  return 1 / flow + (PI / 2 - Math.atan(Math.sinh(reach))) / (2 * PI * a);
}
/* Two grids, with the error falling as the square of the element size. */
const refined = (R, L) => { const a = ductMass(R, L, 2), b = ductMass(R, L, 4); return b + (b - a) / 3; };

test('flare inertia has the second-order term of potential flow', () => {
  // Radial speed in a bore that widens evenly is u R' r / R. Its kinetic energy over that of the axial flow is the mean of (R' r / R)² over the section.
  for (const slope of [1e-3, .01, .03]) { let mean = 0; const n = 2000; for (let i = 0; i < n; i++) { const r = (i + .5) / n; mean += (slope * r) ** 2 * 2 * r / n; } near(flareInertia(slope) - 1, mean, slope ** 2); near(flareInertia(-slope), flareInertia(slope), 1e-15); }
  assert.equal(flareInertia(0), 1);
});

test('flared mouths match a finite-element solution within 0.06 mouth radii', t => {
  within((refined(() => 1, 4) * PI - 4), .8216, 5e-4, 'flanged pipe end correction'); // published exact value for a pipe in a baffle
  const S5 = x => x ** 3 * (10 - 15 * x + 6 * x * x), curve = x => Math.expm1(3 * x) / Math.expm1(3);
  for (const [name, shape, length, mouth] of [['S-curve', S5, 1.33, 2.5], ['S-curve', S5, 4, 2.5], ['S-curve', S5, .8, 2.5], ['Linear', x => x, 1.33, 2.5], ['Exponential', curve, 1.33, 2.5]]) {
    const R = x => x < 1.5 ? 1 : 1 + (mouth - 1) * shape((x - 1.5) / length), L = 1.5 + length, n = 3000; let bore = 0, plain = 0;
    for (let i = 0; i < n; i++) { const a = R(i * L / n), b = R((i + 1) * L / n), s = L / n / (PI * a * b); bore += s * flareInertia((b - a) * n / L); plain += s; }
    const mass = refined(R, L), off = s => (s + 8 / (3 * PI) / (PI * mouth) - mass) * PI * mouth; t.diagnostic(`${name} ${length} to ${mouth}: ${off(bore).toFixed(3)} mouth radii, ${off(plain).toFixed(3)} without the extra mass`);
    assert.ok(Math.abs(off(bore)) < .06, String(off(bore))); assert.ok(off(plain) < -.25);
  }
});

/* ---------- Port geometry of the page ---------- */

/* The page's bore functions. The shift is 0 in these ports, so the outside mouth is flanged; the room is off. */
const bore = (() => { const shape = require('../assets/js/geometry/port-shape.js'), placed = { flanged: true }; return { ...shape, effective: p => shape.effective(p, placed), duct: p => shape.duct(p, placed) }; })();

test('page port length includes the flare inertia, in millimetres and for the round bore of equal area', () => {
  const base = { section: 'Round', r: 25, rw: 80, rh: 30, flare: 40, straight: 50, innerStraight: 10, angle: 0, radius: 40, inside: 1.6, outside: 2.4, shape: 'S-curve', shift: 0, dir: 'Up' }, FREE = .6133, FLANGED = 8 / (3 * PI);
  const smooth = t => t ** 3 * (10 - 15 * t + 6 * t * t), rate = t => 30 * t * t * (1 - t) ** 2;
  for (const p of [base, { ...base, section: 'Rectangular' }, { ...base, angle: 90 }]) {
    const rect = p.section === 'Rectangular', area = rect ? 80 * 30 : S(25), radius = Math.sqrt(area / PI), bend = p.angle * PI / 180 * 40, n = 20000;
    // Exact slope, integrated from throat to mouth.
    const flare = k => { let sum = 0; for (let i = 0; i < n; i++) { const t = (i + .5) / n, m = 1 + (k - 1) * smooth(t), x = (radius * (k - 1) * rate(t) / 40) ** 2 / 2; sum += 40 / n * (1 + x / Math.sqrt(1 + x)) / m ** 2; } return sum; };
    // Radiation mass of a piston: the mean over the mouth of the integral of 1/(2 pi distance), done here by splitting off one dimension.
    let flanged = FLANGED * 25; if (rect) { const q = 1500; flanged = 0; for (let i = 0; i < q; i++) for (let k = 0; k < q; k++) { const x = 80 * ((i + .5) / q) ** 2, y = 30 * ((k + .5) / q) ** 2; flanged += 4 * (80 - x) * (30 - y) / Math.hypot(x, y) * (2 * 80 * (i + .5) / q / q) * (2 * 30 * (k + .5) / q / q) / (2 * PI * 80 * 30); } }
    const expected = 60 + bend + flare(1.6) + flare(2.4) + flanged / 2.4 + flanged * FREE / FLANGED / 1.6, length = bore.effective(p); near(length, expected, 2e-4, JSON.stringify(p));
    near(portMass(bore.duct(p), room) * area * 1e-6 / room.density * 1000, length, 2e-3, 'response model');
  }
  const plain = { ...base, flare: 0 }; near(bore.effective(plain), 60 + (FREE + FLANGED) * 25, 1e-12); assert.ok(bore.duct(plain).segments.every(s => s.inertia === 1)); near(bore.boreInertia(0, 1, { ...base, shape: 'Linear' }), flareInertia(25 * 1.4 / 40), 1e-12);
});

/* ---------- Cabinet panels ---------- */

test('panel resonances match published clamped plates and a sine-series energy ratio', () => {
  const panel = require('../assets/js/physics/panel.js'), sheet = { modulus: 3.5e9, density: 720, poisson: .3, thickness: .016 }, D = 3.5e9 * .016 ** 3 / 12 / (1 - .09), per = Math.sqrt(720 * .016 / D);
  // Leissa, Vibration of Plates (NASA SP-160): omega a² sqrt(rho t / D) for clamped edges, a the first side. Rayleigh's method may only read high.
  for (const [a, b, m, n, published] of [[1, 1, 1, 1, 35.99], [1.5, 1, 1, 1, 60.77], [2, 1, 1, 1, 98.32], [2.5, 1, 1, 1, 147.8], [1, 1, 2, 1, 73.41], [1, 1, 2, 2, 108.27]]) { const value = 2 * PI * panel.frequency(a, b, sheet, true, m, n) * a * a * per; near(value, published, .01, `${a} x ${b}, mode ${m} ${n}`); assert.ok(value > published * .9995); }
  // Simply supported: strain energy D/2 of (curvature)² against kinetic energy, for w = sin sin, gives omega = sqrt(D / rho t) (kx² + ky²).
  near(2 * PI * panel.frequency(.3, .5, sheet, false, 2, 1), ((2 * PI / .3) ** 2 + (PI / .5) ** 2) / per, 1e-12);
  // One brace across the height halves that span on the two panels that have it.
  const [front, side, top] = panel.cabinet({ w: .3, h: .5, d: .4, braces: { w: 0, h: 1, d: 0 } }, sheet); near(front.high, panel.frequency(.3, .25, sheet, true), 1e-12); near(side.low, PI / 2 / per * (1 / .16 + 1 / .0625), 1e-12); near(top.low, PI / 2 / per * (1 / .09 + 1 / .16), 1e-12);
});

/* ---------- Driver values from an impedance curve ---------- */

const { freeAir, fitImpedance } = require('../assets/js/physics/impedance.js');
/* Impedance from the parts: coil resistance and inductances, and the motional term Bl² over the mechanical impedance of mass, spring and loss. The mass is free to choose. */
function coil({ re, fs, qms, qes, le, l2, r2 }, f, mass = .02) {
  const s = new C(0, 2 * PI * f), w0 = 2 * PI * fs, mech = s.times(mass).plus(w0 * mass / qms).plus(new C(w0 * w0 * mass).over(s)), eddy = l2 > 0 ? new C(1).over(new C(1).over(s.times(l2)).plus(1 / r2)) : new C(0);
  return new C(re).plus(s.times(le)).plus(eddy).plus(new C(w0 * mass * re / qes).over(mech));
}
const steps = (from, to, n) => Array.from({ length: n }, (_, i) => from * (to / from) ** (i / (n - 1)));
const traced = (d, freqs, phase = true) => freqs.map(f => { const z = coil(d, f); return { f, value: z.size, phase: phase ? z.angle * 180 / PI : null }; });

test('free-air impedance equals the driver built from its parts, and the infinite baffle', t => {
  let worst = 0, baffled = 0;
  for (const d of [{ re: 5.6, fs: 32, qms: 4.2, qes: .38, le: 6e-4, l2: 1e-3, r2: 9 }, { re: 3.1, fs: 2800, qms: .93, qes: 8.4, le: 1e-5, l2: 0, r2: 0 }, { re: 3.4, fs: 20, qms: 12, qes: .2, le: 0, l2: 5e-3, r2: 20 }]) for (const f of [1, d.fs * .7, d.fs, d.fs * 1.4, 1000, 20000]) {
    worst = Math.max(worst, offBy(freeAir(d, f), coil(d, f))); baffled = Math.max(baffled, offBy(freeAir(d, f), at(system({ kind: 'Infinite baffle' }, room, { ...d, sd: .02, mms: .02 }), f).impedance));
  }
  report(t, 'parts', worst); report(t, 'infinite baffle', baffled); assert.ok(worst < 1e-12); assert.ok(baffled < 1e-12);
});

test('impedance fit recovers drivers from 20 Hz to 3 kHz, with and without phase or a held Re', () => {
  for (const [fs, qms, qes] of [[22, 5, .3], [35, 12, .2], [60, 1.2, .9], [180, 6, .7], [700, 2, 1.5], [1500, 1.5, 2.5], [2900, 3, 4]]) {
    const re = 5.5, high = fs > 300, d = { re, fs, qms, qes, le: high ? 2e-5 : 5e-4, l2: high ? 4e-5 : 1e-3, r2: high ? 2 : 8 }, freqs = steps(fs / 10, 20000, 240);
    for (const [phase, hold] of [[true, {}], [false, {}], [true, { re }]]) { const fit = fitImpedance(traced(d, freqs, phase), hold); for (const k of ['re', 'fs', 'qms', 'qes']) near(fit[k], d[k], 1e-3, `${k} at ${fs} Hz, phase ${phase}`); assert.ok(fit.error < 1e-4); }
  }
});

test('impedance fit finds the resonance when inductance rises far above it', () => {
  const sub = { re: 3.4, fs: 22, qms: 5, qes: .5, le: 2e-3, l2: 5e-3, r2: 20 }, freqs = steps(5, 20000, 300), curve = traced(sub, freqs); assert.ok(curve.at(-1).value > 5 * Math.max(...curve.filter(r => r.f < 40).map(r => r.value))); near(fitImpedance(curve).fs, 22, 1e-3);
  const weak = { re: 6, fs: 500, qms: 1.5, qes: 4, le: 3e-4, l2: 5e-4, r2: 10 }; near(fitImpedance(traced(weak, freqs)).qes, 4, 1e-3); // a peak of a third above Re
});

test('a sealed box shows as a shifted driver and a vented box as a bad fit', () => {
  // One resonance is all a closed box without loss has: fs and both Q rise by sqrt(1 + Vas/V), and the curve cannot tell.
  const sealed = system({ volume: .02 }), k = Math.sqrt(1 + sealed.driver.vas / .02), freqs = steps(3, 3000, 160), read = sys => freqs.map(f => { const z = C.of(box.respond({ ...sys, reference: 50 }, f, 1).impedance); return { f, value: z.size, phase: z.angle * 180 / PI }; }), fit = fitImpedance(read(sealed));
  near(fit.fs, data.fs * k, 1e-3); near(fit.qes, data.qes * k, 1e-3); assert.ok(fit.error < 1e-4); assert.ok(fitImpedance(read(vented({ ql: 7 }))).error > .1);
});

/* Free-standing box against a different method: a point source radiating from a rigid box, solved in time on a staggered finite-difference grid with
   absorbing edges, its far field taken by a Kirchhoff integral over a closed surface around the box. No reciprocity and no boundary elements. Values at
   100 to 1000 Hz, c = 343.4 m/s, from three grids (5 to 8 mm for the cabinet, 4 to 7 mm for the panel, 12 to 25 mm for the large box) fitted with
   H = H0 + a h^(4/3) + b h^2; dropping the coarsest grid moves H0 by less than 0.06 dB and 0.6° for all sources but the back of the large box. The same
   solver matches the exact series for a rigid sphere, front and back, within 0.2 dB and 0.9° once extrapolated, with the steps its grid makes of a round surface. */
const { freeStanding } = require('../assets/js/physics/diffraction.js');
const wavenumber = f => 2 * PI * f / 343.4, hundreds = Array.from({ length: 10 }, (_, i) => 100 * (i + 1));
const cabinet = { w: .225, h: .423, d: .227 }, grid = {
  front: [[.4988, .1218], [.5365, .2762], [.6562, .4066], [.7914, .4529], [.8811, .4899], [1.0229, .5686], [1.2725, .5477], [1.4524, .3524], [1.474, .1389], [1.4205, -.0032]],
  low: [[.4987, .1073], [.5341, .2429], [.6424, .3491], [.7527, .3718], [.8029, .3887], [.8811, .4579], [1.0418, .4668], [1.1464, .3652], [1.1504, .2862], [1.1511, .2754]],
  rear: [[.412, -.2906], [.1682, -.4896], [-.1699, -.5064], [-.4542, -.291], [-.5298, .0589], [-.3605, .3722], [-.0346, .4775], [.2245, .3528], [.3332, .1632], [.3548, -.0164]],
  panel: [[.4994, .0858], [.5005, .1825], [.5133, .3005], [.5586, .4462], [.6713, .6092], [.8839, .7383], [1.1672, .7466], [1.4111, .6077], [1.5417, .4006], [1.5778, .2025]],
  large: [[.5945, .3519], [.912, .4043], [1.2078, .3761], [1.2451, .1281], [1.2591, .0381], [1.2437, -.1303], [1.031, -.2558], [.8814, -.0957], [.9339, .0395], [1.038, .0327]]
};
test('free-standing box equals a time-domain solution, in level and phase, front and back', t => {
  const [front, low, rear] = freeStanding(cabinet, [[[0, 0, 0]], [[.02, -.127, 0]], [[0, .127, -.227]]], wavenumber(1000)), [panel] = freeStanding({ w: .2, h: .34, d: .02 }, [[[0, 0, 0]]], wavenumber(1000)), [large] = freeStanding({ w: .6, h: 1.2, d: .5 }, [[[.1, .25, 0]]], wavenumber(1000));
  for (const [name, g, level, angle] of [['front', front, .25, 2], ['low', low, .3, 1.5], ['rear', rear, .2, 4.5], ['panel', panel, .35, 3.5], ['large', large, .45, 2]]) {
    let most = 0, turn = 0; hundreds.forEach((f, i) => { const r = C.of(g(wavenumber(f))).over(C.of(grid[name][i])); most = Math.max(most, Math.abs(20 * Math.log10(r.size))); turn = Math.max(turn, Math.abs(r.angle) * 180 / PI); });
    t.diagnostic(`${name}: ${most.toFixed(2)} dB, ${turn.toFixed(1)}°`); assert.ok(most < level, `${name}: ${most} dB`); assert.ok(turn < angle, `${name}: ${turn}°`);
  }
});

test('the inner resonances of a large box do not show', () => {
  // Another range puts the solved frequencies elsewhere, so a false resonance would move. The first ones of this box lie at 469 Hz and above.
  const size = { w: .6, h: 1.2, d: .5 }, at = [[[.1, .25, 0]], [[.15, -.35, -.5]]], element = .076, one = freeStanding(size, at, wavenumber(1000), element), other = freeStanding(size, at, wavenumber(1230), element);
  for (let f = 5; f <= 990; f += 1) one.forEach((g, i) => { const a = C.of(g(wavenumber(f))), b = C.of(other[i](wavenumber(f))); assert.ok(a.minus(b).size < .03, `${f} Hz, source ${i}: ${a.minus(b).size}`); });
});

test('a free-standing ported box adds cone and rear port with their own level and delay', () => {
  // The flows come from the solver, already checked above for the wall. Each is weighted with the time-domain values and summed here;
  // the second port, there to catch a mix-up of ports, takes the value of its own place from the boundary elements.
  const tube = length => ({ segments: [{ length, area: .0013, perimeter: .128 }], outerEnd: .013, innerEnd: .013 }), base = { ...vented({ ql: null }), ducts: [tube(.12), tube(.2)] }, k = f => 2 * PI * f / base.air.speed;
  const [cone, first, second, rest] = freeStanding(cabinet, [[[.02, -.127, 0]], [[0, .127, -.227]], [[0, 0, -.227]], [[0, 0, -.227]]], k(1010));
  hundreds.forEach((f, i) => {
    const r = box.respond({ ...base, space: { cone, rest, ports: [first, second] }, reference: 50 }, f, 2.83), wall = box.respond({ ...base, reference: 50 }, f, 2.83), [a, b] = r.portFlows.map(p => C.of(p.outer)), scale = 2 * PI * f * base.air.density / (2 * PI) / box.reference;
    const sum = C.of(r.coneFlow).times(C.of(grid.low[i])).plus(a.times(C.of(grid.rear[i]))).plus(b.times(C.of(second(k(f))))); within(r.spl, 20 * Math.log10(sum.size * scale), .35, `total at ${f} Hz`);
    within(r.splCone, 20 * Math.log10(C.of(r.coneFlow).times(C.of(grid.low[i])).size * scale), .3, `cone at ${f} Hz`); within(r.splWall, wall.spl, 1e-9);
  });
});

test('a published thin panel agrees within 1.3 dB from 400 Hz to 1 kHz', () => {
  // Skogberg (2006), figure 45, points 1 and 2, read off the plot again. 20 mm thickness assumed. Measured 1.3 m away: by the time-domain solver that adds 0.6 dB at 63 Hz and 0.1 to 0.4 dB from 400 to 600 Hz.
  const measured = [[400, 3.3, 2.9], [500, 6.2, 5.1], [600, 7.3, 6.1], [700, 9.5, 8.3], [800, 10.8, 9.8], [900, 10.2, 9.3], [1000, 9.7, 8.9]], [centre, below] = freeStanding({ w: .2, h: .34, d: .02 }, [[[0, 0, 0]], [[0, -.085, 0]]], wavenumber(1000));
  for (const [f, one, two] of measured) { within(20 * Math.log10(2 * C.of(centre(wavenumber(f))).size), one, 1.3, `centre, ${f} Hz`); within(20 * Math.log10(2 * C.of(below(wavenumber(f))).size), two, 1.3, `below, ${f} Hz`); }
});

/* Different drivers on one box and one voltage. Every single driver has its own current and velocity as unknowns; the wiring is written as mesh equations. */
const small1 = { fs: 45, re: 3.4, qms: 3.56, qes: .57, sd: .0094, mms: .02881, le: .34e-3 }, small2 = { fs: 85, re: 5.8, qms: 2.55, qes: .662, sd: .0035, mms: .00425, le: .0948e-3 };
function mixedSolve(sys, f, voltage) {
  const w = 2 * PI * f, a = sys.air, Cb = sys.volume * sys.compliance / (a.density * a.speed ** 2), each = sys.groups.flatMap((g, k) => Array.from({ length: g.count / g.series }, () => ({ d: g.driver, series: g.series, k }))), n = each.length, tubes = sys.ducts, w0 = 2 * PI * box.sweep(sys, { points: 2, quick: true }).system.reference;
  // Unknowns: string currents, velocities, source current, box pressure, port flows.
  const size = 2 * n + 2 + tubes.length, row = terms => { const x = Array(size).fill(0); for (const [k, v] of terms) x[k] = v; return x; }, I = 2 * n, P = I + 1, own = each.map((_, j) => j), Y = new C(sys.ql === null ? 0 : w0 * Cb / sys.ql).plus(new C(1).over(new C(sys.qa === null ? 0 : 1 / (w0 * Cb * sys.qa), -1 / (w * Cb))));
  const A = [...each.map(({ d, series }, j) => row([[I, sys.sourceResistance], [j, new C(d.re, w * d.le).times(series)], [n + j, series * d.bl]])), ...each.map(({ d }, j) => row([[j, d.bl], [n + j, new C(-d.rms, 1 / (w * d.cms) - w * d.mms)], [P, d.sd]])),
    row([[I, -1], ...own.map(j => [j, 1])]), row([[P, Y], ...each.map(({ d, series }, j) => [n + j, series * d.sd]), ...tubes.map((_, j) => [P + 1 + j, 1])]), ...tubes.map((t, j) => { const z = port.portResponse(t, w, a).impedance; return row([[P, 1], [P + 1 + j, new C(-z[0], -z[1])]]); })];
  const x = solve(A, [...Array(n).fill(voltage), ...Array(size - n).fill(0)]), first = sys.groups.map((_, k) => each.findIndex(e => e.k === k)); return { impedance: new C(voltage).over(x[I]), pressure: x[P], cones: first.map(j => ({ velocity: x[n + j], current: x[j] })), flow: each.reduce((sum, { d, series }, j) => sum.plus(x[n + j].times(series * d.sd)), new C(0)) };
}
test('different drivers in one box match a solve with every driver on its own, sealed and ported', t => {
  const [one, two] = [small1, small2].map(d => driver.solveDriver(d, room)), base = { air: room, volume: .0145, compliance: 1, ql: 7, qa: 40, qp: null, sourceResistance: .3, radiator: null, space: null }; let worst = 0;
  for (const more of [{ kind: 'Sealed', ducts: [] }, { kind: 'Ported', ducts: [tube(.02, .15)] }, { kind: 'Ported', ducts: [tube(.02, .15), tube(.015, .1)], qa: null }]) for (const groups of [[{ driver: one, count: 1, series: 1 }, { driver: two, count: 1, series: 1 }], [{ driver: one, count: 2, series: 2 }, { driver: two, count: 3, series: 1 }]]) for (const f of [15, 35, 50, 90, 200, 900]) {
    const sys = { ...base, ...more, groups }, a = box.sweep(sys, { from: f, to: f * 1.001, points: 2, quick: true }).rows[0], x = mixedSolve(sys, f, 2.83); worst = Math.max(worst, offBy(a.impedance, x.impedance), offBy(a.pressure, x.pressure), offBy(a.coneFlow, x.flow), ...a.cones.flatMap((c, k) => [offBy(c.velocity, x.cones[k].velocity), offBy(c.coilCurrent, x.cones[k].current)]));
    near(a.excursionPeak, Math.max(...x.cones.map(c => c.velocity.size)) * Math.SQRT2 / (2 * PI * f), 1e-9);
  }
  report(t, 'impedance, pressure, flows, every cone', worst); assert.ok(worst < 1e-9);
});
test('two groups of one driver are the same as two drivers of one kind, and one group as one driver', () => {
  const one = driver.solveDriver(small1, room), rest = { air: room, volume: .0145, compliance: 1, ql: 7, qa: 40, qp: null, sourceResistance: .3, radiator: null, space: null };
  for (const more of [{ kind: 'Ported', ducts: [tube(.02, .15)] }, { kind: 'Sealed', ducts: [] }, { kind: 'Infinite baffle', ducts: [] }]) for (const [parts, count] of [[[1, 1], 2], [[1], 1], [[2, 1], 3]]) {
    const a = box.sweep({ ...rest, ...more, groups: parts.map(count => ({ driver: one, count, series: 1 })) }, { points: 40 }), b = box.sweep({ ...rest, ...more, driver: one, count, series: 1 }, { points: 40 }); near(a.system.reference, b.system.reference, 1e-12);
    a.rows.forEach((r, i) => { const q = b.rows[i]; for (const k of ['spl', 'phase', 'excursionPeak', 'coilPower', 'inputPower', 'delay']) near(r[k], q[k], 1e-6, k); for (const c of r.cones) near(c.excursionPeak, q.excursionPeak, 1e-9); near(r.impedance[0], q.impedance[0], 1e-9); });
  }
});
test('what single drivers do adds up to the whole, and their impedances in parallel give that of the box', () => {
  const second = { ...driver.solveDriver({ ...data, fs: data.fs * 1.7, mms: data.mms ? data.mms * .4 : null, vas: data.vas ? data.vas * .5 : null }, room) }, one = driver.solveDriver(data, room), loss = [{ factor: 2, area: .001 }], duct = [tube(.02, .15)];
  for (const [name, sys] of Object.entries({
    one: system({ kind: 'Ported', ducts: duct, sourceResistance: .3 }), strings: system({ kind: 'Ported', ducts: duct, count: 4, series: 2, sourceResistance: .3, ql: 7 }), sealed: system({ count: 2, qa: 20 }),
    mixed: system({ kind: 'Ported', ducts: duct, ql: 7, sourceResistance: .3, losses: loss, groups: [{ driver: one, count: 2, series: 1 }, { driver: second, count: 1, series: 1 }] }), placed: system({ kind: 'Ported', ducts: duct, groups: [{ driver: one, count: 1, series: 1 }, { driver: second, count: 1, series: 1 }], space: { cones: [() => [.6, .1], () => [.5, -.2]], rest: () => [.4, 0], ports: [() => [.3, .1]] } })
  })) for (const f of [20, 45, 130, 600]) {
    const { system: ready } = box.sweep(sys, { points: 2, quick: true }), all = box.respond(ready, f, 2.83), groups = box.groupsOf(ready), parts = groups.map((_, i) => box.respond(ready, f, 2.83, i)), sum = key => parts.reduce(([a, b], p, i) => { const z = key(p); return [a + groups[i].count * z[0], b + groups[i].count * z[1]]; }, [0, 0]), same = (a, b, what) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6 * Math.hypot(...b), name + ' ' + f + ' ' + what);
    same(sum(p => p.far), all.far, 'sound'); if (ready.ducts.length) same(sum(p => p.portFlow), all.portFlow, 'port'); same(sum(p => p.coneFlow), all.coneFlow, 'cones');
    // Strings of drivers in series, all strings in parallel, behind the source resistance.
    const y = parts.reduce(([a, b], p, i) => { const [r, x] = p.impedance, k = groups[i].count / groups[i].series ** 2 / (r * r + x * x); return [a + k * r, b - k * x]; }, [0, 0]), m = y[0] ** 2 + y[1] ** 2; same([y[0] / m + ready.sourceResistance, -y[1] / m], all.impedance, 'impedance');
  }
});
