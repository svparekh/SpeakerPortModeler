/* The drawn drivers: everything inside the recess at full travel, over shapes and extreme sizes, and the choice between cone and dome. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, near } = require('./helpers/app.cjs');
const base = { name: 'Woofer', diam: 167, cone: 112, rear: 112, exc: 10, depth: 80, outerDepth: 40, shape: 'Trapezoid', style: 'Automatic', recess: true, active: true };
const count = a => a.model.children.reduce((n, o) => n + (o.geometry?.index?.count ?? 0) / 3, 0);
/* Farthest that a drawn vertex behind the baffle lies outside the recess, and behind it, in mm. */
function outside(a, s, moving) {
  const only = moving && new Set(a.coneParts.map(c => c.mesh));
  let worst = -Infinity; const faint = o => Array.isArray(o.material); // the see-through recess
  for (const o of a.model.children) {
    if (o.layers.mask !== 2 || !o.isMesh || faint(o) || (only && !only.has(o))) continue; o.updateMatrixWorld(true); const at = o.geometry.getAttribute('position').array, m = o.matrixWorld.elements;
    for (let i = 0; i < at.length; i += 3) { const [x, y, d] = [0, 1, 2].map(k => m[k] * at[i] + m[4 + k] * at[i + 1] + m[8 + k] * at[i + 2] + m[12 + k]).map((v, k) => k === 0 ? v - s.x : k === 1 ? v - s.h : -v), r = Math.sqrt(x * x + y * y); if (!Number.isFinite(d + r)) return NaN; if (d > 1e-4) worst = Math.max(worst, d - s.depth, r - Math.max(a.speakerRadius(s, Math.min(d, s.depth)), 0)); else worst = Math.max(worst, r - s.diam / 2); }
  }
  return worst;
}
test('nothing leaves the recess, at rest and at full travel both ways', () => {
  const a = makeApp(), [s] = a.state.speakers; a.state.speakers.length = 1; a.state.ports.length = 1; a.state.areas = []; Object.assign(a.state.box, { w: 700, h: 700, d: 600 }); Object.assign(a.state.port, { h: 650, x: 250 }); s.h = 300; s.x = 0; let most = 0;
  for (const shape of ['Trapezoid', 'Two cylinders', 'Cylinder']) for (const [diam, cone, rear] of [[167, 112, 112], [400, 330, 180], [100, 67, 67], [40, 25, 20], [167, 160, 60], [120, 90, 200], [20, 8, 6]]) for (const depth of [1, 6, 20, 80, 200]) for (const exc of [0, 3, 25]) for (const style of ['Cone', 'Dome']) {
    Object.assign(s, base, { shape, diam, cone, rear, depth, outerDepth: depth * .3, exc, style, x: 0, h: 300 }); a.model.children.length = 0; a.coneParts.length = 0; a.drawSpeaker(s, 0);
    for (const at of [0, 1, -1]) { a.moveCones(at); const [name, off] = [[shape, diam, cone, rear, depth, exc, style, at].join(), outside(a, s, at !== 0)]; assert.ok(off < .02, name + ': ' + off); } most = Math.max(most, count(a));
  }
  assert.ok(most < 60000, 'triangles ' + most);
});
test('the driver keeps the true travel when there is room, and motor and coil go when there is none', () => {
  const a = makeApp(), [s] = a.state.speakers, shape = change => a.driverShape(Object.assign(s, base, change)); assert.ok(shape({}).limit >= 10); const full = shape({}).motor; assert.ok(full.thick > 25); assert.ok(shape({ depth: 45 }).motor.thick < full.thick); assert.equal(shape({ depth: 15 }).motor, null);
  s.depth = 80; a.refresh(); const cone = a.coneParts.find(c => c.speaker === s && !c.base); a.moveCones(.5); near(cone.mesh.position.z, -5, 1e-9); a.moveCones(-1); near(cone.mesh.position.z, 10, 1e-9);
});
test('automatic picks a dome by name or size, and both the style and the outline are saved', () => {
  const a = makeApp(), dome = (name, cone, style = 'Automatic') => a.driverShape({ ...base, driver: {}, name, cone, style }).dome; assert.ok(dome('Super Tweeter', 70)); assert.ok(dome('High', 39)); assert.ok(!dome('Woofer', 40)); assert.ok(!dome('Tweeter', 30, 'Cone')); assert.ok(dome('Woofer', 200, 'Dome'));
  const [s] = a.state.speakers, faint = () => a.model.children.filter(o => o.isMesh && o.material[0]?.opacity === .16).length; a.refresh(); const before = faint(); s.outline = false; s.style = 'Dome'; a.refresh(); assert.equal(faint(), before / 2); const volume = a.calculate().volume;
  const b = makeApp(); b.importBuild(a.exportBuild()); assert.equal(b.state.speakers[0].style, 'Dome'); assert.equal(b.state.speakers[0].outline, false); near(b.calculate().volume, volume, 1e-12); s.outline = true; near(a.calculate().volume, volume, 1e-12);
});
test('the drawn driver fills every shape of recess: the motor its back, the body its slope or both cylinders', () => {
  const a = makeApp(), [s] = a.state.speakers;
  for (const shape of ['Trapezoid', 'Two cylinders', 'Cylinder']) for (const [diam, cone, rear, depth, outerDepth, style] of [[156, 109.4, 109.4, 81, 40, 'Cone'], [104.7, 29, 73, 44.4, 13, 'Dome']]) {
    Object.assign(s, base, { shape, diam, cone, rear, depth, outerDepth, style, exc: 3 }); const { motor, housing } = a.driverShape(s), back = shape === 'Cylinder' ? diam / 2 : rear / 2, name = shape + style;
    assert.ok(motor.wide > back - 2 && motor.wide < back, name + ' motor ' + motor.wide); near(motor.plate + motor.thick, depth - 1, 1e-9); near(housing[0][0], diam / 2 - 1, 1e-9);
    for (const [r, d] of housing) assert.ok(r < a.speakerRadius(s, d) && r > a.speakerRadius(s, d) - 1.01 - (shape === 'Two cylinders' ? (diam - rear) / 2 : 0), name);
    if (shape === 'Two cylinders') { assert.deepEqual(Array.from(housing, p => p[0]), [diam / 2 - 1, diam / 2 - 1, rear / 2 - 1, rear / 2 - 1]); near(housing[1][1], outerDepth - 1, 1e-9); }
  }
});
test('the recess sets volume, clearance and the solver case, whatever is drawn and also with a sealed back', () => {
  const a = makeApp(), [s, other] = a.state.speakers, t = a.state.box.t; for (const x of [s, other]) Object.assign(x.driver, a.SPM.simulation.example); const cone = (r, R, h) => Math.PI * h * (r * r + r * R + R * R) / 3e6; other.depth = 0; Object.assign(s, { diam: 150, rear: 100, depth: 80, outerDepth: 30, h: 250 }); // L
  const at = k => 75 - 25 * k / 80, byHand = { Trapezoid: cone(at(t), 50, 80 - t), 'Two cylinders': Math.PI * (75 ** 2 * (30 - t) + 50 ** 2 * 50) / 1e6, Cylinder: Math.PI * 75 ** 2 * (80 - t) / 1e6 };
  const facts = () => JSON.stringify([a.calculate().volume, a.state.ports.map(p => a.measure(p).speakers), a.flowProblem(10).spec.recesses, a.flowProblem(10).spec.solids]);
  for (const [shape, taken] of Object.entries(byHand)) {
    s.shape = shape; s.recess = false; const empty = a.calculate().volume; s.recess = true; near(empty - a.calculate().volume, taken, 1e-9); const before = facts();
    for (const change of [{ style: 'Dome' }, { style: 'Cone' }, { outline: false }, { active: true, sealed: false }]) { const was = Object.fromEntries(Object.keys(change).map(k => [k, s[k]])); Object.assign(s, change); a.refresh(); assert.equal(facts(), before, shape + ' ' + JSON.stringify(change)); Object.assign(s, was); }
    // A sealed back: only its cone leaves the solver's case.
    other.active = true; Object.assign(s, { active: false, sealed: true }); a.refresh(); assert.equal(facts(), before); assert.equal(a.flowProblem(10).spec.cones.length, 1); assert.equal(a.flowProblem(10).spec.cones[0].h, other.h); Object.assign(s, { active: true, sealed: false }); other.active = false;
    s.depth += 10; assert.notEqual(facts(), before); s.depth -= 10;
  }
});
