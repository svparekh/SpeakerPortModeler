/* Response workspace: driver data, drive level and losses in, charts and checks out. The equations live in physics/; this file converts units,
   calls the solver and shows the result. Entered values are kept in the units their labels show; null means not entered. */
(function (root) {
  'use strict';
  const defaults = () => ({
    kind: 'Ported', space: 'In a large wall', count: 1, series: 1, voltage: 2.83, sourceResistance: 0, compliance: 1, ql: 7, qa: null, qp: null,
    radiator: { fs: null, qms: null, sd: null, mms: null, vas: null, added: 0, count: 1, xmax: null },
    panel: { modulus: null, density: null, poisson: null, bracesW: 0, bracesH: 0, bracesD: 0 },
    air: { temperature: 20, pressure: 1013.25, humidity: 50 },
    driver: {
      maker: '', model: '', type: 'Woofer', source: 'Not stated', conditions: '',
      fs: null, re: null, qms: null, qes: null, sd: null, mms: null, vas: null, cms: null, qts: null, bl: null, rms: null, le: null, l2: null, r2: null, xmax: null, xmech: null, pe: null
    }
  });
  const spaces = ['In a large wall', 'Free-standing'], kinds = ['Ported', 'Sealed', 'Passive radiator', 'Infinite baffle'], types = ['Woofer', 'Midwoofer', 'Subwoofer', 'Midrange', 'Full-range', 'Tweeter'];
  const sources = ['Not stated', 'Manufacturer datasheet', 'Independent measurement', 'Own measurement', 'Illustrative example'];
  const limits = { count: [1, 64], series: [1, 64], voltage: [.001, 1000], sourceResistance: [0, 1000], compliance: [1, 1.4], ql: [.1], qa: [.1], qp: [.1], radiator: { added: [0], count: [1, 64] }, panel: { modulus: [.001, 1000], density: [1, 25000], poisson: [0, .499], bracesW: [0, 20], bracesH: [0, 20], bracesD: [0, 20] }, air: { temperature: [-40, 60], pressure: [500, 1100], humidity: [0, 100] } };
  const options = { kind: kinds, space: spaces, driver: { type: types, source: sources } };
  /* A made-up driver for trying the program. Not a real product. */
  const example = { maker: '', model: 'Illustrative example', type: 'Woofer', source: 'Illustrative example', conditions: 'Made-up values, not a real product', fs: 45, re: 5.6, qms: 4, qes: .45, sd: 85, vas: 12, le: .5, xmax: 5, pe: 50 };
  /* Dayton Audio's own measurement of the RS100-4, from the data package of 2014-10-31 (DATS). Sd is that of the stated 67 mm piston. L2, R2 and Le are
     fitted here to the impedance curve of the same package, with Re held. Xmax and power are from its older specification sheet, which lists other Fs, Q and Vas. */
  const rs100 = { maker: 'Dayton Audio', model: 'RS100-4', type: 'Full-range', source: 'Manufacturer datasheet', conditions: 'DATS, free air, 0.28 V RMS, after 4 h of exercise. Inductance fitted to the published impedance curve.', fs: 84.79, re: 2.96, qms: 2.55, qes: .662, sd: 35.26, mms: 4.25, vas: 1.447, bl: 3.18, le: .0948, l2: .155, r2: .576, xmax: 4, pe: 30 };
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
  /* How a free-standing box changes what each part of the speaker sounds like in front of it. Solving takes a while, so the last answer is kept. */
  let solved = null;
  function placing(geometry, sd, speed) {
    const { outside, drivers, mouths } = geometry; if (!outside) throw RangeError('Free-standing works for the rectangular cabinet only, not for an imported mesh.'); if (!drivers.length) throw RangeError('Add a speaker in the Geometry workspace first. Its position on the front is needed.');
    const key = JSON.stringify([outside, drivers, mouths, sd, speed]); if (solved?.key === key) return solved.space;
    const radius = Math.sqrt(sd / Math.PI); if (drivers.some(([x, y]) => Math.abs(x) + radius > outside.w / 2 || Math.abs(y) + radius > outside.h / 2)) throw RangeError('A cone of this area reaches past the edge of the front. Check the cone area and the driver position.');
    // The cone is a flat disc: its average over this ring and the middle is exact up to fifth order.
    const ring = radius * Math.sqrt(2 / 3), disc = drivers.flatMap(([x, y]) => [[x, y, 0], [x, y, 0], ...Array.from({ length: 6 }, (_, i) => [x + ring * Math.cos(i * Math.PI / 3), y + ring * Math.sin(i * Math.PI / 3), 0])]);
    const [cone, rest, ...ports] = root.SPM.diffraction.freeStanding(outside, [disc, [[0, 0, -outside.d]], ...mouths.map(([x, y]) => [[x, y, -outside.d]])], 2 * Math.PI * highest * 1.001 / speed);
    solved = { key, space: { cone, rest, ports } }; return solved.space;
  }
  /* The solver's input in SI from the entered values and the modelled geometry: { volume in m³, ducts, and for a free-standing box its outside size and
     the places of drivers on the front and port mouths on the back, from the middle of each }. */
  function buildSystem(s, geometry) {
    const { units, air: airOf, driver } = root.SPM, air = airOf({ temperature: units.toSI(s.air.temperature, '°C'), pressure: units.toSI(s.air.pressure, 'hPa'), humidity: units.toSI(s.air.humidity, '%') });
    const inSI = values => k => values[k] === null ? null : units.toSI(values[k], fields[k][1]), r = s.radiator;
    const data = {}; for (const [k, [, unit]] of Object.entries(fields)) data[k] = s.driver[k] === null ? null : units.toSI(s.driver[k], unit);
    const missing = driver.missing(data); if (missing.length) return { missing };
    let radiator = null;
    if (s.kind === 'Passive radiator') {
      const absent = ['fs', 'qms', 'sd'].filter(k => r[k] === null); if (r.mms === null && r.vas === null) absent.push('mms'); if (absent.length) return { missing: absent, of: 'passive radiator' };
      const [fs, qms, sd, mms, vas, xmax] = ['fs', 'qms', 'sd', 'mms', 'vas', 'xmax'].map(inSI(r)); radiator = driver.solveRadiator({ fs, qms, sd, mms, vas, xmax, added: units.toSI(r.added, 'g'), count: r.count }, air);
    }
    const solvedDriver = driver.solveDriver(data, air), ducts = s.kind === 'Ported' ? geometry.ducts : [], space = s.space === 'Free-standing' && s.kind !== 'Infinite baffle' ? placing({ ...geometry, mouths: s.kind === 'Ported' ? geometry.mouths : [] }, solvedDriver.sd, air.speed) : null;
    return { air, radiator, space, driver: solvedDriver, count: s.count, series: s.series, kind: s.kind, volume: geometry.volume, compliance: s.compliance, ducts, ql: s.ql, qa: s.qa, qp: s.qp, sourceResistance: s.sourceResistance };
  }
  /* What a reader needs from a sweep, still in SI. */
  function summarize(result) {
    const { rows, system, voltage } = result, d = system.driver, { air, count, series } = system, parallel = count / series;
    // Level the response settles to above resonance, before inductance: current set by the resistances, motion by the mass.
    const coil = voltage / (series / parallel * d.re + system.sourceResistance) / parallel, passband = 20 * Math.log10(air.density * count * d.sd * d.bl * coil / (2 * Math.PI * d.mms) / root.SPM.box.reference);
    const top = (list, get) => list.reduce((a, b) => get(b) > get(a) ? b : a), low = rows.filter(r => r.f >= 20), throw_ = top(low, r => r.excursionPeak);
    const half = -20 * Math.log10(Math.SQRT2), size = r => Math.hypot(...r.impedance), port = system.ducts.map((_, i) => { const r = top(rows, x => x.flows[i].peak); return { f: r.f, ...r.flows[i] }; });
    const hottest = top(rows, r => r.coilPower), moving = system.radiator, reach = []; // input at which the cone and the passive radiator reach Xmax
    if (d.xmax !== null) reach.push(voltage * d.xmax / throw_.excursionPeak); if (moving && moving.xmax !== null) reach.push(voltage * moving.xmax / Math.max(...low.map(r => r.radiatorPeak)));
    return {
      passband, step: system.space && (i => i > 0 ? rows[i - 1].f * (rows[i].f / rows[i - 1].f) ** ((half - rows[i - 1].step) / (rows[i].step - rows[i - 1].step)) : null)(rows.findIndex(r => r.step >= half)), f3: root.SPM.box.cutoff(rows, passband - 3, Infinity), f10: root.SPM.box.cutoff(rows, passband - 10, Infinity), excursion: { f: throw_.f, peak: throw_.excursionPeak },
      radiator: system.radiator && (r => ({ f: r.f, peak: r.radiatorPeak }))(top(low, r => r.radiatorPeak)), excursionVoltage: reach.length ? Math.min(...reach) : null, powerVoltage: d.pe === null ? null : voltage * Math.sqrt(count * d.pe / hottest.coilPower), lowest: { f: rows.reduce((a, b) => size(b) < size(a) ? b : a).f, z: Math.min(...rows.map(size)) }, port
    };
  }
  /* Rows for a spreadsheet: one header line, then one line per frequency. */
  function toCSV(result, names) {
    const head = ['Frequency (Hz)', result.system.space ? 'SPL 1 m free-standing (dB)' : 'SPL 1 m half space (dB)', 'Cone SPL (dB)', 'Port or passive radiator SPL (dB)', 'Acoustic phase (deg)', 'Group delay (ms)', 'Impedance (ohm)', 'Impedance phase (deg)', 'Excursion one way peak (mm)', ...(result.system.radiator ? ['Passive radiator excursion one way peak (mm)'] : []), ...(result.system.ducts.length ? names : []).map(n => n.replace(/[",\r\n]/g, ' ') + ' air speed peak (m/s)')];
    const deg = 180 / Math.PI, row = r => [r.f, r.spl, r.splCone, r.splPort, r.phase * deg, r.delay * 1000, Math.hypot(...r.impedance), Math.atan2(r.impedance[1], r.impedance[0]) * deg, r.excursionPeak * 1000, ...(result.system.radiator ? [r.radiatorPeak * 1000] : []), ...r.flows.map(x => x.peak)];
    return [head.join(','), ...result.rows.map(r => row(r).map(v => Number.isFinite(v) ? String(Number(v.toPrecision(6))) : '').join(','))].join('\r\n') + '\r\n';
  }
  /* tools: the page helpers of app.js. get: { simulation, geometry } of the current build. change: called after an edit. */
  function createView(tools, get, change) {
    const { $, node, note, notes, table, pill, button, clear, fmt, download, message, conform, math } = tools; let all = false, charts = [], last = null, needs = [], measured = null, drawn = 0;
    const entry = (parent, object, key, label, unit, { required = false, optional = true, integer = false } = {}) => {
      const row = node('label', 'field'), name = node('span', '', label + (unit === '1' ? '' : ' (' + unit + ')')), input = node('input'), warning = node('p', 'error');
      // required: true, or a function when another value can take this one's place.
      if (required) { const mark = node('em', 'required'), need = () => { const now = object[key] === null && (required === true || required()); mark.textContent = now ? 'required' : ''; input.placeholder = now || required === true ? '' : 'optional'; }; name.append(mark); needs.push(need); need(); }
      const show = () => { input.value = object[key] === null ? '' : String(object[key]); }; show();
      input.type = 'text'; input.inputMode = 'decimal'; input.autocomplete = 'off'; if (!required && optional) input.placeholder = 'optional'; warning.hidden = true; warning.setAttribute('role', 'alert');
      input.addEventListener('change', () => {
        try {
          let value = parseEntry(input.value, unit); const range = limits[key] || limits.air[key] || limits.radiator[key] || limits.panel[key];
          if (value === null && !optional) throw Error('A value is needed here.');
          if (value !== null) { value = Number(value.toPrecision(12)); if (integer && !Number.isInteger(value)) throw Error('Enter a whole number.'); if (range ? value < range[0] || value > (range[1] ?? Infinity) : !(value > 0 || (value === 0 && ['le', 'l2', 'r2'].includes(key)))) throw Error(range ? 'Enter ' + range[0] + (range[1] ? ' to ' + range[1] : ' or more') + '.' : 'Enter a value above zero.'); }
          object[key] = value; warning.hidden = true; show(); needs.forEach(f => f()); change();
        } catch (e) { warning.textContent = label + ': ' + e.message + ' Still using ' + (object[key] === null ? 'no value' : object[key] + (unit === '1' ? '' : ' ' + unit)) + '.'; warning.hidden = false; }
      });
      row.append(name, input); parent.append(row, warning); return input;
    };
    const pick = (parent, object, key, label, values, after = change) => {
      const row = node('label', 'field'), select = node('select'); values.forEach(v => { const o = node('option', '', v); o.value = v; select.append(o); }); select.value = object[key];
      select.addEventListener('change', () => { object[key] = select.value; after(); }); row.append(node('span', '', label), select); parent.append(row);
    };
    const words = (parent, object, key, label) => { const row = node('label', 'field'), input = node('input'); input.type = 'text'; input.value = object[key]; input.addEventListener('change', () => { object[key] = input.value; change(); }); row.append(node('span', '', label), input); parent.append(row); };

    const checkDriver = data => { if (!data || typeof data !== 'object') throw Error('It has no driver in it.'); return conform(defaults().driver, { ...defaults().driver, ...data }, 'driver', undefined, options.driver); };
    /* Drivers saved in this browser. Damaged entries are left out. */
    function readLibrary() { let list = []; try { list = JSON.parse(localStorage.getItem('drivers')) || []; } catch { } return Array.isArray(list) ? list.flatMap(x => { try { return [checkDriver(x)]; } catch { return []; } }) : []; }
    /* A driver file made by this program, or a measured impedance curve. */
    function importDriver(name, text) {
      const d = get().simulation.driver;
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
      const fit = root.SPM.impedance.fitImpedance(curve, hold), d = get().simulation.driver, set = (k, unit) => { d[k] = Number(root.SPM.units.fromSI(fit[k], unit).toPrecision(4)); };
      for (const k of ['fs', 're', 'qms', 'qes', 'le', 'l2', 'r2']) set(k, fields[k][1]); for (const k of ['qts', 'bl', 'rms']) d[k] = null; d.conditions = 'Fs, Re, Q and inductance fitted to ' + name; measured = { name, curve, fit, conditions: d.conditions };
    }
    function drawFit() {
      const c = clear('simFit'); if (measured && measured.conditions !== get().simulation.driver.conditions) measured = null; // another driver was loaded
      c.hidden = !measured; if (!measured) return;
      const { name, curve, fit } = measured, rows = curve.filter(r => r.f >= fit.from && r.f <= fit.to), poor = fit.error > .06;
      c.append(node('h3', '', 'Fit to ' + name)); chart(c, 'Free-air impedance', 'Ω, magnitude', [{ name: 'Measured', slot: 1, values: rows.map(r => r.value) }, { name: 'Fitted', slot: 2, values: rows.map(r => Math.hypot(...root.SPM.impedance.freeAir(fit, r.f))) }], { zero: true, rows });
      table(c, [['Difference, RMS', status(fmt(fit.error * 100) + '%', poor ? 'bad' : 'ok', poor ? 'loose fit' : 'close fit')], ['Range used', fmt(fit.from, 0) + '–' + fmt(fit.to, 0) + ' Hz']]);
      if (poor) note(c, 'The model does not follow this curve closely. The coil may behave differently from the model, the phase may be wrong, or the driver was in a vented box. Compare the curves above before using the values.', 'error');
      if (fit.re > 40) note(c, 'Re is far above that of a normal driver. Is this a response file, with levels in dB?', 'error');
      if (fit.qes > 2.5 * fit.qms) note(c, 'The resonance peak is low, so Qms and Qes are uncertain. Prefer the maker\'s values.', 'error');
      if (curve[0].phase === null) note(c, 'The file has no phase, so only the magnitude was used.');
      note(c, 'Only use a curve measured in free air. A driver in a closed box gives an equally close fit with a wrong Fs and Q, and the curve cannot show it. An impedance curve also does not contain cone area, moving mass or equivalent volume. Check that those belong to this driver.');
      const held = button(c, 'Fit again with the Re entered above', () => { const re = get().simulation.driver.re; if (re === null) return message('Enter Re first.', true); fitDriver(measured, { re }); buildInputs(); change(); }); held.title = 'Use this when you measured Re with an ohmmeter';
      const { mi, mn, mo, word, frac, sub, mrow, paren } = math, jw = mrow(mi('j'), mi('ω'));
      notes(c, 'simFitNotes', ['Least squares on the relative error, every octave weighted alike. The curve should be measured at a low level. A second resonance peak means a vented box. Le, L2 and R2 describe the curve together; none of them is well determined alone.', 'Against the values of Dayton Audio\'s own system, with their Re held: Fs within 2% for all three drivers tried; Qms and Qes within 4% for the RS100-4 cone driver, but up to 31% off for two tweeters with low peaks.'], [
        [[mrow(mi('Z'), mo('='), sub(mi('R'), mi('e')), mo('+'), jw, sub(mi('L'), mi('e')), mo('+'), frac(mrow(jw, sub(mi('L'), mn(2)), sub(mi('R'), mn(2))), mrow(sub(mi('R'), mn(2)), mo('+'), jw, sub(mi('L'), mn(2)))), mo('+'), frac(mrow(sub(mi('R'), mi('e')), sub(mi('Q'), word('ms')), mo('/'), sub(mi('Q'), word('es'))), mrow(mn(1), mo('+'), mi('j'), sub(mi('Q'), word('ms')), paren(frac(mi('f'), sub(mi('f'), mi('s'))), mo('−'), frac(sub(mi('f'), mi('s')), mi('f'))))))], 'Impedance of the driver in free air.']]);
    }

    function buildInputs() {
      const s = get().simulation, d = s.driver, rebuild = () => { buildInputs(); change(); }; needs = [];
      const mode = clear('simMode'); for (const [label, on] of [['Guided', false], ['All parameters', true]]) { const b = button(mode, label, () => { all = on; buildInputs(); }); b.className = all === on ? 'active' : ''; b.setAttribute('aria-pressed', String(all === on)); }
      const p = clear('simDriver'); if (!all) note(p, 'Copy these from the driver\'s datasheet. You can type another unit after a number, such as 0.42 ft³.');
      const use = data => { measured = null; Object.assign(d, defaults().driver, data); rebuild(); }, name = x => (x.maker + ' ' + x.model).trim(), saved = readLibrary(), known = [example, rs100, ...saved];
      const load = node('label', 'field'), list = node('select'); for (const [i, text] of [['', 'Choose…'], ...known.map((x, i) => [String(i), name(x)])]) { const o = node('option', '', text); o.value = i; list.append(o); }
      list.addEventListener('change', () => { if (list.value !== '') use(known[+list.value]); }); load.append(node('span', '', 'Driver library'), list); p.append(load);
      words(p, d, 'maker', 'Manufacturer'); words(p, d, 'model', 'Model'); pick(p, d, 'type', 'Type', types); pick(p, d, 'source', 'Where the values come from', sources); if (all) words(p, d, 'conditions', 'Measurement conditions');
      for (const k of needed) entry(p, d, k, ...fields[k], { required: true });
      note(p, 'Enter the moving mass or the equivalent volume. With both, the mass is used and the volume is checked against it.');
      for (const k of either) entry(p, d, k, ...fields[k], { required: () => d.mms === null && d.vas === null && d.cms === null });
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
      note(b, { Ported: 'Box volume and ports come from the Geometry workspace.', Sealed: 'Uses the net volume from the Geometry workspace, with the modelled ports plugged. They still take up their volume.', 'Passive radiator': 'Uses the net volume from the Geometry workspace, with the modelled ports plugged. They still take up their volume.', 'Infinite baffle': 'The back of the cone radiates into a separate, unlimited space. The box is ignored.' }[s.kind]);
      if (s.kind !== 'Infinite baffle') { pick(b, s, 'space', 'Speaker placement', spaces, rebuild); note(b, s.space === 'Free-standing' ? 'Away from walls and floor, heard far away straight in front. Uses the outside size, the speakers selected under Air velocity and the port mouths of the Geometry workspace.' : 'Flush in a large flat wall, the usual reference for bass. A box standing free is up to 6 dB lower there.'); }
      entry(b, s, 'count', 'Number of identical drivers', '1', { optional: false, integer: true }); if (all || s.count > 1) entry(b, s, 'series', 'Drivers in series per string', '1', { optional: false, integer: true });
      if (s.kind === 'Passive radiator') {
        const r = s.radiator; b.append(node('h3', '', 'Passive radiator')); entry(b, r, 'count', 'Number of passive radiators', '1', { optional: false, integer: true });
        for (const k of ['fs', 'qms', 'sd']) entry(b, r, k, ...fields[k], { required: true }); for (const k of ['mms', 'vas']) entry(b, r, k, ...fields[k], { required: () => r.mms === null && r.vas === null });
        entry(b, r, 'added', 'Added mass on each', 'g', { optional: false }); entry(b, r, 'xmax', ...fields.xmax); note(b, 'Enter datasheet values without added mass. With both mass and volume, the mass is used.');
      }
      if (all && s.kind !== 'Infinite baffle') {
        entry(b, s, 'compliance', 'Filling factor on box compliance', '1', { optional: false }); entry(b, s, 'ql', 'Leakage loss QL', '1'); entry(b, s, 'qa', 'Absorption loss QA', '1'); if (s.kind === 'Ported') entry(b, s, 'qp', 'Extra port loss QP', '1');
        notes(b, 'simBox', ['The filling factor changes the box\'s effective compliance, never its physical volume. 1 means no filling, 1.4 is the limit for perfectly isothermal air.', 'QL, QA and QP are referred to the box tuning, or to the closed-box resonance. Leave one empty to leave that loss out. QL = 7 is a customary assumption for a well-built vented box, not a measurement of yours. Viscous and thermal losses at the port walls are always calculated; QP adds to them.']);
      }
      const v = clear('simDrive'); entry(v, s, 'voltage', 'Input voltage, RMS', 'V', { optional: false }); if (all) entry(v, s, 'sourceResistance', 'Cable and crossover resistance', 'Ω', { optional: false });
      note(v, '2.83 V is 1 W into 8 Ω. The model is linear: 20 dB more input means 20 dB more output, excursion and air speed, which a real driver does not follow near its limits.');
      const a = clear('simAir'); entry(a, s.air, 'temperature', 'Temperature', '°C', { optional: false }); entry(a, s.air, 'pressure', 'Pressure', 'hPa', { optional: false }); entry(a, s.air, 'humidity', 'Relative humidity', '%', { optional: false });
      note(a, 'Used in this workspace. The Geometry workspace uses 343 m/s, so its tuning can differ slightly.');
      const w = clear('simPanel'), t = s.panel; note(w, 'Finds the lowest bending resonance of each panel. Take the values from the sheet\'s datasheet; wall thickness and size come from the Geometry workspace.');
      entry(w, t, 'modulus', 'Elastic modulus E, in bending', 'GPa', { required: true }); entry(w, t, 'density', 'Density', 'kg/m³', { required: true }); entry(w, t, 'poisson', 'Poisson\'s ratio', '1', { required: true });
      for (const [k, side] of [['bracesW', 'width'], ['bracesH', 'height'], ['bracesD', 'depth']]) entry(w, t, k, 'Braces dividing the ' + side, '1', { optional: false, integer: true });
    }

    /* A line chart over frequency. The charts of a sweep share the pointer position; a chart with its own rows (each with f) does not. lines: series of { name, slot, values }; marks: horizontal limits. */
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
      for (const l of [...lines].reverse()) { let d = '', pen = false; l.values.forEach((v, i) => { if (!Number.isFinite(v) || (l.wrap && i && Math.abs(v - l.values[i - 1]) > 180)) pen = false; if (Number.isFinite(v)) { d += (pen ? 'L' : 'M') + x(rows[i].f).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; } }); svg += '<path class="series s' + l.slot + '" d="' + d + '"/>'; }
      const clip = 'clip' + drawn++; plot.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + title + ' in ' + unit + ' against frequency"><clipPath id="' + clip + '"><rect x="' + left + '" y="' + topPad + '" width="' + (W - left - right) + '" height="' + (H - topPad - bottom) + '"/></clipPath>' + svg.replaceAll('class="series', 'clip-path="url(#' + clip + ')" class="series') + '</svg>';
      const readouts = lines.map(l => { const item = node('span'), value = node('b'); if (lines.length > 1) item.append(node('i', 's' + l.slot), node('span', '', l.name + ' ')); item.append(value); legend.append(item); return value; }), where = node('span', 'note');
      head.append(node('strong', '', title), node('span', 'note', unit), where); plot.append(cross); card.append(head, legend, plot); parent.append(card);
      const rest = () => { cross.style.opacity = 0; where.textContent = ''; readouts.forEach(r => r.textContent = ''); }; rest();
      const group = own ? [] : charts; group.push({ rest, at: i => { cross.style.opacity = 1; cross.style.left = x(rows[i].f) / W * 100 + '%'; where.textContent = fmt(rows[i].f, rows[i].f < 100 ? 1 : 0) + ' Hz'; readouts.forEach((r, k) => r.textContent = show(lines[k].values[i])); } });
      plot.onpointermove = e => { const r = plot.getBoundingClientRect(), t = ((e.clientX - r.left) / r.width * W - left) / (W - left - right), i = Math.round(Math.max(0, Math.min(1, t)) * (rows.length - 1)); group.forEach(c => c.at(i)); };
      plot.onpointerleave = () => group.forEach(c => c.rest());
    }

    function drawCharts(s, names) {
      const host = clear('simCharts'), { rows, system } = last.result, d = system.driver, deg = 180 / Math.PI, take = get => rows.map(get); charts = [];
      const ported = s.kind === 'Ported', radiator = system.radiator, free = system.space;
      chart(host, 'Sound pressure level', free ? 'dB, 1 m, free-standing' : 'dB, 1 m, in a large wall', [{ name: 'Total', slot: 1, values: take(r => r.spl) }, ...(ported || radiator ? [{ name: 'Cone', slot: 2, values: take(r => r.splCone) }, { name: ported ? 'Ports' : 'Passive radiators', slot: 3, values: take(r => r.splPort) }] : [])], { span: 50 });
      if (free) chart(host, 'Baffle step', 'dB, cone, against a large wall', [{ name: 'Cone', slot: 1, values: take(r => r.step) }]);
      chart(host, 'Cone excursion', 'mm, one way, peak', [{ name: 'Cone', slot: 1, values: take(r => r.excursionPeak * 1000) }], { zero: true, digits: 2, marks: d.xmax === null ? [] : [{ value: d.xmax * 1000, label: 'Xmax' }] });
      if (radiator) chart(host, 'Passive radiator excursion', 'mm, one way, peak', [{ name: 'Passive radiator', slot: 1, values: take(r => r.radiatorPeak * 1000) }], { zero: true, digits: 2, marks: radiator.xmax === null ? [] : [{ value: radiator.xmax * 1000, label: 'Xmax' }] });
      if (ported) {
        // Three hues stay apart for every reader; more ports show the fastest one only.
        const many = names.length > 3, lines = many ? [{ name: 'Fastest port', slot: 1, values: take(r => Math.max(...r.flows.map(x => x.peak))) }] : names.map((name, i) => ({ name, slot: i + 1, values: take(r => r.flows[i].peak) }));
        chart(host, 'Port air speed', 'm/s, peak, fastest point', lines, { zero: true, digits: 2, marks: [{ value: 17, label: '17 m/s' }] });
      }
      chart(host, 'Impedance', 'Ω, magnitude', [{ name: 'Impedance', slot: 1, values: take(r => Math.hypot(...r.impedance)) }], { zero: true });
      chart(host, 'Impedance phase', 'degrees', [{ name: 'Phase', slot: 1, values: take(r => Math.atan2(r.impedance[1], r.impedance[0]) * deg) }], { digits: 0 });
      chart(host, 'Group delay', 'ms', [{ name: 'Delay', slot: 1, values: take(r => r.delay * 1000) }], { floor: -20 }); // a cancellation notch gives a deep, meaningless dip
      chart(host, 'Acoustic phase', 'degrees, travel time removed', [{ name: 'Phase', slot: 1, values: take(r => r.phase * deg), wrap: true }], { digits: 0 });
    }

    const shown = (key, value) => { const [, unit] = fields[key], v = root.SPM.units.fromSI(value, unit); return Number(v.toPrecision(3)) + (unit === '1' ? '' : ' ' + unit); };
    const status = (text, kind, label) => { const e = node('span', '', text); e.append(pill(label, kind)); return e; };
    function drawResults(s, names) {
      const c = clear('simResults'), { result, sum } = last, { system } = result, d = system.driver, near = (text, f) => text + ' at ' + fmt(f, 0) + ' Hz';
      if (d.checks.some(k => k.level === 'bad')) note(c, 'The driver values contradict each other. Results use the set named under Driver values, so check the entries before relying on them.', 'error');
      if (s.driver.source === 'Illustrative example') note(c, 'Example driver: made-up values, not a real product.', 'error');
      if (system.radiator && Math.abs(system.radiator.vasOff) > .15) note(c, 'The passive radiator\'s mass and equivalent volume contradict each other by ' + fmt(Math.abs(system.radiator.vasOff) * 100, 0) + '%. The mass is used.', 'error');
      const rows = [];
      if (result.fb) rows.push(['Box tuning', fmt(result.fb) + ' Hz']); if (system.radiator) rows.push(['Passive radiator resonance, with added mass', fmt(system.radiator.fs) + ' Hz']); if (result.closed) rows.push(['Closed-box resonance', fmt(result.closed.fc) + ' Hz'], ['Closed-box Q, before box losses', fmt(result.closed.qtc, 2)]);
      const placed = system.space; rows.push(['Level above resonance' + (placed ? ', in a large wall' : ''), fmt(sum.passband) + ' dB']); if (placed) rows.push(['Same, standing free at low frequencies', fmt(sum.passband - 20 * Math.log10(2)) + ' dB'], ['Baffle step, halfway', sum.step === null ? 'Outside 10 Hz–1 kHz' : fmt(sum.step, 0) + ' Hz']);
      rows.push(['−3 dB point' + (placed ? ', without the baffle step' : ''), sum.f3 === null ? 'Outside 10 Hz–1 kHz' : fmt(sum.f3) + ' Hz'], ['−10 dB point' + (placed ? ', without the baffle step' : ''), sum.f10 === null ? 'Outside 10 Hz–1 kHz' : fmt(sum.f10) + ' Hz'], ['Lowest impedance', near(fmt(sum.lowest.z) + ' Ω', sum.lowest.f)]); table(c, rows);
      c.append(node('h3', '', 'Limits at ' + s.voltage + ' V')); const travel = ({ peak, f }, xmax) => { const text = near(fmt(peak * 1000, 2) + ' mm', f), part = peak / xmax; return xmax === null ? text : status(text, part > 1 ? 'bad' : part > .7 ? 'warn' : 'ok', part > 1 ? 'over Xmax' : Math.round(part * 100) + '% Xmax'); };
      const limits = [['Largest excursion above 20 Hz', travel(sum.excursion, d.xmax)]]; if (sum.radiator) limits.push(['Largest passive radiator excursion above 20 Hz', travel(sum.radiator, system.radiator.xmax)]);
      if (sum.excursionVoltage !== null) limits.push([sum.radiator ? 'Input where cone or passive radiator reaches Xmax above 20 Hz' : 'Input that reaches Xmax above 20 Hz', fmt(sum.excursionVoltage) + ' V']); if (sum.powerVoltage !== null) limits.push(['Input that reaches rated power', fmt(sum.powerVoltage) + ' V']); table(c, limits);
      sum.port.forEach((p, i) => {
        c.append(node('h3', '', names.length > 1 ? names[i] + ' airflow' : 'Port airflow')); const kind = p.peak >= 17 ? 'bad' : p.peak >= 10 ? 'warn' : 'ok';
        table(c, [['Fastest air, peak', status(near(fmt(p.peak) + ' m/s', p.f), kind, kind === 'bad' ? 'high' : kind === 'warn' ? 'watch' : 'low')], ['Fastest air, RMS', fmt(p.rms) + ' m/s'], ['Mach number', fmt(p.mach, 3)], ['Reynolds number, port diameter', fmt(p.reynolds, 0)], ['Reynolds number, boundary layer', status(fmt(p.layerReynolds, 0), p.layerReynolds > 550 ? 'warn' : 'ok', p.layerReynolds > 550 ? 'turbulent' : 'laminar')], ['Air stroke ÷ port diameter', fmt(p.stroke, 2) + '×']]);
      });
      if (sum.port.length) notes(c, 'simPort', ['The boundary layer in a smooth straight pipe turns turbulent when its Reynolds number passes roughly 500–550. Bends, flares, roughness and the mouths move that point. These numbers describe the flow; none of them alone predicts audible chuffing, and no port-noise level is calculated.', '17 m/s and 10 m/s are the customary marks used in the Geometry workspace.']);
      c.append(node('h3', '', 'Driver values')); const checks = new Map(d.checks.map(k => [k.key, k]));
      table(c, ['mms', 'cms', 'vas', 'bl', 'rms', 'qts'].map(k => { const seen = checks.get(k), label = fields[k][0], value = shown(k, d[k]); return [label, k === d.basis ? value + ' (entered)' : !seen ? value + ' (derived)' : status(value + ', entered ' + shown(k, seen.given), seen.level, (seen.off < 0 ? '−' : '+') + fmt(Math.abs(seen.off) * 100, 0) + '%')]; }));
      if (checks.has('xmech')) note(c, 'Xmech is smaller than Xmax. The mechanical limit cannot come before the linear limit.', 'error');
      const { mi, mn, mo, word, frac, sub, sup, mrow, paren } = math, jw = mrow(mi('j'), mi('ω')), Zb = sub(mi('Z'), word('box')), Sd = sub(mi('S'), mi('d'));
      notes(c, 'simDriverValues', ['Suspension and mass come from the value marked entered, with Fs. Bl comes from Qes and Rms from Qms. Percentages show how far a redundant entry is from what the others imply: within 5% is normal rounding, above 15% is a contradiction.'], [
        [[mrow(sub(mi('M'), word('ms')), mo('='), frac(mn(1), mrow(sup(paren(mn(2), mi('π'), sub(mi('f'), mi('s'))), mn(2)), sub(mi('C'), word('ms'))))), mrow(sub(mi('V'), word('as')), mo('='), mi('ρ'), sup(mi('c'), mn(2)), sup(Sd, mn(2)), sub(mi('C'), word('ms')))], 'Mass, compliance and equivalent volume.'],
        [[mrow(word('Bl'), mo('='), '<msqrt>' + frac(mrow(mn(2), mi('π'), sub(mi('f'), mi('s')), sub(mi('M'), word('ms')), sub(mi('R'), mi('e'))), sub(mi('Q'), word('es'))) + '</msqrt>')], 'Force factor.'],
        [[mrow(sub(mi('R'), word('ms')), mo('='), frac(mrow(mn(2), mi('π'), sub(mi('f'), mi('s')), sub(mi('M'), word('ms'))), sub(mi('Q'), word('ms'))))], 'Mechanical resistance.']]);
      const m = clear('simModel');
      table(m, [['Model', 'Linear, lumped driver and box'], ['Ports', 'Lossy transmission line'], ['Placement', system.space ? 'Free-standing, boundary elements' : 'In an infinite wall'], ['Driver data', s.driver.source], ['Checked against theory', status('Yes', 'ok', 'verified')], ['Checked against measurements', status('Port tuning, closed-box level', 'warn', 'partly')], ['Uncertainty', 'Not quantified']]);
      note(m, 'Expect results no better than the driver data. Real samples commonly differ from a datasheet, most of all in Fs, Vas and Q.');
      notes(m, 'simModel', ['Measurements: three published ports of known shape (straight, rounded and elliptical; Salvatti, Button and Devantier, AES preprint 4855) tune within 1.5% of the prediction. In one published vented box the lower impedance peak agreed within 1% and the tuning within 6%, but the peaks set by the driver were 15–21% off, where the author doubted the driver data. For one driver, the Dayton Audio RS100-4, the level predicted from the maker\'s parameters is within 1.5 dB of the maker\'s 1 m measurement from 80 Hz to 1 kHz; for two Seas woofers in closed boxes it is within 1 dB of the maker\'s measurement from 63 to 250 Hz, once 6 dB is taken off because those boxes stood free. At the lowest frequencies, below 60 Hz for the Dayton and 45 Hz for the Seas drivers, the measured levels fall faster than predicted. Response of a vented box, excursion, air speed and losses have not been compared with measurements.',
        'Assumes: rigid piston motion, constant driver values, uniform box pressure, plane waves in the ports, smooth port walls, and a distant on-axis listener.',
        system.space ? 'Free-standing: the sound field around the rigid outside of the box is solved for a far listener straight in front, with each cone and port mouth in its place. At low frequencies sound spreads all round, 6 dB below a large wall. Higher up it can rise above the wall level, depending on the width, height and driver position. With several modelled speakers their average is used. Leaks and passive radiators are placed in the middle of the back. Against a separate time-domain calculation the baffle step is within about 0.5 dB up to 1 kHz for cabinets up to 1.2 m high, and within about 1 dB for larger ones. A published 20 × 34 cm panel measured within 1.3 dB from 400 Hz to 1 kHz. No complete cabinet has been compared.' : 'In a large wall: cone and port radiate from one place into half space. A box standing free is up to 6 dB lower in the bass; choose Free-standing to calculate it.',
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
      const out = node('div', 'buttons'); m.append(out); button(out, 'Export data (CSV)', () => download(toCSV(result, names), 'text/csv', 'speaker-response', 'csv'));
    }
    /* Panel resonances need no driver, so they are shown on their own. */
    function drawPanels({ modulus, density, poisson, bracesW, bracesH, bracesD }, { size, thickness }) { // size: interior
      const c = clear('simPanelOut'), absent = [['elastic modulus', modulus], ['density', density], ['Poisson\'s ratio', poisson]].filter(x => x[1] === null).map(x => x[0]);
      if (!size) return note(c, 'Works for the rectangular cabinet only, not for an imported mesh.'); if (absent.length) return note(c, 'Still needed: ' + absent.join(', ') + '.');
      const { units, panel } = root.SPM; let panels; try { panels = panel.cabinet({ ...size, braces: { w: bracesW, h: bracesH, d: bracesD } }, { modulus: units.toSI(modulus, 'GPa'), density, poisson, thickness }); } catch (e) { if (!(e instanceof RangeError)) throw e; return note(c, e.message, 'error'); }
      c.append(node('h3', '', 'Lowest panel resonance')); table(c, panels.map(p => [p.name + ', ' + fmt(p.a * 1000, 0) + ' × ' + fmt(p.b * 1000, 0) + ' mm', fmt(p.low, 0) + '–' + fmt(p.high, 0) + ' Hz']));
      if (panels.some(p => p.thick)) note(c, 'Some spans are shorter than ten times the wall thickness. The thin-plate model reads high there.');
      note(c, 'The low figure is for edges that can turn, the high one for edges held rigid. A glued cabinet lies between them. Not checked against measurements.');
      const { mi, mn, mo, frac, sup, mrow, paren } = math;
      notes(c, 'simPanelNotes', ['Assumes one uniform material that is equally stiff in every direction. Plywood is not: enter the stiffness for the weaker direction to get a cautious figure.', 'Braces are taken as rigid, evenly spaced and glued along their full length, so real braces do less. Their volume is not taken off the box volume.', 'Leaves out driver and port cutouts, the mass of mounted parts and the stiffness of the enclosed air. It does not predict how much sound a panel makes.', 'Clamped edges: G. B. Warburton, Proc. IMechE 168 (1954).'], [
        [[mrow(mi('f'), mo('='), frac(mi('π'), mn(2)), '<msqrt>' + frac(mi('D'), mrow(mi('ρ'), mi('t'))) + '</msqrt>', paren(frac(mn(1), sup(mi('a'), mn(2))), mo('+'), frac(mn(1), sup(mi('b'), mn(2))))), mrow(mi('D'), mo('='), frac(mrow(mi('E'), sup(mi('t'), mn(3))), mrow(mn(12), paren(mn(1), mo('−'), sup(mi('ν'), mn(2))))))], 'Lowest resonance of an a × b bay of thickness t with edges that can turn.'],
        [[mrow(mi('f'), mo('='), frac(mi('π'), mn(2)), '<msqrt>' + frac(mi('D'), mrow(mi('ρ'), mi('t'))) + paren(frac(mn('5.144'), sup(mi('a'), mn(4))), mo('+'), frac(mn('5.144'), sup(mi('b'), mn(4))), mo('+'), frac(mn('3.115'), mrow(sup(mi('a'), mn(2)), sup(mi('b'), mn(2))))) + '</msqrt>')], 'The same with rigidly held edges.']]);
    }
    /* Recalculates and redraws. */
    function update() {
      drawPanels(get().simulation.panel, get().geometry);
      const { simulation: s, geometry } = get(), empty = $('simEmpty'), warn = text => { last = null; empty.hidden = false; $('simReady').hidden = true; clear('simResults'); clear('simModel'); clear('simCharts'); $('simEmptyText').textContent = text; note($('simResults'), text); };
      try {
        const system = buildSystem(s, geometry);
        if (system.missing) return warn('Still needed' + (system.of ? ' for the ' + system.of : '') + ': ' + system.missing.map(k => k === 'mms' ? 'moving mass or equivalent volume' : fields[k][0]).join(', ') + '.');
        const result = root.SPM.box.sweep(system, { voltage: s.voltage }); last = { result, sum: summarize(result) };
      } catch (e) { if (!(e instanceof RangeError)) throw e; return warn(e.message); }
      empty.hidden = true; $('simReady').hidden = false; drawCharts(s, geometry.names); drawResults(s, geometry.names);
    }
    $('simExample').onclick = () => { Object.assign(get().simulation.driver, defaults().driver, example); buildInputs(); change(); };
    return { buildInputs, importDriver, update, get last() { return last; } };
  }
  const api = { defaults, limits, options, fields, example, rs100, parseEntry, buildSystem, summarize, toCSV, createView };
  (root.SPM ||= {}).simulation = api; if (typeof module === 'object') module.exports = api;
})(globalThis);
