/* Properties of moist air. Inputs: temperature (K), pressure (Pa), relative humidity (0–1). Model: ideal-gas mixture of dry air and
   water vapour. Near sea-level pressure, density is within 0.1 % of CIPM-2007 (0–50 °C) and
   sound speed within 0.1 % of Cramer (1993) over its 0–30 °C range. Viscosity is Sutherland's law for dry air; humidity lowers it by about 1 % at most at room temperature. */
(function (root) {
  'use strict';
  const R = 8.314462618, dryMass = .0289655, vapourMass = .01801528;
  /* Saturation pressure of water in Pa: Buck (1981), as revised in 1996. */
  function saturation(T) { const t = T - 273.15; return 611.21 * Math.exp((18.678 - t / 234.5) * t / (257.14 + t)); }
  function air({ temperature: T = 293.15, pressure: P = 101325, humidity = .5 } = {}) {
    if (!(T >= 233.149 && T <= 333.15)) throw RangeError('Air temperature must be between −40 and 60 °C.');
    if (!(P >= 50000 && P <= 110000)) throw RangeError('Air pressure must be between 500 and 1100 hPa.');
    if (!(humidity >= 0 && humidity <= 1)) throw RangeError('Relative humidity must be between 0 and 100 %.');
    const x = humidity * saturation(T) / P, mass = dryMass * (1 - x) + vapourMass * x, cp = 3.5 * (1 - x) + 4.04 * x; // molar heat capacities in units of R
    const gamma = cp / (cp - 1), density = P * mass / (R * T), viscosity = 1.716e-5 * (T / 273.15) ** 1.5 * (273.15 + 110.4) / (T + 110.4);
    return { temperature: T, pressure: P, humidity, density, speed: Math.sqrt(gamma * R * T / mass), gamma, viscosity, prandtl: .71 };
  }
  const api = { air, saturation };
  if (typeof module === 'object') module.exports = api; else Object.assign(root.SPM ||= {}, api);
})(globalThis);
