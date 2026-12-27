/* Coupled driver, enclosure and ports at small signal. All values SI; voltage in is RMS and every output phasor is RMS unless its name says peak.
   system: { air, driver: from solveDriver, count, series, kind: 'Ported' | 'Sealed' | 'Passive radiator' | 'Infinite baffle', volume, compliance: factor on the box
   compliance for filling (1 = none), ducts, ql, qa: loss factors at the tuning (null = lossless), qp: extra port loss (null = only what the port model
   computes), losses: [{ factor: K on the speed in the narrowest place, area: there }] one per port, for high air speed (left out = none), sourceResistance, radiator: from solveRadiator, for a passive radiator box, space: null for a
   speaker flush in an infinite wall, or for a free-standing one { cone, ports: one each, rest }, functions of the wavenumber from diffraction.js }. count identical drivers share one box; series of them are in series in each parallel string.
   Assumes uniform box pressure (box dimensions well under a quarter wavelength) and a listener far away on axis. The air load
   beyond the mass in Mms, cone breakup, the acoustic coupling between cone and port, and, in an infinite wall, the path difference between cone and port are left out. */
(function (root) {
  'use strict';
  const node = typeof module === 'object', { add, sub, mul, scale, inv, div, abs, arg } = node ? require('./complex.js') : root.SPM.complex;
  const { electrical, mechanical } = node ? require('./driver.js') : root.SPM.driver, { portResponse, portMass, flowNumbers, lossResistance } = node ? require('./port.js') : root.SPM.port;
  const reference = 2e-5;
  /* Low-frequency tuning, cone blocked: box compliance against the port masses in parallel, or the passive radiators on the stiffness of the box
     and their own suspension together. */
  function tuning(system) {
    if (system.kind === 'Passive radiator') { const { air, radiator: r } = system, box = air.density * air.speed ** 2 / (system.volume * system.compliance); return Math.sqrt((r.count * r.sd ** 2 * box + 1 / r.cms) / r.mms) / (2 * Math.PI); }
    if (system.kind !== 'Ported' || !system.ducts.length) return null;
    const { air } = system, C = system.volume * system.compliance / (air.density * air.speed ** 2), M = 1 / system.ducts.reduce((sum, d) => sum + 1 / portMass(d, air), 0);
    return 1 / (2 * Math.PI * Math.sqrt(M * C));
  }
  /* Closed-box resonance and total Q. The source resistance adds to each coil's; the box losses are left out. */
  function closedBox(system) {
    const d = system.driver, ratio = system.count * d.vas / (system.volume * system.compliance), k = Math.sqrt(1 + ratio);
    const parallel = system.count / system.series, qes = d.qes * (1 + system.sourceResistance * parallel / system.series / d.re);
    return { fc: d.fs * k, qtc: k * d.qms * qes / (d.qms + qes), ratio };
  }
  function check(system) {
    const fail = why => { throw RangeError(why); }, { kind, volume, compliance, count, series, ql, qa, qp } = system;
    if (!['Ported', 'Sealed', 'Passive radiator', 'Infinite baffle'].includes(kind)) fail('Unknown enclosure type.');
    if (kind !== 'Infinite baffle' && !(volume > 0)) fail('Net volume must be positive.');
    if (!(compliance >= 1 && compliance <= 1.4)) fail('The filling factor must be between 1 and 1.4, the isothermal limit.');
    if (!(Number.isInteger(count) && count > 0 && Number.isInteger(series) && series > 0 && count % series === 0)) fail('The number of drivers must be a multiple of the number in series.');
    for (const q of [ql, qa, qp]) if (q !== null && !(q > 0)) fail('Loss factors must be positive.');
    if (!(system.sourceResistance >= 0 && system.sourceResistance < Infinity)) fail('The source resistance must be zero or more.');
    if (kind === 'Ported' && !system.ducts.length) fail('A ported box needs a port.');
    if (system.ducts.some(d => !d.segments.length)) fail('A port needs some length: give it a straight part or a flare.');
    for (const d of system.ducts) if ( !(d.outerEnd >= 0 && d.innerEnd >= 0) || !d.segments.every(s => s.length >= 0 && s.length < Infinity && s.area > 0 && s.perimeter > 0)) fail('Port lengths must be zero or more, and port sizes positive.');
  }
  /* The response at one frequency (Hz) and RMS voltage across the whole driver group and source resistance. */
  function respond(system, f, voltage) {
    if (system.kind !== 'Ported' || !system.losses?.some(l => l.factor > 0)) return linear(system, f, voltage, []);
    // The loss grows with the flow it slows down: repeated until both agree. The middle of old and new, by ratio, keeps it from jumping to and fro.
    let more = system.losses.map(() => 0), r = null, off = Infinity;
    for (let i = 0; i < 80 && off > 1e-7; i++) {
      r = linear(system, f, voltage, more); const next = system.losses.map((l, k) => lossResistance(l.factor, l.area, Math.SQRT2 * abs(r.portFlows[k].inner), system.air));
      off = Math.max(...next.map((x, k) => x ? Math.abs(more[k] / x - 1) : 0)); more = next.map((x, k) => more[k] && x ? Math.sqrt(more[k] * x) : x);
    }
    return { ...r, settled: off <= 1e-7 };
  }
  function linear(system, f, voltage, more) {
    const { air, driver: d, count, series, kind } = system, w = 2 * Math.PI * f, rho = air.density, parallel = count / series;
    let box = [0, 0], boxFlow = [1, 0], ports = [], leak = [0, 0], passive = null;
    if (kind !== 'Infinite baffle') {
      const C = system.volume * system.compliance / (rho * air.speed ** 2), w0 = 2 * Math.PI * system.reference;
      // Absorption is a resistance in series with the compliance, leakage one across the box.
      const spring = [system.qa === null ? 0 : 1 / (w0 * C * system.qa), -1 / (w * C)]; leak = [system.ql === null ? 0 : w0 * C / system.ql, 0];
      if (kind === 'Ported') ports = system.ducts.map((duct, i) => {
        const r = portResponse(duct, w, air); if (system.qp === null && !more[i]) return { ...r, seen: r.impedance, extra: 0 };
        const extra = (system.qp === null ? 0 : w0 * portMass(duct, air) / system.qp) + (more[i] || 0); return { ...r, seen: add(r.impedance, [extra, 0]), extra };
      });
      if (kind === 'Passive radiator') passive = scale(inv(mechanical(system.radiator, w)), system.radiator.count * system.radiator.sd ** 2); // admittance of all of them
      box = inv(add(inv(spring), leak, passive ?? [0, 0], ...ports.map(p => inv(p.seen))));
    }
    const Ze = electrical(d, w), Zm = add(mechanical(d, w), scale(box, count * d.sd ** 2)), motional = scale(inv(Zm), d.bl ** 2), coil = add(Ze, motional);
    const total = add(scale(coil, series / parallel), [system.sourceResistance, 0]), current = scale(inv(total), voltage), coilCurrent = scale(current, 1 / parallel);
    const velocity = scale(div(coilCurrent, Zm), d.bl), coneFlow = scale(velocity, count * d.sd), pressure = scale(mul(box, coneFlow), -1);
    const portFlows = ports.map(p => { // per Pa at the port's own inner end, which the extra loss separates from the box
      const inside = mul(pressure, div(p.impedance, p.seen)); return { inner: mul(inside, p.inner), outer: mul(inside, p.outer), along: p.flows.map(x => mul(inside, x)), radiation: p.radiation, extra: p.extra };
    });
    // What the box opening puts out: air from the ports or motion of the passive radiators.
    const portFlow = passive ? mul(pressure, passive) : add([0, 0], ...portFlows.map(p => p.outer)), leakFlow = mul(pressure, leak), flow = add(coneFlow, portFlow, leakFlow);
    const at1m = scale([0, 1], w * rho / (2 * Math.PI)), wall = mul(at1m, flow), { space } = system, k = w / air.speed; // wall: heard with everything flush in an infinite wall
    const step = space ? space.cone(k) : [1, 0], rest = space ? space.rest(k) : [1, 0], coneFar = mul(at1m, mul(coneFlow, step));
    const portFar = mul(at1m, space && ports.length ? add([0, 0], ...portFlows.map((p, i) => mul(p.outer, space.ports[i](k)))) : mul(portFlow, rest)), far = add(coneFar, portFar, mul(at1m, mul(leakFlow, rest)));
    return {
      f, w, impedance: total, current, coilCurrent, velocity, excursionPeak: abs(velocity) / w * Math.SQRT2, coneFlow, pressure, portFlows, portFlow, leakFlow, far,
      spl: level(far), splWall: level(wall), step: 20 * Math.log10(abs(step)), splCone: level(coneFar), radiatorPeak: passive ? abs(portFlow) / (system.radiator.count * system.radiator.sd) / w * Math.SQRT2 : NaN, splPort: ports.length || passive ? level(portFar) : NaN, phase: arg(far),
      inputPower: voltage * current[0], coilPower: count * abs(coilCurrent) ** 2 * d.re
    };
  }
  function level(p) { return 20 * Math.log10(abs(p) / reference); }
  /* Peak air speed along a duct in m/s, at its fastest point: { speed, index of the segment }. */
  function fastest(duct, along) {
    let best = { speed: 0, segment: 0 };
    duct.segments.forEach((s, i) => { const v = Math.SQRT2 * Math.max(abs(along[i]), abs(along[i + 1])) / s.area; if (v > best.speed) best = { speed: v, segment: i }; }); return best;
  }
  /* Sweep over log-spaced frequencies. Group delay is the slope of the response's phase, by a narrow central difference on the complex ratio; quick leaves it out. */
  function sweep(input, { from = 10, to = 1000, points = 240, voltage = 2.83, quick = false } = {}) {
    check(input); const fb = tuning(input), system = { ...input, reference: fb ?? (input.kind === 'Sealed' ? closedBox(input).fc : input.driver.fs) };
    const rows = Array.from({ length: points }, (_, i) => {
      const f = from * (to / from) ** (i / (points - 1)), r = respond(system, f, voltage), step = 1e-4;
      const flows = r.portFlows.map((p, k) => { const { speed, segment } = fastest(system.ducts[k], p.along), s = system.ducts[k].segments[segment]; return flowNumbers(speed, r.w, s.area, s.perimeter, system.air); });
      return { ...r, delay: quick ? NaN : -arg(div(respond(system, f * (1 + step), voltage).far, respond(system, f * (1 - step), voltage).far)) / (2 * step * r.w), flows };
    });
    return { rows, fb, closed: input.kind === 'Sealed' ? closedBox(input) : null, system, voltage };
  }
  /* Frequency where the response, as in an infinite wall, falls below a level, moving down from the top: the highest such crossing under the start. */
  function cutoff(rows, floor, start) {
    for (let i = rows.length - 1; i > 0; i--) if (rows[i].f <= start && rows[i].splWall >= floor && rows[i - 1].splWall < floor) {
      const a = rows[i - 1], b = rows[i], t = (floor - a.splWall) / (b.splWall - a.splWall); return a.f * (b.f / a.f) ** t;
    }
    return null;
  }
  const api = { tuning, closedBox, respond, sweep, fastest, cutoff, reference };
  if (node) module.exports = api; else (root.SPM ||= {}).box = api;
})(globalThis);
