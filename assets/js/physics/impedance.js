/* Driver values from a measured free-air impedance curve. SI units; impedance in Ω, phase in degrees as in ZMA files.
   Model: Re + jωLe + (jωL2 in parallel with R2) + a resonance of height Re·Qms/Qes at Fs. Fitted by damped least squares to the relative error,
   with every octave weighted alike, from a tenth of the resonance to 1 kHz or eight times the resonance, whichever is higher.
   An impedance curve holds no mass or area: Mms, Vas and Bl need another measurement. Assumes a linear driver, measured in free air at low level. */
(function (root) {
  'use strict';
  /* Reads FRD, ZMA, CLIO and DATS text: any line that starts with two or three numbers. Returns [{ f, value, phase }] by rising frequency. phase is
     null throughout when the file has none or only zeros. */
  function parseCurve(text) {
    const rows = new Map();
    for (let line of text.split(/\r\n|\r|\n/)) {
      if (/^\s*\d+,\d+[\s;]+[-+]?\d/.test(line)) line = line.replace(/,/g, '.'); // decimal commas
      const m = /^\s*([-+.\deE]+)[\s,;]+([-+.\deE]+)(?:[\s,;]+([-+.\deE]+))?\s*$/.exec(line); if (!m) continue;
      const [f, value, phase] = [m[1], m[2], m[3] ?? 0].map(Number); if (f > 0 && Number.isFinite(value) && Number.isFinite(phase) && !rows.has(f)) rows.set(f, { f, value, phase });
    }
    const list = [...rows.values()].sort((a, b) => a.f - b.f); if (list.length < 10) throw RangeError('No curve found: expected lines of frequency, value and phase.');
    if (list.every(r => r.phase === 0)) list.forEach(r => r.phase = null); return list;
  }
  /* Free-air impedance [re, im] at f of the values { re, fs, qms, qes, le, l2, r2 }. */
  function freeAir({ re, fs, qms, qes, le = 0, l2 = 0, r2 = 0 }, f) {
    const w = 2 * Math.PI * f, x = qms * (f / fs - fs / f), top = re * qms / qes / (1 + x * x), wl = w * l2, eddy = wl > 0 && r2 > 0 ? wl * r2 / (r2 * r2 + wl * wl) : 0;
    return [re + top + eddy * wl, w * le - top * x + eddy * r2];
  }
  /* Solves the square system A x = b by elimination with pivoting. */
  function solve(A, b) {
    const n = b.length, M = A.map((r, i) => [...r, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j]; }
    }
    return M.map((r, i) => r[n] / r[i]);
  }
  const keys = ['re', 'fs', 'qms', 'qes', 'le', 'l2', 'r2'];
  /* hold.re: a DC resistance measured separately, kept as it is. Returns the seven values, from and to (Hz, the band used) and error: RMS relative difference between fit and measurement in that band. */
  function fitImpedance(curve, hold = {}) {
    if (!curve.every(r => r.value > 0)) throw RangeError('Impedance must be positive. Is this a response file?');
    // The resonance is the peak that stands out most from the lowest values on both sides of it. The middle one of three neighbours keeps a single bad point out.
    const smooth = curve.map((r, i) => i && i < curve.length - 1 ? [curve[i - 1].value, r.value, curve[i + 1].value].sort((a, b) => a - b)[1] : r.value);
    let best = -1, stands = 0; curve.forEach((r, i) => {
      if (i && i < curve.length - 1) { const least = part => Math.min(...part), s = smooth[i] / Math.max(least(smooth.slice(0, i)), least(smooth.slice(i + 1))); if (s > stands) { stands = s; best = i; } }
    });
    if (stands < 1.03) throw RangeError('No resonance peak found in this impedance curve.');
    const fs = curve[best].f, peak = smooth[best], from = fs / 10, to = Math.max(1000, 8 * fs), used = curve.filter(r => r.f >= from && r.f <= to);
    if (used.length < 15 || used[0].f > fs / 2 || used[used.length - 1].f < fs * 2) throw RangeError('The curve must reach well below and above the resonance.');
    const rad = Math.PI / 180, points = used.map((r, i) => ({ f: r.f, size: r.value, z: r.phase === null ? null : [r.value * Math.cos(r.phase * rad), r.value * Math.sin(r.phase * rad)], weight: Math.sqrt(Math.log(used[Math.min(i + 1, used.length - 1)].f / used[Math.max(i - 1, 0)].f)) }));
    const values = p => ({ ...Object.fromEntries(keys.map((k, i) => [k, Math.exp(p[i])])), ...hold });
    const miss = p => { const v = values(p); return points.flatMap(q => { const z = freeAir(v, q.f); return q.z ? [q.weight * (z[0] - q.z[0]) / q.size, q.weight * (z[1] - q.z[1]) / q.size] : [q.weight * (Math.hypot(...z) / q.size - 1)]; }); };
    const sum = r => r.reduce((s, x) => s + x * x, 0), total = sum(points.map(q => q.weight)), base = Math.min(...used.filter(r => r.f <= fs * 8).map(r => r.value));
    // Several starts, because weak peaks and eddy currents can imitate each other and hold the search at a wrong solution.
    let done = null;
    for (const q of [.7, 2, 6]) for (const L of [1e-5, 1e-4, 1e-3]) for (const r2 of [.2, 5]) {
      let p = [base * .95, fs, q, q * base / Math.max(peak - base, base * .02), L, L, r2 * base].map(Math.log), r = miss(p), cost = sum(r), damp = 1e-2;
      for (let step = 0; step < 200 && damp < 1e9; step++) {
        const J = p.map((x, i) => { const t = [...p]; t[i] += 1e-6; return miss(t).map((y, k) => (y - r[k]) / 1e-6); }), g = J.map(c => -c.reduce((s, x, k) => s + x * r[k], 0)), H = J.map(a => J.map(b => a.reduce((s, x, k) => s + x * b[k], 0)));
        let better = false;
        while (!better && damp < 1e9) {
          const d = solve(H.map((row, i) => row.map((x, j) => i === j ? x * (1 + damp) + 1e-12 : x)), g).map(x => Math.max(-1, Math.min(1, x))), t = p.map((x, i) => Math.max(-25, Math.min(25, x + d[i]))), rt = miss(t), c = sum(rt);
          if (c < cost) { better = true; const small = cost - c < 1e-10 * cost; [p, r, cost] = [t, rt, c]; damp = Math.max(1e-9, damp / 5); if (small) step = 200; } else damp *= 4;
        }
      }
      if (!done || cost < done.cost) done = { p, cost };
    }
    const v = values(done.p); if (v.r2 > 100 * v.re) { v.le += v.l2; v.l2 = v.r2 = 0; } if (2 * Math.PI * used[used.length - 1].f * v.le < 1e-3 * v.re) v.le = 0; // too small to show in the curve
    return { ...v, from: used[0].f, to: used[used.length - 1].f, error: Math.sqrt(done.cost / total) };
  }
  const api = { parseCurve, freeAir, fitImpedance };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).impedance = api;
})(globalThis);
