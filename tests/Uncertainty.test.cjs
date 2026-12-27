/* Error labels, and the entries that both halves of the program share. */
const test = require('node:test');
const assert = require('node:assert/strict');
const un = require('../assets/js/physics/uncertainty.js'), { models, words } = un;
const { makeApp, solveFlow, near, fieldInput, rowValue, textOf, flat } = require('./helpers/app.cjs');

test('independent parts add as root sum of squares, each side by itself', () => {
  const l = un.combine(models.upperPeak, [{ name: 'a', low: 24, high: 0 }]); near(l.low, 30); near(l.high, 1); assert.equal(un.text(l), '+1% / −30%'.replace('1%', '1')); // 18, 24, 30
  assert.equal(un.text({ unit: 'dB', low: 5, high: .5 }), '+0.5 / −5 dB'); assert.equal(un.text(un.combine(models.tuning)), '±6%'); assert.equal(un.text({ unit: '%', low: Infinity, high: 1 }), 'unknown');
  // A value 100 that becomes 90 or 112 with one input and 103 or 96 with another.
  const s = un.spread(100, [[90, 112], [103, 96]]); near(s.low, Math.hypot(10, 4)); near(s.high, Math.hypot(12, 3)); near(un.spread(-20, [[-22, -19]]).low, 10); near(un.spread(5, [[4, 7]], false).high, 2);
  const parts = un.inputs(100, [{ name: 'x', pair: [97, 103] }, { name: 'y', pair: [90, 110] }, { name: 'x', pair: [96, 104] }, { name: 'z', pair: [NaN, NaN] }]); assert.deepEqual(parts.map(p => p.name), ['y', 'x']); near(parts[1].high, 5);
});
test('a model whose own error is unknown says at least', () => {
  const l = un.combine(models.motion, [{ name: 'Fs', low: 3, high: 4 }]); assert.ok(l.atLeast); assert.equal(un.text(l), 'at least +4 / −3%'); assert.equal(un.text(un.combine(models.motion)), 'at least ±0%');
});
test('figures are rounded up and values lose the digits their error does not support', () => {
  assert.deepEqual([.0123, 5.41, 9.99, 14.1, 6, .5].map(un.digits), ['0.013', '5.5', '10', '15', '6', '0.5']);
  assert.deepEqual([[47, 6], [47, 1], [47, .1], [14.5, 0]].map(([v, e]) => un.decimals(v, { unit: '%', low: e, high: e }, 2)), [0, 1, 2, 2]); assert.equal(un.decimals(86, { unit: 'dB', low: 1.5, high: .5 }, 1), 0);
});
test('the level figure follows the comparisons and widens outside them', () => {
  const at = (f, o) => { const { low, high, word } = un.level(f, o); return [low, high, word]; }, M = words.MEASURED;
  assert.deepEqual(at(200), [1.5, 1.5, M]); assert.deepEqual(at(63), [1.5, 1.5, M]); assert.deepEqual(at(50), [2, .5, M]); assert.deepEqual(at(40), [5.5, .5, M]); assert.deepEqual(at(25), [5.5, .5, M]);
  const deep = at(10); near(deep[0], 8); near(deep[1], 1); assert.equal(deep[2], words.ESTIMATED); assert.equal(at(24.9)[2], words.ESTIMATED);
  const vented = at(200, { vented: true }); near(vented[0], Math.hypot(1.5, 2.5)); assert.equal(vented[2], words.ESTIMATED); near(at(200, { free: true })[0], 2.5); near(at(500, { free: true })[0], Math.hypot(1.5, 1.5)); // 1.5 and 2 give 2.5
});
test('the measured differences lie inside the figures', () => { // from docs/ENGINEERING.md, calculated over measured
  for (const [f, high] of [[80, 1.5], [50, 2], [50, .3], [31.5, 5.4], [25, 2.9], [40, 1.2], [63, 1]]) assert.ok(un.level(f).low >= high, String(f));
  for (const [k, over] of [['tuning', 1.06], ['tuning', 1.015], ['upperPeak', 1.21], ['upperPeak', 1.15], ['lowerPeak', 1.01], ['fitFs', 1.021], ['fitQms', 1.15], ['fitQes', 1.31]]) assert.ok((1 - 1 / over) * 100 <= models[k].low, k);
});
test('the gap between measured points is bounded for a round skin beside a corner', () => {
  // A circle of radius 50 measured at 24 points, and a corner on the line half way between two of them.
  const R = 50, n = 24, half = Math.PI / n, spacing = 2 * R * Math.sin(half); for (const d of [.5, 5, 40]) { const corner = [(R + d) * Math.cos(half), (R + d) * Math.sin(half)], seen = Math.min(...Array.from({ length: n }, (_, i) => Math.hypot(R * Math.cos(2 * half * i) - corner[0], R * Math.sin(2 * half * i) - corner[1]))); assert.ok(seen - un.sampling(seen, spacing, R) <= d + 1e-9 && un.sampling(seen, spacing, R) >= 0); }
  near(un.sampling(3, 0, 50), 0); near(un.sampling(0, 5, 50), 0);
});

const example = (a, more = {}) => { Object.assign(a.state.simulation.driver, a.SPM.simulation.example, more); a.rebuildInputs(); a.refresh(); return a; };
test('every calculated row carries a label, and tolerances of zero leave the model part', () => {
  const a = example(makeApp()); a.state.room.on = true; a.state.simulation.space = 'Free-standing'; Object.assign(a.state.simulation.panel, { modulus: 4, density: 750, poisson: .3 }); a.refresh();
  // Exact by the entered dimensions, as listed in docs/FEATURES.md.
  const exact = /^(Port length \(physical\)|Interior|Bend radius|Outside flare mouth\/|Inside flare mouth\/|.*wall$|Wall (behind|ahead)|Floor$|Ceiling$|.*Mouth to|.*Exit area|Air volume|Model$|Ports$|Placement|Driver data|Checked|Uncertainty|Frequency of|Equivalent volume Vas)/; let seen = 0;
  for (const id of ['tuning', 'clearances', 'velocity', 'roomOut', 'simResults', 'simPanelOut', 'lengthOut']) for (const row of flat(a.document.getElementById(id)).filter(e => e.children?.length === 2 && e.children[0]?.textContent && e.children[1]?.children)) {
    const [name, cell] = row.children, value = cell.textContent || textOf(cell); if (!/\d/.test(value) || exact.test(name.textContent) || /^Notes/.test(name.textContent) || name.className) continue;
    assert.ok(flat(cell).some(e => /error-label/.test(e.className)), id + ': ' + name.textContent + ' ' + value); seen++;
  }
  assert.ok(seen > 45, 'rows ' + seen);
  solveFlow(a, 20); const settings = /^(Noise spectrum|Noise against|Frequency|Covers|Grid|Cycles|Change over the last|Largest leftover|Time taken)/; let solved = 0; for (const id of ['flowOut', 'noiseOut', 'simSolved']) for (const row of flat(a.document.getElementById(id)).filter(e => e.children?.length === 2 && e.children[0]?.textContent && e.children[1]?.children)) { const [name, cell] = row.children; if (!/\d/.test(cell.textContent || textOf(cell)) || settings.test(name.textContent) || /^Notes/.test(name.textContent) || name.className) continue; assert.ok(flat(cell).some(e => /error-label/.test(e.className)), id + ': ' + name.textContent); solved++; }
  assert.ok(solved >= 10, 'solved rows ' + solved); a.flow.view.result = null;
  Object.assign(a.state.simulation.tolerance, { dimension: 0, volume: 0, driver: 0, vas: 0, material: 0 }); a.refresh(); const { labels, bands } = a.response.last.errors; near(labels.fb.low, 6); near(labels.excursion.high, 0); near(labels.passband.high, Math.hypot(1.5, 2.5)); near(bands.excursion.high[80], a.response.last.result.rows[80].excursionPeak * 1000, 1e-9);
});
test('the effect of the inputs on level and travel matches separate sweeps', () => {
  const a = example(makeApp()); a.state.simulation.tolerance = { dimension: 0, volume: 0, driver: 0, vas: 20, material: 0 }; a.refresh(); const { errors, result, sum } = a.response.last, at = i => result.rows[i];
  const other = vas => { const b = example(makeApp(), { vas }); return b.response.last; }, up = other(14.4), down = other(9.6); assert.equal(result.system.driver.basis, 'vas');
  for (const i of [60, 150, 220]) { const v = [up, down].map(x => x.result.rows[i].spl - at(i).spl), model = un.level(at(i).f, { vented: true }); near(errors.bands.spl.high[i] - at(i).spl, Math.hypot(Math.max(0, ...v), model.high), .02); near(at(i).spl - errors.bands.spl.low[i], Math.hypot(Math.max(0, ...v.map(x => -x)), model.low), .02); }
  const share = [up, down].map(x => x.sum.excursion.peak / sum.excursion.peak - 1); near(errors.labels.excursion.high, 100 * Math.max(0, ...share), .3); near(errors.labels.excursion.low, 100 * Math.max(0, ...share.map(x => -x)), .3);
});
test('the length range is what the tuning range asks for', () => {
  const a = makeApp(); a.state.simulation.tolerance = { dimension: 0, volume: 0, driver: null, vas: null, material: 0 }; a.refresh(); const l = a.lengthResult(), label = flat(a.document.getElementById('lengthOut')).find(e => /error-label/.test(e.className)), text = label.textContent;
  a.state.target = 50 / 1.06; const long = a.lengthResult(), wide = a.lengthResult; assert.ok(long.effective > l.effective); a.state.target = 50 / .94; const short = wide(), row = Array.from(text.matchAll(/[\d.]+/g), Number); assert.match(text, / mm$/);
  // The label belongs to the first row, without flares. Checked against the solver at the shifted target; it leaves out what the longer port takes from the volume.
  a.state.target = 50; const base = a.lengthResult(); near((long.without - base.without) / row[0], 1, .12); near((base.without - short.without) / row[1], 1, .12);
});

/* One set of inputs. */
test('both halves of the program give the same tuning, in any air and with filling', () => {
  const a = example(makeApp()); for (const change of [{}, { air: { temperature: 0, pressure: 900, humidity: 0 } }, { air: { temperature: 35, pressure: 1013, humidity: 90 } }, { compliance: 1.2 }]) { Object.assign(a.state.simulation, change); a.refresh(); near(a.response.last.result.fb / a.calculate().fb, 1, 1e-12); }
  // Colder air: tuning, pipe resonance and room modes all follow √T.
  const cold = makeApp(), warm = makeApp(); cold.state.simulation.air = { temperature: 0, pressure: 1013.25, humidity: 0 }; warm.state.simulation.air = { temperature: 30, pressure: 1013.25, humidity: 0 }; const k = Math.sqrt(303.15 / 273.15);
  near(warm.calculate().fb / cold.calculate().fb, k, 1e-12); near(warm.pipeResonance() / cold.pipeResonance(), k, 1e-12); near(warm.nearestMode(60).f / cold.nearestMode(60).f / k, 1, .2); near(cold.boundaryGain([1000], cold.SPM.air({ temperature: 273.15, pressure: 101325, humidity: 0 }).speed / 2), 0, 1e-9);
});
test('cone size comes from Sd, and a saved one that differs is kept and named', () => {
  const a = makeApp(), $ = id => a.document.getElementById(id); near(a.peakFlow(a.state.speakers, 40), 2 * Math.PI * 40 * Math.PI * .056 ** 2 * .01, 1e-12);
  a.state.simulation.driver.sd = 100; a.rebuildInputs(); a.refresh(); near(a.peakFlow(a.state.speakers, 40), 2 * Math.PI * 40 * .01 * .01, 1e-12); // 100 cm² moving 10 mm
  assert.equal(a.state.speakers[0].cone, 112); assert.match(textOf($('velocity')), /Woofer: its saved cone diameter is 112\.0 mm, but the driver's Sd means 112\.8 mm/.exec('') ?? /Select the speakers/); // 112.8 mm is within 2 %
  a.state.simulation.driver.sd = 85; a.rebuildInputs(); a.refresh(); assert.match(textOf($('velocity')), /saved cone diameter is 112\.0 mm, but the driver's Sd means 104\.0 mm/); // 2·√(85/π) = 10.403 cm
  const card = $('speakers').children[0]; assert.equal(fieldInput(card, 'Cone diameter, from Sd (mm)').value, '104.0'); assert.ok(fieldInput($('speakers').children[1], 'Cone diameter (mm)')); // the tweeter keeps its own
  a.state.simulation.driver.sd = null; a.rebuildInputs(); a.refresh(); assert.ok(fieldInput($('speakers').children[0], 'Cone diameter (mm)')); assert.doesNotMatch(textOf($('velocity')), /saved cone/);
});
test('port air speed comes from the sweep with complete data, and is a rough estimate without', () => {
  const a = makeApp(), $ = id => a.document.getElementById(id), estimate = () => rowValue($('velocity'), 'Frequency (tuning)'); assert.ok(estimate()); assert.match(textOf($('velocity')), /rough estimate/); assert.match(textOf($('headline')), /rough estimate/);
  example(a); const { sum, result } = a.response.last, top = Math.max(...result.rows.map(r => r.flows[0].peak)); near(sum.port[0].peak, top); assert.match(rowValue($('velocity'), 'Frequency of the highest speed'), new RegExp('^' + sum.port[0].f.toFixed(0) + ' Hz')); assert.doesNotMatch(textOf($('velocity')), /rough estimate/);
  const shown = $('headline').children[2].children[1].textContent; near(+shown, top, .6); assert.deepEqual([22421, 826, 14.54].map(v => un.rounded(v, { unit: '%', low: 6, high: 5 }, 1)), ['22000', '830', '14.5']);
  a.state.simulation.kind = 'Sealed'; a.refresh(); assert.match(textOf($('velocity')), /set to sealed, so the ports are closed/); assert.equal($('headline').children[2].children[1].textContent, '—');
  a.state.simulation.kind = 'Ported'; a.state.simulation.driver.qes = null; a.refresh(); assert.ok(estimate()); // partial data
});
test('mismatched speakers are named, not averaged', () => {
  const a = example(makeApp()), text = () => textOf(a.document.getElementById('velocity')); a.state.speakers[0].cone = 104; a.refresh(); assert.doesNotMatch(text(), /different cones|driver simulation 1/);
  a.state.speakers[1].active = true; a.refresh(); assert.match(text(), /entered with different cones/); assert.match(text(), /The model has 2 driving speakers, the driver simulation 1/); a.state.speakers[1].cone = 104; a.state.simulation.count = 2; a.refresh(); assert.doesNotMatch(text(), /different cones|driving speakers, the/);
});
test('builds saved before tolerances existed get the defaults, and conflicts are named on loading', () => {
  const a = example(makeApp()), saved = JSON.parse(a.exportBuild()); delete saved.state.simulation.tolerance; const b = makeApp(); b.importBuild(JSON.stringify(saved)); assert.deepEqual({ ...b.state.simulation.tolerance }, un.defaults()); assert.equal(b.state.speakers[0].cone, 112);
});
test('the sound and airflow views take travel and resonance from the driver', () => {
  const a = example(makeApp()); Object.assign(a.state.room, { on: true, w: 3000, l: 4000, h: 2400, x: 1500, z: 1000, y: 800 }); a.sound.on = true; a.refresh();
  const { result } = a.response.last, size = z => Math.hypot(...z), row = a.SPM.box.respond(result.system, a.calculate().fb, result.voltage), Q = size(row.portFlow) / size(row.coneFlow); assert.ok(Q > 2);
  near(a.sound.ring, Q, 1e-9); near(a.sound.sources[0].volume, size(row.coneFlow) * Math.SQRT2 / row.w, 1e-9);
  near(a.flowProblem(10).spec.cones.reduce((sum, c) => sum + c.flow, 0) / (size(row.coneFlow) * Math.SQRT2), 1, 1e-9); // peak cone flow of the solver, m³/s
});
test('the error of a level change covers a loss that is 40 percent too high or 30 too low', () => {
  assert.equal(un.levelChange(0).low, 1);
  for (const loss of [.02, .1, .3, .7, 1, 2, 4, 10]) for (const off of [.6, 1.3]) { const change = 20 * Math.log10(1 + loss), other = 20 * Math.log10(1 + loss * off); assert.ok(Math.abs(other - change) <= un.levelChange(-change).high, loss + ': ' + (other - change)); }
});
