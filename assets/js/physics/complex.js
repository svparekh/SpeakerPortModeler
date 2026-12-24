/* Complex numbers as [real, imaginary]. Phasors use e^(+jωt). */
(function (root) {
  'use strict';
  const add = (...xs) => { let a = 0, b = 0; for (const x of xs) { a += x[0]; b += x[1]; } return [a, b]; };
  const sub = (x, y) => [x[0] - y[0], x[1] - y[1]], mul = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]], scale = (x, k) => [x[0] * k, x[1] * k];
  const inv = x => { const d = x[0] * x[0] + x[1] * x[1]; return [x[0] / d, -x[1] / d]; }, div = (x, y) => mul(x, inv(y));
  const abs = x => Math.hypot(x[0], x[1]), arg = x => Math.atan2(x[1], x[0]);
  const sqrt = x => { const r = abs(x), a = Math.sqrt((r + x[0]) / 2), b = Math.sqrt(Math.max(0, r - x[0]) / 2); return [a, x[1] < 0 ? -b : b]; };
  const cosh = x => [Math.cosh(x[0]) * Math.cos(x[1]), Math.sinh(x[0]) * Math.sin(x[1])], sinh = x => [Math.sinh(x[0]) * Math.cos(x[1]), Math.cosh(x[0]) * Math.sin(x[1])];
  const api = { add, sub, mul, scale, inv, div, abs, arg, sqrt, cosh, sinh };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).complex = api;
})(globalThis);
