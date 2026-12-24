/* Moving-coil driver, small-signal lumped model (Thiele, Small). All values SI.
   Data: fs, re, qms, qes, sd and one of mms, cms, vas are needed. Optional: qts, bl, rms (checked against the rest), le, l2, r2, xmax, xmech, pe.
   Assumes rigid piston motion, constant parameters, and a moving mass that already includes the air load. Not valid above cone breakup or
   for large excursion. Other transducer types need their own model with the same { electrical, mechanical } interface. */
(function (root) {
  'use strict';
  const types = ['Woofer', 'Midwoofer', 'Subwoofer', 'Midrange', 'Full-range', 'Tweeter'];
  const required = ['fs', 're', 'qms', 'qes', 'sd'], optional = ['mms', 'cms', 'vas', 'qts', 'bl', 'rms', 'le', 'l2', 'r2', 'xmax', 'xmech', 'pe'];
  const given = x => x !== null && x !== undefined;
  /* Names of the values still needed; one of mms, cms, vas is reported as 'mms'. */
  function missing(data) { const out = required.filter(k => !given(data[k])); if (!['mms', 'cms', 'vas'].some(k => given(data[k]))) out.push('mms'); return out; }
  /* A full parameter set from the data, and a comparison with every redundant entry. Precedence: the moving mass sets the suspension
     compliance through fs; without it, Cms, then Vas. Bl and Rms follow from Qes and Qms. */
  function solveDriver(data, air) {
    const absent = missing(data); if (absent.length) throw Error('Missing driver values: ' + absent.join(', ') + '.');
    for (const k of [...required, ...optional]) if (given(data[k]) && !(Number.isFinite(data[k]) && (data[k] > 0 || (data[k] === 0 && ['le', 'l2', 'r2'].includes(k))))) throw RangeError('Driver value ' + k + ' must be positive.');
    if ((data.l2 > 0) !== (data.r2 > 0)) throw RangeError('L2 and R2 belong together. Enter both or neither.');
    const { fs, re, qms, qes, sd } = data, w = 2 * Math.PI * fs, stiffness = air.density * air.speed ** 2;
    const basis = ['mms', 'cms', 'vas'].find(k => given(data[k]));
    const cms = basis === 'mms' ? 1 / (w * w * data.mms) : basis === 'cms' ? data.cms : data.vas / (stiffness * sd * sd), mms = 1 / (w * w * cms);
    const out = { fs, re, qms, qes, sd, basis, cms, mms, rms: w * mms / qms, bl: Math.sqrt(w * mms * re / qes), qts: qms * qes / (qms + qes), vas: stiffness * sd * sd * cms, le: data.le ?? 0, l2: data.l2 ?? 0, r2: data.r2 ?? 0, xmax: data.xmax ?? null, xmech: data.xmech ?? null, pe: data.pe ?? null };
    // Half-space reference efficiency: acoustic power over re·i² well above resonance.
    out.efficiency = air.density * out.bl ** 2 * sd ** 2 / (2 * Math.PI * air.speed * re * mms ** 2);
    const checks = ['qts', 'mms', 'cms', 'vas', 'bl', 'rms'].filter(k => k !== basis && given(data[k])).map(k => {
      const off = data[k] / out[k] - 1, size = Math.abs(off); return { key: k, given: data[k], derived: out[k], off, level: size <= .05 ? 'ok' : size <= .15 ? 'warn' : 'bad' };
    });
    if (given(data.xmax) && given(data.xmech) && data.xmech < data.xmax) checks.push({ key: 'xmech', given: data.xmech, derived: data.xmax, off: data.xmech / data.xmax - 1, level: 'bad' });
    return { ...out, checks };
  }
  /* Blocked voice coil: Re + jωLe + (jωL2 ∥ R2), the LR-2 semi-inductance model when l2 and r2 are given. */
  function electrical(d, w) {
    if (!(d.l2 > 0 && d.r2 > 0)) return [d.re, w * d.le];
    const x = w * d.l2, k = d.r2 * x / (d.r2 ** 2 + x * x); return [d.re + k * x, w * d.le + k * d.r2];
  }
  /* Mechanical impedance of cone and suspension: Rms + jωMms + 1/(jωCms). */
  function mechanical(d, w) { return [d.rms, w * d.mms - 1 / (w * d.cms)]; }
  /* Passive radiator from its own data: fs, qms, sd and mms or vas, all without added mass. added is extra mass per radiator in kg. The mass is
     used when both are given. Suspension and losses stay the same when mass is added, so its resonance falls.
     vasOff: how far an entered vas is from what the mass implies, as a fraction. */
  function solveRadiator({ fs, qms, sd, mms, vas, added = 0, count = 1, xmax = null }, air) {
    const absent = [...['fs', 'qms', 'sd'].filter(k => !given({ fs, qms, sd }[k])), ...(given(mms) || given(vas) ? [] : ['mms'])]; if (absent.length) throw Error('Missing passive radiator values: ' + absent.join(', ') + '.');
    for (const x of [fs, qms, sd, given(mms) ? mms : vas]) if (!(x > 0 && x < Infinity)) throw RangeError('Passive radiator values must be positive.');
    if (!(added >= 0 && added < Infinity) || !(Number.isInteger(count) && count > 0)) throw RangeError('Added mass must be zero or more, and the number of passive radiators a whole number.');
    if (given(xmax) && !(xmax > 0 && xmax < Infinity)) throw RangeError('Passive radiator Xmax must be positive.');
    const w = 2 * Math.PI * fs, own = given(mms) ? mms : air.density * air.speed ** 2 * sd * sd / (w * w * vas), total = own + added, implied = air.density * air.speed ** 2 * sd * sd / (w * w * own);
    return { sd, count, xmax, mms: total, cms: 1 / (w * w * own), rms: w * own / qms, vasOff: given(vas) ? vas / implied - 1 : 0, fs: fs * Math.sqrt(own / total) };
  }
  const api = { solveRadiator, types, required, optional, missing, solveDriver, electrical, mechanical };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).driver = api;
})(globalThis);
