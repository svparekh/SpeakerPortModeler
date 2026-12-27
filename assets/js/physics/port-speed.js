/* How fast is fast in a port: Low, Moderate or High for each section. The limits are customary marks, not a calculation: 17 m/s is 5 % of the speed of sound, 10 m/s a cautious mark for quiet ports.
   A flow solution can raise a section, never lower it. Its limits for noise, 25 and 35 dB(A) at 1 m, are ours. Runs in Node. */
(function (root) {
  'use strict';
  const names = ['Low', 'Moderate', 'High'], speeds = [10, 17], levels = [25, 35], APART = 1.3; // the air counts as separated where the fastest is this many times the average
  const step = (x, limits) => limits.filter(l => x >= l).length;
  /* speed: peak average over the narrowest place, high: how much larger it can be, %. From a solution, at its own frequency and drive: local: fastest air, mean: average at the same moment and place, noise: dB(A); off, offLocal: their errors as text.
     → { level 0 to 2, may: the next level when the error reaches into it, why: what raised it } */
  function rate({ speed, high = 0, local = NaN, mean = NaN, noise = NaN, off = '', offLocal = '' }) {
    let level = step(speed, speeds), why = ''; const may = step(speed * (1 + high / 100), speeds);
    if (local > APART * mean && step(local, speeds) > level) { level = step(local, speeds); why = 'the air leaves the wall here and reaches ' + local.toFixed(0) + ' m/s' + (offLocal && ', ' + offLocal); }
    if (step(noise, levels) > level) { level = step(noise, levels); why = 'its estimated noise is ' + noise.toFixed(0) + ' dB(A) at 1 m' + (off && ', ' + off); }
    return { level, name: names[level], may: may > level ? names[may] : '', why };
  }
  const api = { names, speeds, levels, rate };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).portSpeed = api;
})(globalThis);
