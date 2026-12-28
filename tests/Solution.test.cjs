/* What a flow solution adds to the page: noise, ratings by section, and losses in the graphs. The solution is made up; its physics is tested elsewhere. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, near, flat, textOf, solveFlow, fieldInput } = require('./helpers/app.cjs');
const driven = () => { const a = makeApp(); a.document.getElementById('simExample').onclick(); return a; }, $ = (a, id) => a.document.getElementById(id), titles = a => $(a, 'simCharts').children.map(c => textOf(c));
test('noise appears with a solution, with its error, and says when it is out of date', () => {
  const a = makeApp(); assert.ok($(a, 'noiseResults').hidden); solveFlow(a, 20); const out = () => textOf($(a, 'noiseOut')); assert.ok(!$(a, 'noiseResults').hidden); assert.match(out(), /dB\(A\).*not validated, ±1[0-9] dB/); assert.match(out(), /over the voltage/); assert.doesNotMatch(out(), /NaN|undefined/);
  const quiet = a.noiseView.of(a.flow.view.result, 2 * Math.PI), free = a.noiseView.study(a.flow.view.result, 4 * Math.PI); near(quiet.level - free.level, 10 * Math.log10(2), 1e-9); near(quiet.bass - free.bass, 20 * Math.log10(2), 1e-9);
  assert.ok(quiet.at(2) - quiet.level > 15 && quiet.at(2) - quiet.level < 27); near(quiet.at(1), quiet.level, 1e-9);
  // The bass by hand: p = ρω|Q|/(2πr), from what leaves the port less what the cone takes in.
  const r = a.flow.view.result, q = r.flow[0][0] - r.spec.cones.reduce((s, c) => s + c.flow, 0); near(quiet.bass, 20 * Math.log10(r.spec.air.density * r.frequency * Math.abs(q) / Math.SQRT2 / 2e-5), 1e-9);
  // The bands lie around the port as it is drawn: the scene counts depth from the front backwards.
  const drawn = a.model.children.filter(m => m.userData.group === 'port0').map(m => m.geometry.getAttribute('position')), ends = at => { let lo = Infinity, hi = -Infinity; for (const g of at) for (let i = 0; i < g.count; i++) { lo = Math.min(lo, g.getZ(i)); hi = Math.max(hi, g.getZ(i)); } return [lo, hi]; }; const [lo, hi] = ends(drawn), [from, to] = ends(a.noiseView.group.children.map(m => m.geometry.getAttribute('position'))); assert.ok(from >= lo - .01 && to <= hi + .01 && from < to, [lo, from, to, hi].join());
  a.state.ports[0].straight += 5; a.refresh(); assert.match(out(), /Out of date/); assert.equal(a.noiseView.group.visible, false);
});
test('sections are rated from the start, raised by a solution, and never lowered', () => {
  const a = makeApp(), pills = () => flat($(a, 'velocity')).filter(e => /pill/.test(e.className || '')).map(e => e.textContent.replace(/[^a-z]/gi, '')), before = pills(); assert.ok(before.length >= 3 && before.every(x => ['Low', 'Moderate', 'High'].includes(x)));
  const toggle = on => { const e = flat($(a, 'velocity')).filter(e => e.type === 'checkbox').at(-1); e.checked = on; e.onchange(); }; a.flow.view.on = true; a.refresh(); assert.equal($(a, 'sectionLabels').children.length, 0); toggle(true); assert.equal(a.stored.get('sectionMarks'), 'on'); assert.ok($(a, 'sectionLabels').children.length >= 3); for (const { at } of a.sectionLabels) { const { p } = a.pathAt(0), end = a.pathAt(a.portLength(a.state.ports[0])).p; assert.ok(at.z <= -Math.min(p.z, end.z) + 1e-9 && at.z >= -Math.max(p.z, end.z) - 1e-9, 'label on its port ' + at.z); } solveFlow(a, 40); const after = pills(), rank = x => ['Low', 'Moderate', 'High'].indexOf(x); assert.equal(after.length, before.length); assert.ok(after.every((x, i) => rank(x) >= rank(before[i]))); assert.match(textOf($(a, 'velocity')), /Fastest air in the solution/);
  toggle(false); assert.equal($(a, 'sectionLabels').children.length, 0); assert.equal(a.stored.get('sectionMarks'), 'off');
});
test('solved losses add a second curve, which goes when the design changes', () => {
  const a = driven(); assert.ok(a.response.last); assert.ok(!titles(a).some(t => /solved losses/.test(t))); solveFlow(a, 20); const { solved, result } = a.response.last; assert.ok(solved); assert.equal(titles(a).filter(t => /solved losses/.test(t)).length, 4);
  // The loss factor by hand, from pressure over flow in the made-up solution.
  const r = a.flow.view.result, { ports, air, box } = r.spec, w = 2 * Math.PI * r.frequency, S = a.throatArea(ports[0]) / 1e6, z = a.SPM.port.portResponse(a.SPM.portShape.duct(ports[0], { flanged: ports[0].shift <= 0 && ports[0].shift >= -box.t }), w, air), Q = r.flow[0][0];
  near(solved.system.losses[0].factor / ((500 / Q - z.impedance[0] + z.radiation) * 3 * Math.PI * S * S / (4 * air.density * Q)), 1, 1e-9);
  const top = rows => Math.max(...rows.map(x => x.flows[0].peak)); assert.ok(top(solved.rows) < top(result.rows)); assert.match(textOf($(a, 'simSolved')), /Change in level/);
  a.state.ports[0].straight += 5; a.refresh(); assert.equal(a.response.last.solved ?? null, null); assert.ok(!titles(a).some(t => /solved losses/.test(t))); assert.equal($(a, 'simSolved').children.length, 0);
});
test('a flare that does not widen counts as throat, before and after a solution', () => {
  for (const [inside, outside, names] of [[1, 2.5, ['Inside end', 'Throat', 'Outside flare', 'Outside end']], [1.9, 1, ['Inside end', 'Inside flare', 'Throat', 'Outside end']], [1, 1, ['Inside end', 'Throat', 'Outside end']]]) {
    const a = makeApp(), p = a.state.ports[0]; Object.assign(p, { inside, outside }); a.refresh(); assert.deepEqual([...a.SPM.portShape.sections(p)].map(s => s.name), names); assert.ok([...a.SPM.portShape.sectionOf(p, 40)].every(n => names.includes(n)));
    solveFlow(a, 20); assert.match(textOf($(a, 'noiseOut')), /dB\(A\)/); a.state.ports[0].inside = 1.9; a.refresh();
  }
});
test('nothing of a solution is worked out again while a slider moves', () => {
  const a = driven(); solveFlow(a, 20); const { solved } = a.response.last, charts = $(a, 'simCharts').children[0], noise = $(a, 'noiseOut').children[0]; a.refresh(true); assert.equal(a.response.last.solved, solved); assert.equal($(a, 'simCharts').children[0], charts); assert.equal($(a, 'noiseOut').children[0], noise);
});
test('the solver moves as much air as the driver calculation with two speakers', () => {
  const a = driven(); Object.assign(a.state.speakers[1], { active: true, sealed: false, driver: { ...a.state.speakers[0].driver } }); a.refresh(); const total = () => { const { spec } = a.flowProblem(10); return spec.cones.reduce((s, c) => s + c.flow, 0) / spec.frequency; }, f = a.calculate().fb;
  const { result } = a.response.last, row = a.SPM.box.respond(result.system, f, result.voltage); near(total() * f / (Math.hypot(...row.coneFlow) * Math.SQRT2), 1, 1e-9); assert.equal(result.system.count, 2);
});
test('hiding the airflow takes the noise off the model, and Reset gives the tuning back', () => {
  const a = makeApp(); solveFlow(a, 20); assert.ok(a.noiseView.group.visible); a.flow.view.frequency = 60; a.refresh(); const reset = flat($(a, 'flowLegend')).find(e => e.textContent === 'Reset'); reset.onclick(); assert.equal(a.flow.view.frequency, null); assert.ok(!a.flow.view.stale);
  a.flow.view.on = false; a.refresh(); assert.equal(a.noiseView.group.visible, false);
});
test('labels that would cover each other are moved apart, wherever they fall', () => {
  const a = makeApp(); a.flow.view.on = true; a.refresh(); const toggle = flat($(a, 'velocity')).filter(e => e.type === 'checkbox').at(-1); toggle.checked = true; toggle.onchange(); const spots = () => a.sectionLabels.filter(s => !s.label.hidden).map(s => s.label.style.transform.match(/translate\(([-\d.]+)px,([-\d.]+)px\)$/).slice(1).map(Number)); let seen = 0;
  for (let i = 0; i < 400; i++) { a.camera.position.set(700 + i * .377, 420 + i * .713, 900 - i * .291); a.camera.lookAt(0, 200, -100); a.camera.updateMatrixWorld(true); a.camera.updateProjectionMatrix(); a.placeGapLabels(); const at = spots(); seen = Math.max(seen, at.length); at.forEach(([x, y], k) => at.slice(0, k).forEach(([u, v]) => assert.ok(Math.abs(x - u) >= 159.8 || Math.abs(y - v) >= 25.8))); }
  assert.ok(seen >= 3, 'labels in view: ' + seen);
});
const label = (a, id, name) => { const row = flat($(a, id)).find(e => e.children?.length === 2 && e.children[0]?.textContent === name); return textOf(row.children[1]); }, percent = t => Number(t.match(/± ?(\d+)|\/ −(\d+)/).slice(1).find(Boolean));
test('errors of the entries widen those of a solution', () => {
  const a = driven(); solveFlow(a, 20); const before = percent(label(a, 'flowOut', 'peak air speed in the throat')); assert.ok(before >= 20 && before <= 25); a.state.simulation.tolerance.driver = 50; a.refresh(); assert.ok(percent(label(a, 'flowOut', 'peak air speed in the throat')) > before + 3);
});
test('the bass is less sure below the tuning, where port and cone cancel', () => {
  const at = f => { const a = driven(); if (f) { a.flow.view.frequency = f; a.refresh(); } solveFlow(a, 6); const { spec } = a.flow.view.result, cones = spec.cones.reduce((s, c) => s + c.flow, 0); return { a, cones, r: a.flow.view.result }; };
  // By hand: with port flow 1.25 times the cone flow, both in step, the sum is .25; a port 20% off gives 0 or .5, so the error is 6 dB up and without bound down.
  const { a, cones, r } = at(30); r.flow[0] = [1.25 * cones, 0]; const s = a.noiseView.study(r, 2 * Math.PI); near(s.bassAt(1.2) - s.bass, 20 * Math.log10(2), 1e-9); assert.ok(s.bass - s.bassAt(.8001) > 40); near(s.bassAt(1), s.bass, 1e-12);
});
test('Reynolds number of a rectangular port uses four times area over edge', () => {
  const a = makeApp(); Object.assign(a.state.ports[0], { section: 'Rectangular', rw: 60, rh: 20 }); a.refresh(); solveFlow(a, 10); const r = a.flow.view.result, shown = Number(label(a, 'flowOut', 'Reynolds number').match(/[\d,]+/)[0].replace(/,/g, '')); // made-up area of 10 cm²
  const want = 10 * (4 * .001 / .16) / r.viscosity; assert.ok(Math.abs(shown / want - 1) < .1, shown + ' for ' + want);
});
test('a port without length and a box without air say so', () => {
  const a = driven(); Object.assign(a.state.ports[0], { flare: 0, straight: 0, innerStraight: 0, angle: 0, shift: 0 }); a.refresh(); assert.match(textOf($(a, 'simEmptyText')) + textOf($(a, 'simEmpty')), /needs some length/);
  const b = makeApp(); Object.assign(b.state.box, { w: 120, h: 130, d: 100 }); b.refresh(); assert.doesNotMatch(textOf($(b, 'headline')), /-0\.|−0\./);
  const un = b.SPM.uncertainty; assert.match(un.text({ unit: '%', low: 240, high: 240 }), /^\+240 \/ −100%$/);
});
