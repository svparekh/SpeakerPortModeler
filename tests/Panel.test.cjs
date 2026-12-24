/* Panel resonances against exact and published plate solutions. */
const test = require('node:test'), assert = require('node:assert/strict'), { stiffness, frequency, cabinet } = require('../assets/js/physics/panel.js');
const near = (a, b, e) => assert.ok(Math.abs(a / b - 1) <= e, `${a} is not within ${e} of ${b}`), board = { modulus: 4e9, density: 750, poisson: .3, thickness: .018 };
/* The usual frequency parameter λ = ω a² √(ρt/D). */
const lambda = (a, b, clamped, m, n) => 2 * Math.PI * frequency(a, b, board, clamped, m, n) * a * a * Math.sqrt(board.density * board.thickness / stiffness(board));
test('simply supported plates match the exact solution', () => {
  near(stiffness(board), 4e9 * 5.832e-6 / 10.92, 1e-12); // 0.018³ = 5.832e-6, 12(1 − 0.3²) = 10.92
  near(lambda(.4, .4, false, 1, 1), 2 * Math.PI ** 2, 1e-12); near(lambda(.4, .2, false, 2, 1), 8 * Math.PI ** 2, 1e-12);
});
test('clamped plates match a separate finite-difference solution within 1 percent', () => {
  // Lowest eigenvalue of the plate equation by inverse iteration on a grid; error falls with h², so two grids are extrapolated.
  const solve = (ratio, n) => {
    const h = 1 / n, nx = n - 1, ny = Math.round(ratio * n) - 1, N = nx * ny, W = 2 * nx, band = Array.from({ length: N }, () => new Float64Array(W + 1)), at = (i, j) => j * nx + i;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const p = at(i, j), put = (x, y, v) => { if (x >= 0 && y >= 0 && x < nx && y < ny && at(x, y) <= p) band[p][p - at(x, y)] += v; };
      put(i, j, 20 + (i === 0) + (i === nx - 1) + (j === 0) + (j === ny - 1)); // a clamped edge mirrors the outside point
      for (const [x, y, v] of [[1, 0, -8], [0, 1, -8], [1, 1, 2], [1, -1, 2], [2, 0, 1], [0, 2, 1]]) { put(i + x, j + y, v); put(i - x, j - y, v); }
    }
    for (let p = 0; p < N; p++) for (let q = Math.max(0, p - W); q <= p; q++) { let s = band[p][p - q]; for (let k = Math.max(0, p - W); k < q; k++) if (q - k <= W) s -= band[p][p - k] * band[q][q - k]; band[p][p - q] = p === q ? Math.sqrt(s) : s / band[q][0]; }
    let v = new Float64Array(N).fill(1), mu = 0;
    for (let it = 0; it < 30; it++) {
      const y = Float64Array.from(v); for (let p = 0; p < N; p++) { for (let q = Math.max(0, p - W); q < p; q++) y[p] -= band[p][p - q] * y[q]; y[p] /= band[p][0]; }
      for (let p = N - 1; p >= 0; p--) { for (let q = p + 1; q <= Math.min(N - 1, p + W); q++) y[p] -= band[q][q - p] * y[q]; y[p] /= band[p][0]; }
      mu = Math.hypot(...y) / Math.hypot(...v); const size = Math.hypot(...y); v = y.map(x => x / size);
    }
    return Math.sqrt(1 / mu) / h ** 2;
  };
  for (const ratio of [1, 1.5, 2]) { const a = solve(ratio, 12), b = solve(ratio, 24), exact = (4 * b - a) / 3; near(lambda(.3, .3 * ratio, true), exact, .01); }
});
test('a cabinet uses the right spans, and braces divide them', () => {
  const plain = cabinet({ w: .2, h: .4, d: .3 }, board), braced = cabinet({ w: .2, h: .4, d: .3, braces: { w: 0, h: 1, d: 0 } }, board);
  assert.deepEqual(plain.map(p => [p.a, p.b]), [[.2, .4], [.3, .4], [.2, .3]]); near(braced[0].low, frequency(.2, .2, board, false), 1e-12); assert.equal(braced[2].low, plain[2].low); assert.ok(plain.every(p => p.high > p.low));
  assert.equal(plain[0].thick, false); assert.equal(cabinet({ w: .1, h: .4, d: .3 }, board)[0].thick, true);
  assert.throws(() => frequency(0, 1, board, true), RangeError); assert.throws(() => frequency(1, 1, { ...board, poisson: .5 }, true), RangeError);
});
