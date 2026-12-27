/* The frame around the model: undo, the component tree, and the stored layout. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { create } = require('../assets/js/history.js');
const { readLayout } = require('../assets/js/view/workspace.js');
const { makeApp, findButton, fieldInput, flat, solveFlow } = require('./helpers/app.cjs');

test('history goes back and forward, drops the future on a new edit and keeps a limited number of steps', () => {
  let now = 0; const h = create({ take: () => ({ key: String(now), data: now }), restore: x => { now = x; h.record(); }, limit: 3 });
  h.record(); assert.deepEqual([h.canUndo, h.undo()], [false, false]);
  for (const x of [1, 2, 2, 3]) { now = x; h.record(); }
  h.undo(); assert.equal(now, 2); h.undo(); assert.equal(now, 1); h.redo(); assert.equal(now, 2); // restoring records nothing itself
  now = 9; h.record(); assert.equal(h.canRedo, false); h.undo(); assert.equal(now, 2);
  for (let x = 10; x < 20; x++) { now = x; h.record(); } let steps = 0; while (h.undo()) steps++; assert.equal(steps, 3);
});
const key = (a, key, more = {}) => a.listeners.keydown({ key, target: { tagName: 'CANVAS' }, preventDefault() { }, ...more });
test('edits, additions and opened builds can be undone and redone', () => {
  const a = makeApp(), start = a.exportBuild(), cabinet = a.document.getElementById('cabinet'), width = () => fieldInput(cabinet, 'Width (mm)');
  const input = width(); input.value = '300'; input.oninput(); input.value = '310'; input.oninput(); input.onchange(); a.flushFrames(); assert.equal(a.state.box.w, 310);
  a.addPort(); assert.equal(a.state.ports.length, 2); const two = a.exportBuild();
  a.importBuild(start); key(a, 'z', { ctrlKey: true }); assert.equal(a.exportBuild(), two);
  key(a, 'z', { ctrlKey: true }); assert.equal(a.state.ports.length, 1); assert.equal(a.state.box.w, 310); key(a, 'z', { metaKey: true }); assert.equal(a.state.box.w, 225); assert.equal(width().value, 225); // the live values are not steps of their own
  key(a, 'y', { ctrlKey: true }); key(a, 'Z', { ctrlKey: true, shiftKey: true }); assert.equal(a.exportBuild(), two);
  // Not while typing in a field, but after moving a slider.
  key(a, 'z', { ctrlKey: true, target: { tagName: 'INPUT', type: 'number' } }); assert.equal(a.state.ports.length, 2); key(a, 'z', { ctrlKey: true, target: { tagName: 'INPUT', type: 'range' } }); assert.equal(a.state.ports.length, 1);
});
test('undo brings an imported enclosure back', async () => {
  const a = makeApp(), cabinet = a.document.getElementById('cabinet'), file = cabinet.children.find(c => c.type === 'file');
  file.files = [{ name: 'box.stl', async arrayBuffer() { return new ArrayBuffer(1); } }]; await file.onchange(); findButton(a.document.getElementById('meshDialog'), 'Import').onclick(); assert.ok(a.state.mesh); const text = a.exportBuild();
  findButton(cabinet, 'Use rectangular cabinet').onclick(); assert.equal(a.state.mesh, null); key(a, 'z', { ctrlKey: true }); assert.equal(a.exportBuild(), text); key(a, 'z', { ctrlKey: true }); assert.equal(a.state.mesh, null); assert.equal(a.state.box.w, 225);
});
const rows = a => a.document.getElementById('tree').children, row = (a, name) => rows(a).find(r => flat(r).some(e => e.textContent === name)), press = (a, name, title) => row(a, name).children.find(b => b.title === title).onclick();
test('the tree selects, adds, copies, hides and removes components', () => {
  const a = makeApp(), $ = id => a.document.getElementById(id), shown = () => ['Cabinet', 'Speaker', 'Port', 'Position', 'Length', 'Areas', 'Room', 'Slices'].filter(p => !$('part' + p).hidden), choose = name => row(a, name).children[0].onclick();
  assert.deepEqual(shown(), ['Cabinet']); choose('Tweeter'); assert.deepEqual(shown(), ['Speaker', 'Position']); assert.deepEqual(Array.from($('speakers').children).filter(c => c.className === 'card').map(c => !!c.hidden), [true, false]);
  key(a, 'ArrowUp'); assert.equal(a.state.speakers[1].h, 334);
  press(a, 'Tweeter', 'Turn off Tweeter'); assert.equal(a.state.speakers[1].recess, false); press(a, 'Tweeter', 'Remove Tweeter'); assert.equal(a.state.speakers.length, 1); assert.deepEqual(shown(), ['Port', 'Position', 'Length']); // the port is moved next
  press(a, 'Port', 'Copy Port'); assert.equal(a.state.activePort, 1); press(a, 'Port', 'Remove Port'); assert.equal(a.state.ports.length, 1); assert.equal(a.state.port.name, 'Port 2'); assert.equal(a.state.activePort, 0);
  assert.ok(!row(a, 'Port 2').children.some(b => /^Remove/.test(b.title))); // the last port stays
  press(a, 'Speakers', 'Add speaker'); assert.equal(a.state.speakers.length, 2); press(a, 'Additional areas', 'Add area'); assert.deepEqual(shown(), ['Areas']); press(a, 'Area', 'Remove Area'); assert.deepEqual(shown(), ['Cabinet']);
  press(a, 'Room', 'Turn on Room'); choose('Room'); findButton($('room'), '+ Sofa').onclick(); assert.ok(row(a, 'Sofa').className.includes('chosen')); press(a, 'Sofa', 'Remove Sofa'); assert.equal(a.state.furniture.length, 0); assert.ok(row(a, 'Room').className.includes('chosen'));
});
test('a stored layout is used where it is sound', () => {
  assert.deepEqual(readLayout('{'), readLayout(null)); const l = readLayout('{"left":9999,"graphs":"x","place":"up","rightOpen":false,"charts":["Impedance",5]}');
  assert.deepEqual([l.left, l.graphs, l.place, l.rightOpen, l.leftOpen, l.charts], [560, 262, 'bottom', false, true, ['Impedance']]);
});
test('playback in the toolbar acts on the view that is on', () => {
  const a = makeApp(), bar = a.document.getElementById('playback'), [solve, play, step] = bar.children; assert.ok(play.disabled); assert.equal(solve.textContent, 'Run solver');
  solveFlow(a); assert.ok(!play.disabled); play.onclick(); assert.ok(a.flow.view.paused); assert.equal(play.title, 'Play'); assert.equal(step.disabled, false);
  a.flow.view.on = false; a.state.room.on = true; a.sound.on = true; a.refresh(); assert.equal(play.title, 'Pause'); play.onclick(); assert.ok(a.sound.paused);
});
