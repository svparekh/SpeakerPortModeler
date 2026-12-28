/* Response workspace: driver data, drive level and losses in, charts and checks out. The equations live in physics/; this file converts units,
   calls the solver and shows the result. Entered values are kept in the units their labels show; null means not entered. */
(function (root) {
  'use strict';
  const defaults = () => ({
    kind: 'Ported', space: 'In a large wall', count: 1, series: 1, voltage: 2.83, sourceResistance: 0, compliance: 1, ql: 7, qa: null, qp: null,
    radiator: { fs: null, qms: null, sd: null, mms: null, vas: null, added: 0, count: 1, xmax: null },
    panel: { modulus: null, density: null, poisson: null, bracesW: 0, bracesH: 0, bracesD: 0 },
    air: { temperature: 20, pressure: 1013.25, humidity: 50 }, tolerance: root.SPM.uncertainty.defaults(),
    driver: {
      maker: '', model: '', type: 'Woofer', source: 'Not stated', conditions: '',
      fs: null, re: null, qms: null, qes: null, sd: null, mms: null, vas: null, cms: null, qts: null, bl: null, rms: null, le: null, l2: null, r2: null, xmax: null, xmech: null, pe: null
    }
  });
  const spaces = ['In a large wall', 'Free-standing'], kinds = ['Ported', 'Sealed', 'Passive radiator', 'Infinite baffle'], types = ['Woofer', 'Midwoofer', 'Subwoofer', 'Midrange', 'Full-range', 'Tweeter'];
  const sources = ['Not stated', 'Manufacturer datasheet', 'Independent measurement', 'Own measurement', 'Illustrative example'];
  const limits = { count: [1, 64], series: [1, 64], voltage: [.001, 1000], sourceResistance: [0, 1000], compliance: [1, 1.4], ql: [.1], qa: [.1], qp: [.1], radiator: { added: [0], count: [1, 64] }, panel: { modulus: [.001, 1000], density: [1, 25000], poisson: [0, .499], bracesW: [0, 20], bracesH: [0, 20], bracesD: [0, 20] }, air: { temperature: [-40, 60], pressure: [500, 1100], humidity: [0, 100] }, tolerance: { dimension: [0, 10], volume: [0, 50], driver: [0, 50], vas: [0, 90], material: [0, 50] } };
  const options = { kind: kinds, space: spaces, driver: { type: types, source: sources } };
  /* A made-up driver for trying the program. Not a real product. */
  const example = { maker: '', model: 'Illustrative example', type: 'Woofer', source: 'Illustrative example', conditions: 'Made-up values, not a real product', fs: 45, re: 5.6, qms: 4, qes: .45, sd: 85, vas: 12, le: .5, xmax: 5, pe: 50 };
  /* Dayton Audio's own measurement of the RS100-4, from the data package of 2014-10-31 (DATS). Sd is that of the stated 67 mm piston. L2, R2 and Le are
     fitted here to the impedance curve of the same package, with Re held. Xmax and power are from its older specification sheet, which lists other Fs, Q and Vas. */
  const rs100 = { maker: 'Dayton Audio', model: 'RS100-4', type: 'Full-range', source: 'Manufacturer datasheet', conditions: 'DATS, free air, 0.28 V RMS, after 4 h of exercise. Inductance fitted to the published impedance curve.', fs: 84.79, re: 2.96, qms: 2.55, qes: .662, sd: 35.26, mms: 4.25, vas: 1.447, bl: 3.18, le: .0948, l2: .155, r2: .576, xmax: 4, pe: 30 };
  /* Tang Band W5-1138SMF (Parts Express 264-917), from the maker's datasheet. Its stated Cms of 0.369 mm/N is left out: with the stated Fs and Mms it should be 0.434. */
  const w5 = { maker: 'Tang Band', model: 'W5-1138SMF', type: 'Subwoofer', source: 'Manufacturer datasheet', conditions: 'Datasheet values. Conditions not stated.', fs: 45, re: 3.4, qms: 3.56, qes: .57, sd: 94, mms: 28.81, vas: 4.85, qts: .49, bl: 7.17, le: .34, xmax: 9.25, pe: 40 };
  /* Dayton Audio RST28A-4: Fs, Re, Q and Le at 10 kHz from the maker's data package of 2018-04-20 (DATS), Sd and power from its specification sheet.
     The sheet gives "N/A" for Mms, Vas, Bl and Xmax, so they stay empty and this driver cannot be simulated until one of the first two is entered. */
  const rst28 = { maker: 'Dayton Audio', model: 'RST28A-4', type: 'Tweeter', source: 'Manufacturer datasheet', conditions: 'DATS, free air, 0.28 V RMS, after 4 h of exercise. The maker does not publish moving mass, Vas or Xmax.', fs: 774.5, re: 2.985, qms: 2.145, qes: 1.649, sd: 6.6, qts: .9324, le: .03253, pe: 80 };
  const nameOf = x => (x.maker + ' ' + x.model).trim();
  /* key: [label, unit, note] */
  const fields = {
    fs: ['Resonance Fs', 'Hz'], re: ['DC resistance Re', 'Ω'], qms: ['Mechanical Qms', '1'], qes: ['Electrical Qes', '1'], sd: ['Cone area Sd', 'cm²'], mms: ['Moving mass Mms', 'g'], vas: ['Equivalent volume Vas', 'L'],
    xmax: ['Linear excursion Xmax, one way', 'mm'], pe: ['Rated power Pe', 'W'], le: ['Inductance Le', 'mH'],
    cms: ['Compliance Cms', 'mm/N'], qts: ['Total Qts', '1'], bl: ['Force factor Bl', 'T·m'], rms: ['Mechanical loss Rms', 'kg/s'], l2: ['Eddy inductance L2', 'mH'], r2: ['Eddy resistance R2', 'Ω'], xmech: ['Excursion limit Xmech, one way', 'mm']
  };
  const needed = ['fs', 're', 'qms', 'qes', 'sd'], either = ['mms', 'vas'], useful = ['le', 'xmax', 'pe'], extra = ['cms', 'qts', 'bl', 'rms', 'l2', 'r2', 'xmech'];
  const aliases = { '': null, 'ohm': 'Ω', 'ohms': 'Ω', 'l': 'L', 'liters': 'L', 'litres': 'L', 'cm2': 'cm²', 'mm2': 'mm²', 'm2': 'm²', 'm3': 'm³', 'ft3': 'ft³', 'cuft': 'ft³', 'inch': 'in', 'inches': 'in', '"': 'in', 'hz': 'Hz', 'khz': 'kHz', 'mh': 'mH', 'w': 'W', 'v': 'V', 'c': '°C', 'tm': 'T·m' };
  /* Reads "12", "12 L" or "0.42 ft3" as a value in the field's unit. Empty means not entered. */
  function parseEntry(text, unit) {
    const trimmed = text.trim(); if (!trimmed) return null;
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*(.*)$/i.exec(trimmed); if (!m) throw Error('Enter a number, with a unit if it is not ' + (unit === '1' ? 'a plain ratio' : unit) + '.');
    const typed = m[2].trim(), key = typed.toLowerCase().replace(/\s+/g, ''), name = Object.hasOwn(aliases, key) ? aliases[key] : typed;
    return name === null || name === unit ? Number(m[1]) : root.SPM.units.convert(Number(m[1]), name, unit);
  }
  const highest = 1000; // Hz, end of the sweep
  function airOf({ temperature, pressure, humidity }) { const { units, air } = root.SPM; return air({ temperature: units.toSI(temperature, '°C'), pressure: units.toSI(pressure, 'hPa'), humidity: units.toSI(humidity, '%') }); }
  /* How a free-standing box changes what each part of the speaker sounds like in front of it. Solving takes a while, so the last answer is kept. */
  let solved = null;
  function placing(geometry, areas, speed) { // areas: Sd of each kind of driver
    const { outside, groups, mouths } = geometry, drivers = groups ? groups.flatMap(g => g.at) : geometry.drivers, places = groups ? groups.map(g => g.at) : [drivers]; if (!outside) throw RangeError('Free-standing works for the rectangular cabinet only, not for an imported mesh.'); if (!drivers.length) throw RangeError('Add a speaker under Components first. Its position on the front is needed.');
    const key = JSON.stringify([outside, places, mouths, areas, speed]); if (solved?.key === key) return solved.space;
    const radii = areas.map(sd => Math.sqrt(sd / Math.PI)); if (places.some((list, i) => list.some(([x, y]) => Math.abs(x) + radii[i] > outside.w / 2 || Math.abs(y) + radii[i] > outside.h / 2))) throw RangeError('A cone of this area reaches past the edge of the front. Check the cone area and the driver position.');
    // The cone is a flat disc: its average over this ring and the middle is exact up to fifth order.
    const discs = places.map((list, k) => { const ring = radii[k] * Math.sqrt(2 / 3); return list.flatMap(([x, y]) => [[x, y, 0], [x, y, 0], ...Array.from({ length: 6 }, (_, i) => [x + ring * Math.cos(i * Math.PI / 3), y + ring * Math.sin(i * Math.PI / 3), 0])]); });
    const found = root.SPM.diffraction.freeStanding(outside, [...discs, [[0, 0, -outside.d]], ...mouths.map(([x, y]) => [[x, y, -outside.d]])], 2 * Math.PI * highest * 1.001 / speed);
    const cones = found.slice(0, discs.length), [rest, ...ports] = found.slice(discs.length); solved = { key, space: groups ? { cones, rest, ports } : { cone: cones[0], rest, ports } }; return solved.space;
  }
  /* Driver values in SI, null where not entered. */
  const dataOf = d => Object.fromEntries(Object.entries(fields).map(([k, [, unit]]) => [k, d[k] === null ? null : root.SPM.units.toSI(d[k], unit)]));
  const needs = missing => 'Still needed: ' + missing.map(k => k === 'mms' ? 'moving mass or equivalent volume' : fields[k][0]).join(', ') + '.';
  /* Why a driver cannot be calculated, or ''. */
  function faultOf(d, air) {
    const { driver } = root.SPM, data = dataOf(d), missing = driver.missing(data); if (missing.length) return needs(missing);
    try { driver.solveDriver(data, air); return ''; } catch (e) { if (!(e instanceof RangeError)) throw e; return e.message; }
  }
  /* The solver's input in SI from the entered values and the modelled geometry: { volume in m³, ducts, and for a free-standing box its outside size and
     the places of drivers on the front and port mouths on the back, from the middle of each }. With different drivers on the box, geometry has
     groups: [{ name, driver: entered values, count, at: places, members: the speakers, passed on }], which take the place of the one driver and its count. kinds: every kind of driver of the result. */
  function buildSystem(s, geometry) {
    const { units, driver } = root.SPM, air = airOf(s.air);
    const inSI = values => k => values[k] === null ? null : units.toSI(values[k], fields[k][1]), r = s.radiator;
    const { groups } = geometry, kinds = (groups ?? [{ name: '', driver: s.driver }]).map(({ name, driver: d }) => ({ name, source: d.source, data: dataOf(d) }));
    for (const { name, data } of kinds) { const missing = driver.missing(data); if (missing.length) return name ? { missing, of: name } : { missing }; }
    let radiator = null, radiatorData = null;
    if (s.kind === 'Passive radiator') {
      const absent = ['fs', 'qms', 'sd'].filter(k => r[k] === null); if (r.mms === null && r.vas === null) absent.push('mms'); if (absent.length) return { missing: absent, of: 'passive radiator' };
      const [fs, qms, sd, mms, vas, xmax] = ['fs', 'qms', 'sd', 'mms', 'vas', 'xmax'].map(inSI(r)); radiatorData = { fs, qms, sd, mms, vas, xmax, added: units.toSI(r.added, 'g'), count: r.count }; radiator = driver.solveRadiator(radiatorData, air);
    }
    for (const k of kinds) try { k.driver = driver.solveDriver(k.data, air); } catch (e) { if (e instanceof RangeError && k.name) e.message = k.name + ': ' + e.message; throw e; }
    const ducts = s.kind === 'Ported' ? geometry.ducts : [], space = s.space === 'Free-standing' && s.kind !== 'Infinite baffle' ? placing({ ...geometry, mouths: s.kind === 'Ported' ? geometry.mouths : [] }, kinds.map(k => k.driver.sd), air.speed) : null;
    const system = { air, radiator, space, kinds, radiatorData, driver: kinds[0].driver, ...(groups && { groups: groups.map((g, i) => ({ driver: kinds[i].driver, count: g.count, series: 1, members: g.members })) }), count: s.count, series: s.series, kind: s.kind, volume: geometry.volume, compliance: s.compliance, ducts, ql: s.ql, qa: s.qa, qp: s.qp, sourceResistance: s.sourceResistance };
    return geometry.damping && s.kind !== 'Infinite baffle' && geometry.volume > 0 ? soaked({ ...system, damping: { filling: geometry.damping, compliance: s.compliance === 1 ? null : s.compliance, qa: s.qa } }) : system;
  }
  /* The box with the damping material's softer air and loss. Values entered by hand win: a filling factor other than 1, and QA. */
  function soaked(system) {
    const { filling, compliance, qa } = system.damping, found = root.SPM.damping.settle(filling, system.volume, system.air, c => root.SPM.box.referenceOf({ ...system, compliance: c }), compliance); return { ...system, compliance: found.compliance, qa: qa ?? found.qa };
  }
  /* What a reader needs from a sweep, still in SI. */
  function summarize(result) {
    const { rows, system, voltage } = result, d = system.driver, { air, count, series } = system, parallel = count / series;
    // Level the response settles to above resonance, before inductance: current set by the resistances, motion by the mass.
    const { groups } = system, coil = voltage / (series / parallel * d.re + system.sourceResistance) / parallel, shared = groups && voltage / (1 + system.sourceResistance * groups.reduce((sum, g) => sum + g.count / g.driver.re, 0)); // voltage left at different drivers in parallel
    const passband = groups ? 20 * Math.log10(air.density / (2 * Math.PI) * groups.reduce((sum, { driver: g, count: n }) => sum + n * g.sd * g.bl * shared / g.re / g.mms, 0) / root.SPM.box.reference) : 20 * Math.log10(air.density * count * d.sd * d.bl * coil / (2 * Math.PI * d.mms) / root.SPM.box.reference);
    const top = (list, get) => list.reduce((a, b) => get(b) > get(a) ? b : a), low = rows.filter(r => r.f >= 20), throw_ = top(low, r => r.excursionPeak);
    const half = -20 * Math.log10(Math.SQRT2), size = r => Math.hypot(...r.impedance), port = system.ducts.map((_, i) => { const r = top(rows, x => x.flows[i].peak); return { f: r.f, ...r.flows[i] }; });
    const hottest = top(rows, r => r.coilPower), moving = system.radiator, reach = []; // input at which the cone and the passive radiator reach Xmax
    const cones = groups?.map(({ driver: g, count: n }, i) => { const far = top(low, r => r.cones[i].excursionPeak), hot = top(rows, r => r.cones[i].coilPower); return { f: far.f, peak: far.cones[i].excursionPeak, xmax: g.xmax, power: g.pe === null ? null : voltage * Math.sqrt(n * g.pe / hot.cones[i].coilPower) }; }), powers = cones?.map(c => c.power).filter(p => p !== null);
    if (groups) for (const c of cones) { if (c.xmax !== null) reach.push(voltage * c.xmax / c.peak); } else if (d.xmax !== null) reach.push(voltage * d.xmax / throw_.excursionPeak); if (moving && moving.xmax !== null) reach.push(voltage * moving.xmax / Math.max(...low.map(r => r.radiatorPeak)));
    return {
      passband, ...(groups && { cones }), step: system.space && (i => i > 0 ? rows[i - 1].f * (rows[i].f / rows[i - 1].f) ** ((half - rows[i - 1].step) / (rows[i].step - rows[i - 1].step)) : null)(rows.findIndex(r => r.step >= half)), f3: root.SPM.box.cutoff(rows, passband - 3, Infinity), f10: root.SPM.box.cutoff(rows, passband - 10, Infinity), excursion: { f: throw_.f, peak: throw_.excursionPeak },
      radiator: system.radiator && (r => ({ f: r.f, peak: r.radiatorPeak }))(top(low, r => r.radiatorPeak)), excursionVoltage: reach.length ? Math.min(...reach) : null, powerVoltage: groups ? powers.length ? Math.min(...powers) : null : d.pe === null ? null : voltage * Math.sqrt(count * d.pe / hottest.coilPower), lowest: { f: rows.reduce((a, b) => size(b) < size(a) ? b : a).f, z: Math.min(...rows.map(size)) }, port
    };
  }
  const clean = text => text.replace(/[<>&"]/g, ' '); // for text inside drawn markup
  const deg = 180 / Math.PI, turn = x => ((x + 180) % 360 + 360) % 360 - 180;
  /* The curves of a sweep: [unit of its error, value from a row]. */
  const curves = {
    spl: ['dB', r => r.spl], splCone: ['dB', r => r.splCone], splPort: ['dB', r => r.splPort], phase: ['°', r => r.phase * deg], delay: ['ms', r => r.delay * 1000], impedance: ['%', r => Math.hypot(...r.impedance)], impedancePhase: ['°', r => Math.atan2(r.impedance[1], r.impedance[0]) * deg],
    excursion: ['%', r => r.excursionPeak * 1000], radiator: ['%', r => r.radiatorPeak * 1000], step: ['dB', r => r.step]
  };
  const speedCurve = i => ['%', r => r.flows[i].peak], coneCurve = i => ['%', r => r.cones[i].excursionPeak * 1000];
  /* How far the results may be off. Repeats the sweep with every input moved by its tolerance, independent driver values one at a time, and adds the figure of the model.
     geometry adds { volumeError: percent, portMoves: [{ name, pair: [ducts, ducts] }], tuningLabel }. bands: per curve { low, high } as values for each row, and
     its label; labels: for the single numbers. For the sweep of one part only the bands apply. */
  function findErrors(s, { result, sum }, geometry) {
    const { uncertainty: un, box, driver } = root.SPM, { system, rows, voltage, fb, part } = result, { kinds, groups, radiatorData } = system, each = kinds.map(k => un.tolerances(s.tolerance, k.source)), t = { ...each[0], driver: Math.max(...each.map(x => x.driver)) }, models = system.damping ? un.withDamping : un.models;
    const n = 120, quick = sys => { const r = box.sweep(sys, { voltage, points: n, quick: true, part }); return { result: r, sum: summarize(r) }; }, base = quick(system), moves = [];
    const move = (name, percent, make) => { if (percent > 0) moves.push({ name, pair: [1 - percent / 100, 1 + percent / 100].map(k => quick(make(k))) }); };
    kinds.forEach(({ name: whose, data, driver: { basis } }, i) => {
      const change = (name, keys, percent) => move((whose && whose + ': ') + name, percent, k => { const moved = driver.solveDriver({ ...data, ...Object.fromEntries(keys.map(x => [x, data[x] * k])) }, system.air); return groups ? { ...system, groups: groups.map((g, j) => j === i ? { ...g, driver: moved } : g) } : { ...system, driver: moved }; });
      for (const k of ['fs', 're', 'qms', 'qes', 'sd', 'le', basis]) if (data[k]) change(fields[k][0], [k], k === 'vas' ? each[i].vas : each[i].driver); if (data.l2) change('Eddy losses L2, R2', ['l2', 'r2'], each[i].driver);
    });
    if (radiatorData) for (const k of ['fs', 'qms', 'sd', radiatorData.mms !== null ? 'mms' : 'vas']) move('Passive radiator', k === 'vas' ? t.vas : t.driver, x => ({ ...system, radiator: driver.solveRadiator({ ...radiatorData, [k]: radiatorData[k] * x }, system.air) }));
    if (system.kind !== 'Infinite baffle') move('Net volume', geometry.volumeError ?? t.volume, k => ({ ...system, volume: system.volume * k }));
    if (system.kind === 'Ported') for (const { name, pair } of geometry.portMoves ?? []) moves.push({ name, pair: pair.map(ducts => quick({ ...system, ducts })) });
    if (system.damping) { const { filling: { properties, ...rest }, ...typed } = system.damping; move('Damping material', 30, k => soaked({ ...system, damping: { ...typed, filling: { ...rest, properties: { ...properties, resistivity: properties.resistivity * k } } } })); }
    const vented = ['Ported', 'Passive radiator'].includes(system.kind), free = !!system.space, filled = !!system.damping, level = f => un.level(f, { vented, free, filled });
    const single = (model, get, relative = true, more = []) => un.combine(model, [...un.inputs(get(base), moves.map(({ name, pair }) => ({ name, pair: pair.map(get) })), relative), ...more]);
    // Curves: the effect of the inputs on the coarser rows of the repeats, then between them.
    const place = i => { const x = i * (n - 1) / (rows.length - 1), a = Math.min(n - 2, Math.floor(x)); return [a, x - a]; }, all = { ...curves, ...Object.fromEntries(system.ducts.map((_, i) => ['speed' + i, speedCurve(i)])), ...Object.fromEntries((groups ?? []).map((_, i) => ['cone' + i, coneCurve(i)])) }, bands = {};
    const phases = { base: base.result.rows.map(curves.phase[1]), moved: moves.map(m => m.pair.map(q => q.result.rows.map(curves.phase[1]))) };
    const late = (moved, i) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return -turn(moved[b] - phases.base[b] - moved[a] + phases.base[a]) / 360 / (base.result.rows[b].f - base.result.rows[a].f) * 1000; }; // ms, from the slope of the change in phase
    for (const [key, [unit, get]] of Object.entries(all)) {
      const own = rows.map(get); if (!own.every(Number.isFinite)) continue;
      const relative = unit === '%', from = base.result.rows.map(get), moved = moves.map(m => m.pair.map(q => q.result.rows.map(get))), side = [[], []];
      for (let i = 0; i < n; i++) {
        const differences = key === 'delay' ? phases.moved.map(pair => pair.map(q => late(q, i))) : moved.map(pair => pair.map(q => unit === '°' ? turn(q[i] - from[i]) : q[i] - from[i])), { low, high } = un.spread(0, differences, false); side[0].push(low); side[1].push(high);
      }
      const inputs = rows.map((_, i) => { const [a, w] = place(i); return side.map(x => x[a] + (x[a + 1] - x[a]) * w); });
      const model = /^spl|^step/.test(key) ? rows.map((r, i) => key === 'step' ? un.models[r.f >= 400 ? 'freeStanding' : 'freeStandingLow'] : level(r.f)) : null, shifted = key === 'impedance' ? shiftedPeaks(result, vented ? fb ?? 0 : 0, models) : null;
      const low = own.map((v, i) => v - un.rss([inputs[i][0], model ? model[i].low : shifted ? shifted[i][0] : 0])), high = own.map((v, i) => v + un.rss([inputs[i][1], model ? model[i].high : shifted ? shifted[i][1] : 0]));
      const words = key === 'impedance' ? models.upperPeak : key === 'step' ? models.freeStanding : model ? level(vented ? 100 : 63) : key.startsWith('speed') ? models.airSpeed : key === 'phase' || key === 'impedancePhase' ? models.phase : key === 'delay' ? models.delay : models.motion;
      bands[key] = { low: relative ? low.map(v => Math.max(0, v)) : low, high, label: { ...un.combine(words), parts: [], from: key === 'spl' || key === 'splCone' || key === 'splPort' ? level(100).from + ' Below 63 Hz the levels read high.' : words.from } };
    }
    // The −3 and −10 dB points move as far as the level around them allows.
    const cut = (drop, f) => { if (f === null) return null; const raised = k => rows.map(r => { const e = level(r.f); return { f: r.f, splWall: r.splWall + (k > 0 ? e.high : -e.low) }; }), up = box.cutoff(raised(1), sum.passband - drop, Infinity) ?? rows[0].f, down = box.cutoff(raised(-1), sum.passband - drop, Infinity) ?? Infinity; const e = level(f); return { ...models.motion, unit: '%', low: Math.max(0, 1 - up / f) * 100, high: Math.max(0, down / f - 1) * 100, word: e.word, count: e.count, from: 'Follows from the error of the level around this point. ' + e.from }; };
    const cutLabel = (key, drop) => sum[key] === null ? null : single(cut(drop, sum[key]), x => x.sum[key] ?? NaN), own = percent => percent > 0 ? [{ name: 'Rated limit', low: percent, high: percent }] : [];
    const valueErrors = of => Object.fromEntries(['mms', 'cms', 'vas', 'bl', 'rms', 'qts'].map(k => [k, single(models.driver, x => of(x)[k])]));
    const labels = {
      fb: geometry.tuningLabel ?? null, radiatorFs: system.radiator && single(models.driver, x => x.result.system.radiator.fs), fc: result.closed && single(models.upperPeak, x => x.result.closed.fc), qtc: result.closed && single(models.driver, x => x.result.closed.qtc),
      passband: single(un.level(100, { vented, filled }), x => x.sum.passband, false), passbandFree: single(un.level(100, { vented, filled, free: true }), x => x.sum.passband, false), step: sum.step && single(models.step, x => x.sum.step ?? NaN), f3: cutLabel('f3', 3), f10: cutLabel('f10', 10), lowest: single(models.impedance, x => x.sum.lowest.z),
      excursion: single(models.motion, x => x.sum.excursion.peak), radiator: sum.radiator && single(models.motion, x => x.sum.radiator.peak), excursionVoltage: sum.excursionVoltage && single(models.motion, x => x.sum.excursionVoltage, true, own(t.driver)), powerVoltage: sum.powerVoltage && single(models.motion, x => x.sum.powerVoltage, true, own(t.driver / 2)),
      port: sum.port.map((_, i) => Object.fromEntries(['peak', 'mach', 'reynolds', 'layerReynolds', 'stroke'].map(k => [k, single(models.airSpeed, x => x.sum.port[i][k])]))), driver: valueErrors(x => x.result.system.driver), ...(groups && { cones: groups.map((_, i) => ({ peak: single(models.motion, x => x.sum.cones[i].peak), driver: valueErrors(x => x.result.system.groups[i].driver) })) })
    };
    return { bands, labels };
  }
  /* What moving the impedance peaks by their error does to the curve: the part of the impedance that comes from the moving cone is slid along the frequency axis. */
  function shiftedPeaks({ rows, system, part }, fb, models) {
    const { electrical } = root.SPM.driver, k = system.series ** 2 / system.count, { inv, add, scale } = root.SPM.complex, still = rows.map(r => { if (part !== undefined) return electrical(root.SPM.box.groupsOf(system)[part].driver, r.w); const [a, b] = system.groups ? inv(add(...system.groups.map(g => scale(inv(electrical(g.driver, r.w)), g.count)))) : electrical(system.driver, r.w).map(x => x * k); return [a + system.sourceResistance, b]; }), moving = rows.map((r, i) => r.impedance.map((x, j) => x - still[i][j]));
    const last = rows.length - 1, span = Math.log(rows[last].f / rows[0].f), at = f => { const x = Math.max(0, Math.min(last, Math.log(f / rows[0].f) / span * last)), a = Math.min(last - 1, Math.floor(x)), w = x - a; return [0, 1].map(j => moving[a][j] + (moving[a + 1][j] - moving[a][j]) * w); };
    return rows.map((r, i) => { const { low, high } = r.f < fb ? models.lowerPeak : models.upperPeak, own = Math.hypot(...r.impedance), seen = Array.from({ length: 9 }, (_, j) => { const place = 1 - low / 100 + (low + high) / 100 * j / 8, m = at(r.f / place); return Math.hypot(still[i][0] + m[0], still[i][1] + m[1]); }); return [Math.max(0, own - Math.min(...seen)), Math.max(0, Math.max(...seen) - own)]; });
  }
  /* Rows for a spreadsheet: one header line, then one line per frequency. The limits of the error follow after all values. */
  function toCSV(result, names, errors) {
    const { system } = result, plain = n => n.replace(/[",\r\n]/g, ' '), columns = [['Frequency (Hz)', r => r.f], [system.space ? 'SPL 1 m free-standing (dB)' : 'SPL 1 m half space (dB)', curves.spl[1], 'spl'], ['Cone SPL (dB)', curves.splCone[1], 'splCone'], ['Port or passive radiator SPL (dB)', curves.splPort[1], 'splPort'], ['Acoustic phase (deg)', curves.phase[1], 'phase'], ['Group delay (ms)', curves.delay[1], 'delay'],
    ['Impedance (ohm)', curves.impedance[1], 'impedance'], ['Impedance phase (deg)', curves.impedancePhase[1], 'impedancePhase'], ...(system.groups ? system.kinds.map((k, i) => [plain(k.name) + ' excursion one way peak (mm)', coneCurve(i)[1], 'cone' + i]) : [['Excursion one way peak (mm)', curves.excursion[1], 'excursion']]), ...(system.radiator ? [['Passive radiator excursion one way peak (mm)', curves.radiator[1], 'radiator']] : []), ...(system.ducts.length ? names : []).map((n, i) => [plain(n) + ' air speed peak (m/s)', speedCurve(i)[1], 'speed' + i])];
    const text = v => Number.isFinite(v) ? String(Number(v.toPrecision(6))) : '', limits = errors ? columns.filter(c => c[2]) : [];
    return [[...columns.map(c => c[0]), ...limits.flatMap(c => [c[0] + ' lower', c[0] + ' upper'])].join(','), ...result.rows.map((r, i) => [...columns.map(c => text(c[1](r))), ...limits.flatMap(c => ['low', 'high'].map(k => text(errors.bands[c[2]]?.[k][i])))].join(','))].join('\r\n') + '\r\n';
  }
  /* tools: the page helpers of app.js. get: { simulation, geometry } of the current build. change: called after an edit. layout: says whether the graphs are
     open and which of them are left out; keep stores it. */
  function createView(tools, get, change, { layout, keep } = { layout: { graphsOpen: true, charts: [] }, keep() { } }) {
    const { $, node, note, notes, table, pill, button, clear, fmt, download, message, conform, math, errorLabel } = tools, un = root.SPM.uncertainty, { value: labelled, element: errorOf } = errorLabel; let all = false, charts = [], last = null; const chosenLine = new Map(); let showPreset = () => { }, roleNote = null, countRows = null, lacking = '', part = null, measured = null, drawn = 0;
    const edited = () => { showPreset(); change(); };
    const entry = (parent, object, key, label, unit, { required = false, optional = true, integer = false } = {}) => {
      const row = node('label', 'field'), name = node('span', '', label + (unit === '1' ? '' : ' (' + unit + ')')), input = node('input'), warning = node('p', 'error');
      if (required) { const mark = node('em', 'required', '*'); mark.title = 'Required'; name.append(mark); }
      const show = () => { input.value = object[key] === null ? '' : String(object[key]); }; show();
      input.type = 'text'; input.inputMode = 'decimal'; input.autocomplete = 'off'; if (!required && optional) input.placeholder = 'optional'; warning.hidden = true; warning.setAttribute('role', 'alert');
      input.addEventListener('change', () => {
        try {
          let value = parseEntry(input.value, unit); const range = limits[key] || limits.air[key] || limits.radiator[key] || limits.panel[key] || limits.tolerance[key];
          if (value === null && !optional) throw Error('A value is needed here.');
          if (value !== null) { value = Number(value.toPrecision(12)); if (integer && !Number.isInteger(value)) throw Error('Enter a whole number.'); if (range ? value < range[0] || value > (range[1] ?? Infinity) : !(value > 0 || (value === 0 && ['le', 'l2', 'r2'].includes(key)))) throw Error(range ? 'Enter ' + range[0] + (range[1] ? ' to ' + range[1] : ' or more') + '.' : 'Enter a value above zero.'); }
          object[key] = value; warning.hidden = true; show(); edited();
        } catch (e) { warning.textContent = label + ': ' + e.message + ' Still using ' + (object[key] === null ? 'no value' : object[key] + (unit === '1' ? '' : ' ' + unit)) + '.'; warning.hidden = false; }
      });
      row.append(name, input); parent.append(row, warning); return input;
    };
    const pick = (parent, object, key, label, values, after = edited) => {
      const row = node('label', 'field'), select = node('select'); values.forEach(v => { const o = node('option', '', v); o.value = v; select.append(o); }); select.value = object[key];
      select.addEventListener('change', () => { object[key] = select.value; after(); }); row.append(node('span', '', label), select); parent.append(row);
    };
    const words = (parent, object, key, label) => { const row = node('label', 'field'), input = node('input'); input.type = 'text'; input.value = object[key]; input.addEventListener('change', () => { object[key] = input.value; edited(); }); row.append(node('span', '', label), input); parent.append(row); };

    const checkDriver = data => { if (!data || typeof data !== 'object') throw Error('It has no driver in it.'); return conform(defaults().driver, { ...defaults().driver, ...data }, 'driver', undefined, options.driver); };
    /* Drivers saved in this browser. Damaged entries are left out. */
    function readLibrary() { let list = []; try { list = JSON.parse(localStorage.getItem('drivers')) || []; } catch { } return Array.isArray(list) ? list.flatMap(x => { try { return [checkDriver(x)]; } catch { return []; } }) : []; }
    /* A driver file made by this program, or a measured impedance curve. */
    function importDriver(name, text) {
      const d = get().driver;
      try {
        if (/\.frd$/i.test(name)) throw Error('It is a response file. Choose the impedance file (ZMA).');
        if (/^\s*\{/.test(text)) {
          let data; try { data = JSON.parse(text); } catch { throw Error('It is not a driver file.'); } if (data.format !== 'speaker-driver' || data.version !== 1) throw Error('It is not a driver file.');
          const next = checkDriver(data.driver); measured = null; Object.assign(d, next);
        } else { const curve = root.SPM.impedance.parseCurve(text); fitDriver({ name, curve }); }
      } catch (e) { return message('Could not load ' + name + '. ' + e.message, true); }
      message('Loaded ' + name); buildInputs(); change();
    }
    /* Puts the fitted values in the driver. Entries they would contradict are cleared; mass, volume and area are not in an impedance curve and stay. */
    function fitDriver({ name, curve }, hold) {
      const fit = root.SPM.impedance.fitImpedance(curve, hold), d = get().driver, set = (k, unit) => { d[k] = Number(root.SPM.units.fromSI(fit[k], unit).toPrecision(4)); };
      for (const k of ['fs', 're', 'qms', 'qes', 'le', 'l2', 'r2']) set(k, fields[k][1]); for (const k of ['qts', 'bl', 'rms']) d[k] = null; d.conditions = 'Fs, Re, Q and inductance fitted to ' + name; measured = { name, curve, fit, conditions: d.conditions, driver: d };
    }
    function drawFit() {
      const c = clear('simFit'); if (measured && measured.driver !== get().driver) { c.hidden = true; return; } if (measured && measured.conditions !== measured.driver.conditions) measured = null; // another driver was loaded
      c.hidden = !measured; if (!measured) return;
      const { name, curve, fit } = measured, rows = curve.filter(r => r.f >= fit.from && r.f <= fit.to), poor = fit.error > .06;
      c.append(node('h3', '', 'Fit to ' + name)); chart(c, 'Free-air impedance', 'Ω, magnitude', [{ name: 'Measured', slot: 1, values: rows.map(r => r.value) }, { name: 'Fitted', slot: 2, values: rows.map(r => Math.hypot(...root.SPM.impedance.freeAir(fit, r.f))) }], { zero: true, rows });
      table(c, [['Difference, RMS', status(fmt(fit.error * 100) + '%', poor ? 'bad' : 'ok', poor ? 'loose fit' : 'close fit')], ['Range used', fmt(fit.from, 0) + '–' + fmt(fit.to, 0) + ' Hz'], ['Fs, fitted', labelled(fit.fs, 1, ' Hz', un.combine(un.models.fitFs))], ['Qms, fitted', labelled(fit.qms, 2, '', un.combine(un.models.fitQms))], ['Qes, fitted', labelled(fit.qes, 3, '', un.combine(un.models.fitQes))]]);
      if (poor) note(c, 'The model does not follow this curve closely. The coil may behave differently from the model, the phase may be wrong, or the driver was in a vented box. Compare the curves above before using the values.', 'error');
      if (fit.re > 40) note(c, 'Re is far above that of a normal driver. Is this a response file, with levels in dB?', 'error');
      if (fit.qes > 2.5 * fit.qms) note(c, 'The resonance peak is low, so Qms and Qes are uncertain. Prefer the maker\'s values.', 'error');
      if (curve[0].phase === null) note(c, 'The file has no phase, so only the magnitude was used.');
      note(c, 'Only use a curve measured in free air. A driver in a closed box gives an equally close fit with a wrong Fs and Q, and the curve cannot show it. An impedance curve also does not contain cone area, moving mass or equivalent volume. Check that those belong to this driver.');
      const held = button(c, 'Fit again with the Re entered above', () => { const re = get().driver.re; if (re === null) return message('Enter Re first.', true); fitDriver(measured, { re }); buildInputs(); change(); }); held.title = 'Use this when you measured Re with an ohmmeter';
      const { mi, mn, mo, word, frac, sub, mrow, paren } = math, jw = mrow(mi('j'), mi('ω'));
      notes(c, 'simFitNotes', ['Least squares on the relative error, every octave weighted alike. The curve should be measured at a low level. A second resonance peak means a vented box. Le, L2 and R2 describe the curve together; none of them is well determined alone.', 'Against the values of Dayton Audio\'s own system, with their Re held: Fs within 2% for all three drivers tried; Qms and Qes within 4% for the RS100-4 cone driver, but up to 31% off for two tweeters with low peaks.'], [
        [[mrow(mi('Z'), mo('='), sub(mi('R'), mi('e')), mo('+'), jw, sub(mi('L'), mi('e')), mo('+'), frac(mrow(jw, sub(mi('L'), mn(2)), sub(mi('R'), mn(2))), mrow(sub(mi('R'), mn(2)), mo('+'), jw, sub(mi('L'), mn(2)))), mo('+'), frac(mrow(sub(mi('R'), mi('e')), sub(mi('Q'), word('ms')), mo('/'), sub(mi('Q'), word('es'))), mrow(mn(1), mo('+'), mi('j'), sub(mi('Q'), word('ms')), paren(frac(mi('f'), sub(mi('f'), mi('s'))), mo('−'), frac(sub(mi('f'), mi('s')), mi('f'))))))], 'Impedance of the driver in free air.']]);
    }

    /* The list of known drivers, for a driver d: Custom is what no library driver matches, edited values or none. Choosing one puts its values in d. Answers with a function that shows the present match. */
    function library(parent, d, after) {
      const known = [w5, rst28, rs100, example, ...readLibrary()], full = known.map(x => ({ ...defaults().driver, ...x })), load = node('label', 'field'), list = node('select');
      for (const [i, text] of [...known.map((x, i) => [String(i), nameOf(x)]), ['custom', 'Custom']]) { const o = node('option', '', text); o.value = i; list.append(o); }
      const show = () => { const i = full.findIndex(x => Object.keys(x).every(k => x[k] === d[k])); list.value = i < 0 ? 'custom' : String(i); }; show();
      list.addEventListener('change', () => { if (measured?.driver === d) measured = null; Object.assign(d, defaults().driver, list.value === 'custom' ? {} : known[+list.value]); after(); }); load.append(node('span', '', 'Driver library'), list); parent.append(load); return show;
    }
    function buildInputs() {
      const { simulation: s, driver: d, speakers } = get(), rebuild = () => { buildInputs(); change(); };
      const mode = clear('simMode'); for (const [label, on] of [['Guided', false], ['All parameters', true]]) { const b = button(mode, label, () => { all = on; buildInputs(); }); b.className = all === on ? 'active' : ''; b.setAttribute('aria-pressed', String(all === on)); }
      const who = clear('simSpeaker'); if (speakers.names.length) {
        const row = node('label', 'field'), list = node('select'); speakers.names.forEach((text, i) => { const o = node('option', '', text); o.value = String(i); list.append(o); }); list.value = String(speakers.shown);
        list.addEventListener('change', () => speakers.pick(+list.value)); row.append(node('span', '', 'Speaker'), list); who.append(row); note(who, 'Each speaker has its own driver. Under Components you choose which ones drive the box.'); roleNote = note(who, '');
      }
      const p = clear('simDriver'); note(p, (all ? '' : 'Copy these from the driver\'s datasheet. You can type another unit after a number, such as 0.42 ft³. ') + '* Required.');
      const use = data => { measured = null; Object.assign(d, defaults().driver, data); rebuild(); }, name = nameOf, saved = readLibrary(); showPreset = library(p, d, rebuild);
      words(p, d, 'maker', 'Manufacturer'); words(p, d, 'model', 'Model'); pick(p, d, 'type', 'Type', types); pick(p, d, 'source', 'Where the values come from', sources, rebuild); if (all) words(p, d, 'conditions', 'Measurement conditions');
      for (const k of needed) entry(p, d, k, ...fields[k], { required: true });
      note(p, 'Enter the moving mass or the equivalent volume. With both, the mass is used and the volume is checked against it.');
      for (const k of either) entry(p, d, k, ...fields[k], { required: true });
      for (const k of useful) entry(p, d, k, ...fields[k]);
      if (all) { p.append(node('h3', '', 'Cross-checks and advanced values')); for (const k of extra) entry(p, d, k, ...fields[k]); notes(p, 'simDriver', ['Qts, Bl, Rms and Cms are checked against the other values, never averaged with them. Cms sets the suspension only when neither Mms nor Vas is entered.', 'L2 and R2 describe eddy-current losses in the pole piece (the LR-2 model). Both are needed for them to count.']); }
      const row = node('div', 'buttons'); p.append(row);
      const file = node('input'); file.type = 'file'; file.accept = '.json,.zma,.txt,.csv'; file.hidden = true; file.onchange = async () => { const f = file.files[0]; if (f) importDriver(f.name, await f.text()); };
      row.append(file); button(row, 'Import driver or impedance', () => file.click()); button(row, 'Export driver', () => download(JSON.stringify({ format: 'speaker-driver', version: 1, driver: d }, null, 2), 'application/json', 'driver', 'json'));
      const write = drivers => { try { localStorage.setItem('drivers', JSON.stringify(drivers)); } catch { return message('This browser does not allow saving. Export the driver instead.', true); } rebuild(); };
      button(row, 'Save to library', () => { if (!name(d)) return message('Give the driver a manufacturer or model name first.', true); write([...saved.filter(x => name(x) !== name(d)), { ...d }]); message('Saved ' + name(d) + ' in this browser'); });
      if (saved.some(x => name(x) === name(d))) button(row, 'Remove from library', () => write(saved.filter(x => name(x) !== name(d))));
      button(row, 'Clear driver', () => use({})); drawFit();
      const b = clear('simBox'); pick(b, s, 'kind', 'Enclosure', kinds, rebuild);
      note(b, { Ported: 'Box volume and ports come from the model.', Sealed: 'Uses the net volume of the model, with the modelled ports plugged. They still take up their volume.', 'Passive radiator': 'Uses the net volume of the model, with the modelled ports plugged. They still take up their volume.', 'Infinite baffle': 'The back of the cone radiates into a separate, unlimited space. The box is ignored.' }[s.kind]);
      if (s.kind !== 'Infinite baffle') { pick(b, s, 'space', 'Speaker placement', spaces, rebuild); note(b, s.space === 'Free-standing' ? 'Away from walls and floor, heard far away straight in front. Uses the outside size, the speakers that drive the box and the port mouths of the model.' : 'Flush in a large flat wall, the usual reference for bass. A box standing free is up to 6 dB lower there.'); }
      const alike = node('div'), mixed = node('div'); b.append(alike, mixed); countRows = { alike, mixed }; note(mixed, 'The speakers that drive the box have different drivers. Each counts once, and all are wired in parallel without a crossover.');
      note(alike, 'The drivers are those of the speakers that drive the box.'); entry(alike, s, 'series', 'Drivers in series per string', '1', { optional: false, integer: true });
      if (s.kind === 'Passive radiator') {
        const r = s.radiator; b.append(node('h3', '', 'Passive radiator')); entry(b, r, 'count', 'Number of passive radiators', '1', { optional: false, integer: true });
        for (const k of ['fs', 'qms', 'sd']) entry(b, r, k, ...fields[k], { required: true }); for (const k of ['mms', 'vas']) entry(b, r, k, ...fields[k], { required: true });
        entry(b, r, 'added', 'Added mass on each', 'g', { optional: false }); entry(b, r, 'xmax', ...fields.xmax); note(b, 'Enter datasheet values without added mass. With both mass and volume, the mass is used.');
      }
      if (all && s.kind !== 'Infinite baffle') {
        entry(b, s, 'compliance', 'Filling factor on box compliance', '1', { optional: false }); entry(b, s, 'ql', 'Leakage loss QL', '1'); entry(b, s, 'qa', 'Absorption loss QA', '1'); if (s.kind === 'Ported') entry(b, s, 'qp', 'Extra port loss QP', '1');
        notes(b, 'simBox', ['The filling factor changes the box\'s effective compliance, never its physical volume. 1 means no filling, or leaves it to the damping material under Components. 1.4 is the limit for perfectly isothermal air.', 'QL, QA and QP are referred to the box tuning, or to the closed-box resonance. Leave one empty to leave that loss out; an empty QA then follows from the damping material, if there is any. QL = 7 is a customary assumption for a well-built vented box, not a measurement of yours. Viscous and thermal losses at the port walls are always calculated; QP adds to them.']);
      }
      const v = clear('simDrive'); entry(v, s, 'voltage', 'Input voltage, RMS', 'V', { optional: false }); if (all) entry(v, s, 'sourceResistance', 'Cable and crossover resistance', 'Ω', { optional: false });
      note(v, '2.83 V is 1 W into 8 Ω. The model is linear: 20 dB more input means 20 dB more output, excursion and air speed, which a real driver does not follow near its limits.');
      const a = clear('simAir'); entry(a, s.air, 'temperature', 'Temperature', '°C', { optional: false }); entry(a, s.air, 'pressure', 'Pressure', 'hPa', { optional: false }); entry(a, s.air, 'humidity', 'Relative humidity', '%', { optional: false });
      note(a, 'Used by every calculation: tuning, port length, room and driver simulation.');
      const e = clear('simTolerance'), tol = s.tolerance; note(e, 'How far your entries may be off. They widen the error labels beside the results.');
      entry(e, tol, 'dimension', 'Dimensions', 'mm', { optional: false }); entry(e, tol, 'volume', 'Net volume, for what is not modelled', '%', { optional: false }); entry(e, tol, 'material', 'Panel stiffness and density', '%', { optional: false });
      const automatic = (key, normal, own) => { const input = entry(e, tol, key, key === 'vas' ? 'Equivalent volume Vas' : 'Other driver values', '%'); input.placeholder = String(d.source === 'Own measurement' ? own : normal); }; automatic('driver', 10, 5); automatic('vas', 20, 5);
      note(e, 'Starting values are our assumptions. Left empty, driver values count as ±10% and Vas as ±20%, or ±5% for your own measurements.');
      const w = clear('simPanel'), t = s.panel; note(w, 'Finds the lowest bending resonance of each panel. Take the values from the sheet\'s datasheet; wall thickness and size come from the cabinet.');
      entry(w, t, 'modulus', 'Elastic modulus E, in bending', 'GPa', { required: true }); entry(w, t, 'density', 'Density', 'kg/m³', { required: true }); entry(w, t, 'poisson', 'Poisson\'s ratio', '1', { required: true });
      for (const [k, side] of [['bracesW', 'width'], ['bracesH', 'height'], ['bracesD', 'depth']]) entry(w, t, k, 'Braces dividing the ' + side, '1', { optional: false, integer: true });
    }

    /* A line chart over frequency. The charts of a sweep share the pointer position; a chart with its own rows (each with f) does not. lines: series of { name, slot, values, band: { low, high, label } }; the band of the chosen line is shaded; marks: horizontal limits. sure: rows [first, last] where a line rests on a calculation; it is dashed elsewhere. */
    function chart(parent, title, unit, lines, { marks = [], span = null, floor = -Infinity, digits = 1, zero = false, rows: own = null } = {}) {
      const rows = own || last.result.rows, from = rows[0].f, to = rows[rows.length - 1].f, W = 340, H = 168, left = 32, right = 8, topPad = 8, bottom = 20;
      const values = lines.flatMap(l => l.values).filter(Number.isFinite), most = Math.max(...values);
      let hi = zero ? most * 1.05 || 1 : most, lo = zero ? 0 : Math.max(floor, Math.min(...values)); if (span) lo = Math.max(lo, hi - span); if (hi - lo < 1e-9) hi = lo + 1;
      const raw = (hi - lo) / 5, base = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(k => k * base).find(x => x >= raw); lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
      const x = f => left + Math.log(f / from) / Math.log(to / from) * (W - left - right), y = v => topPad + (hi - v) / (hi - lo) * (H - topPad - bottom), show = v => Number.isFinite(v) ? fmt(v, digits) : '—';
      const card = node('figure', 'sim-chart'), head = node('figcaption'), legend = node('div', 'sim-legend'), plot = node('div', 'plot'), cross = node('i'); let svg = '';
      const places = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); for (let k = 0; k <= Math.round((hi - lo) / step); k++) { const v = lo + k * step; svg += '<path class="rule" d="M' + left + ' ' + y(v) + 'H' + (W - right) + '"/><text x="' + (left - 6) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + v.toFixed(places).replace('-', '−') + '</text>'; }
      for (const f of [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000]) if (f >= from * .999 && f <= to * 1.001) svg += '<path class="rule" d="M' + x(f) + ' ' + topPad + 'V' + (H - bottom) + '"/><text x="' + x(f) + '" y="' + (H - 6) + '" text-anchor="' + (f > to * .93 ? 'end' : 'middle') + '">' + (f < 1000 ? f : f / 1000 + (f === 1000 ? ' kHz' : 'k')) + '</text>';
      for (const m of marks) if (m.value <= hi && m.value >= lo) svg += '<path class="limit" d="M' + left + ' ' + y(m.value) + 'H' + (W - right) + '"/><text x="' + (W - right - 4) + '" y="' + (y(m.value) + (y(m.value) < topPad + 10 ? 11 : -4)) + '" text-anchor="end">' + m.label + '</text>';
      for (const l of [...lines].reverse()) { let d = '', pen = false; l.values.forEach((v, i) => { if (!Number.isFinite(v) || (l.wrap && i && Math.abs(v - l.values[i - 1]) > 180)) pen = false; if (Number.isFinite(v)) { d += (pen ? 'L' : 'M') + x(rows[i].f).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; } }); if (!l.sure) { svg += '<path class="series s' + l.slot + '" d="' + d + '"/>'; continue; } const piece = (a, b, more) => { const list = l.values.map((v, i) => [v, i]).slice(a, b + 1).filter(p => Number.isFinite(p[0])); if (list.length > 1) svg += '<path class="series s' + l.slot + '"' + more + ' d="M' + list.map(([v, i]) => x(rows[i].f).toFixed(1) + ' ' + y(v).toFixed(1)).join('L') + '"/>'; }, dash = ' stroke-dasharray="4 4"'; piece(0, l.sure[0], dash); piece(...l.sure, ''); piece(l.sure[1], rows.length - 1, dash); }
      const bands = lines.map(l => { if (!l.band) return ''; const point = (v, i) => Number.isFinite(v) ? x(rows[i].f).toFixed(1) + ' ' + Math.max(-H, Math.min(2 * H, y(v))).toFixed(1) : null, there = l.band.high.map(point), back = l.band.low.map(point).reverse(); return there.includes(null) || back.includes(null) ? '' : '<path class="series band b' + l.slot + '" d="M' + there.join('L') + 'L' + back.join('L') + 'Z"/>'; });
      svg = bands.join('') + svg; const clip = 'clip' + drawn++; plot.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + title + ' in ' + unit + ' against frequency"><clipPath id="' + clip + '"><rect x="' + left + '" y="' + topPad + '" width="' + (W - left - right) + '" height="' + (H - topPad - bottom) + '"/></clipPath>' + svg.replaceAll('class="series', 'clip-path="url(#' + clip + ')" class="series') + '</svg>';
      const choose = k => { chosenLine.set(title, k); [...plot.querySelectorAll?.('.band') ?? []].forEach(b => b.style.display = b.classList.contains('b' + lines[k].slot) ? '' : 'none'); picks.forEach((b, i) => { b.className = i === k ? 'on' : ''; b.setAttribute('aria-pressed', String(i === k)); }); shownLine = k; }, picks = []; let shownLine = 0;
      const readouts = lines.map((l, k) => { const choosable = lines.length > 1 && l.band, item = node(choosable ? 'button' : 'span'), value = node('b'); if (choosable) { item.type = 'button'; item.title = 'Show the error of this curve'; item.onclick = () => choose(k); picks.push(item); } if (lines.length > 1) item.append(node('i', 's' + l.slot), node('span', '', l.name + ' ')); item.append(value); value.style.minWidth = Math.max(...l.values.map(v => show(v).length)) + 'ch'; legend.append(item); return value; }), where = node('span', 'note');
      head.append(node('strong', '', title), node('span', 'note', unit)); const labelled = lines.find(l => l.band); if (labelled) head.append(errorOf(labelled.band.label, '± ' + labelled.band.label.word.toLowerCase())); plot.append(where); where.className = 'note where'; plot.append(cross); card.title = title; card.append(head, legend, plot); parent.append(card); if (picks.length) choose(Math.min(chosenLine.get(title) ?? 0, lines.length - 1));
      const rest = () => { cross.style.opacity = 0; where.textContent = ''; readouts.forEach(r => r.textContent = ''); }; rest();
      const group = own ? [] : charts; group.push({ rest, at: i => { cross.style.opacity = 1; cross.style.left = x(rows[i].f) / W * 100 + '%'; where.textContent = fmt(rows[i].f, rows[i].f < 100 ? 1 : 0) + ' Hz'; readouts.forEach((r, k) => { const { values, band } = lines[k]; r.textContent = show(values[i]); if (band && k === shownLine) where.textContent += ': ' + show(band.low[i]) + ' to ' + show(band.high[i]); }); } });
      plot.onpointermove = e => { const r = plot.getBoundingClientRect(), t = ((e.clientX - r.left) / r.width * W - left) / (W - left - right), i = Math.round(Math.max(0, Math.min(1, t)) * (rows.length - 1)); group.forEach(c => c.at(i)); };
      plot.onpointerleave = () => group.forEach(c => c.rest());
    }

    /* Draws the charts once they can be seen. */
    let waiting = false;
    function showCharts() { if (waiting && layout.graphsOpen && last) { waiting = false; const { simulation: s, geometry } = get(); drawCharts(s, geometry.names); } }
    function pickCharts(host) {
      const bar = clear('chartPicks');
      for (const card of [...host.children]) {
        const title = card.title, b = button(bar, title, () => { const i = layout.charts.indexOf(title); if (i < 0) layout.charts.push(title); else layout.charts.splice(i, 1); keep(); show(); }), show = () => { const on = !layout.charts.includes(title); card.hidden = !on; b.className = on ? 'active' : ''; b.setAttribute('aria-pressed', String(on)); }; show();
      }
    }
    /* The choice between all speakers together and one of them. parts: { key, name, kind } each. */
    function buildParts(parts) {
      const host = clear('chartSpeaker'); if (!parts.some(p => p.key === part)) part = null; if (!parts.length) return;
      const list = node('select'); for (const [value, text] of [['', 'All speakers'], ...parts.map(p => [String(p.key), p.name])]) { const o = node('option', '', text); o.value = value; list.append(o); } list.value = part === null ? '' : String(part); list.setAttribute('aria-label', 'Speaker shown in the graphs');
      list.addEventListener('change', () => { part = list.value === '' ? null : +list.value; const { simulation: s, geometry } = get(); drawCharts(s, geometry.names); }); host.append(list);
    }
    /* The sweep of one speaker's part, with its errors. Kept until the build changes. */
    function partOf({ kind }, geometry) {
      const { result, sum, solved } = last, kept = (last.parts ||= [])[kind] ??= (r => ({ result: r, errors: findErrors(get().simulation, { result: r, sum }, geometry) }))(root.SPM.box.sweep(result.system, { voltage: result.voltage, part: kind }));
      return { ...kept, solved: solved && { ...solved, ...root.SPM.box.sweep(solved.system, { voltage: result.voltage, part: kind }) } };
    }
    function drawCharts(s, names) {
      if (!layout.graphsOpen) { waiting = true; return; }
      const { speakers, geometry } = get(), alone = speakers.parts.find(p => p.key === part), about = $('chartNote'), left = speakers.out.join(' '); about.textContent = [left, alone ? 'Only the part of ' + alone.name + ' while all speakers play. Levels and air speeds of the parts add up with their phase, so not as plain numbers. Impedance is that of this driver.' : ''].filter(Boolean).join(' '); about.hidden = !about.textContent; about.className = 'chart-note ' + (left ? 'error' : 'note');
      const shownNow = alone ? partOf(alone, geometry) : last, host = clear('simCharts'), { rows, system } = shownNow.result, { bands } = shownNow.errors, shownKinds = alone ? [system.kinds[alone.kind]] : system.kinds, line = (name, slot, key, more) => ({ name, slot, values: rows.map((/^speed/.test(key) ? speedCurve(+key.slice(5)) : /^cone/.test(key) ? coneCurve(+key.slice(4)) : curves[key])[1]), band: bands[key], ...more }); charts = [];
      const ported = s.kind === 'Ported', radiator = system.radiator, free = system.space, { solved } = shownNow, near = solved && rows.map((r, i) => i).filter(i => Math.abs(Math.log2(rows[i].f / solved.frequency)) <= .5);
      // Beside the first curve of a chart, from the losses of the airflow solution. Exact only at its frequency and drive.
      const beside = key => solved && ported ? [{ name: 'With solved losses', slot: 4, values: solved.rows.map(key === 'speed' ? r => Math.max(...r.flows.map(x => x.peak)) : curves[key][1]), sure: near.length ? [near[0], near[near.length - 1]] : [0, 0] }] : [];
      chart(host, 'Sound pressure level', free ? 'dB, 1 m, free-standing' : 'dB, 1 m, in a large wall', [line('Total', 1, 'spl'), ...(ported || radiator ? [line('Cone', 2, 'splCone'), line(ported ? 'Ports' : 'Passive radiators', 3, 'splPort')] : []), ...beside('spl')], { span: 50 });
      if (free) chart(host, 'Baffle step', 'dB, cone, against a large wall', [line('Cone', 1, 'step')]);
      chart(host, 'Cone excursion', 'mm, one way, peak', system.groups && !alone ? system.kinds.length > 3 ? [line('Largest of all cones', 1, 'excursion')] : system.kinds.map((k, i) => line(k.name, i + 1, 'cone' + i)) : [line('Cone', 1, 'excursion'), ...beside('excursion')], { zero: true, digits: 2, marks: shownKinds.filter(k => k.driver.xmax !== null).map(k => ({ value: k.driver.xmax * 1000, label: 'Xmax' + (k.name && !alone ? ' ' + clean(k.name) : '') })) });
      if (radiator) chart(host, 'Passive radiator excursion', 'mm, one way, peak', [line('Passive radiator', 1, 'radiator')], { zero: true, digits: 2, marks: radiator.xmax === null ? [] : [{ value: radiator.xmax * 1000, label: 'Xmax' }] });
      if (ported) {
        // Three hues stay apart for every reader; more ports show the fastest one only.
        const many = names.length > 3, highest = get => rows.map((_, i) => Math.max(...names.map((_, k) => get(bands['speed' + k])[i]))), lines = many ? [{ name: 'Fastest port', slot: 1, values: rows.map(r => Math.max(...r.flows.map(x => x.peak))), band: { low: highest(b => b.low), high: highest(b => b.high), label: bands.speed0.label } }] : names.map((name, i) => line(name, i + 1, 'speed' + i));
        chart(host, 'Port air speed', 'm/s, peak, fastest point', [...lines, ...beside('speed')], { zero: true, digits: 2, marks: [{ value: 17, label: '17 m/s' }] });
      }
      chart(host, 'Impedance', 'Ω, magnitude', [line('Impedance', 1, 'impedance'), ...beside('impedance')], { zero: true });
      chart(host, 'Impedance phase', 'degrees', [line('Phase', 1, 'impedancePhase')], { digits: 0 });
      chart(host, 'Group delay', 'ms', [line('Delay', 1, 'delay')], { floor: -20 }); // a cancellation notch gives a deep, meaningless dip
      chart(host, 'Acoustic phase', 'degrees, travel time removed', [line('Phase', 1, 'phase', { wrap: true })], { digits: 0 });
      pickCharts(host);
    }

    const shown = (key, value) => { const [, unit] = fields[key], v = root.SPM.units.fromSI(value, unit); return Number(v.toPrecision(3)) + (unit === '1' ? '' : ' ' + unit); };
    const status = (text, kind, label) => { const e = typeof text === 'string' ? node('span', '', text) : text; e.append(pill(label, kind)); return e; };
    function drawResults(s, names) {
      const c = clear('simResults'), { result, sum, errors: { labels: L } } = last, { system } = result, d = system.driver, at = f => ' at ' + fmt(f, 0) + ' Hz', outside = 'Outside 10 Hz–1 kHz';
      for (const text of get().speakers.out) note(c, text, 'error');
      if (system.groups) note(c, 'Different drivers share the box. They are wired in parallel and there is no crossover: each gets the whole signal, a tweeter the bass as well. Levels count every cone, also far below its own resonance.', 'error');
      if (system.kinds.some(k => k.driver.checks.some(x => x.level === 'bad'))) note(c, 'The driver values contradict each other. Results use the set named under Driver values, so check the entries before relying on them.', 'error');
      if (system.kinds.some(k => k.source === 'Illustrative example')) note(c, 'Example driver: made-up values, not a real product.', 'error');
      if (system.radiator && Math.abs(system.radiator.vasOff) > .15) note(c, 'The passive radiator\'s mass and equivalent volume contradict each other by ' + fmt(Math.abs(system.radiator.vasOff) * 100, 0) + '%. The mass is used.', 'error');
      const rows = [];
      if (system.damping) rows.push(['Air softer through damping material', fmt(100 * (system.compliance - 1), 0) + ' %' + (system.damping.compliance ? ', entered' : ' (estimated)')], ['Absorption loss QA with it', fmt(system.qa, 1) + (system.damping.qa ? ', entered' : ' (estimated)')]);
      if (result.fb) rows.push(['Box tuning', L.fb ? labelled(result.fb, 1, ' Hz', L.fb) : fmt(result.fb) + ' Hz']); if (system.radiator) rows.push(['Passive radiator resonance, with added mass', labelled(system.radiator.fs, 1, ' Hz', L.radiatorFs)]); if (result.closed) rows.push(['Closed-box resonance', labelled(result.closed.fc, 1, ' Hz', L.fc)], ['Closed-box Q, before box losses', labelled(result.closed.qtc, 2, '', L.qtc)]);
      const placed = system.space; rows.push(['Level above resonance' + (placed ? ', in a large wall' : ''), labelled(sum.passband, 1, ' dB', L.passband)]); if (placed) rows.push(['Same, standing free at low frequencies', labelled(sum.passband - 20 * Math.log10(2), 1, ' dB', L.passbandFree)], ['Baffle step, halfway', sum.step === null ? outside : labelled(sum.step, 0, ' Hz', L.step)]);
      rows.push(['−3 dB point' + (placed ? ', without the baffle step' : ''), sum.f3 === null ? outside : labelled(sum.f3, 1, ' Hz', L.f3)], ['−10 dB point' + (placed ? ', without the baffle step' : ''), sum.f10 === null ? outside : labelled(sum.f10, 1, ' Hz', L.f10)], ['Lowest impedance', labelled(sum.lowest.z, 1, ' Ω' + at(sum.lowest.f), L.lowest)]); table(c, rows);
      c.append(node('h3', '', 'Limits at ' + s.voltage + ' V')); const travel = ({ peak, f }, xmax, label) => { const text = labelled(peak * 1000, 2, ' mm' + at(f), label), part = peak / xmax; return xmax === null ? text : status(text, part > 1 ? 'bad' : part > .7 ? 'warn' : 'ok', part > 1 ? 'over Xmax' : Math.round(part * 100) + '% Xmax'); };
      const limits = sum.cones ? sum.cones.map((x, i) => ['Largest excursion of ' + system.kinds[i].name + ' above 20 Hz', travel(x, x.xmax, L.cones[i].peak)]) : [['Largest excursion above 20 Hz', travel(sum.excursion, d.xmax, L.excursion)]]; if (sum.radiator) limits.push(['Largest passive radiator excursion above 20 Hz', travel(sum.radiator, system.radiator.xmax, L.radiator)]);
      if (sum.excursionVoltage !== null) limits.push([sum.radiator ? 'Input where cone or passive radiator reaches Xmax above 20 Hz' : sum.cones ? 'Input where the first cone reaches Xmax above 20 Hz' : 'Input that reaches Xmax above 20 Hz', labelled(sum.excursionVoltage, 1, ' V', L.excursionVoltage)]); if (sum.powerVoltage !== null) limits.push([sum.cones ? 'Input where the first driver reaches its rated power' : 'Input that reaches rated power', labelled(sum.powerVoltage, 1, ' V', L.powerVoltage)]); table(c, limits); if (sum.cones?.some(x => x.xmax === null)) note(c, 'Without Xmax and not counted in the limits: ' + system.kinds.filter(k => k.driver.xmax === null).map(k => k.name).join(', ') + '.');
      sum.port.forEach((p, i) => {
        c.append(node('h3', '', names.length > 1 ? names[i] + ' airflow' : 'Port airflow')); const kind = p.peak >= 17 ? 'bad' : p.peak >= 10 ? 'warn' : 'ok';
        table(c, [['Fastest air, peak', status(labelled(p.peak, 1, ' m/s' + at(p.f), L.port[i].peak), kind, kind === 'bad' ? 'high' : kind === 'warn' ? 'watch' : 'low')], ['Fastest air, RMS', labelled(p.rms, 1, ' m/s', L.port[i].peak)], ['Mach number', labelled(p.mach, 3, '', L.port[i].mach)], ['Reynolds number, port diameter', labelled(p.reynolds, 0, '', L.port[i].reynolds)], ['Reynolds number, boundary layer', status(labelled(p.layerReynolds, 0, '', L.port[i].layerReynolds), p.layerReynolds > 550 ? 'warn' : 'ok', p.layerReynolds > 550 ? 'turbulent' : 'laminar')], ['Air stroke ÷ port diameter', labelled(p.stroke, 2, '×', L.port[i].stroke)]]);
      });
      if (sum.port.length) notes(c, 'simPort', ['The boundary layer in a smooth straight pipe turns turbulent when its Reynolds number passes roughly 500–550. Bends, flares, roughness and the mouths move that point. These numbers describe the flow; none of them alone predicts audible chuffing. For an estimate of the noise, run the airflow solver.', '17 m/s and 10 m/s are the customary marks used under Air velocity.']);
      system.kinds.forEach(({ name, driver: d }, i) => {
        c.append(node('h3', '', 'Driver values' + (name && ' of ' + name))); const checks = new Map(d.checks.map(k => [k.key, k])), own = (system.groups ? L.cones[i] : L).driver;
        table(c, ['mms', 'cms', 'vas', 'bl', 'rms', 'qts'].map(k => { const seen = checks.get(k), label = fields[k][0], value = shown(k, d[k]); if (k === d.basis) return [label, value + ' (entered)']; const e = !seen ? node('span', '', value + ' (derived)') : status(value + ', entered ' + shown(k, seen.given), seen.level, (seen.off < 0 ? '−' : '+') + fmt(Math.abs(seen.off) * 100, 0) + '%'); e.append(errorOf(own[k])); return [label, e]; }));
        if (checks.has('xmech')) note(c, 'Xmech is smaller than Xmax. The mechanical limit cannot come before the linear limit.', 'error');
      });
      const { mi, mn, mo, word, frac, sub, sup, mrow, paren } = math, jw = mrow(mi('j'), mi('ω')), Zb = sub(mi('Z'), word('box')), Sd = sub(mi('S'), mi('d'));
      notes(c, 'simDriverValues', ['Suspension and mass come from the value marked entered, with Fs. Bl comes from Qes and Rms from Qms. Percentages show how far a redundant entry is from what the others imply: within 5% is normal rounding, above 15% is a contradiction.'], [
        [[mrow(sub(mi('M'), word('ms')), mo('='), frac(mn(1), mrow(sup(paren(mn(2), mi('π'), sub(mi('f'), mi('s'))), mn(2)), sub(mi('C'), word('ms'))))), mrow(sub(mi('V'), word('as')), mo('='), mi('ρ'), sup(mi('c'), mn(2)), sup(Sd, mn(2)), sub(mi('C'), word('ms')))], 'Mass, compliance and equivalent volume.'],
        [[mrow(word('Bl'), mo('='), '<msqrt>' + frac(mrow(mn(2), mi('π'), sub(mi('f'), mi('s')), sub(mi('M'), word('ms')), sub(mi('R'), mi('e'))), sub(mi('Q'), word('es'))) + '</msqrt>')], 'Force factor.'],
        [[mrow(sub(mi('R'), word('ms')), mo('='), frac(mrow(mn(2), mi('π'), sub(mi('f'), mi('s')), sub(mi('M'), word('ms'))), sub(mi('Q'), word('ms'))))], 'Mechanical resistance.']]);
      const m = clear('simModel');
      table(m, [['Model', 'Linear, lumped driver and box'], ['Ports', 'Lossy transmission line'], ['Placement', system.space ? 'Free-standing, boundary elements' : 'In an infinite wall'], ['Driver data', [...new Set(system.kinds.map(k => k.source))].join(', ')], ['Checked against theory', status('Yes', 'ok', 'verified')], ['Checked against measurements', status('Port tuning, closed-box level', 'warn', 'partly')], ['Uncertainty', 'See the label beside each value']]);
      note(m, 'Expect results no better than the driver data. Real samples commonly differ from a datasheet, most of all in Fs, Vas and Q.');
      notes(m, 'simModel', ['Measurements: three published ports of known shape (straight, rounded and elliptical; Salvatti, Button and Devantier, AES preprint 4855) tune within 1.5% of the prediction. In one published vented box the lower impedance peak agreed within 1% and the tuning within 6%, but the peaks set by the driver were 15–21% off, where the author doubted the driver data. For one driver, the Dayton Audio RS100-4, the level predicted from the maker\'s parameters is within 1.5 dB of the maker\'s 1 m measurement from 80 Hz to 1 kHz; for two Seas woofers in closed boxes it is within 1 dB of the maker\'s measurement from 63 to 250 Hz, once 6 dB is taken off because those boxes stood free. At the lowest frequencies, below 60 Hz for the Dayton and 45 Hz for the Seas drivers, the measured levels fall faster than predicted. Response of a vented box, excursion, air speed and losses have not been compared with measurements.',
        'With different drivers every kind has its own current, travel and limits; all share the box pressure, the voltage and the source resistance. A closed box then has no single resonance or Q, so none is shown.',
        'Assumes: rigid piston motion, constant driver values, uniform box pressure, plane waves in the ports, smooth port walls, and a distant on-axis listener.',
        system.space ? 'Free-standing: the sound field around the rigid outside of the box is solved for a far listener straight in front, with each cone and port mouth in its place. At low frequencies sound spreads all round, 6 dB below a large wall. Higher up it can rise above the wall level, depending on the width, height and driver position. With several speakers of one kind their average is used. Leaks and passive radiators are placed in the middle of the back. Against a separate time-domain calculation the baffle step is within about 0.5 dB up to 1 kHz for cabinets up to 1.2 m high, and within about 1 dB for larger ones. A published 20 × 34 cm panel measured within 1.3 dB from 400 Hz to 1 kHz. No complete cabinet has been compared.' : 'In a large wall: cone and port radiate from one place into half space. A box standing free is up to 6 dB lower in the bass; choose Free-standing to calculate it.',
        'Leaves out: cone breakup, directivity, floor, walls and the room, box standing waves, coil heating, large-signal changes in Bl, compliance and inductance, and port turbulence or compression.',
        'Use it from about 10 Hz up to where the box or the cone is about a quarter wavelength across, a few hundred hertz for most woofers. The charts continue to 1 kHz to show inductance and port resonances.',
        'Input is RMS. Excursion and air speed are peak values, 1.414 times RMS for a sine.',
        'Sources: Thiele, JAES 19 (1971); Small, JAES 20–21 (1972–73) for the driver and box; Kirchhoff\'s wide-tube limit for port wall losses; Levine and Schwinger, Phys. Rev. 73, 383 (1948) for the free end.'], [
        [[mrow(sub(mi('Z'), word('in')), mo('='), sub(mi('R'), mi('e')), mo('+'), jw, sub(mi('L'), mi('e')), mo('+'), frac(sup(paren(word('Bl')), mn(2)), mrow(sub(mi('Z'), mi('m')), mo('+'), mi('N'), sup(Sd, mn(2)), Zb)))], 'Impedance of one of N identical drivers sharing the box.'],
        [[mrow(sub(mi('Z'), mi('m')), mo('='), sub(mi('R'), word('ms')), mo('+'), jw, sub(mi('M'), word('ms')), mo('+'), frac(mn(1), mrow(jw, sub(mi('C'), word('ms')))))], 'Mechanical impedance of cone and suspension.'],
        [[mrow(frac(mn(1), Zb), mo('='), frac(mn(1), mrow(sub(mi('R'), mi('a')), mo('+'), frac(mn(1), mrow(jw, sub(mi('C'), mi('b')))))), mo('+'), frac(mn(1), sub(mi('R'), mi('l'))), mo('+'), mo('∑'), frac(mn(1), sub(mi('Z'), word('port')))), mrow(sub(mi('C'), mi('b')), mo('='), frac(mi('V'), mrow(mi('ρ'), sup(mi('c'), mn(2)))))], 'Box: compliance with absorption, leakage and every port in parallel. A sealed box has no port term; a passive radiator takes its place with (Rms + jωMms + 1/jωCms) / Sd².'],
        [[mrow(mi('p'), mo('='), frac(mrow(jw, mi('ρ')), mrow(mn(2), mi('π'), mi('r'))), paren(sub(mi('U'), word('cone')), mo('+'), sub(mi('U'), word('port')), mo('+'), sub(mi('U'), word('leak'))))], 'Pressure at r = 1 m from the total volume velocity, into half space. For a free-standing box each U is first multiplied by its own H.'],
        ...(system.space ? [[[mrow(mi('H'), mo('='), frac(mrow(mi('P'), paren(mi('x'))), mrow(mn(2), sub(mi('P'), word('wave'))))), mrow(frac(mi('P'), mn(2)), mo('='), sub(mi('P'), word('wave')), mo('+'), mo('∮'), mi('P'), frac(mrow(mo('∂'), mi('G')), mrow(mo('∂'), mi('n'))), mi('d'), mi('S')), mrow(mi('G'), mo('='), frac(sup(mi('e'), mrow(mo('−'), mi('j'), mi('k'), mi('r'))), mrow(mn(4), mi('π'), mi('r'))))], 'Free-standing box: P is the pressure a wave from the listener makes on the box surface. By reciprocity it gives what the listener hears from a source at x.']] : []),
          [[mrow(sub(mi('τ'), mi('g')), mo('='), mo('−'), frac(mrow(mi('d'), mi('φ')), mrow(mi('d'), mi('ω'))))], 'Group delay.']]);
      const out = node('div', 'buttons'); m.append(out); button(out, 'Export data (CSV)', () => download(toCSV(result, names, last.errors), 'text/csv', 'speaker-response', 'csv'));
    }
    /* Panel resonances need no driver, so they are shown on their own. */
    function drawPanels({ modulus, density, poisson, bracesW, bracesH, bracesD }, { size, thickness }) { // size: interior
      const c = clear('simPanelOut'), absent = [['elastic modulus', modulus], ['density', density], ['Poisson\'s ratio', poisson]].filter(x => x[1] === null).map(x => x[0]);
      if (!size) return note(c, 'Works for the rectangular cabinet only, not for an imported mesh.'); if (absent.length) return note(c, 'Still needed: ' + absent.join(', ') + '.');
      const { units, panel } = root.SPM; let panels; try { panels = panel.cabinet({ ...size, braces: { w: bracesW, h: bracesH, d: bracesD } }, { modulus: units.toSI(modulus, 'GPa'), density, poisson, thickness }); } catch (e) { if (!(e instanceof RangeError)) throw e; return note(c, e.message, 'error'); }
      const size0 = size, tol = get().simulation.tolerance, solve = change => panel.cabinet({ ...size0, ...change, braces: { w: bracesW, h: bracesH, d: bracesD } }, { modulus: units.toSI(modulus, 'GPa'), density, poisson, thickness, ...change }), k = tol.material / 100, mm = tol.dimension / 1000;
      const moved = [['Stiffness', 'modulus', units.toSI(modulus, 'GPa') * k, units.toSI(modulus, 'GPa')], ['Density', 'density', density * k, density], ['Dimensions', 'thickness', mm, thickness], ...['w', 'h', 'd'].map(x => ['Dimensions', x, mm, size[x]])].filter(x => x[2] > 0 && x[2] < x[3]).map(([name, key, by, now]) => ({ name, pair: [solve({ [key]: now - by }), solve({ [key]: now + by })] }));
      c.append(node('h3', '', 'Lowest panel resonance')); table(c, panels.map((p, i) => [p.name + ', ' + fmt(p.a * 1000, 0) + ' × ' + fmt(p.b * 1000, 0) + ' mm', (e => { const text = node('span', '', fmt(p.low, 0) + '–' + fmt(p.high, 0) + ' Hz'); text.append(errorOf(e)); return text; })(un.combine(un.models.panel, un.inputs(p.low, moved.map(({ name, pair }) => ({ name, pair: pair.map(x => x[i].low) })))))]));
      if (panels.some(p => p.thick)) note(c, 'Some spans are shorter than ten times the wall thickness. The thin-plate model reads high there.');
      note(c, 'The low figure is for edges that can turn, the high one for edges held rigid. A glued cabinet lies between them. Not checked against measurements.');
      const { mi, mn, mo, frac, sup, mrow, paren } = math;
      notes(c, 'simPanelNotes', ['Assumes one uniform material that is equally stiff in every direction. Plywood is not: enter the stiffness for the weaker direction to get a cautious figure.', 'Braces are taken as rigid, evenly spaced and glued along their full length, so real braces do less. Their volume is not taken off the box volume.', 'Leaves out driver and port cutouts, the mass of mounted parts and the stiffness of the enclosed air. It does not predict how much sound a panel makes.', 'Clamped edges: G. B. Warburton, Proc. IMechE 168 (1954).'], [
        [[mrow(mi('f'), mo('='), frac(mi('π'), mn(2)), '<msqrt>' + frac(mi('D'), mrow(mi('ρ'), mi('t'))) + '</msqrt>', paren(frac(mn(1), sup(mi('a'), mn(2))), mo('+'), frac(mn(1), sup(mi('b'), mn(2))))), mrow(mi('D'), mo('='), frac(mrow(mi('E'), sup(mi('t'), mn(3))), mrow(mn(12), paren(mn(1), mo('−'), sup(mi('ν'), mn(2))))))], 'Lowest resonance of an a × b bay of thickness t with edges that can turn.'],
        [[mrow(mi('f'), mo('='), frac(mi('π'), mn(2)), '<msqrt>' + frac(mi('D'), mrow(mi('ρ'), mi('t'))) + paren(frac(mn('5.144'), sup(mi('a'), mn(4))), mo('+'), frac(mn('5.144'), sup(mi('b'), mn(4))), mo('+'), frac(mn('3.115'), mrow(sup(mi('a'), mn(2)), sup(mi('b'), mn(2))))) + '</msqrt>')], 'The same with rigidly held edges.']]);
    }
    /* Recalculates and redraws. */
    function update() {
      const list = $('simSpeaker').children[0]?.children[1]; if (list) get().speakers.names.forEach((text, i) => { if (list.children[i]) list.children[i].textContent = text; }); // names change on the speaker cards too
      errorLabel.hide(); lacking = '';
      drawPanels(get().simulation.panel, get().geometry);
      const { simulation: s, geometry, speakers } = get(), empty = $('simEmpty'), warn = text => { lacking = text; last = null; drawSolved(); clear('chartSpeaker'); empty.hidden = false; $('simEmptyHelp').hidden = $('simExample').hidden = !!speakers.idle; $('simReady').hidden = true; clear('simResults'); clear('simModel'); clear('simCharts'); clear('chartPicks'); $('simEmptyText').textContent = text; note($('simResults'), text); };
      if (countRows) { countRows.alike.hidden = !!geometry.groups || s.count < 2 && s.series < 2; countRows.mixed.hidden = !geometry.groups; }
      if (roleNote) { roleNote.textContent = speakers.role; roleNote.hidden = !speakers.role; } if (speakers.idle) return warn(speakers.idle);
      try {
        const system = buildSystem(s, geometry);
        if (system.missing) return warn(needs(system.missing).replace('needed', 'needed' + (system.of ? ' for the ' + system.of : '')));
        const result = root.SPM.box.sweep(system, { voltage: s.voltage }); last = { result, sum: summarize(result) }; last.errors = findErrors(s, last, geometry);
      } catch (e) { if (!(e instanceof RangeError)) throw e; return warn(e.message); }
      empty.hidden = true; $('simReady').hidden = false; drawSolved(); buildParts(speakers.parts); drawCharts(s, geometry.names); drawResults(s, geometry.names);
    }
    /* Losses at high air speed from an airflow solution: { frequency, losses } or null. Redraws only when something changed. */
    function withLosses(found) {
      const key = JSON.stringify(found); if (!last || !found && !last.solved || last.solved && last.lossKey === key) return; last.lossKey = key; const { system } = last.result, fits = found && system.kind === 'Ported' && found.losses.length === system.ducts.length;
      last.solved = fits ? { frequency: found.frequency, ...root.SPM.box.sweep({ ...system, losses: found.losses }, { voltage: last.result.voltage }) } : null; const { simulation: s, geometry } = get(); drawCharts(s, geometry.names); drawSolved();
    }
    function drawSolved() {
      const host = clear('simSolved'), { solved } = last ?? {}; if (!solved) return; const peaks = solved.rows[0].flows.map((_, i) => Math.max(...solved.rows.map(r => r.flows[i].peak))), fast = Math.max(...peaks), fastest = peaks.indexOf(fast), near = solved.rows.reduce((a, r) => Math.abs(Math.log(r.f / solved.frequency)) < Math.abs(Math.log(a.f / solved.frequency)) ? r : a), plain = last.result.rows[solved.rows.indexOf(near)];
      host.append(node('h3', '', 'With solved losses')); table(host, [['Highest port air speed', labelled(fast, 1, ' m/s', un.combine(un.models.solvedFlow, last.errors.labels.port[fastest].peak.parts.filter(p => p.name !== 'Model')))], ['Change in level at ' + fmt(near.f, 0) + ' Hz', labelled(near.spl - plain.spl, 1, ' dB', un.combine(un.levelChange(near.spl - plain.spl)))]]);
      note(host, 'From the airflow solution at ' + fmt(solved.frequency, 1) + ' Hz. Dashed beyond half an octave from there, where the loss is only assumed to follow the same law. The new curves have the errors of the old ones and that of the loss, ' + un.text(un.models.solvedLoss) + '.' + (solved.rows.every(r => r.settled !== false) ? '' : ' At some frequencies port speed and loss did not come to agree.'));
    }
    $('simExample').onclick = () => { Object.assign(get().driver, defaults().driver, example); buildInputs(); change(); };
    return { buildInputs, library, importDriver, update, showCharts, withLosses, get last() { return last; }, /* What keeps the calculation from running, or ''. */ get lacking() { return lacking; } };
  }
  const api = { defaults, limits, options, fields, types, example, rs100, w5, rst28, nameOf, parseEntry, airOf, faultOf, buildSystem, summarize, findErrors, toCSV, createView };
  (root.SPM ||= {}).simulation = api; if (typeof module === 'object') module.exports = api;
})(globalThis);
