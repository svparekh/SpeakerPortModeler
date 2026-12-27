/* Rounded port ends: the shape in closed form, the end correction against separate solutions of the still-air flow, and everything that follows from the shape. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, SPEED, findButton, rowValue, textOf, near } = require('./helpers/app.cjs');
const shape = require('../assets/js/geometry/port-shape.js');
const PI = Math.PI;

const straight = { name: 'Port', section: 'Round', x: 0, h: 200, shift: 0, r: 20, rw: 60, rh: 24, thick: 4, flare: 0, straight: 100, innerStraight: 0, angle: 0, radius: 60, dir: 'Up', inside: 1, outside: 1, shape: 'S-curve',
  edgeInside: 'None', edgeInsideLength: 10, edgeInsideWidth: 10, edgeOutside: 'None', edgeOutsideLength: 10, edgeOutsideWidth: 10 };
const round = (kind, a, b = a) => ({ edgeInside: kind, edgeInsideLength: a, edgeInsideWidth: b, edgeOutside: kind, edgeOutsideLength: a, edgeOutsideWidth: b });
const show = (a, change) => { Object.assign(a.state.port, change); a.rebuildInputs(); a.refresh(); return id => a.document.getElementById(id); };

test('a rounded end is a quarter ellipse on every side, with the wall kept until the curve is wider', () => {
  const p = { ...straight, ...round('Elliptical curve', 16, 10) }, q = 1 - Math.sqrt(1 - .25); // halfway, x / a = 1/2
  for (const [s, e] of [[0, 10], [8, 10 * q], [16, 0], [50, 0], [84, 0], [92, 10 * q], [100, 10]]) {
    const [bore] = shape.sectionHalf(s, p, false), [skin] = shape.sectionHalf(s, p); near(bore, 20 + e, 1e-9); near(skin, 24 + 6 * e / 10, 1e-9); assert.ok(skin >= bore - 1e-9);
    near(shape.areaAt(s, p), PI * (20 + e) ** 2, 1e-8);
    const rect = { ...p, section: 'Rectangular' }; shape.sectionHalf(s, rect, false).forEach((v, k) => near(v, [30, 12][k] + e, 1e-9)); near(shape.areaAt(s, rect), (60 + 2 * e) * (24 + 2 * e), 1e-8);
  }
  // Radius takes one length for both directions; a curve no wider than the wall leaves the outside alone.
  const small = { ...straight, ...round('Radius', 4, 30) }; near(shape.sectionHalf(0, small, false)[0], 24); near(shape.sectionHalf(0, small)[0], 24); near(shape.portLength(small), 100);
  // On top of a flare the curve adds to the flared mouth, not in proportion to it.
  const [inner, outer] = shape.mouths({ ...p, section: 'Rectangular', flare: 30, inside: 1.5, outside: 2 }); near(inner.area, (90 + 20) * (36 + 20), 1e-8); near(outer.area, (120 + 20) * (48 + 20), 1e-8); near(outer.perimeter, 2 * (140 + 68), 1e-9);
});

/* End correction in bore radii, (effective length − length) / r from a plane in the bore, by an axisymmetric finite-volume solution of Laplace's equation written apart from the
   program, on three grids and extrapolated. Its plain flush end gives 0.8215 (0.8217 is known) and it repeats within about 0.01. [flare length, mouth, a, b, wall, or null for a flush end, value]. */
const solved = [[0, 1, 0, 0, null, .8215], [0, 1, .1, .1, null, .8012], [0, 1, .25, .25, null, .7416], [0, 1, .5, .5, null, .6482], [0, 1, .5, .25, null, .7061], [2.5, 2, 0, 0, null, -.6089], [2.5, 2, .25, .25, null, -.6219], [2.5, 2, .5, .5, null, -.6363],
[0, 1, .1, .1, .05, .6204], [0, 1, .25, .25, .05, .5887], [0, 1, .5, .5, .05, .523], [0, 1, .05, .05, .1, .6472], [0, 1, .1, .1, .1, .627], [0, 1, .25, .25, .1, .5898], [0, 1, .5, .5, .1, .5234], [0, 1, .5, .25, .1, .5525], [0, 1, .25, .5, .1, .5987], [0, 1, 1, 1, .1, .299],
[0, 1, .05, .05, .2, .6712], [0, 1, .1, .1, .2, .6534], [0, 1, .25, .25, .2, .5933], [0, 1, .5, .5, .2, .5245], [0, 1, .25, .5, .2, .5997], [0, 1, .1, .1, .4, .6823], [0, 1, .25, .25, .4, .6195], [0, 1, .5, .5, .4, .5282],
[2.5, 1.9, .25, .25, .2, -.6506], [2.5, 1.5, .1, .1, .1, -.3193], [2.5, 1.5, .5, .5, .1, -.3488]];
test('end corrections of rounded ends agree with separate solutions within 0.045 mouth radii', () => {
  const r = 30;
  for (const [flare, m, a, b, wall, value] of solved) {
    const p = { ...straight, r, thick: (wall ?? .2) * r, flare: flare * r, straight: 300, inside: 1, outside: m, ...(a && { edgeOutside: 'Elliptical curve', edgeOutsideLength: a * r, edgeOutsideWidth: b * r }) };
    // The sharp inside end keeps its own correction, which is taken off.
    const effective = shape.effective(p, { flanged: wall === null }) - shape.duct(p).innerEnd * 1000, end = (effective - shape.portLength(p)) / r;
    assert.ok(Math.abs(end - value) * (m + b) <= .045, [flare, m, a, b, wall] + ': ' + end + ' against ' + value);
  }
});

test('without rounding the entered lengths change nothing, and files from before have sharp ends', () => {
  const a = makeApp(), all = x => JSON.stringify(x.calculate()), before = all(a), file = JSON.parse(a.exportBuild()); Object.assign(a.state.port, { edgeInsideLength: 70, edgeOutsideWidth: 33 }); assert.equal(all(a), before);
  for (const p of file.state.ports) for (const k of Object.keys(p)) if (k.startsWith('edge')) delete p[k];
  a.importBuild(JSON.stringify(file)); assert.equal(a.state.port.edgeInside, 'None'); assert.equal(a.state.port.edgeOutsideWidth, 10); assert.equal(all(a), before);
  Object.assign(a.state.port, round('Elliptical curve', 12, 7)); const saved = a.exportBuild(), b = makeApp(); b.importBuild(saved); assert.equal(b.exportBuild(), saved); assert.equal(all(b), all(a));
  file.state.ports[0].edgeInside = 'Square'; assert.throws(() => a.importBuild(JSON.stringify(file)), /edgeInside/);
});

test('curves longer than half the port are refused with a message, and nothing is calculated', () => {
  const a = makeApp(), $ = show(a, { ...straight, ...round('Radius', 50) }); assert.ok(a.calculate().volume > 0);
  a.state.port.edgeInsideLength = 50.5; a.refresh(); assert.ok(Number.isNaN(a.calculate().fb)); assert.match(textOf($('tuning')), /rounded inside end is 50\.5 mm long\. At most half the port length fits, 50\.0 mm/);
  assert.ok(a.model.children.some(o => o.userData.group === 'port0'), 'still drawn');
});

test('drawn ports are closed for every section, bend and place', () => {
  const a = makeApp(); a.state.speakers.forEach(s => s.recess = false);
  for (const section of ['Round', 'Rectangular']) for (const angle of [0, 60]) for (const shift of [0, 30]) for (const [kind, x, y] of [['Radius', 4], ['Radius', 12], ['Elliptical curve', 15, 8]]) {
    show(a, { ...straight, section, angle, shift, flare: angle ? 0 : 30, outside: 1.4, inside: 1.2, straight: 60, innerStraight: 20, ...round(kind, x, y) });
    const { geometry } = a.model.children.find(o => o.userData.group === 'port0'), at = geometry.getAttribute('position'), index = geometry.index, edges = new Map(), key = i => [at.getX(i), at.getY(i), at.getZ(i)].map(v => Math.round(v * 1e3)).join();
    for (let i = 0; i < index.count; i += 3) {
      const [p, q, r] = [0, 1, 2].map(k => key(index.getX(i + k))); if (p === q || q === r || r === p) continue; // the wall ends in an edge when the curve is as wide as the wall is thick
      for (const [u, v] of [[p, q], [q, r], [r, p]]) edges.set(u + '|' + v, (edges.get(u + '|' + v) || 0) + 1);
    }
    for (const [edge, n] of edges) { const [u, v] = edge.split('|'); assert.ok(n === (edges.get(v + '|' + u) || 0), [section, angle, shift, kind].join()); }
  }
});

test('volume, clearance and back opening follow the lip', () => {
  const a = makeApp(), $ = show(a, { ...straight, straight: 80 }), plain = a.calculate().volume, gap = a.measure();
  const c = 20 - 4, lip = PI * (2 * 24 * c * 20 * (1 - PI / 4) + c * c * 20 * (5 / 3 - PI / 2)) / 1e6; // π ∫ (24 + 16q)² − 24² over the curve
  show(a, { edgeInside: 'Radius', edgeInsideLength: 20 }); near(plain - a.calculate().volume, lip, lip * .01); near(gap.floor - a.measure().floor, c, 1e-6);
  const hole = a.rearOpening(); assert.equal(hole.rx, 24); show(a, { edgeOutside: 'Radius', edgeOutsideLength: 20 }); near(a.rearOpening().rx, 40);
  // A second port keeps clear of the lips of the first.
  a.addPort(); assert.ok(a.portGap(a.state.ports[0], a.state.ports[1]) >= 0); assert.equal(textOf($('tuning')).includes('NaN'), false);
});

test('air speeds, tuning and the length calculation use the rounded mouth', () => {
  const a = makeApp(), $ = show(a, { ...straight, section: 'Rectangular', edgeOutside: 'Radius', edgeOutsideLength: 8 }), m = a.calculate();
  assert.equal(rowValue($('velocity'), 'Outside flare mouth/throat'), (76 * 40 / (60 * 24)).toFixed(2) + '×');
  near(m.fb, 1000 * SPEED / (2 * PI) * Math.sqrt(60 * 24 / (m.volume * 1e6 * m.le)), 1e-9);
  const whole = a.state.port, mass = shape.duct(whole, { flanged: true }); near(mass.outerArea * 1e6, 76 * 40, 1e-9); assert.ok(m.le < a.effective({ ...whole, edgeOutside: 'None' }), 'a rounded end shortens the effective length');
  a.state.target = 45; a.refresh(); findButton($('length'), 'Apply calculated length').onclick(); near(a.calculate().fb, 45, 1e-6);
  a.state.target = 200; a.refresh(); const result = a.lengthResult(); assert.ok(result.straight < 0);
  // The label of the tuning holds the error of the fitted end: 0.045 mouth radii at throat area, and half of that share in the tuning.
  a.state.target = 50; const last = a.calculate(), mouth = shape.mouths(a.state.port)[1].area, part = a.sizeErrors().fb.parts.find(x => x.name === 'Rounded ends' && x.low > 0 && Math.abs(x.low - 50 * .045 * Math.sqrt(mouth / PI) * 60 * 24 / mouth / last.le) < 1e-9);
  assert.ok(part); show(a, { edgeOutside: 'None' }); assert.ok(!a.sizeErrors().fb.parts.some(x => x.name === 'Rounded ends'));
});
