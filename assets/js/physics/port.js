/* A port as an acoustic transmission line. A duct is { segments: [{ length, area, perimeter, inertia: from flareInertia, 1 if left out }] from the outside mouth inward,
   outerEnd, innerEnd: end corrections in m at each mouth, outerArea, innerArea: areas of the mouths, those of the end segments if left out, flanged: outside mouth in a baffle }. All values SI.
   Each short segment is a uniform tube with viscous and thermal boundary-layer losses (Kirchhoff's wide-tube limit), so mass, stiffness,
   pipe resonances and wall losses all come from the geometry. Assumes plane waves (mouth width well under half a wavelength), smooth walls,
   laminar boundary layers thinner than about a fiftieth of the port's diameter (wall attenuation is then about 1 % off, and 11 % at a tenth), and low air speed: flow separation, turbulence and noise are not modeled. */
(function (root) {
  'use strict';
  const { add, mul, scale, div, abs, sqrt, cosh, sinh } = typeof module === 'object' ? require('./complex.js') : root.SPM.complex;
  /* Air-mass factor of a stretch whose radius grows by slope per unit length. Air does not fill a flare in flat slices: it also has to move sideways.
     Second-order potential flow gives 1 + slope²/2 for gentle flares. The square root levels it off for steep ones and was fitted to 30 axisymmetric
     potential-flow solutions; on 32 others the end correction it gives was within 0.06 mouth radii, about 0.2 % in tuning. */
  function flareInertia(slope) { const x = slope * slope / 2; return 1 + x / Math.sqrt(1 + x); }
  /* Impedance at the inner end seen from the box, and what follows from it for a pressure of 1 Pa there. flows are the volume velocities per Pa
     at the segment boundaries, from the outside mouth inward, positive outward. */
  function portResponse(duct, w, air) {
    const { density: rho, speed: c, gamma, viscosity, prandtl } = air, layer = Math.sqrt(2 * viscosity / (rho * w)), first = duct.segments[0], last = duct.segments[duct.segments.length - 1];
    // Radiation at the outside mouth: the end correction's mass, and the resistance of a small source in half space, or in full space for a free end.
    let p = [rho * w * w / ((duct.flanged ? 2 : 4) * Math.PI * c), w * rho * duct.outerEnd / (duct.outerArea ?? first.area)], u = [1, 0]; const flows = [u], radiation = p[0];
    for (const s of duct.segments) {
      const f = layer * s.perimeter / (2 * s.area), g = f / Math.sqrt(prandtl);
      const series = div([0, w * rho * (s.inertia ?? 1) / s.area], [1 - f, f]), shunt = mul([0, w * s.area / (rho * c * c)], [1 + (gamma - 1) * g, -(gamma - 1) * g]);
      const k = scale(sqrt(mul(series, shunt)), s.length), z = sqrt(div(series, shunt)), ch = cosh(k), sh = sinh(k);
      [p, u] = [add(mul(ch, p), mul(mul(z, sh), u)), add(mul(ch, u), mul(div(sh, z), p))]; flows.push(u);
    }
    p = add(p, mul([0, w * rho * duct.innerEnd / (duct.innerArea ?? last.area)], u));
    return { impedance: div(p, u), inner: div(u, p), outer: div([1, 0], p), flows: flows.map(x => div(x, p)), radiation };
  }
  /* Effective length referred to an area, and the low-frequency acoustic mass (kg/m⁴) it stands for. */
  function portMass(duct, air) {
    const first = duct.segments[0], last = duct.segments[duct.segments.length - 1];
    return air.density * (duct.segments.reduce((sum, s) => sum + s.length * (s.inertia ?? 1) / s.area, 0) + duct.outerEnd / (duct.outerArea ?? first.area) + duct.innerEnd / (duct.innerArea ?? last.area));
  }
  /* Numbers that describe the oscillating flow at a peak speed (m/s): Mach, Reynolds on the hydraulic diameter, Reynolds on the boundary-layer
     thickness √(2ν/ω), and the peak-to-peak air stroke in hydraulic diameters. In smooth pipes oscillating boundary layers turn turbulent near a boundary-layer
     Reynolds number of 500–550 (Hino et al., JFM 75, 1976). None of these alone predicts audible noise. */
  function flowNumbers(peak, w, area, perimeter, air) {
    const nu = air.viscosity / air.density, D = 4 * area / perimeter, layer = Math.sqrt(2 * nu / w);
    return { peak, rms: peak / Math.SQRT2, mach: peak / air.speed, reynolds: peak * D / nu, layer, layerReynolds: peak * layer / nu, stroke: 2 * peak / (w * D), diameter: D };
  }
  /* Loss at high air speed, Δp = ½ρK|u|u with u in the narrowest place. For a swing of the flow with peak Q its share at the driving frequency is that of a resistance 8/(3π) · ½ρK·Q/S². The other way round it gives K from what a flow solution
     loses beyond the calm-air loss of portResponse. */
  const lossResistance = (K, area, peak, air) => 4 / (3 * Math.PI) * air.density * K * peak / area ** 2, lossFactor = (resistance, area, peak, air) => resistance / lossResistance(1, area, peak, air);
  const api = { flareInertia, portResponse, portMass, flowNumbers, lossResistance, lossFactor };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).port = api;
})(globalThis);
