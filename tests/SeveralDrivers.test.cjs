/* Speakers with different drivers on one box: every view uses each speaker's own values. */
const test = require('node:test'), assert = require('node:assert/strict'), { makeApp, near, textOf, flat, rowValue, soundRoom, findButton } = require('./helpers/app.cjs');
/* A woofer and the RS100-4 driving one box. */
const pair = (a = makeApp({ asOpened: true })) => { const { w5, rs100 } = a.SPM.simulation, [one, two] = a.state.speakers; Object.assign(one.driver, w5); Object.assign(two, { active: true, sealed: false, name: 'Second' }); Object.assign(two.driver, a.SPM.simulation.defaults().driver, rs100); a.rebuildInputs(); a.response.buildInputs(); a.refresh(); return a; }, size = z => Math.hypot(...z), $ = (a, id) => a.document.getElementById(id);
test('each speaker has its own travel, and the flows of all add up to the calculated one', () => {
  const a = pair(), [one, two] = a.state.speakers, { result } = a.response.last, { system } = result; assert.equal(system.groups.length, 2);
  for (const f of [25, 45, 90, 180]) {
    const r = a.SPM.box.respond(system, f, result.voltage); a.flow.view.frequency = f; const { spec } = a.flowProblem(10); near(spec.cones.reduce((sum, c) => sum + c.flow, 0) / (size(r.coneFlow) * Math.SQRT2), 1, 1e-9); near(a.peakFlow(a.state.speakers, f) / (size(r.coneFlow) * Math.SQRT2), 1, 1e-9);
    near(spec.cones[0].front, 10 * Math.sqrt(94 / Math.PI), 1e-9); near(spec.cones[1].front, 10 * Math.sqrt(35.26 / Math.PI), 1e-9); a.flow.view.frequency = null;
  }
  // The drawn cones move by their own travel, not by its part in step.
  a.flow.view.frequency = 45; a.refresh(); const r = a.SPM.box.respond(system, 45, result.voltage); a.moveCones(1); for (const [i, s] of [one, two].entries()) near(-a.coneParts.find(c => c.speaker === s && !c.base).mesh.position.z, r.cones[i].excursionPeak * 1000, 1e-6);
});
test('results, limits, charts, errors and the export name every driver', () => {
  const a = pair(), { sum, errors, result } = a.response.last, text = textOf($(a, 'simResults')); assert.match(text, /no crossover/); assert.match(text, /Largest excursion of Tang Band W5-1138SMF above 20 Hz/); assert.match(text, /Largest excursion of Second above 20 Hz/); assert.match(text, /Driver values of Second/);
  // The first limit reached by any driver, from its own row of the sweep.
  const low = result.rows.filter(r => r.f >= 20), most = i => Math.max(...low.map(r => r.cones[i].excursionPeak)); near(sum.excursionVoltage, Math.min(2.83 * .00925 / most(0), 2.83 * .004 / most(1)), 1e-9); near(sum.powerVoltage, Math.min(...[40, 30].map((pe, i) => 2.83 * Math.sqrt(pe / Math.max(...result.rows.map(r => r.cones[i].coilPower))))), 1e-9);
  for (const c of errors.labels.cones) { assert.ok(c.peak.low > 0 && c.peak.high > 0); assert.ok(c.driver.bl.low > 0); } assert.ok(errors.labels.excursion.parts.some(p => p.name.startsWith('Second: '))); for (const i of [0, 1]) assert.ok(errors.bands['cone' + i].high.every((v, k) => v > result.rows[k].cones[i].excursionPeak * 1000));
  const chart = $(a, 'simCharts').children.find(c => c.title === 'Cone excursion'); assert.match(textOf(chart), /Tang Band W5-1138SMF.*Second/); const head = a.SPM.simulation.toCSV(result, ['Port'], errors).split('\r\n')[0]; assert.match(head, /Tang Band W5-1138SMF excursion one way peak \(mm\),Second excursion one way peak \(mm\)/); assert.match(head, /Second excursion one way peak \(mm\) upper/);
});
test('a driver with missing or impossible values is left out, by name, and the others are calculated', () => {
  const a = pair(), [one, two] = a.state.speakers; two.driver.mms = two.driver.vas = null; a.refresh(); const { system } = a.response.last.result, left = /Second is left out\. Still needed: moving mass or equivalent volume/; assert.equal(system.groups, undefined); assert.equal(system.count, 1);
  for (const id of ['velocity', 'simResults', 'chartNote']) assert.match(textOf($(a, id)), left, id); assert.equal(a.peakFlow([two], 40), 0); assert.ok(a.peakFlow([one], 40) > 0); assert.equal(a.flowProblem(10).spec.cones.length, 1);
  // The same as a speaker that does not drive the box.
  const rows = JSON.stringify(a.response.last.sum), { spec } = a.flowProblem(10); two.active = false; a.refresh(); assert.equal(JSON.stringify(a.response.last.sum), rows); assert.deepEqual(a.flowProblem(10).spec.cones, spec.cones); assert.doesNotMatch(textOf($(a, 'simResults')), left);
  // An impossible value is an error too, and with no other speaker nothing can be solved.
  Object.assign(two, { active: true }); two.driver.mms = 4; two.driver.l2 = 1; two.driver.r2 = null; a.refresh(); assert.match(textOf($(a, 'simResults')), /Second is left out\. L2 and R2 belong together/); one.driver.fs = null; a.refresh(); assert.ok(a.response.last === null); assert.match(a.flowProblem(10).error, /Resonance Fs.*L2 and R2.*No other speaker/s);
});
test('equal speakers are one kind, and the speakers in the model are the number of drivers', () => {
  const a = pair(), rows = () => flat($(a, 'simBox')).filter(e => e.children?.some(c => c.children?.[0]?.textContent === 'Drivers in series per string')).map(e => e.hidden), [one, two] = a.state.speakers; assert.deepEqual(rows(), [true]);
  Object.assign(two.driver, one.driver, { model: 'Another name' }); a.refresh(); const { system } = a.response.last.result; assert.equal(system.groups, undefined); assert.equal(system.count, 2); assert.deepEqual(rows(), [false]); assert.equal(JSON.parse(a.exportBuild()).state.simulation.count, 2);
  two.active = false; a.refresh(); assert.equal(a.response.last.result.system.count, 1); assert.deepEqual(rows(), [true]);
  // A build with another number, as it could be entered before, says that it no longer counts.
  const file = JSON.parse(a.exportBuild()); assert.equal(a.importBuild(JSON.stringify(file)), ''); file.state.simulation.count = 4; assert.match(a.importBuild(JSON.stringify(file)), /saved with 4 .* count, 1/); assert.equal(a.response.last.result.system.count, 1);
});
test('a free-standing box hears every kind of cone from its own place', () => {
  const a = pair(), s = a.state.simulation; s.space = 'Free-standing'; a.refresh(); const { space } = a.response.last.result.system; assert.equal(space.cones.length, 2); assert.notDeepEqual(space.cones[0](5), space.cones[1](5));
  // Both speakers with one driver and in one place: the same as two of one kind.
  const [one, two] = a.state.speakers; Object.assign(two.driver, one.driver, { pe: 41 }); two.x = one.x; two.h = one.h; two.depth = two.outerDepth = 0; a.refresh(); const mixed = a.response.last.result.rows; assert.ok(a.response.last.result.system.groups); two.driver.pe = one.driver.pe; a.refresh(); a.response.last.result.rows.forEach((r, i) => near(r.spl, mixed[i].spl, 1e-6));
});
test('a sealed box with different drivers gives no single resonance, and builds keep every driver', () => {
  const a = pair(); a.state.simulation.kind = 'Sealed'; a.refresh(); assert.equal(a.response.last.result.closed, null); assert.equal(rowValue($(a, 'simResults'), 'Closed-box resonance'), undefined); assert.ok(a.response.last.sum.f3 > 0);
  const b = makeApp(); b.importBuild(a.exportBuild()); assert.equal(JSON.stringify(b.response.last.sum), JSON.stringify(a.response.last.sum)); assert.equal(b.state.speakers[1].driver.model, 'RS100-4');
});
test('the sound view gives each cone its own part', () => {
  const a = pair(soundRoom()); const { result } = a.response.last, f = a.calculate().fb, r = a.SPM.box.respond(result.system, f, result.voltage), cones = a.sound.sources.filter(s => !s.part); assert.equal(cones.length, 2); near(cones.reduce((sum, s) => sum + s.volume, 0) / (size(r.coneFlow) * Math.SQRT2 / r.w), 1, 1e-9); assert.notEqual(cones[0].volume, cones[1].volume);
});
test('two drivers whose speakers have one name are told apart', () => {
  const a = pair(); a.state.speakers[1].name = a.state.speakers[0].name; a.refresh(); const { name } = a.state.speakers[0], { kinds } = a.response.last.result.system; assert.deepEqual([...kinds].map(k => k.name), [name + ' (1)', name + ' (2)']);
});
test('without a speaker that drives the box the graphs are empty and nothing can be solved', () => {
  const a = pair(), [one, two] = a.state.speakers, empty = () => a.response.last === null && !$(a, 'simEmpty').hidden && $(a, 'simReady').hidden && !$(a, 'simCharts').children.length && !$(a, 'simModel').children.length; assert.ok(!empty());
  one.active = false; two.recess = false; a.refresh(); assert.ok(empty()); assert.match($(a, 'simEmptyText').textContent, /No speaker drives the box/); assert.ok($(a, 'simExample').hidden); assert.match(a.flowProblem(10).error, /No speaker drives the box/); assert.equal(a.peakFlow(a.state.speakers, 40), 0); assert.equal($(a, 'headline').children[2].children[1].textContent, '—');
  two.recess = true; a.refresh(); assert.ok(!empty()); assert.equal(a.response.last.result.system.driver.sd, a.SPM.units.toSI(35.26, 'cm²')); a.state.simulation.kind = 'Sealed'; two.active = false; a.refresh(); assert.ok(empty()); assert.match(textOf($(a, 'velocity')), /set to sealed/);
});
test('a speaker that is turned off changes as little as one that was removed', () => {
  const facts = a => JSON.stringify([a.calculate(), a.response.last.sum, a.response.last.result.rows.map(r => [r.spl, r.impedance]), a.flowProblem(10).spec, a.state.ports.map(p => a.measure(p).ceiling), a.sound.sources.length, a.model.children.length, textOf($(a, 'clearances'))]);
  const off = pair(soundRoom()), gone = pair(soundRoom()); off.state.speakers[1].recess = false; off.refresh(); gone.state.speakers.splice(1, 1); gone.rebuildInputs(); gone.refresh(); assert.equal(facts(off), facts(gone)); const card = $(off, 'speakers').children[1], drives = card.children.find(r => r.children?.[1]?.textContent === 'Drives the box').children[0]; off.rebuildInputs(); assert.match(textOf($(off, 'speakers').children[1]), /changes no result/);
  assert.ok($(off, 'speakers').children[1].children.find(r => r.children?.[1]?.textContent === 'Drives the box').children[0].disabled); off.state.speakers[1].recess = true; off.refresh(); assert.equal(off.response.last.result.system.groups.length, 2); assert.ok(drives);
});
test('one speaker can be shown by itself in the graphs, and the parts add up', () => {
  const a = pair(), list = () => $(a, 'chartSpeaker').children[0], pick = v => { const e = list(); e.value = v; for (const f of e.listeners.change) f(); }, titles = () => $(a, 'simCharts').children.map(c => textOf(c.children[0])); assert.deepEqual(list().children.map(o => o.textContent), ['All speakers', 'Tang Band W5-1138SMF', 'Second']); const all = titles();
  const { result } = a.response.last; assert.equal($(a, 'chartNote').hidden, true); pick('1'); assert.deepEqual(titles().length, all.length); assert.match($(a, 'chartNote').textContent, /Only the part of Second/); const part = a.response.last.parts[1]; assert.equal(part.result.part, 1);
  part.result.rows.forEach((r, i) => near(r.excursionPeak, result.rows[i].cones[1].excursionPeak, 1e-15)); for (const k of ['spl', 'impedance', 'excursion', 'speed0', 'delay']) { const { low, high } = part.errors.bands[k]; assert.ok(low.every((x, i) => Number.isFinite(x) && x <= high[i]), k); }
  a.state.simulation.voltage = 5; a.refresh(); assert.equal(list().value, '1'); a.state.speakers[0].active = false; a.refresh(); assert.equal(list(), undefined); assert.equal($(a, 'chartNote').hidden, true);
  // Two of one kind can be told apart as well.
  a.state.speakers[0].active = true; Object.assign(a.state.speakers[1], { name: a.state.speakers[0].name }); Object.assign(a.state.speakers[1].driver, a.state.speakers[0].driver); a.refresh(); assert.deepEqual(list().children.map(o => o.textContent), ['All speakers', 'Tang Band W5-1138SMF (1)', 'Tang Band W5-1138SMF (2)']); pick('0'); const half = a.response.last.parts[0].result.rows, whole = a.response.last.result.rows; half.forEach((r, i) => near(r.spl, whole[i].spl - 20 * Math.log10(2), 1e-9));
});
test('a run that leaves a speaker out asks first', () => {
  const a = pair(), box = $(a, 'askDialog'), sent = () => a.workers.flatMap(w => w.sent).filter(m => m.type === 'solve'); a.state.speakers[1].driver.mms = a.state.speakers[1].driver.vas = null; a.flow.view.on = true; a.refresh();
  a.flow.run(); assert.equal(sent().length, 0); assert.match(textOf(box), /Second.*Still needed: moving mass or equivalent volume.*will be skipped.*The solver will use Tang Band W5-1138SMF\./s); findButton(box, 'Cancel').onclick(); assert.equal(sent().length, 0); assert.equal(box.children.length, 0);
  a.flow.run(); findButton(box, 'Enter the missing values').onclick(); assert.equal(sent().length, 0); assert.equal($(a, 'simSpeaker').children[0].children[1].value, '1'); assert.equal($(a, 'tabPhysics').hidden, false);
  a.flow.run(); findButton(box, 'Run without it').onclick(); assert.equal(sent().length, 1); assert.equal(sent()[0].spec.cones.length, 1);
  const b = pair(); b.flow.view.on = true; b.refresh(); b.flow.run(); assert.equal($(b, 'askDialog').children.length, 0); assert.equal(b.workers.flatMap(w => w.sent).filter(m => m.type === 'solve').length, 1); assert.equal(b.flowProblem(10).spec.cones.length, 2);
  // A sealed speaker is not asked about, whatever it lacks.
  const c = makeApp({ asOpened: true }); c.flow.run(); assert.equal($(c, 'askDialog').children.length, 0); assert.equal(c.workers.flatMap(w => w.sent).filter(m => m.type === 'solve').length, 1);
});
