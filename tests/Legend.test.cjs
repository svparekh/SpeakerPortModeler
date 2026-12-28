/* The legend of the 3D view lists what is visible, and follows every switch. */
const test = require('node:test'), assert = require('node:assert/strict'), { makeApp, solveFlow, flat, textOf, airflowButton } = require('./helpers/app.cjs');
const names = a => { a.showLegend(); const list = a.document.getElementById('modelLegend'), rows = list.hidden ? [] : list.children.map(r => r.children[1].textContent); return rows.map(n => /Noise/.test(n) ? 'noise' : /Air speed/.test(n) ? 'speed' : /recess/.test(n) ? 'recess' : 'edges').join(' '); };
const toggle = (a, id, label, on) => { const row = flat(a.document.getElementById(id)).find(e => e.children?.[1]?.textContent === label), box = row.children[0]; box.checked = on; box.onchange(); };
test('entries come and go with what is shown on the model', () => {
  const a = makeApp(); assert.equal(names(a), 'recess'); solveFlow(a, 20); assert.equal(names(a), 'noise recess'); assert.match(textOf(a.document.getElementById('modelLegend')), /stronger color means louder/);
  toggle(a, 'noiseOut', 'Show where the noise arises on the model', false); assert.equal(names(a), 'recess'); toggle(a, 'noiseOut', 'Show where the noise arises on the model', true); toggle(a, 'velocity', 'Show air speed on the model', true); assert.equal(names(a), 'noise speed recess');
  airflowButton(a).onclick(); assert.equal(names(a), 'recess'); airflowButton(a).onclick(); assert.equal(names(a), 'noise speed recess');
  for (const s of a.state.speakers) s.outline = false; a.refresh(); assert.equal(names(a), 'noise speed'); a.state.speakers[0].outline = true; a.state.speakers[0].recess = false; a.refresh(); assert.ok(!names(a).includes('recess'));
});
test('an outdated solution leaves no noise entry', () => {
  const a = makeApp(); solveFlow(a, 20); a.state.port.r += 1; a.refresh(); assert.ok(a.flow.view.stale); assert.equal(names(a), 'recess');
});
test('noise bands are cut by the slice planes and keep the color of the legend', () => {
  const a = makeApp(); solveFlow(a, 20); names(a); const [band] = a.noiseView.group.children, swatch = a.document.getElementById('modelLegend').children[0].children[0].children[0].style.color; assert.equal(band.material.clippingPlanes, a.planes); assert.equal(band.material.toneMapped, false); assert.equal('#' + band.material.color.clone().convertLinearToSRGB().getHexString(), swatch);
});
