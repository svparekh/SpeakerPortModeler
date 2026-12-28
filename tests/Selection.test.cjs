/* The chosen component on the model: which meshes are outlined, and what dragging the arrows changes. */
const test = require('node:test'), assert = require('node:assert/strict'), { makeApp, near, three } = require('./helpers/app.cjs');
const marked = a => { const list = []; for (const g of [a.model, a.roomGroup]) g.traverse(o => { if (o.isMesh && o.layers.mask & 16) list.push(o); }); return list; }, shows = a => ['X', 'Y', 'Z'].filter(k => a.selection.arrows['show' + k]).join('');
test('only the chosen component is outlined, and its colors stay as they were', () => {
  const a = makeApp({ asOpened: true }); a.state.room.on = true; a.addItem('Sofa'); a.state.areas[0].depth = 20; const colors = () => { const out = []; a.model.traverse(o => { for (const m of [o.material ?? []].flat()) out.push(m.color?.getHex(), m.emissive?.getHex(), m.opacity); }); return JSON.stringify(out); }; a.refresh(); const before = colors();
  for (const key of ['Cabinet', 'Speaker 0', 'Speaker 1', 'Port 0', 'Area 0', 'Item 0']) {
    a.choose(key); const list = marked(a); assert.ok(list.length, key); assert.equal(list.length, a.selection.marked); assert.equal(colors(), before, key); const box = new three.Box3(); a.model.updateMatrixWorld(true); a.roomGroup.updateMatrixWorld(true); for (const m of list) box.expandByObject(m); const size = box.getSize(new three.Vector3()), { min, max } = box;
    if (key === 'Cabinet') assert.deepEqual([size.x, size.y, size.z].map(Math.round), [225, 423, 227]);
    if (key === 'Speaker 0') { near(size.x, 155.8, .5); near((min.y + max.y) / 2, 163.5, .5); } if (key === 'Port 0') near((min.y + max.y) / 2, 321, .5); if (key === 'Area 0') near(size.x, 155, 1e-3);
  }
  for (const key of ['Room', 'Slices']) { a.choose(key); assert.equal(marked(a).length, 0); assert.equal(a.selection.marked, 0); }
});
test('arrows show only the directions a component can move in, and stand where it is', () => {
  const a = makeApp(); for (const [key, axes, at] of [['Speaker 1', 'XY', [0, 333, 0]], ['Port 0', 'XYZ', [0, 321, -273]], ['Area 0', 'XY', [0, 204.5, -227]]]) { a.choose(key); assert.equal(shows(a), axes); a.selection.at().toArray().forEach((v, i) => near(v, at[i], 1e-9)); }
  a.choose('Cabinet'); assert.equal(a.selection.at(), null); a.choose('Slices'); assert.equal(a.selection.at(), null); a.state.slice.h.on = a.state.slice.d.on = true; a.refresh(); assert.equal(shows(a), 'YZ');
  for (const [face, axes] of [['Left', 'YZ'], ['Right', 'YZ'], ['Top', 'XZ'], ['Bottom', 'XZ'], ['Front', 'XY']]) { a.state.areas[0].face = face; a.choose('Area 0'); assert.equal(shows(a), axes, face); }
});
test('dragging writes the new place, and one drag is one undo step', () => {
  const a = makeApp({ asOpened: true }), s = a.state.speakers[0]; a.choose('Speaker 0'); const { arrows } = a.selection; let steps = 0; while (a.history.undo()) steps++; assert.equal(steps, 0); assert.ok(a.controls.enabled !== false);
  arrows.addEventListener('objectChange', () => assert.equal(a.controls.enabled, false)); arrows.drag([3, 170, 0], [6.04, 175.26, 0]); assert.deepEqual([a.state.speakers[0].x, a.state.speakers[0].h], [6, 175.3]); assert.equal(a.controls.enabled, true);
  assert.ok(a.history.undo()); assert.deepEqual([a.state.speakers[0].x, a.state.speakers[0].h], [s.x === 6 ? 0 : s.x, 163.5]); assert.equal(a.history.canUndo, false); arrows.drag(arrows.object.position.toArray()); assert.equal(a.history.canUndo, false);
  a.choose('Port 0'); arrows.drag([10, 300, -260]); assert.deepEqual([a.state.port.x, a.state.port.h, a.state.port.shift], [10, 300, 33]);
  Object.assign(a.state.slice.d, { on: true }); a.choose('Slices'); arrows.drag([50, 60, -70]); assert.deepEqual([a.state.slice.d.v, a.state.slice.x.v, a.state.slice.h.v], [70, 0, 211]);
});
test('an area moves along its face, whichever way its side is counted', () => {
  const a = makeApp(); for (const [face, to, u, v] of [['Back', [30, 100, -227], -30, 100], ['Front', [30, 100, 0], 30, 100], ['Left', [-112, 90, -100], 13.5, 90], ['Right', [112, 90, -100], -13.5, 90], ['Top', [12, 423, -80], 12, 80], ['Bottom', [12, 0, -80], 12, 80]]) {
    a.state.areas[0].face = face; a.choose('Area 0'); a.selection.arrows.drag(to); const area = a.state.areas[0]; near(area.u, u, 1e-9); near(area.v, v, 1e-9); const { lo, hi } = a.areaBounds(area), free = { Back: [0, 1], Front: [0, 1], Left: [1, 2], Right: [1, 2], Top: [0, 2], Bottom: [0, 2] }[face];
    for (const k of free) near((lo[k] + hi[k]) / 2, Math.abs(k === 2 ? to[2] : to[k]), 1e-9);
  }
});
test('an obstruction moves along the walls of the room, also when the speaker is turned', () => {
  const a = makeApp(); a.state.room.on = true; a.state.room.turn = 30; a.addItem('Box'); a.refresh(); a.choose('Item 0'); const f = a.state.furniture[0], { arrows, at } = a.selection, r = a.state.room; let drawn = null; a.roomGroup.updateMatrixWorld(true); a.roomGroup.traverse(o => { if (o.isMesh && o.layers.mask & 16) drawn ??= o.getWorldPosition(new three.Vector3()); });
  near(at().distanceTo(drawn), 0, 1e-6); const p = arrows.object.position.toArray(); arrows.drag([p[0] + 100, p[1] + 50, p[2] - 200]); const g = a.state.furniture[0]; near(g.x, f.x === g.x ? p[0] + 100 + r.x : f.x + 100, .06); near(g.y, 50, .06); near(g.z, p[2] - 200 + r.z, .06); arrows.drag([-1e4, -1e4, -1e4]); assert.deepEqual([g.x, g.y, g.z], [0, 0, 0]);
});
test('a drag leaves the directions it does not move in exactly as they were', () => {
  const a = makeApp(), { arrows } = a.selection, along = (key, axis, by) => { a.choose(key); const at = arrows.object.position.toArray(); at[axis] += by; arrows.drag(at); }; Object.assign(a.state.speakers[0], { h: 163.55 }); a.state.box.d = 250.55; a.state.port.shift = 5;
  along('Speaker 0', 0, 10); assert.equal(a.state.speakers[0].h, 163.55); along('Port 0', 0, 10); assert.equal(a.state.port.shift, 5);
  a.state.room.on = true; a.addItem('Bookcase'); const f = a.state.furniture[0]; Object.assign(f, { h: 400.1, y: 0 }); const { z } = f; a.refresh(); along('Item 0', 0, 10); assert.equal(f.y, 0); assert.equal(f.z, z);
});
test('undo keeps the driver of the chosen speaker under Physics, and its list follows new names', () => {
  const a = makeApp({ asOpened: true }), list = () => a.document.getElementById('simSpeaker').children[0].children[1]; a.choose('Speaker 1'); a.state.speakers[1].driver.re = 5; a.refresh(); assert.equal(list().value, '1'); assert.ok(a.history.undo()); assert.equal(list().value, '1');
  a.state.speakers[1].name = 'High'; a.refresh(); assert.equal(list().children[1].textContent, 'High');
});
