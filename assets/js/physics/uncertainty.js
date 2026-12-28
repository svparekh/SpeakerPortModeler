/* How far each result may be off. This file is the only place with such figures; each names what it rests on. A label is
   { unit, low, high, word, atLeast, parts, from, count }: the true value may lie up to low below or high above the one shown, in the unit: '%' of the value,
   or an absolute one such as 'dB'. With too few comparisons for a confidence level, the figures are the largest differences seen, never "95 %".
   Known one-sided errors stay one-sided: a model that reads high has the larger figure on the low side. */
(function (root) {
  'use strict';
  const MEASURED = 'Measured', CHECKED = 'Checked', ESTIMATED = 'Estimated', INPUTS = 'Inputs only';
  const meaning = {
    [MEASURED]: 'Largest difference found against published measurements.', [CHECKED]: 'Compared with exact or separate calculations only. Real speakers may differ more.',
    [ESTIMATED]: 'Our judgement or an unconfirmed source.', [INPUTS]: 'The effect of the inputs is known, the error of the model itself is not, so the total may be larger.'
  };
  const figure = (unit, low, high, word, from, count = null) => ({ unit, low, high, word, from, count });
  /* The part of the model, from the comparisons in docs/ENGINEERING.md ("Compared with published measurements") unless stated. */
  const models = {
    tuning: figure('%', 6, 6, MEASURED, 'Three published ports tune within 1.5%; one complete box was calculated 6% high.', 4), // Salvatti et al. 1998; Jerome 2016
    // f ∝ 1/√L, so a tuning off by 6 % is a length off by 12 %. The comparisons cannot tell how much of it belongs to the length.
    effectiveLength: figure('%', 12, 12, MEASURED, 'Twice the figure of the tuning, as if all of its error lay in the length.', 4),
    roundedEnd: figure('mouth radii', .045, .045, CHECKED, 'End correction of a rounded end against 17 separate solutions of the still-air flow.', 17),
    pipe: figure('%', 0, 0, INPUTS, 'Never measured. Approximate for flared ports.'),
    volume: figure('%', 0, 0, INPUTS, 'Sampled from the entered dimensions. Bracing, wiring and filling are not known to the program.'),
    meshVolume: figure('%', 5, 5, ESTIMATED, 'What ports and recesses take up is measured against the inset bounding box of the mesh, not the mesh itself.'),
    clearance: figure('mm', 0, 0, ESTIMATED, 'The skin of the port is measured at points. Between them it can come closer by the figure shown.'),
    hole: figure('mm', 0, 0, CHECKED, 'Exact for the entered dimensions. The figure is their tolerance.'),
    freeStanding: figure('dB', 1.5, 1.5, MEASURED, 'One published panel, 400 Hz to 1 kHz.', 1), // Skogberg 2006; within 1.3 dB
    freeStandingLow: figure('dB', 2, 2, MEASURED, 'One published panel, 63 to 200 Hz.', 1),
    vented: figure('dB', 2.5, 2.5, ESTIMATED, 'No box with a port or passive radiator was ever compared, so the figure for closed boxes is widened.'),
    filled: figure('dB', 2.5, 2.5, ESTIMATED, 'No box with damping material was ever compared.'), filledTuning: figure('%', 8, 8, ESTIMATED, 'No box with damping material was ever compared. With only half of the greatest softening the tuning would be 8% higher, our judgement.'),
    lowerPeak: figure('%', 1, 1, MEASURED, 'Frequency of the lower impedance peak of one published box.', 1), // Jerome 2016
    upperPeak: figure('%', 18, 1, MEASURED, 'Frequency of the upper and the closed-box impedance peak of one published box: calculated 15 and 21% high. Its driver data were doubtful.', 1), // 1 − 1/1.21 = 17.4 %
    fitFs: figure('%', 2.1, 2.1, MEASURED, 'Three drivers, against the maker\'s own fit. For the one cone driver 1%.', 3), fitQms: figure('%', 15, 15, MEASURED, 'Three drivers. For the one cone driver 4%.', 3), fitQes: figure('%', 31, 31, MEASURED, 'Three drivers. For the one cone driver 1%.', 3),
    airSpeedRough: figure('%', 0, 0, INPUTS, 'Takes the ports to move as much air as the cones at full travel. With an example driver at full travel above the tuning, they moved over three times more. Enter the driver under Physics for a calculated speed.'),
    motion: figure('%', 0, 0, INPUTS, 'Never compared with a measurement.'), airSpeed: figure('%', 0, 0, INPUTS, 'Air speed in a port was never compared with a measurement.'), phase: figure('°', 0, 0, INPUTS, 'Never compared with a measurement.'), delay: figure('ms', 0, 0, INPUTS, 'Never compared with a measurement.'),
    impedance: figure('%', 0, 0, INPUTS, 'Follows the entered values. Only the frequencies of the peaks were compared.'), driver: figure('%', 0, 0, INPUTS, 'Follows from the entered values.'), step: figure('%', 5, 5, CHECKED, 'Within 0.45 dB of a separate time-domain solution, which moves this point by about 5%.'),
    panel: figure('%', 1, 1, CHECKED, 'Finite-difference plates. Real joints, cutouts and braces differ more.'),
    roomMode: figure('%', 5, 5, ESTIMATED, 'Within 0.6% for ideal rooms with rigid walls. Real walls give way, and doors and openings move modes further.'),
    modeStrength: figure('points', 20, 20, ESTIMATED, 'Exact for a rigid empty room. Absorption and real walls blur the pattern.'),
    gain: figure('dB', 3, 3, ESTIMATED, 'Exact for three rigid walls. Real walls absorb and pass bass.'), decay: figure('%', 50, 100, ESTIMATED, 'Sabine\'s formula assumes an even sound field, which small rooms do not have.'),
    schroeder: figure('%', 30, 42, ESTIMATED, 'The square root of the decay time.'), roomShift: figure('%', 50, 100, ESTIMATED, 'Mirror images of a small source. Reads low close to a wall.'), cancellation: figure('%', 10, 10, ESTIMATED, 'Straight reflection from one wall, without the path around the cabinet.'),
    sound: figure('%', 12, 12, CHECKED, 'Pressure in a free field against the exact solution. The walls are idealised.'), solvedFlow: figure('%', 20, 20, ESTIMATED, 'One port gave 21.0, 20.4 and 19.9 m/s at Draft, Standard and Fine, so Draft reads 5 to 9% high. The rest is for turbulence, our judgement. Never compared with a measured port.'), solvedLocal: figure('%', 30, 30, ESTIMATED, 'The fastest air of one port was 23.4 to 23.8 m/s at Draft, Standard and Fine, and 25.0 m/s in another run at Fine. The figure is our judgement.'), solvedLoss: figure('%', 40, 30, ESTIMATED, 'Draft gives 19% more loss than Fine for one port, and it still falls with a finer grid. The rest is for turbulence, our judgement. Never compared with a measured port.'),
    solvedBass: figure('dB', 2, 2, ESTIMATED, 'The calculated port flow moved by its error. Below the tuning port and cone partly cancel, which makes that count for more. For small sources at 1 m.'), noise: figure('dB', 10, 10, ESTIMATED, 'Estimated, not validated. The laws come from steady flow in a pipe at higher speeds; no port was compared.'),
    noiseShare: figure('points', 0, 0, ESTIMATED, 'The noise of either end moved by 6 dB against the other, the error between designs.'),
    noiseBetween: figure('dB', 6, 6, ESTIMATED, 'Five published ports: straight ones came out loudest, as measured, but three flares that differ little came out in the wrong order.')
  };
  /* Level: [Hz, low, high] in dB. Three drivers, two of them in closed boxes. One was nearly always too high; all read high at the lowest frequencies. */
  const levels = [[25, 5.5, .5], [40, 5.5, .5], [50, 2, .5], [63, 1.5, 1.5]];
  function level(f, { vented = false, free = false, filled = false } = {}) {
    let low, high, word = MEASURED;
    if (f < 25) { const t = Math.log(25 / f) / Math.log(2.5); low = 5.5 + 2.5 * t; high = .5 + .5 * t; word = ESTIMATED; } // 8 and 1 dB at 10 Hz, our judgement: nothing was compared there
    else if (f >= 63) [low, high] = [1.5, 1.5];
    else { const i = levels.findIndex(x => x[0] > f), [f0, l0, h0] = levels[i - 1], [f1, l1, h1] = levels[i], t = Math.log(f / f0) / Math.log(f1 / f0); low = l0 + (l1 - l0) * t; high = h0 + (h1 - h0) * t; }
    const more = [...(vented ? [models.vented] : []), ...(filled ? [models.filled] : []), ...(free ? [f >= 400 ? models.freeStanding : models.freeStandingLow] : [])];
    return figure('dB', rss([low, ...more.map(m => m.low)]), rss([high, ...more.map(m => m.high)]), vented || filled ? ESTIMATED : word, 'Three drivers, two of them in closed boxes.' + (f < 25 ? ' Nothing was compared below 25 Hz.' : '') + more.map(m => ' ' + m.from).join(''), 3);
  }
  /* The figures for a box with damping material: what was measured without it is only an estimate then. */
  const withDamping = Object.fromEntries(Object.entries(models).map(([k, m]) => [k, { ...m, word: m.word === MEASURED ? ESTIMATED : m.word, from: m.from + ' The effect of the damping material is estimated and was never compared.' }]));
  /* Change in level that the calculated loss causes. A level falls by 20 log(1 + loss), and a loss 40% off moves that by up to two fifths of the change. */
  const levelChange = change => { const e = Math.max(1, .4 * Math.abs(change)); return figure('dB', e, e, ESTIMATED, 'From the calculated loss, 40% off at most as judged: two fifths of the change, at least 1 dB.'); };
  /* What the error δ (percent) of the calculated air speed does to a noise level: 60 log(1 + δ), sound power growing with the sixth power. δ is never taken below 10%. */
  const noiseOfSpeed = (delta = models.solvedFlow.high) => 60 * Math.log10(1 + Math.max(10, delta) / 100);
  function rss(list) { return Math.sqrt(list.reduce((sum, x) => sum + x * x, 0)); }
  /* Effect of the inputs: base is the result, changed holds for each input the results with it moved down and up. Independent inputs add as root sum of
     squares, each side by itself. relative gives percent. */
  function spread(base, changed, relative = true) {
    const k = relative ? 100 / Math.abs(base) : 1, side = sign => rss(changed.map(both => Math.max(0, ...both.map(x => sign * (x - base))) * k)); return base === 0 && relative ? { low: 0, high: 0 } : { low: side(-1), high: side(1) };
  }
  /* The same as parts of a label, one per input, largest first. moves: { name, pair: [result with it moved down, up] }; those with the same name count as one. */
  function inputs(base, moves, relative = true) {
    const names = new Map(); for (const { name, pair } of moves) if (pair.some(Number.isFinite)) names.set(name, [...(names.get(name) || []), pair.filter(Number.isFinite)]);
    const parts = [...names].map(([name, pairs]) => ({ name, ...spread(base, pairs, relative) })).filter(p => p.low > 0 || p.high > 0).sort((a, b) => Math.max(b.low, b.high) - Math.max(a.low, a.high));
    const rest = parts.splice(5); return rest.length ? [...parts, { name: 'Other inputs', low: rss(rest.map(p => p.low)), high: rss(rest.map(p => p.high)) }] : parts;
  }
  /* A label from the model's figure and further parts { name, low, high } in the same unit. */
  function combine(model, parts = []) {
    const own = { name: 'Model', low: model.low, high: model.high }, atLeast = model.word === INPUTS, all = [...(atLeast ? [] : [own]), ...parts];
    return { unit: model.unit, low: rss(all.map(p => p.low)), high: rss(all.map(p => p.high)), word: model.word, atLeast, parts: atLeast ? parts : all, from: model.from, count: model.count };
  }
  /* A figure with at most two digits, rounded up so that it never looks better than it is. */
  function digits(x) { if (!(x > 0)) return '0'; const step = 10 ** (Math.floor(Math.log10(x)) - 1), up = Math.ceil(x / step - 1e-6) * step; return String(Number(up.toPrecision(2))); }
  function text({ unit, low, high, atLeast }) {
    if (![low, high].every(Number.isFinite)) return 'unknown'; const [a, b] = [digits(unit === '%' ? Math.min(100, low) : low), digits(high)], /* nothing given in percent can be off by more than all of it */ tail = (unit === '%' || unit === '°' ? '' : ' ') + unit;
    return (atLeast ? 'at least ' : '') + (a === b ? '±' + a : '+' + b + ' / −' + a) + tail;
  }
  /* Decimals that a value with this error supports, up to most. */
  function decimals(value, { unit, low, high }, most) { const off = Math.max(low, high) * (unit === '%' ? Math.abs(value) / 100 : 1); return off > 0 && Number.isFinite(off) ? Math.max(0, Math.min(most, Math.ceil(-Math.log10(off)))) : most; }
  /* A value as text with no more digits than its error supports: 22,421 ± 6 % becomes 22000. */
  function rounded(value, label, most) { const off = Math.max(label.low, label.high) * (label.unit === '%' ? Math.abs(value) / 100 : 1), step = off >= 10 && Number.isFinite(off) ? 10 ** Math.floor(Math.log10(off)) : 0; return step ? String(Math.round(value / step) * step) : value.toFixed(decimals(value, label, most)); }
  /* Largest amount by which a smooth skin, measured every spacing mm, can be nearer to an object than the nearest point found: the distance shown was
     measured at most half a spacing aside and, on a round skin of this radius, up to its sagitta back. */
  function sampling(distance, spacing, radius) {
    const a = spacing / 2, sag = Number.isFinite(radius) && radius > 0 ? radius - Math.sqrt(Math.max(0, radius ** 2 - a * a)) : 0; return Math.min(Math.max(0, distance), distance - Math.sqrt(Math.max(0, distance ** 2 - a * a)) + sag);
  }
  const defaults = () => ({ dimension: .5, volume: 2, driver: null, vas: null, material: 10 });
  /* Tolerances in use, in percent, or mm for dimensions. Our own assumptions; two of a maker's sheets for one driver differ by 6 % in Fs and 38 % in Vas, and four samples of another ran from 59 to 67 Hz. */
  function tolerances(entered, source) { const own = source === 'Own measurement'; return { ...entered, driver: entered.driver ?? (own ? 5 : 10), vas: entered.vas ?? (own ? 5 : 20) }; }
  const api = { noiseOfSpeed, levelChange, models, withDamping, meaning, level, rss, spread, inputs, combine, text, digits, decimals, rounded, sampling, defaults, tolerances, words: { MEASURED, CHECKED, ESTIMATED, INPUTS } };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).uncertainty = api;
})(globalThis);
