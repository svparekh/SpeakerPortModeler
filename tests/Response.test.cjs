const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, findButton, near, textOf } = require('./helpers/app.cjs');

test('the port handed to the response model keeps the effective length and tuning of the geometry', () => {
  const a = makeApp(), { portMass } = require('../assets/js/physics/port.js'), air = { density: 1.2, speed: 343 };
  for (const change of [{}, { section: 'Rectangular' }, { shift: 0, angle: 60 }, { shape: 'Exponential', flare: 20, inside: 3, outside: 3 }, { section: 'Round', shape: 'Linear' }, { shape: 'Exponential', flare: 10, straight: 2000 }, { flare: 0 }]) {
    Object.assign(a.state.port, change); const d = a.duct(a.state.port), area = a.throatArea(a.state.port) / 1e6;
    near(portMass(d, air) * area / 1.2 * 1000 / a.effective(), 1, 1e-12); near(d.segments.reduce((sum, s) => sum + s.length, 0) * 1000, a.portLength(), 1e-9);
  }
});
test('the response graphs ask for missing values, then simulate the modelled box', () => {
  const a = makeApp(); const $ = id => a.document.getElementById(id);
  assert.equal($('simEmpty').hidden, false); assert.match($('simEmptyText').textContent, /Fs, .*moving mass or equivalent volume/);
  $('simExample').onclick(); assert.equal($('simEmpty').hidden, true); assert.equal($('simCharts').children.length, 7);
  const { result, sum } = a.response.last; near(result.fb / a.calculate().fb, 1, 1e-12); assert.ok(sum.f3 > 20 && sum.f3 < 200); assert.match(textOf($('simResults')), /made-up values, not a real product/);
  a.state.simulation.kind = 'Sealed'; a.response.update(); assert.equal($('simCharts').children.length, 6); assert.equal(a.response.last.result.fb, null);
  a.state.box.w = 20; a.response.update(); assert.match($('simEmptyText').textContent, /Net volume must be positive/); assert.equal(a.response.last, null);
});
test('driver entries accept units, reject bad input and keep the last value', () => {
  const { parseEntry } = require('../assets/js/simulation.js'), context = globalThis.SPM; assert.ok(context.simulation);
  const units = require('../assets/js/physics/units.js'); context.units = units;
  near(parseEntry('12', 'L'), 12); near(parseEntry(' 1 ft3 ', 'L'), 28.316846592); near(parseEntry('0.5 in', 'mm'), 12.7); near(parseEntry('68 °F'.replace('68 °F', '293.15 K'), '°C'), 20); assert.equal(parseEntry('  ', 'L'), null);
  assert.throws(() => parseEntry('12 kg', 'L'), /different quantities/); assert.throws(() => parseEntry('abc', 'L'), /Enter a number/); assert.throws(() => parseEntry('3 furlongs', 'mm'), /Unknown unit/);
  const a = makeApp(); const field = label => a.document.getElementById('simDriver').children.find(r => r.children?.[0]?.textContent === label).children[1];
  const fs = field('Resonance Fs (Hz)'); fs.value = '40'; fs.onchange(); assert.equal(a.state.simulation.driver.fs, 40); fs.value = '-3'; fs.onchange(); assert.equal(a.state.simulation.driver.fs, 40);
  fs.value = ''; fs.onchange(); assert.equal(a.state.simulation.driver.fs, null);
});
/* A build file as it was when there was one driver for all speakers. */
const older = text => { const file = JSON.parse(text); for (const s of file.state.speakers) { delete s.driver; delete s.sealed; } return file; };
test('the one driver of an older build goes to the speakers that drive the box, with the same results', () => {
  const a = makeApp(); Object.assign(a.state.simulation.driver, a.SPM.simulation.example); const all = b => JSON.stringify([b.response.last.sum, b.response.last.result.rows.map(r => [r.spl, r.excursionPeak, r.flows]), b.calculate(), b.flowProblem(10)]);
  Object.assign(a.state.speakers[1], { active: true, driver: { ...a.state.speakers[0].driver } }); a.refresh(); const before = all(a), b = makeApp(); b.importBuild(JSON.stringify(older(a.exportBuild()))); assert.equal(all(b), before);
  for (const s of b.state.speakers) assert.equal(s.driver.sd, 85); assert.notEqual(b.state.speakers[0].driver, b.state.speakers[1].driver);
  // Those that do not drive it keep the cone and excursion they had; without any that does, the driver stays with the first and there is no response.
  a.state.speakers[1].active = false; a.refresh(); b.importBuild(JSON.stringify(older(a.exportBuild()))); assert.equal(b.state.speakers[1].driver.sd, null); assert.equal(b.state.speakers[1].cone, 67); assert.ok(b.state.speakers.every(s => !s.sealed));
  a.state.speakers[0].active = false; a.refresh(); b.importBuild(JSON.stringify(older(a.exportBuild()))); assert.ok(b.response.last === null); assert.equal(b.state.speakers[0].driver.sd, 85);
  const none = older(a.exportBuild()); none.state.speakers = []; none.selected = 'Port'; b.importBuild(JSON.stringify(none)); assert.equal(b.state.simulation.driver.sd, 85); assert.ok(b.response.last === null);
  const odd = JSON.parse(a.exportBuild()); Object.assign(odd.state.speakers[0], { active: true, sealed: true }); assert.throws(() => b.importBuild(JSON.stringify(odd)), /sealed back/);
});
test('builds keep the driver, and older or damaged files are handled', () => {
  const a = makeApp(), d = a.state.simulation.driver; Object.assign(d, { fs: 31.5, model: 'Test', vas: 40 }); a.state.simulation.qa = 80; const text = a.exportBuild();
  d.fs = 99; a.state.simulation.qa = null; a.importBuild(text); assert.equal(a.state.simulation.driver.fs, 31.5); assert.equal(a.state.simulation.driver.re, null); assert.equal(a.state.simulation.qa, 80);
  const old = older(text); delete old.state.simulation; a.importBuild(JSON.stringify(old)); assert.equal(a.state.simulation.driver.fs, null); assert.equal(a.state.simulation.voltage, 2.83);
  const partial = older(text); delete partial.state.simulation.driver.pe; delete partial.state.simulation.air; a.importBuild(JSON.stringify(partial)); assert.equal(a.state.simulation.driver.pe, null); assert.equal(a.state.simulation.air.temperature, 20);
  for (const [key, value] of [['voltage', 0], ['kind', 'Horn'], ['driver', null], ['qa', 'x']]) { const bad = JSON.parse(text); bad.state.simulation[key] = value; assert.throws(() => a.importBuild(JSON.stringify(bad)), /simulation/); }
  assert.equal(a.state.simulation.air.temperature, 20);
});
test('contradictory driver values are shown and the data export has one row per frequency', () => {
  const a = makeApp(); a.document.getElementById('simExample').onclick(); Object.assign(a.state.simulation.driver, { bl: 12, maker: 'x' }); a.response.update();
  assert.match(textOf(a.document.getElementById('simResults')), /contradict each other/);
  const { toCSV } = require('../assets/js/simulation.js'), rows = toCSV(a.response.last.result, ['Port, "1"']).trim().split('\r\n'); assert.equal(rows.length, 241); assert.ok(rows.every(r => r.split(',').length === 10));
});
test('half of the eddy-current pair is reported instead of ignored', () => {
  const a = makeApp(); a.document.getElementById('simExample').onclick(); a.state.simulation.driver.l2 = 1; a.response.update();
  assert.match(a.document.getElementById('simEmptyText').textContent, /L2 and R2 belong together/); a.state.simulation.driver.r2 = 3; a.response.update(); assert.ok(a.response.last);
});
test('a passive radiator box asks for its values, then shows its travel in the charts, results and export', () => {
  const a = makeApp(); const $ = id => a.document.getElementById(id), s = a.state.simulation; $('simExample').onclick(); s.kind = 'Passive radiator'; a.response.buildInputs(); a.response.update();
  assert.match($('simEmptyText').textContent, /for the passive radiator: Resonance Fs, Mechanical Qms, Cone area Sd, moving mass/);
  Object.assign(s.radiator, { fs: 20, qms: 8, sd: 330, mms: 90, added: 60, xmax: 12 }); a.response.update(); const { result, sum } = a.response.last;
  near(result.system.radiator.mms, .15); near(result.system.radiator.sd, .033); near(result.system.radiator.fs, 20 * Math.sqrt(90 / 150)); assert.equal($('simCharts').children.length, 7); assert.ok(sum.radiator.peak > 0);
  const { toCSV } = require('../assets/js/simulation.js'), rows = toCSV(result, ['Port']).trim().split('\r\n').map(r => r.split(',')), column = rows[0].indexOf('Passive radiator excursion one way peak (mm)'); assert.ok(rows.every(r => r.length === rows[0].length)); near(+rows[50][column] / result.rows[49].radiatorPeak / 1000, 1, 1e-5);
  s.radiator.xmax = .5; a.response.update(); const limited = a.response.last.sum; near(limited.excursionVoltage, 2.83 * .0005 / limited.radiator.peak, 1e-9); assert.ok(limited.excursionVoltage < sum.excursionVoltage);
  s.radiator.vas = 1; a.response.update(); assert.match(textOf($('simResults')), /mass and equivalent volume contradict/); s.radiator.vas = null;
  for (const kind of ['Sealed', 'Infinite baffle', 'Ported']) { s.kind = kind; a.response.update(); const lines = toCSV(a.response.last.result, ['Port']).trim().split('\r\n').map(r => r.split(',').length); assert.ok(lines.every(n => n === lines[0]), kind); }
  const old = JSON.parse(a.exportBuild()); delete old.state.simulation.radiator; delete old.state.simulation.panel; a.importBuild(JSON.stringify(old)); assert.equal(a.state.simulation.radiator.fs, null); assert.equal(a.state.simulation.panel.modulus, null);
});
test('required values keep their asterisk, also once a value is entered', () => {
  const a = makeApp(); const row = label => a.document.getElementById('simDriver').children.find(r => r.children?.[0]?.textContent === label), mark = label => row(label).children[0].children[0].textContent;
  const all = () => { for (const label of ['Resonance Fs (Hz)', 'DC resistance Re (Ω)', 'Mechanical Qms', 'Electrical Qes', 'Cone area Sd (cm²)', 'Moving mass Mms (g)', 'Equivalent volume Vas (L)']) assert.equal(mark(label), '*', label); }; all(); const mms = row('Moving mass Mms (g)').children[1]; mms.value = '20'; mms.onchange(); all(); assert.equal(row('Rated power Pe (W)').children[0].children.length, 0);
});
test('panel resonances need entered material values and rise with bracing', () => {
  const a = makeApp(); const out = () => textOf(a.document.getElementById('simPanelOut')), t = a.state.simulation.panel; assert.match(out(), /Still needed: elastic modulus, density, Poisson/);
  Object.assign(t, { modulus: 4, density: 750, poisson: .3 }); a.response.update(); const low = () => Number(/(\d+)–(\d+) Hz/.exec(out())[1]), before = low(); assert.match(out(), /Front and back, 199 × 397 mm/); near(before, Math.PI / 2 * Math.sqrt(4e9 * .013 ** 2 / (12 * .91 * 750)) * (1 / .199 ** 2 + 1 / .397 ** 2), .5); t.bracesH = 1; a.response.update(); assert.ok(low() > before);
});
test('an impedance file fills the driver, and a bad file changes nothing', () => {
  const a = makeApp(); const { freeAir } = require('../assets/js/physics/impedance.js'), d = () => a.state.simulation.driver, fit = a.document.getElementById('simFit'), real = { re: 5.8, fs: 32, qms: 4.2, qes: .38, le: .0004, l2: .0009, r2: 4 };
  const text = Array.from({ length: 200 }, (_, i) => { const f = 4 * 1000 ** (i / 199), z = freeAir(real, f); return [f, Math.hypot(...z), Math.atan2(z[1], z[0]) * 180 / Math.PI].join(' '); }).join('\n');
  Object.assign(d(), { sd: 200, mms: 30, bl: 99, qts: 9 }); a.response.importDriver('w.zma', text); near(d().fs, 32, .01); near(d().qes, .38, .001); near(d().le, .4, .002); assert.deepEqual([d().sd, d().mms, d().bl, d().qts], [200, 30, null, null]); assert.ok(a.response.last);
  assert.equal(fit.hidden, false); assert.match(textOf(fit), /close fit/); const before = JSON.stringify(d()); a.response.importDriver('x.zma', 'nothing'); a.response.importDriver('w.frd', text); a.response.importDriver('x.json', '{"format":"other"}'); a.response.importDriver('x.json', '{broken'); a.response.importDriver('x.json', '{"format":"speaker-driver","version":1}'); assert.equal(JSON.stringify(d()), before);
  a.document.getElementById('simExample').onclick(); assert.equal(fit.hidden, true);
});
test('drivers are saved in the browser, loaded, replaced, removed and exchanged as files', () => {
  const a = makeApp(); const p = a.document.getElementById('simDriver'), d = a.state.simulation.driver, list = () => p.children[1].children[1], names = () => list().children.map(o => o.textContent), pick = n => { const e = list(); e.value = n === 'Custom' ? 'custom' : String(names().indexOf(n)); e.onchange(); };
  pick('Dayton Audio RS100-4'); assert.equal(d.fs, 84.79); assert.ok(a.response.last.sum.f3 > 30 && a.response.last.sum.f3 < 60); assert.ok(a.response.last.result.system.driver.checks.every(c => c.level === 'ok'));
  Object.assign(d, { maker: 'Me', model: 'One', fs: 40 }); findButton(p, 'Save to library').onclick(); d.fs = 41; findButton(p, 'Save to library').onclick(); assert.equal(names().filter(n => n === 'Me One').length, 1);
  findButton(p, 'Clear driver').onclick(); assert.equal(d.fs, null); pick('Me One'); assert.equal(d.fs, 41); a.response.importDriver('d.json', JSON.stringify({ format: 'speaker-driver', version: 1, driver: { ...d, fs: 33 } })); assert.equal(d.fs, 33);
  findButton(p, 'Remove from library').onclick(); assert.ok(!names().includes('Me One')); a.stored.set('drivers', '[{"fs":"x"},5]'); a.response.buildInputs(); assert.equal(names().length, 5);
});
test('the page opens with the W5-1138SMF and the RST28A-4', () => {
  const a = makeApp({ asOpened: true }), { w5, rst28 } = a.SPM.simulation, [woofer, tweeter] = a.state.speakers, d = a.state.simulation.driver, $ = id => a.document.getElementById(id), list = $('simDriver').children[1].children[1];
  assert.deepEqual([woofer.name, tweeter.name], ['Tang Band W5-1138SMF', 'Dayton Audio RST28A-4']); assert.equal(list.children[+list.value].textContent, woofer.name); assert.equal(a.geometryError(), '');
  for (const k of Object.keys(w5)) assert.equal(d[k], w5[k], k); near(woofer.cone, 109.4, .01); near(tweeter.cone, 28.99, .01); assert.equal(woofer.exc, 9.25);
  assert.ok(a.response.last); assert.ok(a.response.last.result.system.driver.checks.every(c => c.level !== 'bad')); near(a.response.last.result.system.driver.bl, Math.sqrt(2 * Math.PI * 45 * .02881 * 3.4 / .57), 1e-9);
  // The tweeter's maker publishes no mass or volume, so it asks for one instead of guessing.
  list.value = '1'; list.onchange(); assert.equal(d.fs, rst28.fs); assert.equal(a.response.last, null); assert.match($('simEmptyText').textContent, /moving mass or equivalent volume/);
});
test('the library shows Custom for edited and for empty values', () => {
  const a = makeApp({ asOpened: true }), p = a.document.getElementById('simDriver'), d = a.state.simulation.driver, list = () => p.children[1].children[1], entry = label => p.children.find(r => r.children?.[0]?.textContent === label).children[1], type = (label, v) => { const e = entry(label); e.value = v; e.onchange(); };
  assert.equal(list().value, '0'); type('Resonance Fs (Hz)', '50'); assert.equal(list().value, 'custom'); type('Resonance Fs (Hz)', '45'); assert.equal(list().value, '0'); type('Model', 'Mine'); assert.equal(list().value, 'custom');
  list().value = '2'; list().onchange(); assert.equal(d.fs, 84.79); assert.equal(list().value, '2'); list().value = 'custom'; list().onchange(); assert.equal(list().value, 'custom'); assert.ok(['fs', 're', 'sd', 'mms', 'vas', 'xmax'].every(k => d[k] === null)); assert.equal(d.maker + d.model, '');
  a.importBuild(makeApp({ asOpened: true }).exportBuild()); assert.equal(p.children[1].children[1].value, '0');
});
test('each speaker has its own driver, chosen under Components or Physics', () => {
  const a = makeApp({ asOpened: true }), $ = id => a.document.getElementById(id), s = a.state.speakers, find = (box, label) => box.children.find(r => r.children?.[0]?.textContent === label)?.children.at(-1), card = i => $('speakers').children[i], type = (e, v) => { e.value = v; e.onchange(); }, sd = () => find($('simDriver'), 'Cone area Sd (cm²)'), who = () => $('simSpeaker').children[0].children[1], library = () => $('simDriver').children[1].children[1];
  for (const gone of ['Cone diameter (mm)', 'Cone area (cm²)', 'Excursion peak (mm)']) assert.equal(find(card(0), gone), undefined);
  assert.equal(who().value, '0'); assert.equal(sd().value, '94'); type(sd(), '80'); type(find($('simDriver'), 'Linear excursion Xmax, one way (mm)'), '6'); assert.equal(s[0].driver.sd, 80); near(s[0].cone, 2 * Math.sqrt(80 / Math.PI) * 10, 1e-9); assert.equal(s[0].exc, 6); assert.equal(a.state.simulation.driver, s[0].driver);
  // The other speaker, chosen under Physics: its values are its own.
  const woofer = JSON.stringify(s[0]); type(who(), '1'); assert.equal(sd().value, '6.6'); type(sd(), '7'); assert.equal(JSON.stringify(s[0]), woofer); near(s[1].cone, 20 * Math.sqrt(7 / Math.PI), 1e-9); assert.equal(s[1].driver.sd, 7);
  // Type and library are the same in both places.
  type(find(card(1), 'Type'), 'Midrange'); assert.equal(find($('simDriver'), 'Type').value, 'Midrange'); type(find(card(1), 'Driver library'), '2'); assert.equal(s[1].driver.model, 'RS100-4'); assert.equal(s[1].name, 'Dayton Audio RS100-4'); assert.equal(library().value, '2'); assert.equal(s[1].exc, 4);
  // Clearing a driver keeps the last known size.
  type(library(), 'custom'); assert.equal(s[1].driver.sd, null); near(a.coneParts && s[1].cone, 20 * Math.sqrt(35.26 / Math.PI), 1e-9); assert.equal(s[1].exc, 4); assert.equal(JSON.stringify(s[0]), woofer);
});
test('a speaker with a sealed back cannot be set to drive the box', () => {
  const a = makeApp({ asOpened: true }), $ = id => a.document.getElementById(id), s = a.state.speakers, card = i => $('speakers').children[i], box = (i, label) => card(i).children.find(r => r.children?.[1]?.textContent === label).children[0], set = (i, label, on) => { const e = box(i, label); e.checked = on; e.onchange(); };
  assert.deepEqual([s[0].active, s[0].sealed, s[1].active, s[1].sealed], [true, false, false, true]); assert.doesNotMatch(textOf(card(0)) + textOf(card(1)), /still cone/); assert.match(textOf($('velocity')), /Driven by Tang Band W5-1138SMF\./);
  set(1, 'Sealed back', false); assert.match(textOf(card(1)), /still cone/); const { volume } = a.calculate(), { spec } = a.flowProblem(10); set(1, 'Sealed back', true); assert.equal(a.calculate().volume, volume); assert.equal(JSON.stringify(a.flowProblem(10).spec.recesses), JSON.stringify(spec.recesses)); assert.equal(spec.recesses.length, 2); assert.equal(a.flowProblem(10).spec.cones.length, 1);
  assert.equal(box(1, 'Drives the box').disabled, true); assert.equal(box(0, 'Drives the box').disabled, false); set(1, 'Sealed back', false); assert.equal(box(1, 'Drives the box').disabled, false); set(1, 'Drives the box', true); set(1, 'Sealed back', true); assert.equal(s[1].active, false); set(0, 'Drives the box', false); assert.match(textOf($('velocity')), /No speaker drives the box/);
});
test('a free-standing speaker uses the modelled box, and older files stay in a large wall', () => {
  const a = makeApp(); const $ = id => a.document.getElementById(id), s = a.state.simulation; $('simExample').onclick(); const wall = a.response.last.result.rows, f3 = a.response.last.sum.f3; assert.equal(s.space, 'In a large wall');
  s.space = 'Free-standing'; a.response.buildInputs(); a.response.update(); const { result, sum } = a.response.last; const at = result.rows.findIndex(r => r.f > 45); near(result.rows[at].splCone, wall[at].splCone - 6.02, .15); near(result.rows[at].splPort, wall[at].splPort - 6.02, .15);
   near(sum.f3, f3, 1e-9); assert.ok(sum.step > 100 && sum.step < 700, 'step ' + sum.step); assert.equal($('simCharts').children.length, 8);
  const cone = result.system.space.cone; a.response.update(); assert.equal(a.response.last.result.system.space.cone, cone); a.state.box.w += 60; a.response.update(); assert.ok(a.response.last.sum.step < sum.step);
  a.state.speakers[0].x = 200; a.response.update(); assert.match($('simEmptyText').textContent, /past the edge of the front/); a.state.speakers[0].x = 0;
  const old = JSON.parse(a.exportBuild()); assert.equal(old.state.simulation.space, 'Free-standing'); delete old.state.simulation.space; a.importBuild(JSON.stringify(old)); assert.equal(a.state.simulation.space, 'In a large wall');
});
