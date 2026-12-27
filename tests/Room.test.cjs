const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, SPEED, findButton, rowValue, near } = require('./helpers/app.cjs');

test('room off leaves every result unchanged', () => {
  const a = makeApp(), before = a.calculate();
  Object.assign(a.state.room, { x: 200, z: 170 });
  assert.equal(a.roomEnd(a.state.port), 0); assert.deepEqual(a.calculate(), before);
  assert.equal(a.document.getElementById('roomResults').hidden, true);
});
test('room clearances follow location and rotation', () => {
  const a = makeApp(), r = a.state.room, b = a.state.box, p = a.state.port; r.on = true; a.refresh();
  let g = a.cabinetGaps();
  near(g.left.gap, r.x - b.w / 2); near(g.right.gap, r.w - r.x - b.w / 2); near(g.behind.gap, r.z - b.d / 2); near(g.ahead.gap, r.l - r.z - b.d / 2);
  near(g.floor.gap, r.y); near(g.ceiling.gap, r.h - r.y - b.h); near(a.mouthGap(p), r.z - b.d / 2 - p.shift);
  r.turn = 90; g = a.cabinetGaps(); // front faces the right wall, port the left wall
  near(g.left.gap, r.x - b.d / 2, 1e-9); near(g.behind.gap, r.z - b.w / 2, 1e-9); near(a.mouthGap(p), r.x - b.d / 2 - p.shift, 1e-9);
  r.turn = 45; near(a.cabinetGaps().behind.gap, r.z - (b.w + b.d) / 2 / Math.SQRT2, 1e-9);
  r.turn = 0; r.x = 50; assert.match(a.roomError(), /left wall/);
  r.x = 1200; r.z = b.d / 2 + 20; assert.match(a.roomError(), /outside mouth/);
  a.refresh();
});
test('walls add image terms to the effective length and lower the tuning', () => {
  const a = makeApp(), r = a.state.room, p = a.state.port, open = a.calculate(); r.on = true;
  Object.assign(r, { x: 300, z: 113.5 + 46 + 100, y: 0 });
  const [x, y, z] = [300, 321, 100], images = [x, y, z, Math.hypot(x, y), Math.hypot(x, z), Math.hypot(y, z), Math.hypot(x, y, z)].map(d => 2 * d);
  const extra = Math.PI * p.r ** 2 * images.reduce((s, R) => s + 1 / (4 * Math.PI * R), 0);
  near(a.effective(), open.le + extra, 1e-9);
  near(a.calculate().fb, open.fb * Math.sqrt(open.le / (open.le + extra)), 1e-9);
});
test('boundary gain and room modes match known values', () => {
  const a = makeApp(), r = a.state.room; Object.assign(r, { on: true, w: 4000, l: 5000, h: 2500 });
  near(a.boundaryGain([1e-3], 20), 10 * Math.log10(2), 1e-6); // against one wall: +3 dB
  near(a.boundaryGain(Array(7).fill(1e-3), 20), 10 * Math.log10(8), 1e-6); // in a corner: +9 dB
  near(a.boundaryGain([1000], SPEED / 2), 0, 1e-9); // sin(kR) = 0 at R = half a wavelength
  near(a.nearestMode(34).f, SPEED / 10, 1e-9); assert.deepEqual(Array.from(a.nearestMode(34).n), [0, 0, 1]);
  near(a.nearestMode(55).f, SPEED / 2 * Math.hypot(1 / 4, 1 / 5), 1e-9);
});
test('obstruction images match a direct integral and approach a wall', () => {
  const a = makeApp(); Object.assign(a.state.room, { on: true, w: 9000, l: 9000, h: 9000, x: 4000, z: 4000, y: 3000 }); const mouth = a.mouthPoint(a.state.port), q = a.toRoom(mouth);
  a.state.furniture = [{ ...a.newItem(), w: 700, h: 500, l: 100, x: q.x + 150, y: q.y - 100, z: q.z - 170 }]; // front face 120 mm behind the mouth
  let sum = 0; const n = 400; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = -200 + 700 * (i + .5) / n, y = -100 + 500 * (j + .5) / n; sum += 120 / (x * x + y * y + 120 * 120) ** 2 * 700 * 500 / n / n; }
  near(a.itemImages(mouth) * 8 * Math.PI ** 2 / sum, 1, 1e-4);
  Object.assign(a.state.furniture[0], { w: 1e7, h: 1e7, x: q.x, y: q.y - 5e6 }); near(a.itemImages(mouth) * 4 * Math.PI * 240, 1, 1e-3);
});
test('obstructions change the mouth gap, clearances, tuning, air volume and decay time', () => {
  const a = makeApp(), r = a.state.room, p = a.state.port; Object.assign(r, { on: true, x: 2000, z: 2000, y: 500 }); const open = a.calculate().fb, wall = a.mouthGap(p), decay = a.decayTime(), q = a.toRoom(a.mouthPoint(p));
  const f = { ...a.newItem(), w: 800, l: 400, h: 1500, x: q.x, z: q.z - 260 }; a.state.furniture = [f];
  near(a.mouthGap(p), 60, 1e-9); assert.equal(a.mouthHit(p).name, 'Box'); assert.ok(wall > 1000 && a.calculate().fb < open); assert.equal(a.roomError(), '');
  near(a.itemGap(f), 46 + 60, 1e-9); r.turn = 90; assert.ok(a.mouthGap(p) > 1000); r.turn = 0;
  near(a.itemVolume(), 800 * 400 * 1500); a.state.furniture.push({ ...f }); near(a.itemVolume(), 800 * 400 * 1500); a.state.furniture.pop();
  f.absorb = 80; assert.ok(a.decayTime() < decay);
  f.z = q.z - 190; assert.match(a.roomError(), /outside mouth/); f.z = 2000; assert.match(a.roomError(), /cabinet passes through Box/); f.z = 100; assert.match(a.roomError(), /Box reaches outside/);
  Object.assign(f, { z: 2000, y: 0, h: 500 }); assert.equal(a.roomError(), ''); near(a.itemGap(f), 0); // the speaker may stand on it
  a.state.furniture = []; r.w = 4000; r.l = 5000; r.h = 2500; near(a.decayTime(), .161 * 50 / 8.5, 1e-9); // Sabine: 50 m³, 85 m², 10%
});
test('room modes with obstructions match rooms with an exact answer', () => {
  const a = makeApp(), r = a.state.room; Object.assign(r, { on: true, w: 4000, l: 5000, h: 2400 }); const empty = a.furnishedModes(90);
  empty.modes.forEach(m => near(m.f, SPEED / 2 * Math.hypot(m.n[0] / 4, m.n[1] / 2.4, m.n[2] / 5), 2e-3));
  // A block filling one end leaves a room 4 m long.
  a.state.furniture = [{ ...a.newItem(), w: 4000, h: 2400, l: 1000, x: 2000, z: 500 }]; const short = a.furnishedModes(90), exact = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) for (let z = 0; z < 5; z++) exact.push(SPEED / 2 * Math.hypot(x / 4, y / 2.4, z / 4));
  exact.sort((p, q) => p - q); short.modes.slice(0, 5).forEach((m, i) => near(m.f / exact[i + 1], 1, .006));
  // A small rigid block lowers a mode where the air moves and raises it where the pressure peaks.
  const box = a.state.furniture[0] = { ...a.newItem(), w: 1000, h: 1000, l: 600, x: 2000, z: 2500 }; assert.ok(a.furnishedModes(90).axial[2] < 34.2); box.z = 300; assert.ok(a.furnishedModes(90).axial[2] > 34.3);
});
test('partitions, wall linings and tight rooms are handled', () => {
  const a = makeApp(), r = a.state.room; r.on = true; a.state.furniture = [{ ...a.newItem(), w: 4000, h: 2400, l: 20, x: 2000, z: 3500 }]; // seals off two rooms, 3.5 m and 1.5 m long
  const split = a.furnishedModes(90); assert.ok(split.modes.every(m => m.f > 30)); near(split.axial[0], 42.875, .3); assert.ok(split.modes.some(m => Math.abs(m.f - 49) < .3));
  // A rug absorbs over its own area in place of the floor, once even when doubled.
  const total = () => { let s = 0; for (const x of a.sound.grid.loss) s += x; return s; }; r.absorb = 0; a.state.furniture = []; a.sound.on = true; a.refresh(); assert.equal(total(), 0);
  a.state.furniture = [{ ...a.newItem(), w: 2000, l: 3000, h: 20, x: 2500, z: 3000, absorb: 50 }]; a.refresh(); const one = total(); assert.ok(one > .3); a.state.furniture.push({ ...a.state.furniture[0] }); a.refresh(); near(total(), one);
  a.state.furniture = []; Object.assign(a.state.box, { w: 490, h: 490, d: 470 }); Object.assign(r, { w: 500, l: 500, h: 500, x: 250, z: 250, y: 0 }); a.state.port.shift = 5; a.refresh();
  assert.equal(a.roomError(), ''); assert.ok(!a.sound.running); assert.match(a.document.getElementById('soundLegend').children[0].textContent, /too little open air/);
});
test('obstructions are added, edited, removed and saved, and old build files still load', () => {
  const a = makeApp(), room = a.document.getElementById('room'); a.state.room.on = true; a.rebuildInputs(); a.refresh(); const out = a.document.getElementById('roomOut'), empty = rowValue(out, 'Length');
  for (const kind of ['Sofa', 'Table', 'Bookcase', 'Bed', 'Box', 'Box']) findButton(room, '+ ' + kind).onclick(); assert.equal(a.roomError(), ''); assert.deepEqual(Array.from(a.state.furniture, f => f.name).slice(-2), ['Box', 'Box 2']);
  a.state.furniture.forEach((f, i) => a.state.furniture.slice(0, i).forEach(o => assert.ok(Math.abs(o.x - f.x) >= (o.w + f.w) / 2 || Math.abs(o.z - f.z) >= (o.l + f.l) / 2, f.name + ' overlaps ' + o.name)));
  assert.notEqual(rowValue(out, 'Length'), empty); assert.match(rowValue(out, 'Length'), /34 empty/); assert.ok(rowValue(out, 'Sofa'));
  a.state.furniture[0].w += 100; a.refresh(true); assert.match(rowValue(out, 'Length'), /Updates when/); a.refresh(); assert.match(rowValue(out, 'Length'), /empty/);
  const text = a.exportBuild(), b = makeApp(); b.importBuild(text); assert.equal(b.exportBuild(), text); assert.equal(b.state.furniture.length, 6);
  const old = JSON.parse(text); delete old.state.furniture; delete old.state.room.absorb; b.importBuild(JSON.stringify(old)); assert.equal(b.state.furniture.length, 0); assert.equal(b.state.room.absorb, 10);
  old.state.furniture = [{ name: 'x' }]; assert.throws(() => b.importBuild(JSON.stringify(old)), /furniture 1 › w is missing/);
  const slider = () => room.children.flatMap(c => c.children || []).find(c => c.children?.[0]?.textContent === 'From left wall (mm)').children[1]; a.state.room.w = 8000; a.refresh(); assert.equal(slider().max, 8000); a.state.room.w = 4000; a.refresh();
  while (a.state.furniture.length) findButton(room, 'Remove obstruction').onclick(); assert.equal(rowValue(out, 'Length'), empty);
  Object.assign(a.state.room, { w: 600, l: 600, h: 500 }); a.addItem('Bed'); assert.ok(a.state.furniture[0].w <= 600 && a.state.furniture[0].l <= 600);
});
