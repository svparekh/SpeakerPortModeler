const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const three = require('../assets/vendor/three/three.min.js');

const script = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');


class Element {
  constructor() { this.children = []; this.style = {}; this.parentElement = this; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  // Keeps every listener, like a real element; calling el.on<name>() dispatches to all of them in order.
  addEventListener(name, callback) {
    const list = (this.listeners ||= {})[name] ||= []; list.push(callback);
    this['on' + name] = (...args) => list.forEach(f => f(...args));
  }
  setAttribute() { }
  reportValidity() { return true; } checkValidity() { return true; }
  getBoundingClientRect() { return { width: 800, height: 600 }; }
  getContext() { return { fillRect() { }, beginPath() { }, moveTo() { }, lineTo() { }, stroke() { } }; }
}
function makeApp() {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    createElement() { return new Element(); }
  };
  class Renderer {
    constructor() { this.state = { buffers: { stencil: { setMask() { } } } }; }
    setPixelRatio() { } setSize() { } setClearColor() { } render() { } clear() { } clearStencil() { }
  }
  class Controls {
    constructor() { this.target = new three.Vector3(); }
    update() { } addEventListener() { }
  }
  const THREE = {
    ...three, WebGLRenderer: Renderer, OrbitControls: Controls,
    STLLoader: class { parse() { return new three.BoxGeometry(2, 4, 6).translate(8, 9, 10); } }
  };
  const listeners = {}, frames = [];
  const context = {
    document, THREE, devicePixelRatio: 1, addEventListener(name, callback) { listeners[name] = callback; },
    ResizeObserver: class { observe() { } },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
    cancelAnimationFrame(id) { frames[id - 1] = null; },
    getComputedStyle() { return { getPropertyValue() { return '#ffffff'; } }; }
  };
  const start = 'rebuildInputs(); resize(); buildViews(); refresh(); loop();';
  const instrumented = script.replace(start,
    'globalThis.api={state,calculate,effective,portLength,radiusAt,profile,pathAt,ringAt,frustumVolume,peakFlow,lengthResult,speakerDistance,speakerRadius,speakerProfile,areaBounds,measure,refresh,rebuildInputs,model,planes,sectionMats,wallMat,panelMat,document,portSliceArea,rearOpening,obstructionOverlap,meshCrosses,meshPrepare,pipeResonance,geometryError,get skippedHoles(){return skippedHoles;}}; ' + start);
  assert.notEqual(instrumented, script);
  vm.runInNewContext(instrumented, context, { filename: 'assets/js/app.js' });
  context.api.listeners = listeners;
  // Runs queued animation frames other than the render loop.
  context.api.flushFrames = () => frames.splice(0).forEach(f => { if (f && f.name !== 'loop') f(); });
  return context.api;
}
/* Test helpers for the mock DOM: find a labelled field's input, a button, or a results row value. */
function fieldInput(container, label) {
  return container.children.find(row => row.children?.[0]?.textContent === label).children.at(-1);
}
function findButton(container, label) {
  for (const child of container.children) {
    if (child.textContent === label && child.onclick) return child;
    const found = child.children && findButton(child, label);
    if (found) return found;
  }
  return null;
}
function rowValue(container, label) {
  for (const t of container.children) for (const tr of t.children || []) {
    if (tr.children?.[0]?.textContent === label) return tr.children[1].textContent ?? tr.children[1].children[0]?.textContent;
  }
  return undefined;
}
// Reference end-correction factors, in mouth radii.
const FREE = 0.6133, FLANGED = 0.8488263631567751; // 8 / (3π)
function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${expected}, got ${actual}`);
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
  near(m.fb, 343000 / (2 * Math.PI) * Math.sqrt(Math.PI * p.r ** 2 / (m.volume * 1e6 * m.le)));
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
  const s = { cone: 100, exc: 10, active: true };
  const expected = 2 * Math.PI * 50 * Math.PI * 0.05 ** 2 * 0.01;
  near(a.peakFlow([s, { ...s, active: false }], 50), expected);
  near(a.peakFlow([s, s], 50), 2 * expected);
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
    near(a.calculate(p).fb, a.state.target, 0.01);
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

test('speaker meshes have closed ends and participate in section rendering', () => {
  const a = makeApp(), s = a.state.speakers[0];
  for (const shape of ['Trapezoid', 'Cylinder', 'Two cylinders']) {
    s.shape = shape; a.refresh();
    const mesh = a.model.children.find(o => o.geometry?.type === 'LatheGeometry');
    assert.ok(mesh);
    assert.equal(mesh.layers.mask, 1);
    assert.equal(mesh.material.transparent, false);
    const positions = mesh.geometry.getAttribute('position'), indices = mesh.geometry.index;
    const vertex = i => [positions.getX(i), positions.getY(i), positions.getZ(i)].map(v => Math.round(v * 10000)).join(',');
    const edges = new Map();
    for (let i = 0; i < indices.count; i += 3) {
      const points = [0, 1, 2].map(j => vertex(indices.getX(i + j)));
      if (new Set(points).size < 3) continue;
      for (let j = 0; j < 3; j++) {
        const edge = [points[j], points[(j + 1) % 3]].sort().join('|');
        edges.set(edge, (edges.get(edge) || 0) + 1);
      }
    }
    assert.ok([...edges.values()].every(count => count === 2));
    const profile = a.speakerProfile(s);
    assert.deepEqual(Array.from(profile[0]), [0, 0]);
    assert.deepEqual(Array.from(profile.at(-1)), [0, s.depth]);
  }
  assert.equal(a.wallMat.polygonOffset, true);
  assert.equal(a.panelMat.polygonOffset, true);
});

test('STL multiplier scales imported dimensions and can be changed repeatedly', async () => {
  const a = makeApp();
  const cabinet = () => a.document.getElementById('cabinet');
  const scaleInput = () => cabinet().children.find(row => row.children[0]?.textContent === 'STL scale multiplier').children.at(-1);
  const changeScale = v => { const input = scaleInput(); input.value = String(v); input.onchange(); };
  changeScale(10);
  const file = cabinet().children.find(c => c.type === 'file');
  file.files = [{ name: 'box.stl', async arrayBuffer() { return new ArrayBuffer(0); } }];
  await file.onchange();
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

test('unflared length is solved using its own displacement', () => {
  const a = makeApp();
  a.state.flareCount = 2;
  const flared = a.lengthResult();
  a.state.flareCount = 0;
  const plain = a.lengthResult();
  near(flared.without, plain.total, 0.001);
  near(flared.withoutEffective, plain.effective, 0.001);
  const p = { ...a.state.port, flare: 0, inside: 1, outside: 1, straight: plain.straight };
  near(a.calculate(p).fb, a.state.target, 0.01);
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
  a.state.speakers.pop();
  a.state.areas = [
    { face: 'Back', u: 0, v: 100, w: 50, h: 50, depth: 30 },
    { face: 'Back', u: 10, v: 100, w: 50, h: 50, depth: 30 }
  ];
  assert.equal(a.obstructionOverlap(), true);
});

test('mesh segment intersection detects a crossing between sample points', () => {
  const a = makeApp();
  a.state.mesh = new three.BoxGeometry(10, 10, 10);
  a.meshPrepare();
  assert.equal(a.meshCrosses({ x: -10, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }), true);
  assert.equal(a.meshCrosses({ x: -10, y: 10, z: 0 }, { x: 10, y: 10, z: 0 }), false);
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
  near(a.pipeResonance(), 343000 / (2 * (100 + 2 * 0.6133 * 20)), 1e-9); // ≈ 1377.2 Hz
  p.shift = 0;
  near(a.pipeResonance(), 343000 / (2 * (100 + 20 * (0.6133 + 0.8488263631567751))), 1e-9);
  Object.assign(p, { flare: 20, inside: 2, outside: 3, straight: 60 });
  near(a.pipeResonance(), 343000 / (2 * (100 + 0.6133 * 40 + 0.8488263631567751 * 60)), 1e-9);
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
test('recesses and obstructions outside the interior invalidate the estimate', () => {
  const a = makeApp(), b = a.state.box;
  a.state.speakers[0].depth = b.d - b.t + 1;
  assert.match(a.geometryError(), /Woofer: recess depth/);
  assert.ok(Number.isNaN(a.calculate().fb));
  a.state.speakers[0].depth = b.d - b.t;
  assert.equal(a.geometryError(), '');
  a.state.speakers[0].depth = 80;
  a.state.areas = [{ name: 'Block', face: 'Back', u: 0, v: 100, w: 50, h: 50, depth: b.d - b.t + 1 }];
  assert.match(a.geometryError(), /Block: obstruction/);
  a.state.areas[0].depth = 30;
  assert.equal(a.geometryError(), '');
  a.state.areas[0].u = b.w / 2 - b.t - 24; // edge 1 mm into the side wall
  assert.match(a.geometryError(), /Block: obstruction/);
  a.state.areas[0].depth = 0; // a flush cutout does not change volume, but is reported as not drawn
  assert.equal(a.geometryError(), '');
  a.refresh();
  assert.ok(a.skippedHoles.includes('Block'));
  assert.ok(a.calculate().fb > 0);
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
const staleNote = a => a.document.getElementById('lengthOut').children.some(c => /updates when the edit is finished/.test(c.textContent || ''));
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
test('outside mouth is flanged only at or within the back panel', () => {
  const a = makeApp(), p = a.state.port, t = a.state.box.t;
  Object.assign(p, { inside: 1, outside: 1, flare: 0, straight: 100, innerStraight: 0, angle: 0 });
  p.shift = -t; near(a.effective(), 100 + (FREE + FLANGED) * p.r);
  p.shift = -t - 1; near(a.effective(), 100 + 2 * FREE * p.r);
});
test('an obstruction touching an inside wall is rejected like an undrawable hole', () => {
  const a = makeApp(), b = a.state.box;
  a.state.areas = [{ name: 'Block', face: 'Left', u: b.d / 2 - b.t - 25, v: 100, w: 50, h: 50, depth: 30 }];
  assert.match(a.geometryError(), /Block: obstruction/);
  a.state.areas[0].u -= 0.5;
  assert.equal(a.geometryError(), '');
});
