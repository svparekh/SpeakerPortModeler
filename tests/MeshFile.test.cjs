/* Mesh files: reading each format, the checks on the triangles, volumes against exact ones, and the import as a whole. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, findButton, textOf, flat, near } = require('./helpers/app.cjs');
const { tools, box, write } = require('./helpers/mesh-files.cjs');
const mesh = require('../assets/js/geometry/mesh-file.js');
const hollow = k => [...box([0, 0, 0], [200 * k, 300 * k, 250 * k]), ...box([20 * k, 20 * k, 20 * k], [180 * k, 280 * k, 230 * k], true)], OUTER = 200 * 300 * 250, INNER = 160 * 260 * 210;
const litres = v => v / 1e6, all = found => mesh.placed(mesh.merged(found.parts), found.unit, found.up);

test('a cube and a hollow box give their exact volumes in every format', async () => {
  const files = t => [['a.stl', write.stl(t(1))], ['b.STL', write.ascii(t(1))], ['c.obj', write.obj(t(1))], ['d.glb', write.glb([{ name: 'x', triangles: t(.001) }])], ['e.3mf', write['3mf']([{ name: 'x', triangles: t(1) }], 'millimeter')], ['f.3mf', write['3mf']([{ name: 'x', triangles: t(1 / 25.4) }], 'inch')], ['g.3mf', write['3mf']([{ name: 'x', triangles: t(1000) }], 'micron')]];
  for (const [name, data] of files(k => box([0, 0, 0], [100 * k, 100 * k, 100 * k]))) { const p = all(await mesh.read(tools, name, data)), c = mesh.inspect(p), air = mesh.airSpace(c); assert.ok(c.sealed, name); assert.equal(c.triangles, 12); assert.equal(air.kind, 'single'); near(litres(air.volume), 1, 1e-6); near(litres(mesh.insideWall(p, 10)), .512, 1e-6); mesh.size(p).forEach(x => near(x, 100, 1e-4)); }
  for (const [name, data] of files(hollow)) { const found = await mesh.read(tools, name, data), p = all(found), c = mesh.inspect(p), air = mesh.airSpace(c); assert.ok(c.sealed, name); assert.equal(air.kind, 'cavity'); near(air.volume / INNER, 1, 1e-6); near(c.shells[0].volume / OUTER, 1, 1e-6); mesh.size(p).forEach((x, i) => near(x, (found.up === 'Z' ? [200, 250, 300] : [200, 300, 250])[i], 1e-3)); }
});

test('parts are merged with their places, mirrored ones stay outward, and names and colors are kept', async () => {
  const cube = box([0, 0, 0], [1, 1, 1]), mirror = [-1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 2, 0, 1];
  const g = await mesh.read(tools, 'x.glb', write.glb([{ name: 'cone', triangles: cube, color: [1, 0, 0, 1] }, { name: 'cone', triangles: cube, matrix: mirror }])); assert.notEqual(g.parts[0].name, g.parts[1].name); assert.equal(g.parts[0].color, '#ff0000');
  const c = mesh.inspect(mesh.merged(g.parts)); assert.equal(c.shells.length, 2); assert.ok(c.shells.every(s => s.outward)); assert.deepEqual(mesh.size(g.parts[1].positions), [1, 1, 1]); assert.equal(Math.min(...g.parts[1].positions.filter((_, i) => i % 3 === 0)), 4); assert.equal(mesh.airSpace(c).kind, 'unknown');
  const m = await mesh.read(tools, 'x.3mf', write['3mf']([{ name: 'a', triangles: cube }, { name: 'b', triangles: cube, transform: '2 0 0 0 1 0 0 0 1 10 0 0' }])); near(mesh.size(mesh.merged(m.parts))[0], 12); assert.equal(m.unit, 'Millimetres');
  // Z up: the front view of a CAD program, from its −Y side, becomes the front.
  assert.deepEqual([...mesh.placed([1, 2, 3], 'Centimetres', 'Z')], [10, 30, -20]);
});

test('open edges, reversed, repeated and empty triangles are found', () => {
  const cube = box([0, 0, 0], [10, 10, 10]), of = t => mesh.inspect(new Float32Array(t.flat(2))), open = of(cube.slice(1)); assert.ok(!open.sealed); assert.equal(open.open.length, 18); assert.match(mesh.airSpace(open).why, /not closed/);
  const turned = of([[cube[0][0], cube[0][2], cube[0][1]], ...cube.slice(1)]); assert.ok(!turned.sealed); assert.equal(turned.open.length, 18);
  const twice = of([...cube, cube[3]]); assert.equal(twice.repeated, 1); assert.ok(!twice.sealed); const flatOne = of([...cube, [[0, 0, 0], [0, 0, 0], [10, 0, 0]]]); assert.equal(flatOne.flat, 1); assert.ok(flatOne.sealed);
  assert.equal(of([...cube, [[0, 0, 0], [5, 0, 0], [10, 0, 0]]]).flat, 1); assert.ok(of(cube.map(t => t.map(p => p.map(x => x || -0)))).sealed, 'minus zero is zero');
});

test('air inside: loose solids are taken off, several rooms give the largest, and walls that fill the box leave none', () => {
  const at = (...t) => mesh.airSpace(mesh.inspect(new Float32Array(t.flat(3)))); const shell = hollow(1);
  near(at(shell, box([50, 50, 50], [60, 70, 80])).volume, INNER - 6000, 1); const two = at(box([0, 0, 0], [100, 100, 200]), box([10, 10, 10], [90, 90, 60], true), box([10, 10, 70], [90, 90, 190], true)); assert.equal(two.count, 2); near(two.volume, 80 * 80 * 120, .5);
  const cube = new Float32Array(box([0, 0, 0], [100, 100, 100]).flat(2)); assert.ok(Number.isNaN(mesh.insideWall(cube, 50))); assert.ok(Number.isNaN(mesh.insideWall(cube, 70))); near(mesh.insideWall(new Float32Array(box([500, 0, 0], [700, 300, 250], true).flat(2)), 20), INNER, 2);
  // A cylinder of 96 sides, which is a prism: the inside is the prism of the smaller inradius.
  const n = 96, R = 50, p = i => [R * Math.cos(2 * Math.PI * i / n), R * Math.sin(2 * Math.PI * i / n)], t = []; for (let i = 0; i < n; i++) { const [a, b] = p(i), [c, d] = p((i + 1) % n); t.push([[0, 0, 0], [c, d, 0], [a, b, 0]], [[0, 0, 80], [a, b, 80], [c, d, 80]], [[a, b, 0], [c, d, 0], [a, b, 80]], [[c, d, 0], [c, d, 80], [a, b, 80]]); }
  const inradius = R * Math.cos(Math.PI / n) - 5, exact = n * inradius ** 2 * Math.tan(Math.PI / n) * 70; near(mesh.insideWall(new Float32Array(t.flat(2)), 5) / exact, 1, 1e-5);
});

test('unreadable, empty and oversized files are refused with a reason', async () => {
  const refuse = (name, data, why) => assert.rejects(mesh.read(tools, name, data), why), junk = new TextEncoder().encode('not a mesh at all, only words').buffer;
  await refuse('a.step', junk, /Choose a 3MF/); await refuse('a.stl', new ArrayBuffer(0), /empty/); await refuse('a.3mf', junk, /not a readable 3MF/); await refuse('a.obj', junk, /no triangles/); await refuse('a.stl', junk, /./); await refuse('a.glb', junk, /./);
  await refuse('a.glb', write.glb([{ name: 'x', triangles: box([0, 0, 0], [1, 1, 1]) }]).slice(0, 300), /./); await refuse('a.obj', write.obj([[[0, 0, 0], [1, 0, 0], [NaN, 0, 1]]]), /invalid coordinates/); await refuse('a.3mf', write['3mf']([{ name: 'x', triangles: box([0, 0, 0], [1, 1, 1]) }], 'furlong'), /furlong/);
  const big = new ArrayBuffer(84 + 50 * 2000001); new DataView(big).setUint32(80, 2000001, true); await refuse('a.stl', big, /2\.0 million triangles/);
});

test('import through the dialog: enclosure, speaker, builds, undo, and a failure that changes nothing', async () => {
  const a = makeApp({ meshTools: tools }), $ = id => a.document.getElementById(id), dialog = $('meshDialog'), choose = async (parent, name, data) => { const input = flat(parent).find(e => e.type === 'file'); input.files = [{ name, arrayBuffer: async () => data }]; await input.onchange(); };
  const row = label => flat(dialog).find(e => e.children?.[0]?.textContent === label), set = (label, v) => { const input = row(label).children[1]; input.value = v; input.onchange(); }, before = a.exportBuild();
  await choose($('cabinet'), 'broken.3mf', new Uint8Array([1, 2, 3]).buffer); assert.match(textOf(dialog), /Could not import broken\.3mf.*unchanged/); findButton(dialog, 'Close').onclick(); assert.equal(a.exportBuild(), before);
  await choose($('cabinet'), 'box.obj', write.obj(hollow(.1))); assert.match(textOf(dialog), /20 wide × 30 high × 25 deep/); set('Units', 'Centimetres'); assert.match(textOf(dialog), /200 wide × 300 high × 250 deep.*closed.*8\.74 L, from the inner shell/); assert.equal(row('Wall thickness (mm)').hidden, true);
  findButton(dialog, 'Cancel').onclick(); assert.equal(a.exportBuild(), before); await choose($('cabinet'), 'box.obj', write.obj(hollow(.1))); set('Units', 'Centimetres'); findButton(dialog, 'Import').onclick();
  near(a.state.box.w, 200, 1e-4); near(a.state.box.h, 300, 1e-4); near(a.state.box.meshVolume, litres(INNER), 1e-4); assert.equal(dialog.children.length, 0);
  Object.assign(a.state.simulation.driver, a.SPM.simulation.example); a.refresh(); const solved = a.flowProblem(10).spec.mesh; assert.equal(solved.positions.length, 9 * 24); [200, 300, 250].forEach((x, i) => near(solved.max[i] - solved.min[i], x, 1e-3)); // the airflow solver gets the same mesh
  // One shell: outside with a wall, or the air itself.
  await choose($('cabinet'), 'cube.stl', write.stl(box([0, 0, 0], [100, 100, 100]))); assert.match(textOf(dialog), /names no unit/); set('Wall thickness (mm)', '10'); assert.match(textOf(dialog), /0\.51 L/); set('This single shell is', 'Air space'); assert.match(textOf(dialog), /: 1 L/); set('This single shell is', 'Outside'); findButton(dialog, 'Import').onclick(); near(a.state.box.meshVolume, .512, 1e-9); assert.equal(a.state.box.t, 10);
  // A speaker from two parts, one of which is the cone.
  await choose($('speakers'), 'driver.glb', write.glb([{ name: 'frame', triangles: box([0, 0, 0], [.1, .1, .05]) }, { name: 'cone', triangles: box([.03, .03, .05], [.07, .07, .06]), color: [1, 0, 0, 1] }])); assert.match(textOf(dialog), /Units from the file: metres/); findButton(dialog, 'Import').onclick(); const s = a.state.speakers[0]; assert.ok(s.model);
  s.modelCone = 'cone'; s.modelShift = 3; a.rebuildInputs(); a.refresh(); const part = a.coneParts.find(c => c.speaker === s && !c.base), box3 = new tools.THREE.Box3().setFromObject(part.mesh); near(box3.max.z, 3, 1e-4); near((box3.min.x + box3.max.x) / 2, s.x, 1e-4); near((box3.min.y + box3.max.y) / 2, s.h, 1e-4);
  s.modelFaces = 'Up'; a.refresh(); near(new tools.THREE.Box3().setFromObject(a.coneParts.find(c => c.speaker === s && !c.base).mesh).getSize(new tools.THREE.Vector3()).y, 10, 1e-4);
  const saved = a.exportBuild(), b = makeApp(); b.importBuild(saved); assert.equal(b.exportBuild(), saved); assert.ok(b.coneParts.some(c => c.speaker === b.state.speakers[0] && !c.base)); const file = JSON.parse(saved); delete file.speakerMeshes; assert.throws(() => b.importBuild(JSON.stringify(file)), /speaker mesh/); assert.equal(b.exportBuild(), saved);
  findButton($('speakers'), 'Use the drawn driver').onclick(); assert.equal(s.model, ''); a.listeners.keydown({ key: 'z', ctrlKey: true, target: {}, preventDefault() { } }); assert.equal(a.exportBuild(), saved);
  // An open mesh is marked and its volume is asked for.
  await choose($('cabinet'), 'open.stl', write.stl(box([0, 0, 0], [100, 100, 100]).slice(1))); assert.match(textOf(dialog), /not closed: 3 edges.*Enter the interior volume/); findButton(dialog, 'Import').onclick(); assert.equal(a.state.box.meshVolume, 0); assert.equal(a.model.children.filter(o => o.isLineSegments && o.geometry.getAttribute('position').count === 6).length, 1); assert.match(textOf($('cabinet')), /3 edges/);
});
