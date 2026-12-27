const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, fieldInput, findButton, rowValue } = require('./helpers/app.cjs');

const staleNote = a => a.document.getElementById('lengthOut').children.some(c => /updates when the edit is finished/.test(c.textContent || ''));
test('the app opens with the room off and airflow on', () => {
  const a = makeApp({ asOpened: true }); assert.ok(!a.state.room.on && a.flow.view.on && !a.flow.view.running && !a.flow.view.busy && !a.sound.on); assert.equal(a.roomError(), '');
  assert.equal(a.document.getElementById('flowLegend').hidden, false); assert.equal(a.document.getElementById('roomResults').hidden, true);
});
test('invalid input reverts to the last applied value', () => {
  const a = makeApp(), input = fieldInput(a.document.getElementById('cabinet'), 'Wall thickness (mm)');
  input.value = '15'; input.oninput();
  assert.equal(a.state.box.t, 15);
  input.value = ''; input.onchange();
  assert.equal(input.value, '15');
  assert.equal(a.state.box.t, 15);
});
test('selection follows its speaker after removal and arrow keys move the selection', () => {
  const a = makeApp(), position = () => a.document.getElementById('position').children[0].children[1];
  const select = position(); select.value = '1'; select.onchange();
  findButton(a.document.getElementById('speakers'), 'Remove speaker').onclick();
  assert.equal(a.state.speakers.length, 1);
  assert.equal(position().value, '0');
  const portH = a.state.port.h, speakerH = a.state.speakers[0].h;
  a.listeners.keydown({ key: 'ArrowUp', target: { tagName: 'CANVAS' }, preventDefault() { } });
  assert.equal(a.state.speakers[0].h, speakerH + 1);
  assert.equal(a.state.port.h, portH);
});
test('live updates reuse the length estimate until the edit finishes', () => {
  const a = makeApp(), out = () => a.document.getElementById('lengthOut');
  const before = rowValue(out(), 'With selected flares, physical');
  assert.match(before, / mm$/);
  a.state.target = 60;
  a.refresh(true);
  assert.equal(rowValue(out(), 'With selected flares, physical'), before);
  a.refresh();
  assert.notEqual(rowValue(out(), 'With selected flares, physical'), before);
});
test('a final change after live input is not overwritten by a queued live refresh', () => {
  const a = makeApp(), input = fieldInput(a.document.getElementById('cabinet'), 'Wall thickness (mm)');
  input.value = '15'; input.oninput(); input.onchange(); // spinner click: input and change in one task
  a.flushFrames();
  assert.equal(staleNote(a), false);
  input.value = '16'; input.oninput(); a.flushFrames();
  assert.equal(staleNote(a), true);
  input.onblur(); // typed back without a change event
  assert.equal(staleNote(a), false);
});
test('an invalid entry after live typing reverts, refreshes and leaves the slider in place', () => {
  const a = makeApp(), geometry = a.document.getElementById('geometry');
  const row = geometry.children.find(r => r.children?.[0]?.textContent === 'Throat radius (mm)');
  const range = row.children[1], input = row.children.at(-1);
  input.value = '22'; input.oninput(); a.flushFrames();
  assert.equal(staleNote(a), true);
  input.value = ''; input.onchange();
  assert.equal(input.value, '22');
  assert.equal(Number(range.value), 22);
  assert.equal(a.state.port.r, 22);
  assert.equal(staleNote(a), false);
});
test('moving a speaker from code updates its speaker card', () => {
  const a = makeApp(), select = a.document.getElementById('position').children[0].children[1];
  select.value = '0'; select.onchange();
  a.listeners.keydown({ key: 'ArrowUp', target: { tagName: 'CANVAS' }, preventDefault() { } });
  const card = a.document.getElementById('speakers').children[0];
  assert.equal(Number(fieldInput(card, 'Height (mm)').value), a.state.speakers[0].h);
  assert.equal(a.state.speakers[0].h, 164.5);
});
test('a bad build file is rejected without changing the current build', () => {
  const a = makeApp(), good = a.exportBuild();
  const bad = change => { const f = JSON.parse(good); change(f); return JSON.stringify(f); };
  for (const [text, why] of [['{', /not a build file/], ['{"a":1}', /not a build file/], ['null', /not a build file/], [bad(f => f.version = 2), /newer version/],
  [bad(f => f.state.ports[0].r = -1), /ports 1 › r is out of range/], [bad(f => f.state.box.w = '225'), /box › w/], [bad(f => delete f.state.room), /room is missing/],
  [bad(f => f.state.ports = []), /no selected port/], [bad(f => f.state.ports[0].shape = 'x'), /not a known option/], [bad(f => f.state.speakers[0].color = 'red'), /not a color/],
  [bad(f => f.state.box.w = 0), /dimensions are out of range/], [bad(f => { f.mesh = btoa('\0'.repeat(36)); f.rectDims = { w: 1, h: 1, d: 1 }; }), /no width/],
  [bad(f => f.state.flareCount = 3), /known option/], [bad(f => { f.mesh = 'AAAA'; f.rectDims = { w: 1, h: 1, d: 1 }; }), /mesh is damaged/]]) {
    assert.throws(() => a.importBuild(text), e => why.test(e.message), String(why)); assert.equal(a.exportBuild(), good);
  }
});
test('renaming a port updates its chip and remove button', () => {
  const a = makeApp(), geometry = a.document.getElementById('geometry'); a.addPort();
  const input = fieldInput(geometry, 'Name'); input.value = 'Slot'; input.onchange();
  assert.ok(findButton(geometry, 'Slot')); assert.ok(findButton(geometry, 'Remove Slot'));
});
test('location sliders follow the room size and picking hints clear when a port is added', () => {
  const a = makeApp(), room = a.document.getElementById('room'), toggle = room.children[0].children[0];
  toggle.checked = true; toggle.onchange();
  const width = fieldInput(room, 'Width (mm)'); width.value = '8000'; width.onchange();
  assert.equal(room.children.find(r => r.children?.[0]?.textContent === 'From left wall (mm)').children[1].max, 8000);
  const hint = a.document.getElementById('hint');
  findButton(a.document.getElementById('position'), '⌖ Select on model').onclick(); assert.match(hint.textContent, /Click the back face/);
  a.addPort(); assert.match(hint.textContent, /Drag to orbit/);
});
test('an added port avoids back-face areas when another free spot exists', () => {
  const a = makeApp(); Object.assign(a.state.box, { w: 400, h: 600 }); Object.assign(a.state.port, { h: 300 });
  const mouth = a.rearOpening(); a.state.areas = [{ name: 'Plate', face: 'Back', u: -120, v: 300, w: 60, h: 60, depth: 0 }]; // covers the spot at +X
  a.addPort(); assert.ok(a.state.port.x < 0 && mouth);
  assert.ok(a.openingToArea(a.rearOpening(), a.state.areas[0]) >= 0);
});
test('theme choice overrides the system, is remembered, and stays out of builds', () => {
  const wall = a => a.plaster.color.getHex(), active = a => a.document.getElementById('theme').children.filter(b => b.className === 'active').map(b => b.textContent);
  const a = makeApp({ systemDark: true }), light = makeApp({ systemDark: false }), darkWall = wall(a), lightWall = wall(light), saved = a.exportBuild();
  const root = a.document.documentElement, pick = label => findButton(a.document.getElementById('theme'), label).onclick();
  assert.notEqual(darkWall, lightWall); assert.deepEqual(active(a), ['System']);
  pick('Light'); assert.deepEqual([root.dataset.theme, a.stored.get('theme'), wall(a), ...active(a)], ['light', 'light', lightWall, 'Light']);
  pick('Dark'); assert.deepEqual([root.dataset.theme, a.stored.get('theme'), wall(a), ...active(a)], ['dark', 'dark', darkWall, 'Dark']);
  pick('Light'); pick('System'); assert.ok(!('theme' in root.dataset) && !a.stored.has('theme')); assert.equal(wall(a), darkWall); assert.deepEqual(active(a), ['System']);
  assert.equal(a.exportBuild(), saved);
  const reopened = makeApp({ theme: 'dark', systemDark: false }); assert.equal(wall(reopened), darkWall); assert.deepEqual(active(reopened), ['Dark']);
});
