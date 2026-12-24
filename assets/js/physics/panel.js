/* Bending resonances of flat rectangular cabinet panels, SI units.
   Model: thin plate (Kirchhoff) of one uniform, isotropic material, in vacuum. Edges are either simply supported (free to turn; exact) or clamped
   (Warburton 1954, Rayleigh's method with beam functions; a little high, 0.4 % for the lowest mode of a square). Glued cabinet edges lie between the two.
   Not included: cutouts, mounted parts, the stiffness of enclosed air, glue joints that give, and how loud a panel is.
   A thin plate reads high once the panel is thicker than about a tenth of its shorter span. */
(function (root) {
  'use strict';
  /* Bending stiffness of a plate per unit width, N·m. */
  function stiffness({ modulus, thickness, poisson }) { return modulus * thickness ** 3 / (12 * (1 - poisson * poisson)); }
  /* Frequency in Hz of the mode with m and n half waves along sides a and b. material: { modulus Pa, density kg/m³, poisson, thickness m }. */
  function frequency(a, b, material, clamped, m = 1, n = 1) {
    const { modulus, density, poisson, thickness } = material;
    for (const x of [a, b, modulus, density, thickness]) if (!(x > 0 && x < Infinity)) throw RangeError('Panel size, thickness, stiffness and density must be positive.');
    if (!(poisson >= 0 && poisson < .5)) throw RangeError('Poisson\'s ratio must be from 0 to below 0.5.');
    const G = k => !clamped ? k : k === 1 ? 1.506 : k + .5, H = k => !clamped ? k * k : k === 1 ? 1.248 : (k + .5) ** 2 * (1 - 2 / ((k + .5) * Math.PI));
    return Math.PI / 2 * Math.sqrt(stiffness(material) / (density * thickness) * ((G(m) / a) ** 4 + (G(n) / b) ** 4 + 2 * H(m) * H(n) / (a * b) ** 2));
  }
  /* The panels of a box with interior sides w, h, d. braces { w, h, d }: rigid braces that divide that side into equal spans. low and high are the
     lowest resonance of one bay with simply supported and with clamped edges. */
  function cabinet({ w, h, d, braces = { w: 0, h: 0, d: 0 } }, material) {
    const span = { w: w / (braces.w + 1), h: h / (braces.h + 1), d: d / (braces.d + 1) };
    return [['Front and back', 'w', 'h'], ['Sides', 'd', 'h'], ['Top and bottom', 'w', 'd']].map(([name, p, q]) => {
      const a = span[p], b = span[q]; return { name, a, b, low: frequency(a, b, material, false), high: frequency(a, b, material, true), thick: material.thickness > Math.min(a, b) / 10 };
    });
  }
  const api = { stiffness, frequency, cabinet };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).panel = api;
})(globalThis);
