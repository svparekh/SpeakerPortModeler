/* Wool, stuffing or foam in the box: what it does to the springiness of the air and how much of the motion it takes. SI units, except the layers, which are in mm like the build.
   Heat: air in narrow pores gives its heat to the fibers, so slow changes happen at constant temperature and the air is up to 1.4 times softer. Bulk modulus of Lafarge et al. (1997), with the warming of the fibers added.
   Drag: the flow resistivity σ of the material. Air that enters a layer meets it on the way, so deep inside it follows late and less. For a thin layer of thickness L and area A that is a resistance σL/(3A).
   The material stands still, and is the same throughout. Sources and checks: docs/ENGINEERING.md, "Damping material". */
(function (root) {
  'use strict';
  const { add, sub, mul, scale, inv, div, abs } = typeof module === 'object' ? require('./complex.js') : root.SPM.complex, rootOf = ([x, y]) => { const m = Math.hypot(x, y); return [Math.sqrt((m + x) / 2), Math.sign(y) * Math.sqrt((m - x) / 2)]; };
  /* at: resistivity in Pa·s/m² at a density in kg/m³; it grows with the density to the power. range: densities measured. fiber: thickness in m. solid: density of the fiber itself. heat: J/(kg·K). */
  const materials = {
    Wool: { at: [30, 7500], power: 1.404, range: [25, 40], fiber: 28e-6, solid: 1310, heat: 1200 },
    'Polyester stuffing': { at: [20, 5730], power: 1.565, range: [17, 46], fiber: 15.94e-6, solid: 1142, heat: 1030 },
    Foam: { at: [40, 3800], power: 1.424, range: [40, 80], fiber: 24e-6, solid: 1200, heat: 1800 }
  }, custom = { solid: 1300, heat: 1200 }; // these two hardly matter: the fibers hold many times the heat of the air
  const walls = ['Back', 'Front', 'Left', 'Right', 'Top', 'Bottom'], places = ['Share of the box', 'Lined walls'];
  const defaults = () => ({ material: 'None', density: 30, resistivity: null, fiber: null, place: places[0], share: 30, thickness: 25, ...Object.fromEntries(walls.map(w => ['on' + w, w !== 'Front'])) });
  const limits = { density: [1, 300], resistivity: [1, 1e6], fiber: [1, 200], share: [1, 100], thickness: [1, 1000] }, options = { material: ['None', ...Object.keys(materials), 'Custom'], place: places };
  /* { density, resistivity, fiber, solid, heat } of the entered material, or null without one or with a value missing. */
  function propertiesOf({ material, density, resistivity, fiber }) {
    if (material === 'None') return null; if (material === 'Custom') return resistivity === null || fiber === null ? null : { density, resistivity, fiber: fiber * 1e-6, ...custom };
    const m = materials[material]; return { density, resistivity: m.at[1] * (density / m.at[0]) ** m.power, fiber: m.fiber, solid: m.solid, heat: m.heat };
  }
  /* Where the material lies: boxes { lo, hi, depth, area } in mm inside the walls, none over another. inner: { lo, hi }, with z back from the front. A share of the box lies at the back. */
  function layersOf(damping, inner) {
    const lo = [...inner.lo], hi = [...inner.hi], out = [], lay = (wall, thick) => {
      const k = { Left: 0, Right: 0, Top: 1, Bottom: 1, Front: 2, Back: 2 }[wall], high = ['Right', 'Top', 'Back'].includes(wall), depth = Math.min(thick, hi[k] - lo[k]); if (!(depth > 0)) return; const a = [...lo], b = [...hi];
      if (high) a[k] = hi[k] = b[k] - depth; else b[k] = lo[k] = a[k] + depth; out.push({ lo: a, hi: b, depth, area: [0, 1, 2].reduce((A, i) => i === k ? A : A * (b[i] - a[i]), 1) });
    };
    if (damping.place === places[0]) lay('Back', damping.share / 100 * (hi[2] - lo[2])); else for (const w of walls) if (damping['on' + w]) lay(w, damping.thickness); return out;
  }
  /* Static thermal permeability around parallel fibers of radius a, porosity φ: steady heat flow from evenly heated air to a fiber in its share of the air. */
  function thermalPermeability(porosity, a) { const b2 = a * a / (1 - porosity), D = b2 - a * a; return porosity * 2 / D * (b2 / 2 * (b2 / 4 * Math.log(b2 / (a * a)) - D / 4) - D * D / 16); }
  /* Compliance of the air in the material over that of the same space without it, complex as [a, −b]: b is the part lost. */
  function softness({ density, fiber, solid, heat }, air, w) {
    const porosity = 1 - density / solid, a = fiber / 2, k = thermalPermeability(porosity, a), wide = porosity * a / (1 - porosity), spread = air.viscosity / air.density / air.prandtl; // wide: thermal characteristic length, spread: thermal diffusivity
    // Θ: how much of the warming of free air is left beside fibers of constant temperature. 1/Θ = 1 − iX √(1 + iY).
    const X = porosity * spread / (k * w), Y = 4 * k * k * w / (spread * wide * wide * porosity * porosity), left = inv(sub([1, 0], mul([0, X], rootOf([1, Y]))));
    // The fibers take the heat that the air gives off and warm up by the share S; the air then ends at S + Θ(1 − S).
    const held = density * heat / (porosity * air.gamma / (air.gamma - 1) * air.pressure / air.temperature), given = sub([1, 0], left), S = div(given, add([held, 0], given)), warm = add(S, mul(left, sub([1, 0], S)));
    return scale(sub([air.gamma, 0], scale(warm, air.gamma - 1)), porosity);
  }
  /* The whole box at one frequency (Hz): { compliance: over that of the empty box, qa: its loss factor there }. filling: { properties, layers, inner }, volume: net, m³. What ports, speakers and areas take up counts as spread evenly. */
  function effect({ properties, layers, inner }, volume, air, f) {
    const w = 2 * Math.PI * f, all = [0, 1, 2].reduce((v, k) => v * (inner.hi[k] - inner.lo[k]), 1), soft = softness(properties, air, w); let filled = 0, y = [0, 0];
    // Air spaces side by side, each by its share of the compliance. In a layer the pressure falls toward the wall: tanh(g)/g of its air follows, with g² = iωσL²/K.
    for (const { depth, area } of layers) { const share = depth * area / all, g = rootOf(mul([0, w * properties.resistivity * (depth / 1000) ** 2 / (air.density * air.speed ** 2)], soft)), e = scale([Math.cos(2 * g[1]), -Math.sin(2 * g[1])], Math.exp(-2 * g[0])); filled += share; y = add(y, scale(mul(soft, abs(g) < 1e-6 ? [1, 0] : div(div(sub([1, 0], e), add([1, 0], e)), g)), share)); }
    y = add(y, [1 - filled, 0]); const size = y[0] * y[0] + y[1] * y[1]; // as a compliance with a resistance in series
    return { compliance: Math.max(1, size / y[0]), qa: y[1] ? -y[0] / y[1] : Infinity }; // coarse fibers at a high frequency take up more room than they soften; the box model starts at 1
  }
  /* The same at the frequency where the box itself resonates, which depends on it. tune(compliance): that frequency. given: a compliance entered by hand, or null. */
  function settle(filling, volume, air, tune, given = null) {
    let f = tune(given ?? 1), r = effect(filling, volume, air, f); for (let i = 0; i < 60 && given === null; i++) { const next = tune(r.compliance), same = Math.abs(next / f - 1) < 1e-14; f = next; r = effect(filling, volume, air, f); if (same) break; }
    return { compliance: given ?? r.compliance, qa: r.qa, f };
  }
  const api = { materials, walls, places, defaults, limits, options, propertiesOf, layersOf, thermalPermeability, softness, effect, settle };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).damping = api;
})(globalThis);
