/* The order of see-through faces, against rays: along a ray from the camera, whatever is hit further away must be drawn first. */
const test = require('node:test'), assert = require('node:assert/strict');
const { makeApp, three, solveFlow } = require('./helpers/app.cjs'), { sort } = require('../assets/js/view/draw-order.js');
const cuts = o => (Array.isArray(o.material) ? o.material[0] : o.material).clippingPlanes ?? [];
/* Everything a ray meets, as { distance, order, point, object }, near to far. */
function hits(objects, from, to) {
  const ray = new three.Raycaster(from, to.clone().sub(from).normalize()); ray.layers.enableAll(); ray.params.Line.threshold = 0; const out = [];
  for (const o of objects) {
    if (!o.visible || o.type === 'LineSegments') continue; const own = o.material; o.material = Array.isArray(own) ? own.map(m => m.clone()) : own.clone(); const found = []; ray.intersectObject(o, false).forEach(h => found.push(h)); o.material = own;
    for (const h of found) if (cuts(o).every(p => p.distanceToPoint(h.point) > 1e-3)) out.push({ d: h.distance, order: o.renderOrder, p: h.point, o });
  }
  return out.sort((x, y) => x.d - y.d);
}
const views = Array.from({ length: 24 }, (_, i) => { const a = i / 24 * 2 * Math.PI, up = [-500, 100, 900][i % 3]; return new three.Vector3(900 * Math.sin(a), 210 + up, -113 + 900 * Math.cos(a)); });
function check(a, name, share = 0) {
  const { w, h, t } = a.state.box, inWall = ({ o, p }) => o.userData.zone === 'inside' && (Math.abs(p.x) > w / 2 - t || p.y < t || p.y > h - t); // the slice is empty within the walls
  const all = []; a.model.updateMatrixWorld(true); a.model.traverse(o => { if (o.userData.piece || o.userData.face || o.userData.edge || o.userData.shell) all.push(o); }); let wrong = 0, pairs = 0;
  for (const camera of views) {
    a.order.arrange(all, a.flow.sheets, camera.toArray()); const seen = [...all.filter(o => o.layers.mask & 3), ...(a.flow.view.slice === 'None' ? [] : a.flow.sheets)];
    for (let i = 0; i < 40; i++) { const at = new three.Vector3((i * .618 % 1 - .5) * 210, (i * .755 % 1) * 420, -(i * .57 % 1) * 300), list = hits(seen, camera, at).filter(h => !inWall(h)); for (let k = 1; k < list.length; k++) if (list[k].d - list[k - 1].d > .01 && list[k].o !== list[k - 1].o) { pairs++; if (list[k].order > list[k - 1].order) wrong++; } }
  }
  assert.ok(pairs > 500, name + ' pairs ' + pairs); assert.ok(wrong <= share * pairs, `${name}: ${wrong} of ${pairs} in the wrong order`);
}
test('from every side, faces further away are drawn first', () => {
  const a = makeApp(); solveFlow(a); check(a, 'as opened'); a.flow.view.slice = 'Top'; a.refresh(); check(a, 'level slice'); a.flow.view.slice = 'None'; a.refresh(); check(a, 'no slice');
  for (const shape of ['Trapezoid', 'Two cylinders', 'Cylinder']) { a.state.speakers[0].shape = shape; a.refresh(); check(a, shape); }
  a.flow.view.slice = 'Side'; Object.assign(a.state.port, { shift: 0 }); a.refresh(); check(a, 'flush port');
});
test('a see-through port is drawn from its far outer skin to its near one', () => {
  const a = makeApp(); solveFlow(a); const pieces = a.model.children.filter(o => o.userData.piece && o.geometry.groups.length === 6), [{ geometry: g }] = pieces, at = g.getAttribute('position'), index = g.index.array; assert.deepEqual([...new Set(pieces.map(o => o.userData.piece.zone))], ['inside', 'backwall', 'back']);
  const volume = ({ start, count }) => { let v = 0; for (let i = start; i < start + count; i += 3) { const [p, q, r] = [0, 1, 2].map(k => new three.Vector3().fromBufferAttribute(at, index[i + k])); v += p.dot(q.cross(r)) / 6; } return v; };
  const [outer, , inner] = g.groups; assert.ok(volume(outer) > 0 && volume(inner) < 0, 'both skins look away from the wall of the tube'); assert.deepEqual(g.groups.map(x => x.materialIndex), [0, 0, 1, 0, 1, 1]);
  a.flow.view.on = false; a.refresh(); assert.equal(a.model.children.filter(o => o.userData.piece && o.geometry.groups.length === 6).length, 0); assert.equal(a.model.children.find(o => o.userData.group === 'port0').layers.mask, 1);
});
test('a plane between two parts decides, not their middles', () => {
  const long = { min: [0, 0, 0], max: [10, 1000, 10] }, small = { min: [20, 0, 0], max: [30, 10, 10] }; assert.deepEqual(sort([small, long], [-50, 0, 5]), [small, long]); assert.deepEqual(sort([small, long], [80, 0, 5]), [long, small]);
});
test('an imported enclosure is drawn as far faces, contents and near faces', () => {
  const a = makeApp({ asOpened: true }), file = JSON.parse(a.exportBuild()), g = new three.BoxGeometry(200, 400, 200).toNonIndexed(); file.mesh = Buffer.from(new Float32Array(g.getAttribute('position').array).buffer).toString('base64'); file.rectDims = { w: 225, h: 423, d: 227 }; file.state.box.meshVolume = 12; a.importBuild(JSON.stringify(file));
  const shells = a.model.children.filter(o => o.userData.shell); assert.deepEqual(shells.map(o => o.userData.shell), ['back', 'front']); a.order.arrange(a.model.children, a.flow.sheets, [500, 300, 500]); assert.ok(shells[0].renderOrder < shells[1].renderOrder);
  for (const o of a.model.children) if (o.userData.piece && o.visible) { assert.equal(o.userData.piece.zone, 'inside'); assert.ok(o.renderOrder > shells[0].renderOrder && o.renderOrder < shells[1].renderOrder); }
});
