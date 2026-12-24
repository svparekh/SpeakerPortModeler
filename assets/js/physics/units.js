/* Physical units. Physics modules take and return SI values; the UI converts at its edge with these functions.
   A dimension is a list of exponents of [kg, m, s, A, K]. Decibels are levels, not units, so they are not here. */
(function (root) {
  'use strict';
  const dim = (kg = 0, m = 0, s = 0, A = 0, K = 0) => [kg, m, s, A, K];
  const none = dim(), length = dim(0, 1), area = dim(0, 2), volume = dim(0, 3), mass = dim(1), frequency = dim(0, 0, -1), speed = dim(0, 1, -1), pressure = dim(1, -1, -2),
    voltage = dim(1, 2, -3, -1), current = dim(0, 0, 0, 1), resistance = dim(1, 2, -3, -2), power = dim(1, 2, -3), temperature = dim(0, 0, 0, 0, 1);
  /* unit: [size in SI, dimension, offset in SI] */
  const units = {
    '1': [1, none], '%': [.01, none], 'rad': [1, none], '°': [Math.PI / 180, none],
    'm': [1, length], 'cm': [.01, length], 'mm': [.001, length], 'in': [.0254, length], 'm²': [1, area], 'cm²': [1e-4, area], 'mm²': [1e-6, area],
    'm³': [1, volume], 'L': [.001, volume], 'ft³': [.0254 ** 3 * 1728, volume], 'kg': [1, mass], 'g': [.001, mass],
    'Hz': [1, frequency], 'kHz': [1000, frequency], 's': [1, dim(0, 0, 1)], 'ms': [.001, dim(0, 0, 1)], 'm/s': [1, speed], 'L/s': [.001, dim(0, 3, -1)],
    'Pa': [1, pressure], 'hPa': [100, pressure], 'kPa': [1000, pressure], 'GPa': [1e9, pressure], 'kg/m³': [1, dim(1, -3)], 'V': [1, voltage], 'A': [1, current], 'Ω': [1, resistance], 'W': [1, power],
    'H': [1, dim(1, 2, -2, -2)], 'mH': [.001, dim(1, 2, -2, -2)], 'T·m': [1, dim(1, 1, -2, -1)], 'N·s/m': [1, dim(1, 0, -1)], 'kg/s': [1, dim(1, 0, -1)], 'mm/N': [.001, dim(-1, 0, 2)], 'm/N': [1, dim(-1, 0, 2)],
    'K': [1, temperature], '°C': [1, temperature, 273.15], 'K/W': [1, dim(-1, -2, 3, 0, 1)]
  };
  function unit(name) { const u = Object.hasOwn(units, name) && units[name]; if (!u) throw Error('Unknown unit "' + name + '".'); return u; }
  const toSI = (value, name) => { const [size, , offset = 0] = unit(name); return value * size + offset; };
  const fromSI = (value, name) => { const [size, , offset = 0] = unit(name); return (value - offset) / size; };
  const same = (a, b) => unit(a)[1].every((x, i) => x === unit(b)[1][i]);
  /* Converts between units, or throws when they measure different things. */
  function convert(value, from, to) {
    if (!same(from, to)) throw Error('Cannot convert ' + from + ' to ' + to + ': they measure different quantities.');
    return fromSI(toSI(value, from), to);
  }
  /* Sinusoidal quantities are RMS or peak. The name of the function says which way it goes. */
  const rmsToPeak = x => x * Math.SQRT2, peakToRms = x => x / Math.SQRT2;
  const api = { units, toSI, fromSI, convert, same, rmsToPeak, peakToRms };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).units = api;
})(globalThis);
