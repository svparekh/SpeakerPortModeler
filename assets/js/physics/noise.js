/* Noise of the air moving through a port, estimated from a flow solution. Not calculated from first principles: measured laws for steady flow in a 2-inch pipe are applied to each moment of the cycle.
   Source: C. G. Gordon, "A study of exhaust noise as it relates to the turbofan engine", NASA SP-189 (1968), 19690002231. Two kinds of source at each end of a port:
   - separation, where the fastest air at a place is faster than the average there: W = k Δp³D²/(ρ²c³), k = 2.5e-4, with Δp the pressure lost when that jet slows down, ½ρ(fastest − average)²; spectrum of his figure 11;
   - the edge the air leaves by: W = ρD²(A U⁶/c³ + B U⁸/c⁵), A and B read from his figure 4 for a plain pipe.
   His pipe carried 50 to 300 m/s; ports carry less, so the laws are used below the range they were measured in. The resonances of the port come from port.js. SI units. */
(function (root) {
  'use strict';
  const node = typeof module === 'object', { add, div, abs } = node ? require('./complex.js') : root.SPM.complex, port = node ? require('./port.js') : root.SPM.port;
  const LOSS = 2.5e-4, SIXTH = 6.4e-6, EIGHTH = 2e-5;
  // Figure 11: Strouhal number, and power in an octave as 10 log k′. Read from the drawing to about 1 dB.
  const SHAPE = [[.036, -58], [.047, -54.5], [.08, -50], [.1, -48], [.15, -44.7], [.3, -44.7], [.38, -46], [.6, -48.5], [.78, -51], [1.2, -53], [1.5, -54.5], [2, -56.5], [2.6, -59], [3.1, -60.5], [5.2, -63]].map(([s, l]) => [Math.log10(s), l]);
  /* Share per octave of a source at a Strouhal number. Beyond the measured range the last slope goes on. */
  function shape(s) { const x = Math.log10(s); let i = 1; while (i < SHAPE.length - 1 && SHAPE[i][0] < x) i++; const [a, b] = [SHAPE[i - 1], SHAPE[i]]; return 10 ** ((a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])) / 10); }
  const WHOLE = (() => { let sum = 0; for (let x = -3; x < 2; x += .01) sum += shape(10 ** x) * .01 / Math.log10(2); return sum; })(); // of all octaves together, without the growth above the cutoff
  /* Middle frequencies of third octaves, base ten. */
  const thirds = (from, to) => { const out = []; for (let n = Math.ceil(10 * Math.log10(from) - 1e-9); n <= 10 * Math.log10(to) + 1e-9; n++) out.push(10 ** (n / 10)); return out; };
  /* A-weighting in dB, from the formula of IEC 61672. */
  function weighting(f) { const q = f * f, R = 12194 ** 2 * q * q / ((q + 20.6 ** 2) * Math.sqrt((q + 107.7 ** 2) * (q + 737.9 ** 2)) * (q + 12194 ** 2)); return 20 * Math.log10(R) + 2; }
  /* First cross mode of the bore: plane waves end here, and so does the estimate. */
  const cutoff = (area, air) => 1.8412 * air.speed / (2 * Math.PI * Math.sqrt(area / Math.PI));
  /* How much more a source radiates from this port than from an endless pipe, for a source at the outside or inside end. Average over a third octave, power ratio. */
  function gains(duct, area, f, air) {
    const turned = { segments: duct.segments.slice().reverse(), outerEnd: duct.innerEnd, innerEnd: duct.outerEnd, outerArea: duct.innerArea, innerArea: duct.outerArea, flanged: false }, wave = air.density * air.speed / area, n = 24; let outer = 0, inner = 0;
    for (let i = 0; i < n; i++) { const w = 2 * Math.PI * f * 10 ** (((i + .5) / n - .5) / 10), out = port.portResponse(duct, w, air), back = port.portResponse(turned, w, air), free = end => [wave + out.radiation, w * air.density * end]; outer += abs(div(free(duct.outerEnd / (duct.outerArea ?? area)), add(back.impedance, [out.radiation, 0]))) ** 2 / n; inner += (abs(div(free(duct.innerEnd / (duct.innerArea ?? area)), add(out.impedance, [back.radiation, 0]))) * abs(div(out.outer, out.inner))) ** 2 / n; }
    return { outer, inner };
  }
  /* Sources of one moment. speeds: fastest air in evenly spaced stretches from the outside end inward, m/s; areas: of the port there; flow: outward, m³/s. → [{ end: 'outer' | 'inner', kind: 'edge' | 'separation', speed, width, scale: W before the constant, bin }] */
  function sources(speeds, areas, flow, air) {
    const { density: rho, speed: c } = air, n = speeds.length, out = [], leaves = flow > 0 ? 0 : n - 1, U = speeds[leaves], Q = Math.abs(flow); if (!Q) return out;
    const jet = Math.min(areas[leaves], Q / Math.max(U, 1e-9)); out.push({ end: flow > 0 ? 'outer' : 'inner', kind: 'edge', speed: U, width: Math.sqrt(4 * jet / Math.PI), bin: leaves });
    for (const [end, from, to] of [['outer', 0, n >> 1], ['inner', n >> 1, n]]) { let most = 0, best = null; for (let i = from; i < to; i++) { const excess = Math.max(0, speeds[i] - Q / areas[i]), D = Math.sqrt(4 * areas[i] / Math.PI), size = excess ** 6 * D * D; if (size > most) { most = size; best = { end, kind: 'separation', speed: speeds[i], excess, width: D, wake: Math.max(.1 * D, D - Math.sqrt(4 * Q / speeds[i] / Math.PI)), bin: i }; } } if (best) out.push(best); }
    return out.map(s => ({ ...s, edge6: s.kind === 'edge' ? SIXTH * rho * s.speed ** 6 * s.width ** 2 / c ** 3 : 0, edge8: s.kind === 'edge' ? EIGHTH * rho * s.speed ** 8 * s.width ** 2 / c ** 5 : 0, loss: s.kind === 'separation' ? (.5 * rho * s.excess ** 2) ** 3 * s.width ** 2 / (rho * rho * c ** 3) : 0 }));
  }
  /* Radiated power per third octave over a cycle, watt. moments: [{ speeds, flow }]; factor: on all speeds, for another drive level. → { bands, power: [W], ends: { outer, inner }, places: A-weighted power per stretch } */
  function radiated({ moments, areas, duct, area, air, factor = 1, lowest = 100, gain = null }) {
    const top = cutoff(area, air), bands = thirds(lowest, top), g = gain ?? bands.map(f => gains(duct, area, f, air)), power = bands.map(() => 0), ends = { outer: 0, inner: 0 }, kinds = { edge: 0, separation: 0 }, places = areas.map(() => 0);
    for (const m of moments) for (const s of sources(factor === 1 ? m.speeds : Array.from(m.speeds, v => v * factor), areas, m.flow * factor, air)) bands.forEach((f, i) => {
      const part = shape(f * (s.wake ?? s.width) / s.speed) / 3, W = (s.kind === 'separation' ? s.loss * part * (1 + (f / top) ** 2) : (s.edge6 + s.edge8) * part / WHOLE) * g[i][s.end] / moments.length; power[i] += W; ends[s.end] += W; kinds[s.kind] += W; places[s.bin] += W * 10 ** (weighting(f) / 10);
    });
    return { bands, power, ends, kinds, places, gain: g };
  }
  /* Fastest air per stretch, with stretches too short to hold a grid cell filled from the next one that does. */
  function filled(peaks) { const seen = peaks[0].map((_, b) => +peaks.some(row => row[b] > 0)), at = Array.from(seen, (_, b) => { for (let d = 0; d < seen.length; d++) { if (seen[b - d]) return b - d; if (seen[b + d]) return b + d; } return b; }); return peaks.map(row => Float64Array.from(at, b => row[b])); }
  /* All ports of a flow solution: one result of radiated() each, with their sum in power. ports: [{ areas per stretch, duct, area: of the throat }] in SI. */
  function ofSolution({ peaks, flows }, ports, air, { factor = 1, gains: known = [] } = {}) { return ports.map((p, i) => { const speeds = filled(peaks[i]); return radiated({ ...p, air, factor, gain: known[i] ?? null, moments: speeds.map((s, k) => ({ speeds: s, flow: flows[i][k] })) }); }); }
  /* Pressure level at a distance, dB re 20 µPa, for sound spreading over a solid angle: 2π from a port in a large wall, 4π in the open. */
  const level = (W, air, angle = 2 * Math.PI, r = 1) => 10 * Math.log10(Math.max(1e-30, W) * air.density * air.speed / (angle * r * r) / 4e-10);
  /* Sum with the ear's weighting: dB(A). */
  const heard = (bands, power, air, angle) => level(power.reduce((sum, W, i) => sum + W * 10 ** (weighting(bands[i]) / 10), 0), air, angle);
  const api = { LOSS, shape, thirds, weighting, cutoff, gains, sources, radiated, level, heard, filled, ofSolution };
  if (node) module.exports = api; else (root.SPM ||= {}).noise = api;
})(globalThis);
