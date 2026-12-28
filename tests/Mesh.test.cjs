const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, findButton, near, solveFlow, three } = require('./helpers/app.cjs');

/* How many faces meet at each edge of a mesh; 2 everywhere means it is closed. */
function edgeCounts(mesh) {
  const positions = mesh.geometry.getAttribute('position'), indices = mesh.geometry.index, edges = new Map();
  const vertex = i => [positions.getX(i), positions.getY(i), positions.getZ(i)].map(v => Math.round(v * 10000)).join(',');
  for (let i = 0; i < indices.count; i += 3) {
    const points = [0, 1, 2].map(j => vertex(indices.getX(i + j)));
    if (new Set(points).size < 3) continue;
    for (let j = 0; j < 3; j++) {
      const edge = [points[j], points[(j + 1) % 3]].sort().join('|');
      edges.set(edge, (edges.get(edge) || 0) + 1);
    }
  }
  return [...edges.values()];
}
test('speaker meshes have closed ends and participate in section rendering', () => {
  const a = makeApp(), s = a.state.speakers[0];
  for (const shape of ['Trapezoid', 'Cylinder', 'Two cylinders']) {
    s.shape = shape; a.refresh();
    // The closed solids are on the sectioned-only layer; an open shell and the driver are shown instead of them.
    const section = group => a.model.children.filter(o => o.userData.group === group && o.layers.mask === 4), solids = [...section('speaker0'), ...section('driver0')];
    assert.equal(solids.length, 2);
    assert.ok(a.model.children.some(o => o.geometry?.type === 'LatheGeometry' && o.layers.mask === 2 && o.material[0]?.transparent && o.material[0].color.equals(solids[0].material.color)));
    assert.equal(solids[0].material.transparent, false);
    for (const mesh of solids) assert.ok(edgeCounts(mesh).every(count => count === 2));
    const profile = a.speakerProfile(s);
    assert.deepEqual(Array.from(profile[0]), [0, 0]);
    assert.deepEqual(Array.from(profile.at(-1)), [0, s.depth]);
  }
  assert.equal(a.wallMat.polygonOffset, true);
  assert.equal(a.panelMat.polygonOffset, true);
});
test('the drawn driver is connected and its cut faces follow the moving cone', () => {
  const a = makeApp(), s = a.state.speakers[0];
  // Outline of a lathe as [radius, depth], where the mesh is now.
  const line = mesh => { const at = mesh.geometry.getAttribute('position'), n = mesh.geometry.parameters.points.length; return Array.from({ length: n }, (_, i) => [Math.hypot(at.getX(i), at.getZ(i)), at.getY(i) - mesh.position.z]); };
  const same = (p, q) => { near(p[0], q[0], 1e-4); near(p[1], q[1], 1e-4); };
  const check = () => {
    const parts = a.coneParts.filter(c => c.speaker === s), [cap, cone] = parts.filter(c => !c.base).slice(0, 2).map(c => line(c.mesh)), surround = line(parts.find(c => c.base).mesh), [driver, recess] = parts.filter(c => c.mesh.layers.mask === 4).map(c => line(c.mesh));
    same(cap.at(-1), cone[0]); same(cone.at(-1), surround[0]);
    // The hatched driver starts with exactly the visible front; the recess begins at the back of that skin.
    const front = [...cap, ...cone.slice(1), ...surround.slice(1)]; front.forEach((p, i) => same(driver[i], p));
    front.forEach((_, i) => { same(recess[i], driver.at(-1 - i)); assert.ok(recess[i][1] > driver[i][1]); });
    for (const c of parts.filter(c => c.mesh.layers.mask === 4)) assert.ok(edgeCounts(c.mesh).every(count => count === 2));
    assert.deepEqual(recess.slice(front.length).map(([r, d]) => [Math.round(r * 1e3), Math.round(d * 1e3)]), Array.from(a.speakerProfile(s).slice(1), ([r, d]) => [Math.round(r * 1e3), Math.round(d * 1e3)]));
    return front[0][1];
  };
  for (const change of [{}, { shape: 'Cylinder' }, { shape: 'Two cylinders', outerDepth: 0 }, { outerDepth: 5 }, { depth: 6 }, { cone: 300 }]) { Object.assign(s, change); a.refresh(); check(); }
  Object.assign(s, { shape: 'Trapezoid', depth: 80, cone: 112 }); Object.assign(s.driver, a.SPM.simulation.example); a.refresh(); const rest = check();
  solveFlow(a); const moved = []; for (const cone of [-.8, .5]) { a.moveCones(cone); moved.push(check() - rest); } const { result } = a.response.last, travel = 1000 * a.SPM.box.respond(result.system, a.flow.view.tuning, result.voltage).excursionPeak; near(moved[0], -.8 * travel, 1e-4); near(moved[1], .5 * travel, 1e-4);
});
test('mesh multiplier scales imported dimensions and can be changed repeatedly', async () => {
  const a = makeApp();
  const cabinet = () => a.document.getElementById('cabinet');
  const scaleInput = () => cabinet().children.find(row => row.children[0]?.textContent === 'Mesh scale multiplier').children.at(-1);
  const changeScale = v => { const input = scaleInput(); input.value = String(v); input.onchange(); };
  changeScale(10);
  const file = cabinet().children.find(c => c.type === 'file');
  file.files = [{ name: 'box.stl', async arrayBuffer() { return new ArrayBuffer(1); } }];
  await file.onchange(); findButton(a.document.getElementById('meshDialog'), 'Import').onclick();
  near(a.state.box.w, 20); near(a.state.box.h, 40); near(a.state.box.d, 60);
  a.state.box.meshVolume = 1;
  changeScale(0.5);
  near(a.state.box.w, 1); near(a.state.box.h, 2); near(a.state.box.d, 3);
  near(a.state.box.meshVolume, 0.05 ** 3, 1e-15); // linear factor 0.5 / 10, cubed
  changeScale(10);
  near(a.state.box.w, 20); near(a.state.box.h, 40); near(a.state.box.d, 60);
  near(a.state.box.meshVolume, 1, 1e-12);
  a.state.meshRot.x = 30;
  findButton(cabinet(), 'Use rectangular cabinet').onclick();
  assert.equal(a.state.mesh, null);
  assert.deepEqual([a.state.box.w, a.state.box.h, a.state.box.d], [225, 423, 227]);
  assert.equal(a.state.meshRot.x, 0);
});
test('mesh segment intersection detects a crossing between sample points', () => {
  const a = makeApp();
  a.state.mesh = new three.BoxGeometry(10, 10, 10);
  a.meshPrepare(a.state.mesh);
  assert.equal(a.meshCrosses({ x: -10, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }), true);
  assert.equal(a.meshCrosses({ x: -10, y: 10, z: 0 }, { x: 10, y: 10, z: 0 }), false);
});
test('a build survives export and import, including its ports, room and mesh', async () => {
  const a = makeApp(), cabinet = a.document.getElementById('cabinet'), file = cabinet.children.find(c => c.type === 'file');
  file.files = [{ name: 'box.stl', async arrayBuffer() { return new ArrayBuffer(1); } }]; await file.onchange(); findButton(a.document.getElementById('meshDialog'), 'Import').onclick();
  Object.assign(a.state, { meshScale: 100, target: 42 }); a.state.box.t = 3; a.state.box.meshVolume = 20; a.state.meshRot.y = 90;
  a.addPort(); Object.assign(a.state.port, { section: 'Rectangular', rw: 33 }); a.state.room.on = true; a.state.areas = [];
  const text = a.exportBuild(), b = makeApp(); b.importBuild(text);
  const again = JSON.parse(b.exportBuild()), first = JSON.parse(text);
  delete again.state.box; delete first.state.box; assert.deepEqual(again, first); // box size is recomputed from the mesh
  near(b.state.box.w, 600, 1e-3); near(b.state.box.h, 400, 1e-3); near(b.state.box.d, 200, 1e-3);
  near(b.state.box.meshVolume, 20); assert.equal(b.state.port.rw, 33); assert.equal(b.state.port, b.state.ports[1]);
  b.importBuild(makeApp().exportBuild()); assert.equal(b.state.mesh, null); assert.equal(b.state.box.w, 225);
});
