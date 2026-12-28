/* Damping material: the model against measurements, separate solutions and limits by hand; its place in the box, in the response, in build files and in the flow solver.
   Tolerances set beforehand: 20% for published measurements, 3% for the heat model between its limits, 1% for flow through material. */
const test = require('node:test');
const assert = require('node:assert/strict');
const damping = require('../assets/js/physics/damping.js'), { air } = require('../assets/js/physics/air.js'), box = require('../assets/js/physics/box.js'), complex = require('../assets/js/physics/complex.js'), { add, mul, div, sub, scale, inv } = complex;
const { grids, solver, flowCase, even, smallBox } = require('./helpers/flow.cjs'), { makeApp, fieldInput, near, textOf, solveFlow, flat: flatOf } = require('./helpers/app.cjs'), { box: meshBox } = require('./helpers/mesh-files.cjs');
const within = (a, b, share, what = '') => assert.ok(Math.abs(a / b - 1) <= share, what + ' ' + a + ' against ' + b), room = air(), wool = change => damping.propertiesOf({ ...damping.defaults(), material: 'Wool', ...change });
const inner = { lo: [-100, 13, 13], hi: [100, 410, 214] }, V = .2 * .397 * .201, layersOf = change => damping.layersOf({ ...damping.defaults(), ...change }, inner);

test('flow resistivity against the published samples', () => {
  // Polyester: Yang et al. 2019, table 2. Foam: MDPI Applied Sciences 12, 12936, table 1. The density in kg/m³ and the value in Pa·s/m².
  for (const [density, value] of [[21.07, 5757], [24.45, 7319], [26.71, 7530], [27.54, 9829], [35.56, 14989], [35.87, 15414], [45.56, 19733]]) within(damping.propertiesOf({ material: 'Polyester stuffing', density }).resistivity, value, .2, 'polyester ' + density);
  for (const [density, value] of [[40, 3800], [55, 5000], [80, 10200]]) within(damping.propertiesOf({ material: 'Foam', density }).resistivity, value, .2, 'foam ' + density);
  assert.equal(damping.propertiesOf(damping.defaults()), null); assert.equal(damping.propertiesOf({ ...damping.defaults(), material: 'Custom', resistivity: 5000 }), null);
});
test('heat flow to the fibers against measured felts and foam', () => {
  // Static thermal permeability, 10⁻¹⁰ m² (arXiv 2309.09388, table 5): one fiber radius has to fit each kind of felt.
  for (const felt of [[[.948, 12.1], [.941, 9.9], [.914, 5.1], [.856, 1.6]], [[.887, 6.3], [.764, 1.18]]]) { const a = Math.sqrt(Math.exp(felt.reduce((s, [p, k]) => s + Math.log(k * 1e-10 / damping.thermalPermeability(p, 1)), 0) / felt.length)); for (const [p, k] of felt) within(damping.thermalPermeability(p, a), k * 1e-10, .2, 'porosity ' + p); }
  for (const [p, size] of [[.97, 386], [.95, 238], [.93, 156]]) within(p * damping.materials.Foam.fiber / (2 * (1 - p)), size * 1e-6, .05, 'foam');
});
/* Heat between a fiber of radius a and the air around it up to radius b, solved ring by ring: compliance as softness gives it. */
function ringed({ density, fiber, solid, heat }, w) {
  const phi = 1 - density / solid, a = fiber / 2, b = a / Math.sqrt(1 - phi), n = 4000, q = (b / a) ** (1 / n), r = Array.from({ length: n + 1 }, (_, i) => a * q ** i), spread = room.viscosity / room.density / room.prandtl, area = i => Math.PI * (r[i + 1] ** 2 - r[i] ** 2), mid = i => Math.sqrt(r[i] * r[i + 1]);
  // iωT = iω + α∇²T in air that would warm by 1, and T = Ts at the fiber. Solved for Ts = 0 and scaled, then balanced with the heat the fiber takes.
  const lower = [], main = [], right = []; for (let i = 0; i < n; i++) { const inward = 2 * Math.PI * r[i] * spread / (i ? mid(i) - mid(i - 1) : mid(0) - a), out = i < n - 1 ? 2 * Math.PI * r[i + 1] * spread / (mid(i + 1) - mid(i)) : 0; lower.push(-inward); main.push([inward + out, w * area(i)]); right.push([0, w * area(i)]); }
  for (let i = 1; i < n; i++) { const m = scale(inv(main[i - 1]), lower[i]); main[i] = sub(main[i], scale(m, lower[i])); right[i] = sub(right[i], mul(m, right[i - 1])); }
  const T = Array(n); for (let i = n - 1; i >= 0; i--) T[i] = div(i < n - 1 ? sub(right[i], scale(T[i + 1], lower[i + 1])) : right[i], main[i]);
  const mean = scale(T.reduce((s, t, i) => add(s, scale(t, area(i))), [0, 0]), 1 / (Math.PI * (b * b - a * a))), airHeat = phi * room.gamma / (room.gamma - 1) * room.pressure / room.temperature, given = scale(sub([1, 0], mean), airHeat), S = div(given, add([density * heat, 0], given)), warm = add(S, mul(mean, sub([1, 0], S)));
  return scale(sub([room.gamma, 0], scale(warm, room.gamma - 1)), phi);
}
test('softer air: both limits, and the heat equation in between', () => {
  const slow = 1e-4, fast = 1e8; for (const p of [wool({ density: 30 }), wool({ density: 2 }), damping.propertiesOf({ material: 'Foam', density: 60 })]) {
    // By hand: air and fibers share one temperature. cp counts the fibers' heat too, and the box gets softer by γ(cv + F)/(cp + F).
    const phi = 1 - p.density / p.solid, cp = phi * room.gamma / (room.gamma - 1) * room.pressure / room.temperature, F = p.density * p.heat; within(damping.softness(p, room, slow)[0], phi * room.gamma * (cp / room.gamma + F) / (cp + F), 1e-9); within(damping.softness(p, room, fast)[0], phi, 2e-3);
    for (const f of [10, 40, 100, 400]) { const got = damping.softness(p, room, 2 * Math.PI * f), want = ringed(p, 2 * Math.PI * f); within(got[0], want[0], .03, f + ' Hz'); assert.ok(Math.abs(got[1] - want[1]) < .03, f + ' Hz lost ' + got[1] + ' against ' + want[1]); }
  }
  const heavy = damping.softness({ density: 100, resistivity: 1, fiber: 5e-6, solid: 1e5, heat: 1e6 }, room, 2 * Math.PI * 1); within(heavy[0], room.gamma, 2e-3); // fibers that take next to no room: isothermal air
});
test('drag of a layer against air moving through it, and layers side by side', () => {
  // A line of still material: Z = √(σK/(iω))/A · coth(L √(iωσ/K)), with K = ρc² over the softness.
  const layers = layersOf({ share: 100 }), p = wool({ density: 30 }), f = 30, w = 2 * Math.PI * f, soft = damping.softness(p, room, w), K = inv(scale(soft, 1 / (room.density * room.speed ** 2))), L = .201, root = ([x, y]) => { const m = Math.hypot(x, y); return [Math.sqrt((m + x) / 2), Math.sign(y || 1) * Math.sqrt((m - x) / 2)]; };
  const g = scale(root(div([0, w * p.resistivity], K)), L), e = ([x, y]) => [Math.exp(x) * Math.cos(y), Math.exp(x) * Math.sin(y)], coth = div(add(e(g), e(scale(g, -1))), sub(e(g), e(scale(g, -1)))), Z = scale(mul(root(div(scale(K, p.resistivity), [0, w])), coth), 1 / (.2 * .397)), C = V / (room.density * room.speed ** 2), got = damping.effect({ properties: p, layers, inner }, V, room, f);
  within(-1 / (w * Z[1] * C), got.compliance, 1e-9); within(-Z[1] / Z[0], got.qa, 1e-9);
  const thin = { ...p, resistivity: 100, fiber: 1e-6, heat: 1e9 }, light = damping.effect({ properties: thin, layers, inner }, V, room, f), c = damping.softness(thin, room, w)[0]; within(1 / (light.qa * w * C * light.compliance), 100 * L / (3 * .2 * .397), .03); within(light.compliance, c, .01); // the known limit σL/(3A)
  const none = damping.effect({ properties: p, layers: [], inner }, V, room, f); assert.equal(none.compliance, 1); assert.equal(none.qa, Infinity);
  // Without drag, parts of a box add up by volume.
  const half = damping.effect({ properties: { ...p, resistivity: 0 }, layers: layersOf({ share: 50 }), inner }, V, room, f), y = [(1 + soft[0]) / 2, soft[1] / 2]; within(half.compliance, (y[0] ** 2 + y[1] ** 2) / y[0], 1e-12); within(half.qa, -y[0] / y[1], 1e-12);
});
test('layers fill the box once', () => {
  const size = l => l.lo.reduce((v, x, k) => v * (l.hi[k] - x), 1), all = 200 * 397 * 201; const [back] = layersOf({ share: 30 }); near(size(back), .3 * all, 1e-3); near(back.hi[2], 214, 1e-9);
  const lined = layersOf({ place: 'Lined walls', thickness: 25, onFront: true }); assert.equal(lined.length, 6); near(lined.reduce((s, l) => s + size(l), 0), all - 150 * 347 * 151, 1e-3); for (const l of lined) near(size(l), l.depth * l.area, 1e-3);
  for (const a of lined) for (const b of lined) if (a !== b) assert.ok([0, 1, 2].some(k => a.hi[k] <= b.lo[k] + 1e-9 || b.hi[k] <= a.lo[k] + 1e-9)); near(layersOf({ place: 'Lined walls', thickness: 1000 }).reduce((s, l) => s + size(l), 0), all, 1e-3);
});
test('every material, density and place keeps the box within its limits', () => {
  for (const material of ['Wool', 'Polyester stuffing', 'Foam', 'Custom']) for (const density of [1, 8, 40, 300]) for (const fiber of [1, 30, 200]) for (const place of damping.places) for (const f of [5, 40, 200, 900]) for (const share of [1, 100]) {
    const properties = damping.propertiesOf({ ...damping.defaults(), material, density, resistivity: 2000, fiber }), { compliance, qa } = damping.effect({ properties, layers: layersOf({ place, share }), inner }, V, room, f); assert.ok(compliance >= 1 && compliance <= 1.4 && qa > 0, [material, density, fiber, place, f, compliance, qa].join());
  }
});
const example = a => { Object.assign(a.state.simulation.driver, a.SPM.simulation.example); a.refresh(); return a; };
test('the build: none by default, both halves agree, entries by hand win, and the values are saved', () => {
  const a = example(makeApp()), d = a.state.damping, was = a.calculate(), plain = JSON.stringify(a.response.last.result.rows.map(r => r.spl)); assert.equal(was.filling, null); assert.equal(a.response.last.result.system.damping, undefined); assert.equal(a.flowProblem(10).spec.damping, undefined);
  Object.assign(d, { material: 'Polyester stuffing', density: 20, share: 100 }); a.refresh(); const m = a.calculate(), { system, fb } = a.response.last.result; assert.ok(m.fb < was.fb && m.filling.compliance > 1.3 && m.filling.compliance < 1.4); near(fb / m.fb, 1, 1e-12); near(system.compliance, m.filling.compliance, 1e-12); near(system.qa, m.filling.qa, 1e-9); near(m.fb / was.fb, 1 / Math.sqrt(m.filling.compliance), 1e-12);
  const { spec } = a.flowProblem(10); assert.equal(spec.compliance, m.filling.compliance); assert.equal(spec.damping.layers.length, 1); assert.equal(a.sizeErrors().fb.word, 'Estimated'); assert.equal(a.response.last.errors.labels.passband.word, 'Estimated');
  const kept = a.exportBuild(); a.state.simulation.compliance = 1.1; a.state.simulation.qa = 33; a.refresh(); near(a.calculate().fb, was.fb / Math.sqrt(1.1), 1e-9); assert.equal(a.response.last.result.system.compliance, 1.1); assert.equal(a.response.last.result.system.qa, 33);
  const b = makeApp(); b.importBuild(kept); near(b.calculate().fb, m.fb, 1e-12); const old = JSON.parse(kept); delete old.state.damping; b.importBuild(JSON.stringify(old)); assert.equal(b.state.damping.material, 'None'); assert.equal(JSON.stringify(b.response.last.result.rows.map(r => r.spl)), plain);
  for (const [key, value] of [['material', 'Straw'], ['density', 0], ['share', 'x']]) { const bad = JSON.parse(kept); bad.state.damping[key] = value; assert.throws(() => b.importBuild(JSON.stringify(bad)), /damping/); }
});
test('sealed boxes, the port length for a target, and a material without its values', () => {
  const a = example(makeApp()), s = a.state.simulation, d = a.state.damping; s.kind = 'Sealed'; a.refresh(); const { fc } = a.response.last.result.closed; Object.assign(d, { material: 'Wool', share: 100 }); a.refresh(); const { closed, system } = a.response.last.result; assert.ok(closed.fc < fc); near(system.compliance, damping.effect(system.damping.filling, system.volume, system.air, closed.fc).compliance, 1e-9);
  s.kind = 'Ported'; a.state.target = 38; const got = a.solveLength(a.state.ports.map(p => ({ ...p }))); assert.ok(got.straight > 0); a.state.port.straight = got.straight; near(a.calculate().fb, 38, 1e-3);
  Object.assign(d, { material: 'Custom', resistivity: null, fiber: null }); a.rebuildInputs(); a.refresh(); assert.equal(a.calculate().filling, null); assert.match(textOf(a.document.getElementById('damping')), /counts as empty/); Object.assign(d, { resistivity: 4000, fiber: 20 }); a.refresh(); assert.ok(a.calculate().filling.compliance > 1.2);
});
test('steady flow through material follows Darcy\'s law, and half as much of it holds back half as much', () => {
  for (const half of [false, true]) {
    const grid = grids.build([even(0, .02, 2), even(0, .02, 2), even(0, .1, 10)], { region: () => 1, slip: true, open: [0, 0, 0, 0, 1, 1] }), cells = Uint8Array.from({ length: grid.count }, (_, c) => { const k = Math.floor(c / grid.n[0] / grid.n[1]); return k > 2 && k < (half ? 6 : 9) ? 1 : 0; }), pull = 5000 / 1.2, s = solver.create(grid, { air: { viscosity: 1.5e-5, speed: 343 }, dt: 1e-3, eddies: false, force: () => [0, 0, 100], filling: { cells, pull } });
    for (let i = 0; i < 80; i++) s.advance(0, { tolerance: 1e-7, most: 3000 }); // a push of 100 m/s² over 100 mm is a pressure drop of 12 Pa, on 60 or 30 mm of material: u = Δp / (σ L)
    const layer = s.faces[2].filter(c => Math.floor(c / grid.n[0] / grid.n[1]) === 5), u = layer.reduce((sum, c) => sum + s.u[2][c], 0) / layer.length; within(u, 12 / (5000 * (half ? .03 : .06)), .01, half ? 'half' : 'full');
  }
});
test('the solver finds the pressure of a closed box with a layer of material that the line formula gives', () => {
  // Within 5% in the part that loses energy at four cells across the layer, set after a first run gave 3.3%. It falls with finer cells: 11, 3.3, 1.2 and 0.6% at 2, 4, 8 and 16.
  const f = 130, w = 2 * Math.PI * f, L = .026, open = .086, n = 4, c = 343, pull = 5e5, grid = grids.build([even(0, .02, 2), even(0, .02, 2), Float64Array.from([...even(0, L, n), ...even(L, L + open, 8).slice(1)])], { region: () => 1, slip: true }), cells = Uint8Array.from({ length: grid.count }, (_, q) => { const k = Math.floor(q / grid.n[0] / grid.n[1]); return k > 0 && k <= n ? 1 : 0; });
  const weight = new Float32Array(grid.count), out = Array.from(cells.keys()).filter(q => grid.label[q] && !cells[q]), size = out.reduce((s, q) => s + grid.volume[q], 0), steps = 100; for (const q of out) weight[q] = 1e-6 * grid.volume[q] / size; const s = solver.create(grid, { air: { viscosity: 1.5e-5, speed: c }, dt: 1 / f / steps, omega: w, eddies: false, source: { weight }, filling: { cells, pull } }); let got = [0, 0];
  for (let i = 1; i <= 6 * steps; i++) { s.advance(Math.sin(2 * Math.PI * i / steps), { tolerance: 1e-7, most: 3000 }); if (i <= 5 * steps) continue; const p = out.reduce((sum, q) => sum + s.p[q] * grid.volume[q], 0) / size; got = add(got, [2 * p * Math.sin(w * s.time) / steps, 2 * p * Math.cos(w * s.time) / steps]); }
  const r = Math.sqrt(w * Math.hypot(w, pull)) / c, turn = Math.atan2(pull, -w) / 2, g = [L * r * Math.cos(turn), L * r * Math.sin(turn)], e = scale([Math.cos(2 * g[1]), -Math.sin(2 * g[1])], Math.exp(-2 * g[0])), tanh = div(sub([1, 0], e), add([1, 0], e)), want = scale(inv(add([0, w * 4e-4 * open / c ** 2], mul([0, w * 4e-4 * L / c ** 2], div(tanh, g)))), 1e-6);
  within(got[0], want[0], .05, 'in step'); within(got[1], want[1], .01, 'out of step');
});
test('the solver\'s material lies in the box only, and no material changes nothing', () => {
  const { spec } = smallBox({ cells: 4, flow: 2e-5 }), layers = [{ lo: [-56, 4, 60], hi: [56, 116, 116] }], k = flowCase.build({ ...spec, damping: { resistivity: 6000, layers } }), { grid } = k; let filled = 0;
  for (let c = 0; c < grid.count; c++) if (k.filling.cells[c]) { filled += grid.volume[c]; assert.equal(grid.label[c], flowCase.CABINET); assert.ok(!k.heard(c)); } within(filled, (112 * 112 * 56 - Math.PI * 16 ** 2 * 36) * 1e-9, .02);
  const swing = damp => { const q = flowCase.build({ ...spec, ...damp }), s = solver.create(q.grid, { air: q.air, dt: 1 / spec.frequency / 100, omega: q.omega, storage: q.storage, source: q, filling: q.filling }), out = []; for (let i = 1; i <= 250; i++) { s.advance(i < 50 ? Math.sin(2 * Math.PI * i / 100) ** 2 : 0); out.push(flowCase.portFlow(q, s.u, 0)); } return out; };
  const free = swing({}), held = swing({ damping: { resistivity: 6000, layers } }), nothing = swing({ damping: { resistivity: 0, layers: [{ lo: [-56, 4, 4], hi: [56, 116, 116] }] } }), late = x => Math.max(...x.slice(150).map(Math.abs)); assert.ok(late(held) < .9 * late(free)); assert.deepEqual(nothing, free);
});
test('the component: choosing a material shows its fields, its layers and its legend entry', () => {
  const a = makeApp(); a.choose('Damping'); assert.equal(a.document.getElementById('partDamping').hidden, false); const host = a.document.getElementById('damping'), pick = fieldInput(host, 'Material'); pick.value = 'Foam'; for (const f of pick.listeners?.change ?? []) f(); assert.equal(a.state.damping.material, 'Foam'); assert.equal(a.state.damping.density, 40); assert.match(textOf(host), /Flow resistivity/); assert.match(textOf(host), /estimated/);
  a.showLegend(); assert.match(textOf(a.document.getElementById('modelLegend')), /Damping material/);
});
test('the card says which values were entered by hand', () => {
  const a = makeApp(), text = () => textOf(a.document.getElementById('damping')); Object.assign(a.state.damping, { material: 'Wool' }); a.rebuildInputs(); a.refresh(); assert.match(text(), /% \(estimated\)/); Object.assign(a.state.simulation, { compliance: 1.2, qa: 20 }); a.refresh(); assert.match(text(), /20 %, entered/); assert.match(text(), /20\.0, entered/); a.state.simulation.kind = 'Sealed'; a.refresh(); assert.match(text(), /under Physics/);
});
test('a port mouth in the material is reported, and no loss of the port is taken from such a solution', () => {
  const a = example(makeApp()), d = a.state.damping, text = id => textOf(a.document.getElementById(id)); d.material = 'Wool'; a.rebuildInputs(); a.refresh(); assert.doesNotMatch(text('tuning'), /damping material/); solveFlow(a, 20); assert.ok(a.response.last.solved);
  const mouth = a.pathAt(a.portLength(a.state.ports[0])).p.z, { lo, hi } = a.response.last.result.system.damping.filling.inner, edge = 100 * (hi[2] - mouth) / (hi[2] - lo[2]); // the share at which the material reaches the mouth
  d.share = edge - 1; a.refresh(); assert.doesNotMatch(text('damping'), /inner mouth/); d.share = edge + 1; a.refresh(); for (const id of ['damping', 'tuning']) assert.match(text(id), /inner mouth of Port lies in the damping material/); solveFlow(a, 20); assert.equal(a.response.last.solved ?? null, null); assert.match(text('flowOut'), /no loss factor/);
  a.state.simulation.kind = 'Sealed'; a.refresh(); assert.doesNotMatch(text('damping'), /inner mouth/); a.state.simulation.kind = 'Ported'; Object.assign(d, { place: 'Lined walls', thickness: 15 }); a.refresh(); assert.doesNotMatch(text('tuning'), /inner mouth/);
});
test('in an imported enclosure the material fills the inner surface, however thick the walls are', () => {
  // Outside 200 × 300 × 250; walls of 10 mm at the sides, 20 at the bottom and top, 12 at the front and 40 at the back. The file is twice as large, and the mesh is moved by 7 mm to the right and 5 back.
  const a = example(makeApp()), flat = [...meshBox([0, 0, 0], [400, 600, 500]), ...meshBox([20, 40, 80], [380, 560, 476], true)].flat(2), file = JSON.parse(a.exportBuild());
  file.mesh = Buffer.from(Float32Array.from(flat).buffer).toString('base64'); file.rectDims = { w: 200, h: 300, d: 250 }; Object.assign(file.state, { meshScale: .5, meshPos: { x: 7, y: 0, z: -5 } }); file.state.box.meshVolume = 9.27; file.state.damping.material = 'Wool'; a.importBuild(JSON.stringify(file));
  const { lo, hi } = a.response.last.result.system.damping.filling.inner; [...lo, ...hi].forEach((x, i) => near(x, [-83, 20, 17, 97, 280, 215][i], 1e-3));
});
test('the length for a target is marked as estimated once the box holds material', () => {
  const a = example(makeApp()), marks = () => flatOf(a.document.getElementById('lengthOut')).filter(e => /error-label/.test(e.className)).map(e => /soft/.test(e.className)); a.state.target = 38; a.refresh(); assert.deepEqual(marks(), [false, false, false, false]); a.state.damping.material = 'Wool'; a.refresh(); assert.deepEqual(marks(), [true, true, true, true]);
});
