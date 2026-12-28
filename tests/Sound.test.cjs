const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, SPEED, findButton, near, solveFlow, airflowButton, soundRoom } = require('./helpers/app.cjs');

test('sound spreads at the speed of sound with the free-field pressure', () => {
  const a = soundRoom({ w: 5000, l: 5000, h: 5000, x: 2500, z: 1500, y: 2300 }), s = a.sound, g = s.grid; s.sources.length = 1; s.sources[0].cell = g.at(...g.axes.map(x => x.n >> 1));
  s.signal = 'Pulse'; s.frequency = 150; a.clearSound(); const c = g.axes.map(x => x.center[x.n >> 1]), D = s.sources[0].volume, w = Math.PI * 150;
  for (const R of [1, 1.6]) {
    a.clearSound(); const seen = [], want = [];
    while (s.time < .0122) { // the first echo arrives after this
      a.stepSound(); seen.push(a.sampleRoom(g, s.now, c[0] + R, c[1], c[2])); const u = s.time - s.dt - R / SPEED - 1.1 / 150; // the field lags the signal by one step
      want.push(1.2 * D / (4 * Math.PI * R) * (4 * w ** 4 * u * u - 2 * w * w) * Math.exp(-w * w * u * u)); // ρ D″(t − R/c) / 4πR
    }
    const top = Math.max(...want.map(Math.abs)); near(Math.max(...seen.map((v, i) => Math.abs(v - want[i]))) / top, 0, .12);
  }
});
test('sound energy holds in a rigid room, decays with absorption and stays out of obstructions', () => {
  const energy = a => { const { now, before, grid: g, dt } = a.sound; let sum = 0; for (let n = g.start; n < g.end; n++) { sum += g.volume[n] * ((now[n] - before[n]) / dt / SPEED) ** 2; g.link.forEach((l, k) => sum += l[n] * (now[n + g.stride[k]] - now[n]) * (before[n + g.stride[k]] - before[n])); } return sum; };
  const ring = (absorb, furniture = []) => { const a = soundRoom({ absorb }); a.state.furniture = furniture.map(f => ({ ...a.newItem(), ...f })); a.refresh(); a.sound.signal = 'Pulse'; a.clearSound(); while (a.sound.time < .04) a.stepSound(); a.sound.sources = []; const start = energy(a); for (let i = 0; i < 600; i++) a.stepSound(); return [a, energy(a) / start]; };
  near(ring(0)[1], 1, .01); const bare = ring(10)[1], soft = ring(40)[1]; assert.ok(bare < .95 && soft < bare);
  const [a, kept] = ring(0, [{ name: 'Table', w: 1400, l: 800, h: 40, y: 710, x: 1500, z: 2500, absorb: 0 }, { w: 800, l: 800, h: 900, x: 600, z: 3300, absorb: 0 }]); near(kept, 1, .01);
  const g = a.sound.grid; let inside = 0; for (let n = g.start; n < g.end; n++) if (g.solid[n]) { inside++; assert.equal(a.sound.now[n], 0); } assert.ok(inside > 50);
  const [i, k] = [1.5, 2.5].map((x, n) => g.axes[2 * n].center.findIndex(c => c >= x)), j = g.axes[1].nearest(.73); assert.equal(g.link[1][g.at(i, j - 1, k)], 0); assert.ok(g.link[1][g.at(1, j - 1, 1)] > 0); // only the tabletop is closed
});
test('the sound view toggles from the room inputs, follows edits and keeps its controls to itself', () => {
  const a = makeApp(), room = a.document.getElementById('room'), legend = a.document.getElementById('soundLegend'), button = () => room.children.find(c => c.show); assert.equal(button(), undefined);
  const toggle = room.children[0].children[0]; toggle.checked = true; toggle.onchange(); solveFlow(a); const saved = a.exportBuild(); assert.ok(legend.hidden && a.flow.view.running);
  button().onclick(); assert.ok(a.sound.running && !legend.hidden && !a.flow.view.on && !a.flow.view.running && a.soundSlices[0].mesh.visible && !a.soundSlices[1].mesh.visible); assert.equal(a.exportBuild(), saved);
  a.sound.last = 0; a.advanceSound(50); assert.ok(a.sound.time > 0 && a.sound.panel.readout.textContent); const { time, now } = a.sound; a.refresh(); assert.ok(a.sound.time === time && a.sound.now === now); // unrelated edits keep the waves
  a.state.simulation.voltage = 5; a.refresh(); assert.equal(a.sound.time, 0); a.advanceSound(100); const started = a.sound.time; assert.ok(started > 0); // a new source starts over
  findButton(legend, 'Pause').onclick(); a.advanceSound(500); assert.equal(a.sound.time, started); findButton(legend, 'Step').onclick(); assert.ok(a.sound.time > started); findButton(legend, 'Play').onclick();
  const pitch = legend.children[1].children.at(-1).children[1].children[1].children[2]; pitch.value = '90'; pitch.oninput(); assert.ok(a.sound.frequency === 90 && a.sound.time === 0); // a new tone starts in a silent room
  findButton(legend, 'Loudness').onclick(); assert.equal(a.soundSlices[0].mesh.material.uniforms.loud.value, 1); findButton(legend, 'Pulse').onclick(); assert.equal(a.sound.time, 0);
  findButton(legend, 'Reset').onclick(); assert.ok(a.sound.view === 'Pressure' && a.sound.signal === 'Tone');
  a.state.speakers[0].active = false; a.refresh(); assert.ok(!a.sound.running && !a.soundSlices[0].mesh.visible); assert.match(legend.children[0].textContent, /No speaker drives the box/); a.state.speakers[0].active = true;
  a.state.room.x = 10; a.refresh(); assert.match(legend.children[0].textContent, /left wall/); a.state.room.x = 1200; a.refresh(); assert.ok(a.sound.running);
  airflowButton(a).onclick(); assert.ok(a.flow.view.on && !a.sound.on && legend.hidden); button().onclick(); toggle.checked = false; toggle.onchange(); assert.ok(!a.sound.on && legend.hidden && !a.sound.running);
});
