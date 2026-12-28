const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, SPEED, findButton, rowValue, FREE, FLANGED, near } = require('./helpers/app.cjs');

const bare = { flare: 0, inside: 1, outside: 1, innerStraight: 0, angle: 0, shift: 0 };
// Independent quadrature of (1 / 2πS) ∬∬ dS dS' / |r − r'| using the separation density 4(w − x)(h − y), in polar form.
function pistonEnd(w, h) {
  const n = 20000, corner = Math.atan2(h, w); let sum = 0;
  for (let i = 0; i < n; i++) {
    const t = (i + .5) / n * Math.PI / 2, c = Math.cos(t), s = Math.sin(t), R = t < corner ? w / c : h / s;
    sum += w * h * R - (w * s + h * c) * R ** 2 / 2 + c * s * R ** 3 / 3;
  }
  return 4 * sum * Math.PI / 2 / n / (2 * Math.PI * w * h);
}
test('initial view and estimates initialize', () => {
  const a = makeApp(), m = a.calculate();
  assert.ok(m.volume > 0 && m.fb > 0 && m.le > 0);
  near(m.L, 153);
  assert.ok(a.measure().speakers.length === 2);
});
test('uniform port has analytic effective length and Helmholtz tuning', () => {
  const a = makeApp(), p = a.state.port;
  Object.assign(p, { inside: 1, outside: 1, flare: 0, straight: 100, innerStraight: 0, angle: 0 });
  // Default port protrudes 46 mm from the back, so both ends are free.
  near(a.effective(), 100 + 2 * FREE * p.r);
  const m = a.calculate();
  near(m.fb, 1000 * SPEED / (2 * Math.PI) * Math.sqrt(Math.PI * p.r ** 2 / (m.volume * 1e6 * m.le)));
});
test('flare profiles and frustum volume match boundaries', () => {
  const a = makeApp();
  for (const shape of ['S-curve', 'Exponential', 'Linear']) {
    near(a.profile(0, shape), 0); near(a.profile(1, shape), 1);
  }
  near(a.frustumVolume(2, 2, 5), 20 * Math.PI);
  near(a.frustumVolume(2, 4, 3), 28 * Math.PI);
});
test('bend direction, sign and centerline length', () => {
  const a = makeApp(), p = a.state.port;
  Object.assign(p, { flare: 0, straight: 0, innerStraight: 0, radius: 20, angle: 90, dir: 'Down' });
  near(a.portLength(), 10 * Math.PI);
  const start = a.pathAt(0).p, end = a.pathAt(a.portLength()).p;
  near(end.y, start.y - 20); near(end.z, start.z - 20);
  p.angle = -90;
  near(a.pathAt(a.portLength()).p.y, start.y + 20);
});
test('length target reports infeasible geometry and positive valid result', () => {
  const a = makeApp();
  const result = a.lengthResult();
  assert.ok(result.effective > 0 && result.straight > 0);
  a.state.port.straight = result.straight;
  near(a.calculate().fb, a.state.target, 0.01);
  near(a.calculate().le, result.effective, 0.01);
  a.state.target = 100000;
  assert.ok(a.lengthResult().straight < 0);
});
test('invalid cabinet dimensions do not produce tuning', () => {
  const a = makeApp();
  a.state.box.w = 2 * a.state.box.t;
  assert.ok(Number.isNaN(a.calculate().fb));
  assert.equal(a.lengthResult(), null);
  a.refresh();
});
test('speaker recess collision and separation', () => {
  const a = makeApp(), s = a.state.speakers[0];
  assert.equal(a.speakerDistance({ x: s.x, y: s.h, z: 20 }, s), -1);
  assert.ok(a.speakerDistance({ x: s.x + 200, y: s.h, z: 20 }, s) > 0);
  s.shape = 'Two cylinders';
  assert.equal(a.speakerDistance({ x: s.x, y: s.h, z: 60 }, s), -1);
});
test('peak flow sums only selected speakers in SI units', () => {
  const a = makeApp();
  const [s, other] = a.state.speakers; Object.assign(s, { cone: 100, exc: 10 }); Object.assign(other, { cone: 100, exc: 10, active: false });
  const expected = 2 * Math.PI * 50 * Math.PI * 0.05 ** 2 * 0.01;
  near(a.peakFlow([s, other], 50), expected);
  other.active = true; near(a.peakFlow([s, other], 50), 2 * expected); other.recess = false; near(a.peakFlow([s, other], 50), expected);
  near(a.peakFlow([], 50), 0);
});
test('each flare count reaches the requested tuning', () => {
  const a = makeApp();
  for (const count of [0, 1, 2]) {
    a.state.flareCount = count;
    const result = a.lengthResult();
    assert.ok(result && result.straight >= 0);
    const p = {
      ...a.state.port, straight: result.straight,
      flare: count ? a.state.port.flare : 0,
      inside: count === 2 ? a.state.port.inside : 1,
      outside: count ? a.state.port.outside : 1
    };
    near(a.calculate([p]).fb, a.state.target, 0.01);
  }
});
test('two-cylinder depth controls the step, clearance and displaced volume', () => {
  const a = makeApp(), s = a.state.speakers[0];
  Object.assign(s, { shape: 'Two cylinders', diam: 100, rear: 60, depth: 80, outerDepth: 20 });
  assert.equal(a.speakerRadius(s, 19), 50);
  assert.equal(a.speakerRadius(s, 21), 30);
  assert.equal(a.speakerDistance({ x: s.x + 40, y: s.h, z: 25 }, s), 5);
  const before = a.calculate().volume;
  s.outerDepth = 50;
  near(before - a.calculate().volume, Math.PI * (50 ** 2 - 30 ** 2) * 30 / 1e6);
  assert.equal(a.speakerDistance({ x: s.x + 40, y: s.h, z: 25 }, s), -1);
  s.outerDepth = 0;
  near(a.speakerDistance({ x: s.x + 40, y: s.h, z: 1 }, s), 10);
});
test('unflared length is solved using its own displacement', () => {
  const a = makeApp();
  a.state.flareCount = 2;
  const flared = a.lengthResult();
  a.state.flareCount = 0;
  const plain = a.lengthResult();
  near(flared.without, plain.total, 0.001);
  near(flared.withoutEffective, plain.effective, 0.001);
  const p = { ...a.state.port, flare: 0, inside: 1, outside: 1, straight: plain.straight };
  near(a.calculate([p]).fb, a.state.target, 0.01);
});
test('port displacement includes only the part of a disk inside the cabinet', () => {
  const a = makeApp(), p = a.state.port;
  Object.assign(a.state.box, { w: 100, h: 100, d: 100, t: 10 });
  a.state.speakers = []; a.state.areas = [];
  Object.assign(p, { x: 40, h: 50, shift: 0, r: 10, thick: 1, flare: 0,
    straight: 20, innerStraight: 0, angle: 0 });
  const gross = 80 ** 3 / 1e6;
  const halfDiskVolume = Math.PI * 11 ** 2 / 2 * 10 / 1e6;
  near(a.calculate().volume, gross - halfDiskVolume, halfDiskVolume * 0.002);
});
test('straight sections are checked against cabinet walls', () => {
  const a = makeApp(), p = a.state.port;
  Object.assign(p, { x: 100, h: 200, shift: 0, flare: 0, straight: 100, angle: 0 });
  assert.ok(a.measure().side < 0);
});
test('rear opening remains when the mouth extends beyond the flare length', () => {
  const a = makeApp(), p = a.state.port;
  Object.assign(p, { shift: 80, flare: 20, straight: 100, angle: 0 });
  const opening = a.rearOpening();
  assert.ok(opening);
  near(opening.radius, p.r + p.thick, 0.001);
  p.shift = 500;
  assert.equal(a.rearOpening(), null);
});
test('overlapping recesses do not produce a valid tuning estimate', () => {
  const a = makeApp();
  a.state.speakers.push({ ...a.state.speakers[0] });
  assert.equal(a.obstructionOverlap(), true);
  assert.ok(Number.isNaN(a.calculate().fb));
});
test('end corrections use free and flanged factors at throat area', () => {
  const a = makeApp(), p = a.state.port;
  Object.assign(p, { inside: 1, outside: 1, flare: 0, straight: 100, innerStraight: 0, angle: 0, shift: 0 });
  near(a.effective(), 100 + (FREE + FLANGED) * p.r);
  // Flared: the outside correction is FLANGED·(r·outside) at mouth area, i.e. FLANGED·r/outside at throat area.
  Object.assign(p, { flare: 51, inside: 1.9, outside: 2.5, straight: 51 });
  const flush = a.effective();
  p.shift = 0.001;
  near(flush - a.effective(), (FLANGED - FREE) * p.r / 2.5, 1e-9);
});
test('first pipe resonance uses physical length plus physical end corrections', () => {
  const a = makeApp(), p = a.state.port;
  Object.assign(p, { r: 20, inside: 1, outside: 1, flare: 0, straight: 100, innerStraight: 0, angle: 0, shift: 46 });
  near(a.pipeResonance(), 1000 * SPEED / (2 * (100 + 2 * 0.6133 * 20)), 1e-9); // ≈ 1380.6 Hz
  p.shift = 0;
  near(a.pipeResonance(), 1000 * SPEED / (2 * (100 + 20 * (0.6133 + 0.8488263631567751))), 1e-9);
  Object.assign(p, { flare: 20, inside: 2, outside: 3, straight: 60 });
  near(a.pipeResonance(), 1000 * SPEED / (2 * (100 + 0.6133 * 40 + 0.8488263631567751 * 60)), 1e-9);
});
test('rear recess diameter sets recess volume and cone diameter sets flow only', () => {
  const a = makeApp(), w = a.state.speakers[0], t = a.state.box.t;
  const before = a.calculate().volume;
  w.cone = 130;
  near(a.calculate().volume, before, 1e-12);
  near(a.peakFlow([w], 50), 2 * Math.PI * 50 * Math.PI * 0.065 ** 2 * 0.01);
  // Independent frustum from the inner face (depth t) to depth 80, frame radius 83.5 at depth 0.
  const frustum = rear => { const b = rear / 2, top = 83.5 + (b - 83.5) * t / 80; return Math.PI * (80 - t) * (top * top + top * b + b * b) / 3 / 1e6; };
  w.rear = 100;
  near(a.calculate().volume - before, frustum(112) - frustum(100), 1e-9); // smaller recess, more net volume
});
test('recesses outside the interior invalidate the estimate', () => {
  const a = makeApp(), b = a.state.box;
  a.state.speakers[0].depth = b.d - b.t + 1;
  assert.match(a.geometryError(), /Woofer: recess depth/);
  assert.ok(Number.isNaN(a.calculate().fb));
  a.state.speakers[0].depth = b.d - b.t;
  assert.equal(a.geometryError(), '');
});
test('areas never change volume or tuning, whatever their size, depth or overlap', () => {
  const a = makeApp(), b = a.state.box;
  a.state.areas = []; const plain = a.calculate(), length = a.lengthResult();
  const same = () => { const m = a.calculate(); near(m.volume, plain.volume, 0); near(m.fb, plain.fb, 0); near(a.lengthResult().straight, length.straight, 0); };
  a.state.areas = ['Back', 'Front', 'Left', 'Right', 'Top', 'Bottom'].map(face => ({ name: face, face, u: 0, v: 100, w: 60, h: 60, depth: 90 })); same();
  a.state.areas = [{ name: 'Block', face: 'Back', u: b.w / 2, v: 100, w: 50, h: 50, depth: b.d }, { name: 'Other', face: 'Back', u: b.w / 2, v: 100, w: 50, h: 50, depth: 30 }]; same();
  a.refresh();
  assert.equal(a.geometryError(), '');
  assert.equal(a.skippedHoles.length, 0); // areas do not cut the wall
  assert.equal(a.model.children.filter(o => /^area/.test(o.userData.group || '')).length, 2);
});
test('clearances that target an area still use it', () => {
  const a = makeApp(), p = a.state.port;
  a.state.areas = [{ name: 'Block', face: 'Back', u: 0, v: 200, w: 60, h: 60, depth: 100 }];
  const opening = a.rearOpening();
  near(a.openingToArea(opening, a.state.areas[0]), p.h - 230 - opening.ry, 1e-9);
  assert.ok(a.measure().areas[0] > 0);
  a.state.areas[0].v = p.h;
  assert.equal(a.measure().areas[0], -1);
});
test('area horizontal center is measured as seen from outside each face', () => {
  const a = makeApp(), d = a.state.box.d;
  const bounds = face => a.areaBounds({ face, u: 50, v: 100, w: 40, h: 20, depth: 10 });
  assert.deepEqual([bounds('Back').lo[0], bounds('Back').hi[0]], [-70, -30]);
  assert.deepEqual([bounds('Front').lo[0], bounds('Front').hi[0]], [30, 70]);
  assert.deepEqual([bounds('Left').lo[2], bounds('Left').hi[2]], [d / 2 - 70, d / 2 - 30]);
  assert.deepEqual([bounds('Right').lo[2], bounds('Right').hi[2]], [d / 2 + 30, d / 2 + 70]);
});
test('back-hole edge clearance is measured to the inside walls', () => {
  const a = makeApp(), b = a.state.box, o = a.rearOpening();
  const expected = Math.min(b.w / 2 - b.t - Math.abs(o.x) - o.radius, o.y - b.t - o.radius, b.h - b.t - o.y - o.radius);
  assert.equal(rowValue(a.document.getElementById('clearances'), 'Back-hole edge to inside walls'), expected.toFixed(1) + ' mm');
  a.state.port.x = b.w / 2 - b.t - o.radius + 1; // hole crosses into the side wall
  a.refresh();
  assert.ok(a.skippedHoles.includes('Port opening'));
});
test('outside mouth is flanged only at or within the back panel', () => {
  const a = makeApp(), p = a.state.port, t = a.state.box.t;
  Object.assign(p, { inside: 1, outside: 1, flare: 0, straight: 100, innerStraight: 0, angle: 0 });
  p.shift = -t; near(a.effective(), 100 + (FREE + FLANGED) * p.r);
  p.shift = -t - 1; near(a.effective(), 100 + 2 * FREE * p.r);
});
test('port conductances add: identical ports multiply area, unequal ports share flow by A / Le', () => {
  const a = makeApp(); a.state.speakers = [];
  Object.assign(a.state.port, bare, { x: -60, h: 200, r: 15, straight: 120 });
  const one = a.calculate(), le = 120 + (FREE + FLANGED) * 15, A = Math.PI * 225, envelope = Math.PI * 19 ** 2 * (120 - 13) / 1e6;
  near(one.fb, 1000 * SPEED / (2 * Math.PI) * Math.sqrt(A / le / (one.volume * 1e6)), 1e-9);
  a.state.ports.push({ ...a.state.port, name: 'Port 2', x: 60 });
  const two = a.calculate();
  near(one.volume - two.volume, envelope, 1e-9);
  near(two.fb, 1000 * SPEED / (2 * Math.PI) * Math.sqrt(2 * A / le / (two.volume * 1e6)), 1e-9);
  a.state.ports[1].r = 10; a.state.ports[1].straight = 60;
  const mixed = a.calculate(), g1 = A / le, g2 = Math.PI * 100 / (60 + (FREE + FLANGED) * 10);
  near(mixed.conductance, g1 + g2, 1e-9);
  near(mixed.fb, 1000 * SPEED / (2 * Math.PI) * Math.sqrt((g1 + g2) / (mixed.volume * 1e6)), 1e-9);
});
test('the length solver tunes several ports together', () => {
  const a = makeApp(); a.state.speakers = [];
  Object.assign(a.state.port, { x: -50, h: 200, r: 15, flare: 20, inside: 1.3, outside: 1.3 });
  a.state.ports.push({ ...a.state.port, name: 'Port 2', x: 50, section: 'Rectangular', rw: 40, rh: 15 });
  const result = a.lengthResult(); assert.ok(result.straight > 0);
  a.state.ports.forEach(p => p.straight = result.straight);
  near(a.calculate().fb, a.state.target, 1e-6);
});
test('rectangular end correction equals the baffled piston integral', () => {
  const a = makeApp();
  for (const [rw, rh] of [[50, 50], [60, 22], [150, 15], [12, 90]]) {
    const p = { section: 'Rectangular', rw, rh };
    near(a.endLength(p, true), pistonEnd(rw, rh), 1e-5);
    near(a.endLength(p, false) / a.endLength(p, true), FREE / FLANGED, 1e-12);
  }
  near(a.endLength({ section: 'Rectangular', rw: 1, rh: 1 }, true), 0.473201, 1e-6);
});
test('rectangular port area, displacement, bend orientation and opening', () => {
  const a = makeApp(), p = a.state.port, t = a.state.box.t; a.state.speakers = [];
  const gross = a.calculate([{ ...p, ...bare, straight: 0.001 }]).volume;
  Object.assign(p, bare, { section: 'Rectangular', rw: 80, rh: 20, thick: 3, straight: 100, h: 200 });
  near(a.throatArea(p), 1600);
  near(gross - a.calculate().volume, 86 * 26 * (100 - t) / 1e6, 1e-5);
  const o = a.rearOpening(); assert.deepEqual([o.rx, o.ry, o.circle], [43, 13, false]);
  near(a.measure().side, a.state.box.w / 2 - t - 43, 1e-9);
  near(a.measure().ceiling, a.state.box.h - t - 213, 1e-9);
  // Width stays horizontal through a downward bend, so the side clearance does not change.
  Object.assign(p, { angle: 90, radius: 40, straight: 40, dir: 'Down' }); near(a.measure().side, a.state.box.w / 2 - t - 43, 1e-9);
  p.dir = 'Left'; near(a.measure().ceiling, a.state.box.h - t - 213, 1e-9);
  a.refresh();
});
test('gap between ports is the distance between their outer walls', () => {
  const a = makeApp(), p = { ...a.state.port, ...bare, h: 200, r: 10, thick: 2, straight: 100, x: 0 }, rect = { ...p, section: 'Rectangular', rw: 30, rh: 10 };
  near(a.portGap(p, { ...p, x: 40 }), 40 - 24, 1e-9);
  near(a.portGap(rect, { ...rect, x: 50 }), 50 - 34, 1e-9);
  near(a.portGap(rect, { ...rect, x: 44, h: 230 }), Math.hypot(10, 16), 1e-9);
  assert.equal(a.portGap(p, { ...p, x: 20 }), -1);
  assert.equal(a.portGap({ ...p, r: 4 }, p), -1); // nested
  assert.equal(a.portGap(p, { ...rect, x: 20 }), -1);
});
test('adding a port copies the selected one without overlap where it fits, and removal keeps a valid selection', () => {
  const a = makeApp(); Object.assign(a.state.port, { r: 15, flare: 0 });
  a.addPort();
  assert.equal(a.state.ports.length, 2); assert.equal(a.state.activePort, 1);
  assert.ok(a.portGap(...a.state.ports) >= 0);
  findButton(a.document.getElementById('geometry'), 'Remove Port 2').onclick();
  assert.equal(a.state.ports.length, 1); assert.equal(a.state.activePort, 0);
});
