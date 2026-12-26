const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const three = require('../assets/vendor/three/three.min.js');

const script = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'app.js'), 'utf8');
// The page's other own scripts, in the order the page loads them.
const modules = [...fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8').matchAll(/<script src="(assets\/js\/.*?)"/g)].map(m => m[1]).filter(f => f !== 'assets/js/app.js')
  .map(f => ({ f, code: fs.readFileSync(path.join(__dirname, '..', f), 'utf8') }));


class Element {
  constructor() { this.children = []; this.style = {}; this.parentElement = this; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  // Keeps every listener, like a real element; calling el.on<name>() dispatches to all of them in order.
  addEventListener(name, callback) {
    const list = (this.listeners ||= {})[name] ||= []; list.push(callback);
    this['on' + name] = (...args) => list.forEach(f => f(...args));
  }
  setAttribute() { } focus() { }
  reportValidity() { return true; } checkValidity() { return true; }
  getBoundingClientRect() { return { width: 800, height: 600 }; }
  getContext() {
    return { fillRect() { }, beginPath() { }, moveTo() { }, lineTo() { }, stroke() { }, createRadialGradient() { return { addColorStop() { } }; } };
  }
}
/* The room and airflow are on when the app opens; tests start with both off unless asOpened is set. */
function makeApp({ theme, systemDark = true, asOpened = false } = {}) {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    createElement() { return new Element(); },
    documentElement: { dataset: theme ? { theme } : {} }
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
    PMREMGenerator: class { fromScene() { return { texture: null }; } dispose() { } },
    STLLoader: class { parse() { return new three.BoxGeometry(2, 4, 6).translate(8, 9, 10); } }
  };
  const listeners = {}, frames = [], stored = new Map(theme ? [['theme', theme]] : []);
  const context = {
    document, THREE, devicePixelRatio: 1, addEventListener(name, callback) { listeners[name] = callback; },
    ResizeObserver: class { observe() { } },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
    cancelAnimationFrame(id) { frames[id - 1] = null; },
    localStorage: { getItem(key) { return stored.get(key) ?? null; }, setItem(key, value) { stored.set(key, value); }, removeItem(key) { stored.delete(key); } },
    matchMedia(query) { return { matches: query.includes('color-scheme') ? systemDark : true, addEventListener() { } }; }, performance, btoa, atob, setTimeout() { }, clearTimeout() { }
  };
  const start = 'rebuildInputs(); resize(); buildViews(); refresh(); loop();';
  const instrumented = script.replace(start,
    'globalThis.api={plaster,state,calculate,effective,portLength,radiusAt,profile,pathAt,frustumVolume,peakFlow,lengthResult,speakerDistance,speakerRadius,speakerProfile,areaBounds,measure,refresh,rebuildInputs,model,planes,sectionMats,wallMat,panelMat,document,portSliceArea,rearOpening,obstructionOverlap,meshCrosses,meshPrepare,pipeResonance,geometryError,endLength,portGap,openingToArea,addPort,throatArea,cabinetGaps,mouthGap,imageDistances,mouthPoint,roomEnd,roomError,boundaryGain,nearestMode,toRoom,exportBuild,importBuild,roomGroup,flow,flowMesh,flowOut,pistonField,ringField,stepFlow,coneParts,stepTracer,stepRings,ringScale,stepClouds,wallDistance,keepIn,restFlow,flowAt,eddiesAt,advanceFlow,sound,soundSlices,stepSound,clearSound,advanceSound,furnishedModes,sampleRoom,itemImages,itemGap,mouthHit,itemVolume,decayTime,addItem,newItem,duct,response,get skippedHoles(){return skippedHoles;}}; ' + start);
  assert.notEqual(instrumented, script);
  // Looking up Math in the sandbox is very slow, so the scripts get it as an argument.
  const run = (code, filename) => vm.runInContext('(Math => {' + code + '\n})(Math);', context, { filename });
  vm.createContext(context); for (const { f, code } of modules) run(code, f);
  run(instrumented, 'assets/js/app.js');
  context.api.listeners = listeners; context.api.stored = stored; context.api.SPM = context.SPM;
  // Runs queued animation frames other than the render loop.
  context.api.flushFrames = () => frames.splice(0).forEach(f => { if (f && f.name !== 'loop') f(); });
  if (!asOpened) { const a = context.api; a.state.room.on = a.flow.on = false; a.rebuildInputs(); a.refresh(); }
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

test('the app opens with the room and airflow on', () => {
  const a = makeApp({ asOpened: true }); assert.ok(a.state.room.on && a.flow.running && a.flowMesh.visible && !a.sound.on); assert.equal(a.roomError(), '');
  assert.equal(a.document.getElementById('flowLegend').hidden, false); assert.equal(a.document.getElementById('roomResults').hidden, false);
});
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

/* How many faces meet at each edge of a mesh; 2 everywhere means it is closed. */
function edgeCounts(mesh) {
  const positions = mesh.geometry.getAttribute('position'), indices = mesh.geometry.index, edges = new Map();
  const vertex = i => [positions.getX(i), positions.getY(i), positions.getZ(i)].map(v => Math.round(v * 10000)).join(',');
  for (let i = 0; i < indices.count; i += 3) {
    const points = [0, 1, 2].map(j => vertex(indices.getX(i + j)));
    if (new Set(points).size < 3) continue;
    for (let j = 0; j < 3; j++) {
      const edge = [points[j], points[(j + 1) % 3]].sort().join('|');
      edges.set(edge, (edges.get(edge) || 0) + 1);
    }
  }
  return [...edges.values()];
}
test('speaker meshes have closed ends and participate in section rendering', () => {
  const a = makeApp(), s = a.state.speakers[0];
  for (const shape of ['Trapezoid', 'Cylinder', 'Two cylinders']) {
    s.shape = shape; a.refresh();
    // The closed solids are on the sectioned-only layer; an open shell and the driver are shown instead of them.
    const section = group => a.model.children.filter(o => o.userData.group === group && o.layers.mask === 4), solids = [...section('speaker0'), ...section('driver0')];
    assert.equal(solids.length, 2);
    assert.ok(a.model.children.some(o => o.geometry?.type === 'LatheGeometry' && o.layers.mask === 2 && o.material === solids[0].material));
    assert.equal(solids[0].material.transparent, false);
    for (const mesh of solids) assert.ok(edgeCounts(mesh).every(count => count === 2));
    const profile = a.speakerProfile(s);
    assert.deepEqual(Array.from(profile[0]), [0, 0]);
    assert.deepEqual(Array.from(profile.at(-1)), [0, s.depth]);
  }
  assert.equal(a.wallMat.polygonOffset, true);
  assert.equal(a.panelMat.polygonOffset, true);
});

test('the drawn driver is connected and its cut faces follow the moving cone', () => {
  const a = makeApp(), s = a.state.speakers[0]; a.flow.count = 50;
  // Outline of a lathe as [radius, depth], where the mesh is now.
  const line = mesh => { const at = mesh.geometry.getAttribute('position'), n = mesh.geometry.parameters.points.length; return Array.from({ length: n }, (_, i) => [Math.hypot(at.getX(i), at.getZ(i)), at.getY(i) - mesh.position.z]); };
  const same = (p, q) => { near(p[0], q[0], 1e-4); near(p[1], q[1], 1e-4); };
  const check = () => {
    const parts = a.coneParts.filter(c => c.speaker === s), [cap, cone] = parts.filter(c => !c.base).map(c => line(c.mesh)), [surround, driver, recess] = parts.filter(c => c.base).map(c => line(c.mesh));
    same(cap.at(-1), cone[0]); same(cone.at(-1), surround[0]);
    // The hatched driver starts with exactly the visible front; the recess begins at the back of that skin.
    const front = [...cap, ...cone.slice(1), ...surround.slice(1)]; front.forEach((p, i) => same(driver[i], p));
    front.forEach((_, i) => { same(recess[i], driver.at(-1 - i)); assert.ok(recess[i][1] > driver[i][1]); });
    for (const c of parts.filter(c => c.mesh.layers.mask === 4)) assert.ok(edgeCounts(c.mesh).every(count => count === 2));
    assert.deepEqual(recess.slice(front.length).map(([r, d]) => [Math.round(r * 1e3), Math.round(d * 1e3)]), Array.from(a.speakerProfile(s).slice(1), ([r, d]) => [Math.round(r * 1e3), Math.round(d * 1e3)]));
    return front[0][1];
  };
  for (const change of [{}, { shape: 'Cylinder' }, { shape: 'Two cylinders', outerDepth: 0 }, { outerDepth: 5 }, { depth: 6 }, { cone: 300 }]) { Object.assign(s, change); a.refresh(); check(); }
  Object.assign(s, { shape: 'Trapezoid', depth: 80, cone: 112 }); a.refresh(); const rest = check();
  startFlow(a); while (a.flow.drive.cone < .5) a.stepFlow(); near(check() - rest, s.exc * a.flow.drive.cone, 1e-4);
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

const bare = { flare: 0, inside: 1, outside: 1, innerStraight: 0, angle: 0, shift: 0 };
test('port conductances add: identical ports multiply area, unequal ports share flow by A / Le', () => {
  const a = makeApp(); a.state.speakers = [];
  Object.assign(a.state.port, bare, { x: -60, h: 200, r: 15, straight: 120 });
  const one = a.calculate(), le = 120 + (FREE + FLANGED) * 15, A = Math.PI * 225, envelope = Math.PI * 19 ** 2 * (120 - 13) / 1e6;
  near(one.fb, 343000 / (2 * Math.PI) * Math.sqrt(A / le / (one.volume * 1e6)), 1e-9);
  a.state.ports.push({ ...a.state.port, name: 'Port 2', x: 60 });
  const two = a.calculate();
  near(one.volume - two.volume, envelope, 1e-9);
  near(two.fb, 343000 / (2 * Math.PI) * Math.sqrt(2 * A / le / (two.volume * 1e6)), 1e-9);
  a.state.ports[1].r = 10; a.state.ports[1].straight = 60;
  const mixed = a.calculate(), g1 = A / le, g2 = Math.PI * 100 / (60 + (FREE + FLANGED) * 10);
  near(mixed.conductance, g1 + g2, 1e-9);
  near(mixed.fb, 343000 / (2 * Math.PI) * Math.sqrt((g1 + g2) / (mixed.volume * 1e6)), 1e-9);
});
test('the length solver tunes several ports together', () => {
  const a = makeApp(); a.state.speakers = [];
  Object.assign(a.state.port, { x: -50, h: 200, r: 15, flare: 20, inside: 1.3, outside: 1.3 });
  a.state.ports.push({ ...a.state.port, name: 'Port 2', x: 50, section: 'Rectangular', rw: 40, rh: 15 });
  const result = a.lengthResult(); assert.ok(result.straight > 0);
  a.state.ports.forEach(p => p.straight = result.straight);
  near(a.calculate().fb, a.state.target, 1e-6);
});
// Independent quadrature of (1 / 2πS) ∬∬ dS dS' / |r − r'| using the separation density 4(w − x)(h − y), in polar form.
function pistonEnd(w, h) {
  const n = 20000, corner = Math.atan2(h, w); let sum = 0;
  for (let i = 0; i < n; i++) {
    const t = (i + .5) / n * Math.PI / 2, c = Math.cos(t), s = Math.sin(t), R = t < corner ? w / c : h / s;
    sum += w * h * R - (w * s + h * c) * R ** 2 / 2 + c * s * R ** 3 / 3;
  }
  return 4 * sum * Math.PI / 2 / n / (2 * Math.PI * w * h);
}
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
  near(a.boundaryGain([1000], 343 / 2), 0, 1e-9); // sin(kR) = 0 at R = half a wavelength
  near(a.nearestMode(34).f, 34.3, 1e-9); assert.deepEqual(Array.from(a.nearestMode(34).n), [0, 0, 1]);
  near(a.nearestMode(55).f, 343 / 2 * Math.hypot(1 / 4, 1 / 5), 1e-9);
});
test('a build survives export and import, including its ports, room and mesh', async () => {
  const a = makeApp(), cabinet = a.document.getElementById('cabinet'), file = cabinet.children.find(c => c.type === 'file');
  file.files = [{ name: 'box.stl', async arrayBuffer() { return new ArrayBuffer(0); } }]; await file.onchange();
  Object.assign(a.state, { meshScale: 100, target: 42 }); a.state.box.t = 3; a.state.box.meshVolume = 20; a.state.meshRot.y = 90;
  a.addPort(); Object.assign(a.state.port, { section: 'Rectangular', rw: 33 }); a.state.room.on = true; a.state.areas = [];
  const text = a.exportBuild(), b = makeApp(); b.importBuild(text);
  const again = JSON.parse(b.exportBuild()), first = JSON.parse(text);
  delete again.state.box; delete first.state.box; assert.deepEqual(again, first); // box size is recomputed from the mesh
  near(b.state.box.w, 600, 1e-3); near(b.state.box.h, 400, 1e-3); near(b.state.box.d, 200, 1e-3);
  near(b.state.box.meshVolume, 20); assert.equal(b.state.port.rw, 33); assert.equal(b.state.port, b.state.ports[1]);
  b.importBuild(makeApp().exportBuild()); assert.equal(b.state.mesh, null); assert.equal(b.state.box.w, 225);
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
function airflowButton(a) { return a.document.getElementById('views').children.find(b => b.id === 'airflow'); }
/* Turns the airflow view on and returns a function that runs it for a number of tuning cycles. */
function startFlow(a) {
  if (!a.flow.on) airflowButton(a).onclick(); else a.refresh();
  // The tracers never affect the flow; a sample of them keeps the sandboxed run short.
  return cycles => { a.flow.count = a.flow.tracers.length = 150; const n = Math.round(cycles * 2 * Math.PI / (a.flow.omega / 60 / 100)); for (let i = 0; i < n; i++) a.stepFlow(); };
}
test('mouth flow matches the analytic piston solutions', () => {
  const a = makeApp(); a.state.port.shift = 0; startFlow(a);
  const [q] = a.flow.sources[0], R = q.radius, field = (...at) => { a.pistonField(q, ...at); return Array.from(a.flowOut); };
  assert.equal(q.free, false); near(R, a.state.port.r * a.state.port.outside, 1e-9);
  for (const w of [.01, .5, 1, 3]) near(field(0, 0, w * R)[2], 1 - w / Math.hypot(w, 1), .005); // on the axis of a baffled piston
  near(field(.6 * R, .2 * R, 1e-6)[2], 1, 1e-6); near(field(1.5 * R, 0, 1e-6)[2], 0, 1e-6); // full speed on the piston, none through the baffle
  // Everything the piston moves crosses any hemisphere around it, near or far.
  for (const r of [2, 5.9, 8]) {
    let flux = 0; const n = 200;
    for (let i = 0; i < n; i++) { const c = (i + .5) / n, s = Math.sqrt(1 - c * c), [u, , w] = field(r * R * s, 0, r * R * c); flux += (u * s + w * c) / n; }
    near(flux * 2 * Math.PI * (r * R) ** 2 / q.area, 1, .01);
  }
  Object.assign(a.state.port, { section: 'Rectangular', rw: 80, rh: 20 }); a.refresh();
  const [slot] = a.flow.sources[0], [hx, hy] = slot.half, at = [30, 25, 40], sum = [0, 0, 0], n = 200;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const d = [at[0] - hx * (2 * (i + .5) / n - 1), at[1] - hy * (2 * (j + .5) / n - 1), at[2]], r = Math.hypot(...d);
    d.forEach((x, k) => sum[k] += x / r ** 3 * 4 * hx * hy / n / n / (2 * Math.PI));
  }
  a.pistonField(slot, ...at); sum.forEach((x, k) => near(a.flowOut[k], x, .01));
});
test('a vortex ring has the thin-ring velocity on its axis', () => {
  const a = makeApp(); startFlow(a); const [q] = a.flow.sources[0], ring = { circulation: 1000, stroke: 1e3, u: 0, v: 0, w: 0, grow: 1 }, R = q.radius * Math.SQRT2;
  for (const w of [R, 2 * R]) { a.ringField(q, ring, 0, 0, w); near(a.flowOut[2] / (1000 * R * R / (2 * Math.hypot(R, w) ** 3)), 1, .04); }
  for (const r of [5.9, 6.1]) { a.ringField(q, ring, r * R * .6, 0, r * R * .8); near(a.flowOut[2] / (1000 * R * R / 4 / (r * R) ** 3 * (3 * .64 - 1)), 1, .06); } // near and far formulas meet at the dipole
});
const ringTravel = a => Math.max(0, ...a.flow.sources[0][0].rings.filter(r => !r.forming).map(r => r.w / a.flow.sources[0][0].radius));
test('rings are pulled back into a flared mouth and do not pile up', () => {
  const a = makeApp(), run = startFlow(a);
  run(30); assert.ok(ringTravel(a) < 1); assert.ok(a.flow.sources[0][0].rings.length <= 2);
});
test('rings escape a small mouth, also right after the flare is removed', () => {
  const a = makeApp(), run = startFlow(a); run(2);
  a.state.port.outside = 1; a.refresh(); run(3); assert.ok(ringTravel(a) > 5); run(20); assert.ok(a.flow.sources[0][0].rings.length < 12);
});
test('rings follow the jet formation criterion', () => {
  const a = makeApp(), run = startFlow(a);
  // Holman et al.: mean outward speed / (ω × diameter) must exceed about 0.16, give or take the shape of the edge.
  a.state.port.outside = 2.5; for (const [target, escapes] of [[.08, false], [.32, true]]) {
    a.state.speakers[0].exc = 1; a.refresh(); const q = a.flow.sources[0][0], ratio = 2 / Math.PI * q.peak / q.area / (a.flow.omega * 2 * q.radius);
    a.state.speakers[0].exc = target / ratio; a.refresh(); for (const s of a.flow.sources[0]) s.rings = [];
    a.restFlow(); run(5.99); assert.equal(ringTravel(a) > 2, escapes, target + ': ' + ringTravel(a));
  }
});
test('the speakers start the airflow and the box pressure carries it to the port', () => {
  const a = makeApp(); a.flow.count = 50; startFlow(a); const { flow } = a, [out] = flow.sources[0], back = flow.sources[1].at(-1), wb = 2 * Math.PI * flow.tuning, dt = 1 / 6000;
  assert.ok(!back.duct && back.axis.z > 0); assert.deepEqual([flow.drive.cone, flow.drive.portFlow, out.speed, back.speed], [0, 0, 0, 0]);
  // At first the cones move in, and the port has hardly answered.
  for (let i = 0; i < 12; i++) a.stepFlow(); assert.ok(back.speed > 0 && out.speed > 0); assert.ok(out.speed * out.area < .1 * back.speed * back.area);
  assert.match(a.flow.panel.readout.textContent, /^Cones moving in\. /);
  // The drawn cone follows the drive, inward being away from the front.
  const speaker = a.state.speakers[0], cone = a.coneParts.find(c => c.speaker === speaker && !c.base), rim = a.coneParts.find(c => c.speaker === speaker && c.base), at = rim.mesh.geometry.getAttribute('position');
  near(cone.mesh.position.z, -speaker.exc * flow.drive.cone, 1e-12); near(at.getY(0) - rim.base[1], speaker.exc * flow.drive.cone, 1e-5); near(at.getY(16) - rim.base[49], 0, 1e-5);
  for (const f of [null, 90, 30]) {
    flow.frequency = f; a.refresh(); const [port] = flow.sources[0], w = flow.omega, r = w / wb, n = Math.round(2 * Math.PI / w / dt * 4); for (let i = 0; i < 1500; i++) a.stepFlow();
    // Steady state against the exact answer of a driven, damped mass on a spring: y / x = 1 / (1 − r² + ir).
    let re = 0, im = 0, peak = 0; for (let i = 0; i < n; i++) { a.stepFlow(); re += 2 / n * flow.drive.moved * Math.sin(flow.phase); im += 2 / n * flow.drive.moved * Math.cos(flow.phase); peak = Math.max(peak, Math.abs(port.speed)); }
    const size = (1 - r * r) ** 2 + r * r; near(re, (1 - r * r) / size, .02); near(im, -r / size, .02); near(peak / (Math.abs(port.peak) / port.area), 1, .02);
  }
  findButton(a.document.getElementById('flowLegend'), 'Reset').onclick(); assert.equal(flow.drive.cone, 0); assert.ok(flow.sources.flat().every(q => !q.rings.length)); assert.equal(flow.clouds.flat().length, 0);
  assert.ok(a.coneParts.every(c => c.base || Math.abs(c.mesh.position.z) < 1e-9)); // Reset also returns the drawn cones
  airflowButton(a).onclick(); assert.ok(a.coneParts.length && a.coneParts.every(c => c.base || c.mesh.position.z === 0));
});
test('tracers slow down on surfaces, stay out of solids and are carried by eddies', () => {
  const a = makeApp(), { flow } = a; a.flow.count = 50; startFlow(a)(1.3); while (Math.min(Math.abs(flow.drive.coneFlow), Math.abs(flow.drive.portFlow)) < .5) a.stepFlow(); const { min, max } = flow.inside, [duct] = flow.ducts, speaker = a.state.speakers.find(s => s.recess), dt = 1 / 6000, swing = flow.drive.portFlow / flow.share;
  const clear = () => { flow.clouds = [[], []]; }, speed = t => { const c = { duct: null, ...t }; const pace = a.stepTracer(c, dt, swing); return { ...c, pace }; }, y = (min.y + max.y) / 2; clear();
  // On a wall at rest, nearly free 5 mm away; behind the surface it is treated as on it.
  const free = x => Math.hypot(...a.flowAt(1, x, y + 60, 150)); assert.ok(free(max.x) > 60, String(free(max.x))); assert.ok(speed({ region: 1, x: max.x, y: y + 60, z: 150 }).pace < 1e-6); assert.ok(speed({ region: 1, x: max.x - 5, y: y + 60, z: 150 }).pace > .9 * free(max.x - 5));
  assert.equal(a.wallDistance(1, max.x + 3, y, 150, []), 0); const beside = speed({ region: 0, x: a.state.box.w / 2 + 30, y: 321, z: a.state.box.d - 20 }); assert.ok(beside.pace < 5000 && Math.abs(beside.x) < 1000);
  // Inside a port, slower next to its wall.
  const inPort = u => speed({ duct, s: duct.L / 2, u, v: 0 }).pace; duct.eddies = 0; assert.ok(inPort(1) < 1e-6 && inPort(.999) < .5 * inPort(0) && inPort(0) > 1000);
  // The side of a pipe and the back of a driver recess are surfaces that nothing passes.
  const mid = duct.body[20], out = a.state.port.r + a.state.port.thick; assert.ok(a.keepIn(1, { x: mid.p.x + out - 1, y: mid.p.y, z: mid.p.z })); assert.ok(!a.keepIn(1, { x: mid.p.x + out + 1, y: mid.p.y, z: mid.p.z }));
  const way = [], behind = { x: speaker.x, y: speaker.h, z: speaker.depth }; assert.ok(a.keepIn(1, { ...behind, z: behind.z - 1 })); near(a.wallDistance(1, behind.x, behind.y, behind.z + 2, way), 2, 1e-9); assert.deepEqual(way.map(v => Math.round(v)), [0, 0, 1]);
  // A cloud of eddies moves tracers, in the open and in the port.
  const at = { region: 1, x: 40, y, z: 170 }, calm = speed(at), cloud = { energy: 5.19 * 40 ** 3 * 1.5e6, size: 40, x: 40, y, z: 170, clock: .2, seed: 3, speed: 1000 }; flow.clouds = [[], [cloud]]; const moved = speed(at), eddy = a.eddiesAt(1, at.x, at.y, at.z);
  near(moved.x - calm.x, eddy[0] * dt, 1e-9); near(moved.y - calm.y, eddy[1] * dt, 1e-9); assert.ok(Math.hypot(...eddy) > 100);
  const still = speed({ duct, s: duct.L / 2, u: .3, v: 0 }); duct.eddies = 1.5e7; const shaken = speed({ duct, s: duct.L / 2, u: .3, v: 0 }); assert.ok(Math.hypot(shaken.u - still.u, shaken.v - still.v) > 1e-3);
  // Once its ring is gone it drifts with the air and dies out.
  const flowThere = Array.from(a.flowAt(1, at.x, at.y, at.z)), had = cloud.energy; a.stepClouds(1, dt); near(cloud.x - 40, flowThere[0] * dt, 1e-9); assert.ok(cloud.energy < had);
});
test('eddy energy passes between the port and the rings without loss or gain', () => {
  const a = makeApp(); a.flow.count = 50; startFlow(a)(1.3); const { flow } = a, [q] = flow.sources[0], { duct } = q, volume = duct.area * duct.L; flow.walls = [null, null];
  // Blown out: the port loses what the cloud gains.
  q.rings = []; flow.clouds = [[], []]; duct.eddies = 1e6; q.speed = 5000; a.stepRings(q, 0, 1e-4); const { cloud } = q.rings[0], gained = cloud.energy; assert.ok(gained > 0); near((1e6 - duct.eddies) * volume / gained, 1, .02);
  // Drawn in: the port gets all of a ring and its cloud.
  const ring = q.rings[0]; Object.assign(ring, { forming: false, part: 1, formed: 2e5, circulation: 2e5, stroke: 50, w: 20 }); cloud.energy = 1e9; q.speed = 1e-6; // the next stroke starts before it got away
  const before = duct.eddies * volume, energy = (Math.log(40) - 1.75) / 2 * 4e10 * a.ringScale(q, ring) * q.radius + 1e9;
  a.stepRings(q, 0, 1e-4); assert.ok(!q.rings.includes(ring)); near((duct.eddies * volume - before) / energy, 1, 1e-6); assert.equal(cloud.energy, 0); assert.equal(cloud.ring, null);
});
test('a ring gets no more energy than its stroke supplies, and short strokes do not pile up at the mouth', () => {
  const a = makeApp(); a.flow.count = 50; Object.assign(a.state.port, { inside: 1, outside: 1 }); startFlow(a)(.1); const { flow } = a, [q] = flow.sources[0]; flow.walls = [null, null]; flow.clouds = [[], []]; q.rings = []; q.duct.eddies = 0;
  let supplied = 0; const top = q.peak / q.area; for (let t = 0; t < Math.PI; t += .005) { q.speed = top * Math.sin(t); supplied += q.speed ** 3 / 2 * q.area * .005 / flow.omega; a.stepRings(q, 0, .005 / flow.omega); }
  const [ring] = q.rings; near(((ring.part * (Math.log(40) - 1.75) / 2 * ring.circulation ** 2 * a.ringScale(q, ring) * q.radius) + ring.cloud.energy) / supplied, 1, 1e-6);
  const b = makeApp(); b.flow.count = 50; b.state.port.outside = 1.7; startFlow(b)(25); const [mouth] = b.flow.sources[0]; assert.ok(mouth.rings.length > 1 && mouth.rings.length < 16, String(mouth.rings.length));
});
test('rings and clouds do not pile up, also over imports and in a mouth pushed into a wall', () => {
  const a = makeApp(); Object.assign(a.state.port, { inside: 1, outside: 1 }); a.state.speakers.forEach(s => s.exc = 3); const run = startFlow(a), count = () => a.flow.sources.flat().reduce((n, q) => n + q.rings.length, 0); run(12); assert.ok(count() < 30, String(count()));
  const saved = a.exportBuild(); a.flow.clouds.flat().forEach(c => c.speed = 1000); a.importBuild(saved); a.stepFlow(); assert.ok(a.flow.clouds.flat().every(c => !c.ring || a.flow.sources.flat().some(q => q.rings.includes(c.ring))));
  a.state.room.on = true; a.state.room.z = 60; a.refresh(); for (let i = 0; i < 100; i++) { a.stepFlow(); assert.ok(a.flow.tracers.every(t => [t.x, t.y, t.z].every(x => Math.abs(x) < 1e5))); }
});
test('low quality leaves out the walls, layers and eddies, and the choice is kept', () => {
  const a = makeApp(), { flow } = a; a.state.port.outside = 1; startFlow(a)(1.6); const [q] = flow.sources[0], legend = a.document.getElementById('flowLegend');
  assert.ok(flow.quality === 'High' && flow.walls.every(Boolean) && flow.clouds.flat().length); assert.equal(a.stored.has('airflowQuality'), false);
  findButton(legend, 'Low quality').onclick(); assert.equal(a.stored.get('airflowQuality'), 'Low'); assert.ok(flow.walls.every(w => w === null)); assert.equal(flow.drive.cone, 0);
  startFlow(a)(3); const ring = flow.sources[0][0].rings.find(r => !r.forming), before = ring.circulation; assert.equal(flow.clouds.flat().length, 0); assert.equal(flow.ducts[0].eddies, 0); a.stepFlow(); assert.equal(ring.circulation, before);
  // Rings fade evenly over 16 mouth radii instead.
  const one = { circulation: 1000, stroke: 1e3, u: 0, v: 0, w: 8 * q.radius, grow: 1 }; a.ringField(flow.sources[0][0], one, 0, 0, one.w); near(a.flowOut[2] / (1000 / (2 * Math.SQRT2 * q.radius)) * 2, 1, .06);
  assert.ok(Array.from(flow.tracers).every(t => t.duct || [t.x, t.y, t.z].every(Number.isFinite)));
  findButton(legend, 'Reset').onclick(); assert.equal(flow.quality, 'Low'); findButton(legend, 'High quality').onclick(); assert.ok(flow.walls.every(Boolean)); assert.equal(a.stored.get('airflowQuality'), 'High');
});
test('hardware acceleration hands the tracers over and takes them back, and needs a capable device', () => {
  const box = a => { let found; const look = e => { for (const c of e.children ?? []) { if (c.children?.[1]?.textContent?.startsWith('Hardware')) found = c.children[0]; look(c); } }; look(a.document.getElementById('flowLegend')); return found; };
  const a = makeApp(), { flow } = a; startFlow(a)(.2); assert.equal(flow.gpu, null); assert.ok(box(a).disabled); flow.accelerate = true; a.refresh(); assert.equal(flow.gpu, null); // the test page has no graphics card
  // The shader itself needs a browser; here a stand-in records what is sent to it.
  const placed = new Map(), sent = {}; let steps = 0, gone = 0; Object.assign(a.SPM.airflowGpu, { supported: () => true, create: () => ({ uniforms: new Proxy({}, { get: (o, k) => o[k] ??= { value: 0 } }), modes: Array(288).fill(0), rows: 63, trails: {}, newest: {}, fill: (k, list) => sent[k] = Array.from(list), place: (i, ...at) => placed.set(i, at), fade() { }, step() { steps++; }, dispose() { gone++; } }) });
  a.refresh(); a.stepFlow(); const u = flow.gpu.uniforms; assert.equal(steps, 1); assert.equal(placed.size, flow.count);
  flow.tracers.forEach((t, i) => assert.deepEqual(placed.get(i), t.duct ? [2, t.s, t.u, t.v] : [t.region, t.x, t.y, t.z]));
  assert.ok(Object.values(sent).flat().every(Number.isFinite)); near(sent.moving[0], flow.sources[0][0].speed, 1e-9); assert.equal(u.ductCount.value, 1); near(sent.fixedData[4 * u.ductStart.value], flow.ducts[0].L, 1e-9);
  // Every face of the wall grids arrives in its place.
  const { grid, now } = flow.walls[1], [nx, ny] = grid.cells.map(n => n + 1), at = 4 * (u.gridStart.value[1] + 3 + nx * (5 + ny * 7)); near(sent.grid[at], now[0][3 + nx * (5 + (ny - 1) * 7)], 1e-6); near(sent.grid[at + 2], now[2][3 + (nx - 1) * (5 + (ny - 1) * 7)], 1e-6);
  placed.clear(); a.addPort(); a.stepFlow(); assert.equal(placed.size, flow.count); // places belong to the old ports
  flow.accelerate = false; a.refresh(); a.stepFlow(); assert.ok(gone === 1 && flow.gpu === null && steps === 2); assert.ok(flow.tracers.every(t => [t.x, t.y, t.z].every(Number.isFinite)));
});
test('air turns along the walls instead of crossing them', () => {
  const a = makeApp(); a.addPort(); a.state.room.on = true; const run = startFlow(a), { box } = a.state, { min, max } = a.flow.inside;
  run(2.4); for (let i = 0; i < 125 && !a.flow.sources[1][0].rings.length; i++) a.stepFlow(); let raw = 0, left = 0; assert.ok(a.flow.sources[1][0].rings.length);
  // Speed through the side, top, bottom and back of the cabinet, with and without the correction.
  for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) for (const [k, side] of [['x', 0], ['x', 1], ['y', 0], ['y', 1], ['z', 1]]) {
    const at = {}, others = ['x', 'y', 'z'].filter(n => n !== k); at[k] = side ? max[k] : min[k]; others.forEach((n, m) => at[n] = min[n] + (max[n] - min[n]) * ([i, j][m] + .5) / 12);
    if (a.state.ports.some(p => k === 'z' && Math.hypot(at.x - p.x, at.y - p.h) < p.r * p.outside + p.thick)) continue; // inside a port
    const n = ['x', 'y', 'z'].indexOf(k), walls = a.flow.walls[1], v = a.flowAt(1, at.x, at.y, at.z)[n]; a.flow.walls[1] = null; const w = a.flowAt(1, at.x, at.y, at.z)[n]; a.flow.walls[1] = walls;
    left += v * v; raw += w * w;
  }
  assert.ok(Math.sqrt(left / raw) < .03, `${Math.sqrt(left / raw)} of the flow through the walls is left`);
  // The view with a wall close to the outside mouth: air spreads sideways along it.
  a.state.room.z = box.d / 2 + a.state.port.shift + 80; a.refresh(); a.flow.phase = Math.PI / 2; a.stepFlow(); const q = a.flow.sources[0][0], z = q.center.z + 78;
  const [x, y, w] = a.flowAt(0, q.center.x + 2 * q.radius, q.center.y, z); assert.ok(Math.abs(w) < .1 * Math.hypot(x, y), `${[x, y, w]}`);
});
test('a ring spreads out and stops in front of a wall', () => {
  const run = gap => {
    const a = makeApp(); a.state.port.outside = 1; a.state.port.shift = 0; a.state.room.on = true; a.state.room.z = a.state.box.d / 2 + gap; startFlow(a)(1.45);
    const [q] = a.flow.sources[0], n = Math.round(.03 / (1 / 60 / 100)); let wide = 0, far = 0; const ring = q.rings[0];
    q.rings = [ring]; Object.assign(ring, { forming: false, formed: 6e5, u: 0, v: 0, w: 40, stroke: 90, circulation: 6e5, grow: 1 }); for (const s of a.flow.sources.flat()) s.full = 0;
    for (let i = 0; i < n; i++) { a.stepFlow(); if (q.rings.includes(ring)) { wide = ring.grow; far = ring.w; } } return { wide, far };
  };
  const free = run(1500), near = run(120); assert.ok(free.wide < 1.05 && near.wide > 1.3, `${free.wide} ${near.wide}`); assert.ok(near.far < 120 && free.far > near.far, `${free.far} ${near.far}`);
});
test('the energy a ring loses goes into its eddies', () => {
  const a = makeApp(); a.state.port.outside = 1; startFlow(a)(1.45); const [q] = a.flow.sources[0], ring = q.rings[0], c = ring.cloud;
  const energy = () => ring.part * (Math.log(40) - 1.75) / 2 * ring.circulation ** 2 * a.ringScale(q, ring) * q.radius, before = energy(), had = c.energy; q.speed = 0; ring.forming = false; ring.formed = ring.circulation; const walls = a.flow.walls; a.flow.walls = [null, null];
  a.stepRings(q, 0, 1e-3); assert.ok(energy() < before); near(c.energy - had, before - energy(), 1e-9 * before); a.flow.walls = walls;
  // The energy in the cloud's velocities, ½∫u² over its volume, is the energy it was given.
  Object.assign(c, { size: 20, x: 0, y: 200, z: a.state.box.d + 400, clock: 0, speed: 1000, energy: 1.5 * 1e6 * 5.190 * 20 ** 3 }); a.flow.clouds[0] = [c]; let sum = 0; const n = 24, h = 2 * Math.sqrt(5) * 20 / n, seeds = 6;
  for (let s = 0; s < seeds; s++) { c.seed = s; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) for (let k = 0; k < n; k++) { const [u, v, w] = a.eddiesAt(0, c.x + (i - n / 2 + .5) * h, c.y + (j - n / 2 + .5) * h, c.z + (k - n / 2 + .5) * h); sum += (u * u + v * v + w * w) / 2 * h ** 3 / seeds; } }
  near(sum / c.energy, 1.1, .15); // the changing strength adds a little at the edge
});
test('eddies are incompressible and do not blow through a surface', () => {
  const a = makeApp(); startFlow(a); const { min, max } = a.flow.inside, c = { energy: 1, size: 40, x: max.x - 20, y: (min.y + max.y) / 2, z: max.z - 60, clock: .3, seed: 5, speed: 1000 }; a.flow.clouds = [[], [c]];
  let through = 0, div = 0, shear = 0; const e = .01, v = (x, y, z) => Array.from(a.eddiesAt(1, x, y, z));
  for (let i = 0; i < 200; i++) {
    const y = c.y + 50 * Math.sin(i * 1.7), z = c.z + 50 * Math.sin(i * 2.3); through = Math.max(through, Math.hypot(...v(max.x - 1e-3, y, z)));
    const x = max.x - 1 - 60 * Math.abs(Math.sin(i * .9)), d = [[e, 0, 0], [0, e, 0], [0, 0, e]].map((s, k) => { const p = v(x + s[0], y + s[1], z + s[2]), m = v(x - s[0], y - s[1], z - s[2]); return p.map((t, n) => (t - m[n]) / (2 * e)); });
    div += Math.abs(d[0][0] + d[1][1] + d[2][2]); shear += Math.abs(d[0][1]) + Math.abs(d[1][2]) + Math.abs(d[2][0]);
  }
  assert.ok(through < 1, String(through)); assert.ok(div < .01 * shear, `${div} ${shear}`);
});
test('tracers move by the calculated flow and stay out of walls', () => {
  const a = makeApp(); a.state.room.on = true; Object.assign(a.state.room, { z: 113.5 + 46 + 60 }); Object.assign(a.state.port, { outside: 1, inside: 1, straight: 400, shift: 20 }); a.state.box.d = 700; a.state.room.z = 450;
  const run = startFlow(a), [duct] = a.flow.ducts, m = a.calculate(), U = a.peakFlow(a.state.speakers, m.fb);
  near(duct.peak / 1e9, U, 1e-12);
  // Half a cycle carries air in the port by the peak-to-peak displacement 2U / (ωA).
  const t = { duct, s: 300, u: .3, v: .2 }, n = 2000, dt = Math.PI / a.flow.omega / n;
  for (let i = 0; i < n; i++) a.stepTracer(t, dt, Math.sin((i + .5) * Math.PI / n));
  near(300 - t.s, 2 * U * 1e9 / (a.flow.omega * a.throatArea(a.state.port)), .01);
  run(2);
  for (const t of a.flow.tracers) {
    assert.ok([t.x, t.y, t.z].every(Number.isFinite)); if (t.duct) continue;
    if (t.region) assert.ok(a.flow.inside.containsPoint(t)); else { assert.ok(t.z >= a.state.box.d - 1e-9 || Math.abs(t.x) >= a.state.box.w / 2 || t.y <= 0 || t.y >= a.state.box.h); const q = a.toRoom(t); assert.ok(q.z >= -1e-6 && q.y >= -1e-6); }
  }
  assert.ok(a.flowMesh.geometry.getAttribute('head').data.array.every(Number.isFinite));
});
test('a recessed mouth carries tracers through the panel to the outer face', () => {
  const a = makeApp(); Object.assign(a.state.port, { shift: -30, outside: 1 }); const run = startFlow(a), { box, port } = a.state; run(2);
  near(a.flow.sources[0][0].center.z, box.d); let recessed = 0;
  for (const t of a.flow.tracers) {
    if (!t.duct && !t.region) assert.ok(t.z >= box.d - 1e-9 || Math.abs(t.x) >= box.w / 2 || t.y <= 0 || t.y >= box.h);
    if (t.duct && t.s < 0) { recessed++; assert.ok(t.s >= -30 && Math.hypot(t.x - port.x, t.y - port.h) <= port.r + 1e-9); near(t.z, box.d - 30 - t.s, 1e-9); }
  }
  assert.ok(recessed > 0);
});
test('the airflow view can be switched off and explains when there is no flow', () => {
  const a = makeApp(), legend = a.document.getElementById('flowLegend'), port = () => a.model.children.find(m => m.userData.group === 'port0').material, saved = a.exportBuild();
  assert.equal(legend.hidden, true); assert.equal(a.flow.running, false); assert.equal(port().opacity, 1);
  startFlow(a); assert.ok(a.flow.running && a.flowMesh.visible && !legend.hidden && port().opacity < 1);
  a.state.speakers[0].active = false; a.refresh(); assert.ok(!a.flow.running && !a.flowMesh.visible); assert.match(legend.children[0].textContent, /Select a speaker/); assert.ok(legend.children[1].hidden);
  a.state.speakers[0].active = true; a.state.box.t = 200; a.refresh(); assert.ok(!a.flow.running); assert.match(legend.children[0].textContent, /valid tuning/);
  a.state.box.t = 13; a.refresh(); assert.ok(a.flow.running);
  a.addPort(); a.stepFlow(); assert.equal(a.flow.ducts.length, 2); near(a.flow.ducts[0].peak + a.flow.ducts[1].peak, a.peakFlow(a.state.speakers, a.calculate().fb) * 1e9, 1);
  const kept = a.flow.sources[0][1].rings; a.state.ports.splice(0, 1); a.state.activePort = 0; a.refresh(); assert.equal(a.flow.sources[0][0].rings, kept); // rings stay with their port
  a.importBuild(saved); a.stepFlow(); assert.equal(a.flow.ducts.length, 1);
  airflowButton(a).onclick();
  assert.ok(legend.hidden && !a.flow.running && !a.flowMesh.visible); assert.equal(port().opacity, 1); assert.equal(a.exportBuild(), saved);
});
test('airflow controls pause, step, retime, retune and reset the view', () => {
  const a = makeApp(), legend = a.document.getElementById('flowLegend'), saved = a.exportBuild(); a.flow.count = 100; startFlow(a);
  const [warning, body] = legend.children, rows = body.children.at(-1).children[1].children, slide = (i, v) => { const input = rows[i].children[2]; input.value = String(v); input.oninput(); };
  const { flow } = a, duct = () => flow.ducts[0], fb = a.calculate().fb, full = duct().peak; assert.ok(warning.hidden && !body.hidden);
  // Paused frames leave the flow alone, and resuming does not catch up.
  flow.last = 0; a.advanceFlow(20); assert.ok(flow.phase > 0); findButton(legend, 'Pause').onclick(); const phase = flow.phase;
  a.advanceFlow(1000); assert.equal(flow.phase, phase); a.refresh(); assert.equal(flow.phase, phase); assert.equal(findButton(legend, 'Step').disabled, false);
  findButton(legend, 'Step').onclick(); near(flow.phase - phase, 4 * 2 * Math.PI * fb / 60 / 100, 1e-12);
  findButton(legend, 'Play').onclick(); const resumed = flow.phase; a.advanceFlow(1001); assert.equal(flow.phase, resumed); assert.equal(findButton(legend, 'Step').disabled, true);
  // Playback speed changes only the time step.
  slide(0, 7); assert.equal(flow.slow, 50); a.stepFlow(); near(flow.phase - resumed, 2 * Math.PI * fb / 60 / 50, 1e-12); assert.equal(duct().peak, full);
  // The cones keep their excursion: the port follows them far below the tuning and lets go above it.
  for (const f of [10, 90]) {
    slide(1, f); const r = f / fb, cones = flow.sources[1].at(-1).peak; near(flow.omega, 2 * Math.PI * f, 1e-9); near(cones / full, r, 1e-9);
    near(duct().peak / cones, 1 / Math.sqrt((1 - r * r) ** 2 + r * r), 1e-9); assert.equal(flow.sources[0][0].peak, duct().peak); assert.equal(flow.sources[1][0].peak, -duct().peak); assert.ok(duct().peak < full);
  }
  a.refresh(); near(flow.omega, 2 * Math.PI * 90, 1e-9); // edits keep a chosen frequency
  slide(1, Math.round(fb)); assert.equal(flow.frequency, null); near(duct().peak, full, 1e-3); // snaps to the tuning
  slide(2, 500); assert.equal(flow.tracers.length, 500); a.stepFlow(); slide(3, 2); near(a.flowMesh.material.uniforms.trail.value, 1 / 17);
  findButton(legend, 'Reset').onclick(); assert.deepEqual([flow.slow, flow.frequency, flow.count, flow.tracers.length, flow.trail], [100, null, 2400, 2400, 12]);
  assert.equal(a.exportBuild(), saved);
});
/* A room without obstructions, with the sound view on and no absorption unless given. */
function soundRoom(room = {}) {
  const a = makeApp(); Object.assign(a.state.room, { on: true, w: 3000, l: 4000, h: 2400, x: 1500, z: 1000, y: 800, absorb: 0 }, room); a.sound.on = true; a.refresh(); return a;
}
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
  empty.modes.forEach(m => near(m.f, 343 / 2 * Math.hypot(m.n[0] / 4, m.n[1] / 2.4, m.n[2] / 5), 2e-3));
  // A block filling one end leaves a room 4 m long.
  a.state.furniture = [{ ...a.newItem(), w: 4000, h: 2400, l: 1000, x: 2000, z: 500 }]; const short = a.furnishedModes(90), exact = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) for (let z = 0; z < 5; z++) exact.push(343 / 2 * Math.hypot(x / 4, y / 2.4, z / 4));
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
test('sound spreads at the speed of sound with the free-field pressure', () => {
  const a = soundRoom({ w: 5000, l: 5000, h: 5000, x: 2500, z: 1500, y: 2300 }), s = a.sound, g = s.grid; s.sources.length = 1; s.sources[0].cell = g.at(...g.axes.map(x => x.n >> 1));
  s.signal = 'Pulse'; s.frequency = 150; a.clearSound(); const c = g.axes.map(x => x.center[x.n >> 1]), D = s.sources[0].volume, w = Math.PI * 150;
  for (const R of [1, 1.6]) {
    a.clearSound(); const seen = [], want = [];
    while (s.time < .0122) { // the first echo arrives after this
      a.stepSound(); seen.push(a.sampleRoom(g, s.now, c[0] + R, c[1], c[2])); const u = s.time - s.dt - R / 343 - 1.1 / 150; // the field lags the signal by one step
      want.push(1.2 * D / (4 * Math.PI * R) * (4 * w ** 4 * u * u - 2 * w * w) * Math.exp(-w * w * u * u)); // ρ D″(t − R/c) / 4πR
    }
    const top = Math.max(...want.map(Math.abs)); near(Math.max(...seen.map((v, i) => Math.abs(v - want[i]))) / top, 0, .12);
  }
});
test('sound energy holds in a rigid room, decays with absorption and stays out of obstructions', () => {
  const energy = a => { const { now, before, grid: g, dt } = a.sound; let sum = 0; for (let n = g.start; n < g.end; n++) { sum += g.volume[n] * ((now[n] - before[n]) / dt / 343) ** 2; g.link.forEach((l, k) => sum += l[n] * (now[n + g.stride[k]] - now[n]) * (before[n + g.stride[k]] - before[n])); } return sum; };
  const ring = (absorb, furniture = []) => { const a = soundRoom({ absorb }); a.state.furniture = furniture.map(f => ({ ...a.newItem(), ...f })); a.refresh(); a.sound.signal = 'Pulse'; a.clearSound(); while (a.sound.time < .04) a.stepSound(); a.sound.sources = []; const start = energy(a); for (let i = 0; i < 600; i++) a.stepSound(); return [a, energy(a) / start]; };
  near(ring(0)[1], 1, .01); const bare = ring(10)[1], soft = ring(40)[1]; assert.ok(bare < .95 && soft < bare);
  const [a, kept] = ring(0, [{ name: 'Table', w: 1400, l: 800, h: 40, y: 710, x: 1500, z: 2500, absorb: 0 }, { w: 800, l: 800, h: 900, x: 600, z: 3300, absorb: 0 }]); near(kept, 1, .01);
  const g = a.sound.grid; let inside = 0; for (let n = g.start; n < g.end; n++) if (g.solid[n]) { inside++; assert.equal(a.sound.now[n], 0); } assert.ok(inside > 50);
  const [i, k] = [1.5, 2.5].map((x, n) => g.axes[2 * n].center.findIndex(c => c >= x)), j = g.axes[1].nearest(.73); assert.equal(g.link[1][g.at(i, j - 1, k)], 0); assert.ok(g.link[1][g.at(1, j - 1, 1)] > 0); // only the tabletop is closed
});
test('the box resonance drives the port as in the airflow view, a quarter cycle behind at the tuning', () => {
  const a = soundRoom(), s = a.sound; for (const f of [s.tuning, 25, 100]) {
    s.frequency = f; a.clearSound(); while (s.time < 1.5) a.stepSound(); let cone = 0, port = 0, both = 0; const n = Math.round(20 / f / s.dt);
    for (let i = 0; i < n; i++) { a.stepSound(); const x = s.moved[0][0], y = s.moved[1][0]; cone += x * x; port += y * y; both += x * y; }
    const r = f / s.tuning, gain = 1 / Math.hypot(1 - r * r, r); near(Math.sqrt(port / cone), gain, .03 * gain); near(both / cone, -(1 - r * r) * gain ** 2, .04);
  }
});
test('the sound view toggles from the room inputs, follows edits and keeps its controls to itself', () => {
  const a = makeApp(), room = a.document.getElementById('room'), legend = a.document.getElementById('soundLegend'), button = () => room.children.find(c => c.show); assert.equal(button(), undefined);
  const toggle = room.children[0].children[0]; toggle.checked = true; toggle.onchange(); const saved = a.exportBuild(); startFlow(a); assert.ok(legend.hidden && a.flow.running);
  button().onclick(); assert.ok(a.sound.running && !legend.hidden && !a.flow.on && !a.flow.running && a.soundSlices[0].mesh.visible && !a.soundSlices[1].mesh.visible); assert.equal(a.exportBuild(), saved);
  a.sound.last = 0; a.advanceSound(50); assert.ok(a.sound.time > 0 && a.sound.panel.readout.textContent); const { time, now } = a.sound; a.refresh(); assert.ok(a.sound.time === time && a.sound.now === now); // unrelated edits keep the waves
  a.state.speakers[0].exc = 5; a.refresh(); assert.equal(a.sound.time, 0); a.advanceSound(100); const started = a.sound.time; assert.ok(started > 0); // a new source starts over
  findButton(legend, 'Pause').onclick(); a.advanceSound(500); assert.equal(a.sound.time, started); findButton(legend, 'Step').onclick(); assert.ok(a.sound.time > started); findButton(legend, 'Play').onclick();
  const pitch = legend.children[1].children.at(-1).children[1].children[1].children[2]; pitch.value = '90'; pitch.oninput(); assert.ok(a.sound.frequency === 90 && a.sound.time === 0); // a new tone starts in a silent room
  findButton(legend, 'Loudness').onclick(); assert.equal(a.soundSlices[0].mesh.material.uniforms.loud.value, 1); findButton(legend, 'Pulse').onclick(); assert.equal(a.sound.time, 0);
  findButton(legend, 'Reset').onclick(); assert.ok(a.sound.view === 'Pressure' && a.sound.signal === 'Tone');
  a.state.speakers[0].active = false; a.refresh(); assert.ok(!a.sound.running && !a.soundSlices[0].mesh.visible); assert.match(legend.children[0].textContent, /Select a speaker/); a.state.speakers[0].active = true;
  a.state.room.x = 10; a.refresh(); assert.match(legend.children[0].textContent, /left wall/); a.state.room.x = 1200; a.refresh(); assert.ok(a.sound.running);
  airflowButton(a).onclick(); assert.ok(a.flow.on && !a.sound.on && legend.hidden); button().onclick(); toggle.checked = false; toggle.onchange(); assert.ok(!a.sound.on && legend.hidden && !a.sound.running);
});
test('obstructions are added, edited, removed and saved, and old build files still load', () => {
  const a = makeApp(), room = a.document.getElementById('room'); a.state.room.on = true; a.rebuildInputs(); a.refresh(); const out = a.document.getElementById('roomOut'), empty = rowValue(out, 'Length');
  for (const kind of ['Sofa', 'Table', 'Bookcase', 'Bed', 'Box', 'Box']) findButton(room, '+ ' + kind).onclick(); assert.equal(a.roomError(), ''); assert.deepEqual(Array.from(a.state.furniture, f => f.name).slice(-2), ['Box', 'Box 2']);
  a.state.furniture.forEach((f, i) => a.state.furniture.slice(0, i).forEach(o => assert.ok(Math.abs(o.x - f.x) >= (o.w + f.w) / 2 || Math.abs(o.z - f.z) >= (o.l + f.l) / 2, f.name + ' overlaps ' + o.name)));
  assert.notEqual(rowValue(out, 'Length'), empty); assert.match(rowValue(out, 'Length'), /34\.3 empty/); assert.ok(rowValue(out, 'Sofa'));
  a.state.furniture[0].w += 100; a.refresh(true); assert.match(rowValue(out, 'Length'), /Updates when/); a.refresh(); assert.match(rowValue(out, 'Length'), /empty/);
  const text = a.exportBuild(), b = makeApp(); b.importBuild(text); assert.equal(b.exportBuild(), text); assert.equal(b.state.furniture.length, 6);
  const old = JSON.parse(text); delete old.state.furniture; delete old.state.room.absorb; b.importBuild(JSON.stringify(old)); assert.equal(b.state.furniture.length, 0); assert.equal(b.state.room.absorb, 10);
  old.state.furniture = [{ name: 'x' }]; assert.throws(() => b.importBuild(JSON.stringify(old)), /furniture 1 › w is missing/);
  const slider = () => room.children.flatMap(c => c.children || []).find(c => c.children?.[0]?.textContent === 'From left wall (mm)').children[1]; a.state.room.w = 8000; a.refresh(); assert.equal(slider().max, 8000); a.state.room.w = 4000; a.refresh();
  while (a.state.furniture.length) findButton(room, 'Remove obstruction').onclick(); assert.equal(rowValue(out, 'Length'), empty);
  Object.assign(a.state.room, { w: 600, l: 600, h: 500 }); a.addItem('Bed'); assert.ok(a.state.furniture[0].w <= 600 && a.state.furniture[0].l <= 600);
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
/* Response workspace. */
const flat = e => [e, ...(e.children || []).flatMap(flat)], textOf = e => flat(e).map(x => typeof x === 'string' ? x : x.textContent || '').join(' ');
function openResponse(a) { findButton(a.document.getElementById('workspaces'), 'Response').onclick(); }
test('the port handed to the response model keeps the effective length and tuning of the geometry', () => {
  const a = makeApp(), { portMass } = require('../assets/js/physics/port.js'), air = { density: 1.2, speed: 343 };
  for (const change of [{}, { section: 'Rectangular' }, { shift: 0, angle: 60 }, { shape: 'Exponential', flare: 20, inside: 3, outside: 3 }, { section: 'Round', shape: 'Linear' }, { shape: 'Exponential', flare: 10, straight: 2000 }, { flare: 0 }]) {
    Object.assign(a.state.port, change); const d = a.duct(a.state.port), area = a.throatArea(a.state.port) / 1e6;
    near(portMass(d, air) * area / 1.2 * 1000 / a.effective(), 1, 2e-3); near(d.segments.reduce((sum, s) => sum + s.length, 0) * 1000, a.portLength(), 1e-9);
  }
});
test('the response workspace asks for missing values, then simulates the modelled box', () => {
  const a = makeApp(); openResponse(a); const $ = id => a.document.getElementById(id);
  assert.equal($('workGeometry').hidden, true); assert.equal($('simEmpty').hidden, false); assert.match($('simEmptyText').textContent, /Fs, .*moving mass or equivalent volume/);
  $('simExample').onclick(); assert.equal($('simEmpty').hidden, true); assert.equal($('simCharts').children.length, 7);
  const { result, sum } = a.response.last; near(result.fb / a.calculate().fb, 1, .005); assert.ok(sum.f3 > 20 && sum.f3 < 200); assert.match(textOf($('simResults')), /made-up values, not a real product/);
  a.state.simulation.kind = 'Sealed'; a.response.update(); assert.equal($('simCharts').children.length, 6); assert.equal(a.response.last.result.fb, null);
  a.state.box.w = 20; a.response.update(); assert.match($('simEmptyText').textContent, /Net volume must be positive/); assert.equal(a.response.last, null);
});
test('driver entries accept units, reject bad input and keep the last value', () => {
  const { parseEntry } = require('../assets/js/simulation.js'), context = globalThis.SPM; assert.ok(context.simulation);
  const units = require('../assets/js/physics/units.js'); context.units = units;
  near(parseEntry('12', 'L'), 12); near(parseEntry(' 1 ft3 ', 'L'), 28.316846592); near(parseEntry('0.5 in', 'mm'), 12.7); near(parseEntry('68 °F'.replace('68 °F', '293.15 K'), '°C'), 20); assert.equal(parseEntry('  ', 'L'), null);
  assert.throws(() => parseEntry('12 kg', 'L'), /different quantities/); assert.throws(() => parseEntry('abc', 'L'), /Enter a number/); assert.throws(() => parseEntry('3 furlongs', 'mm'), /Unknown unit/);
  const a = makeApp(); openResponse(a); const field = label => a.document.getElementById('simDriver').children.find(r => r.children?.[0]?.textContent === label).children[1];
  const fs = field('Resonance Fs (Hz)'); fs.value = '40'; fs.onchange(); assert.equal(a.state.simulation.driver.fs, 40); fs.value = '-3'; fs.onchange(); assert.equal(a.state.simulation.driver.fs, 40);
  fs.value = ''; fs.onchange(); assert.equal(a.state.simulation.driver.fs, null);
});
test('builds keep the driver, and older or damaged files are handled', () => {
  const a = makeApp(), d = a.state.simulation.driver; Object.assign(d, { fs: 31.5, model: 'Test', vas: 40 }); a.state.simulation.qa = 80; const text = a.exportBuild();
  d.fs = 99; a.state.simulation.qa = null; a.importBuild(text); assert.equal(a.state.simulation.driver.fs, 31.5); assert.equal(a.state.simulation.driver.re, null); assert.equal(a.state.simulation.qa, 80);
  const old = JSON.parse(text); delete old.state.simulation; a.importBuild(JSON.stringify(old)); assert.equal(a.state.simulation.driver.fs, null); assert.equal(a.state.simulation.voltage, 2.83);
  const partial = JSON.parse(text); delete partial.state.simulation.driver.pe; delete partial.state.simulation.air; a.importBuild(JSON.stringify(partial)); assert.equal(a.state.simulation.driver.pe, null); assert.equal(a.state.simulation.air.temperature, 20);
  for (const [key, value] of [['voltage', 0], ['kind', 'Horn'], ['driver', null], ['qa', 'x']]) { const bad = JSON.parse(text); bad.state.simulation[key] = value; assert.throws(() => a.importBuild(JSON.stringify(bad)), /simulation/); }
  assert.equal(a.state.simulation.air.temperature, 20);
});
test('contradictory driver values are shown and the data export has one row per frequency', () => {
  const a = makeApp(); openResponse(a); a.document.getElementById('simExample').onclick(); Object.assign(a.state.simulation.driver, { bl: 12, maker: 'x' }); a.response.update();
  assert.match(textOf(a.document.getElementById('simResults')), /contradict each other/);
  const { toCSV } = require('../assets/js/simulation.js'), rows = toCSV(a.response.last.result, ['Port, "1"']).trim().split('\r\n'); assert.equal(rows.length, 241); assert.ok(rows.every(r => r.split(',').length === 10));
});
test('half of the eddy-current pair is reported instead of ignored', () => {
  const a = makeApp(); openResponse(a); a.document.getElementById('simExample').onclick(); a.state.simulation.driver.l2 = 1; a.response.update();
  assert.match(a.document.getElementById('simEmptyText').textContent, /L2 and R2 belong together/); a.state.simulation.driver.r2 = 3; a.response.update(); assert.ok(a.response.last);
});
test('a passive radiator box asks for its values, then shows its travel in the charts, results and export', () => {
  const a = makeApp(); openResponse(a); const $ = id => a.document.getElementById(id), s = a.state.simulation; $('simExample').onclick(); s.kind = 'Passive radiator'; a.response.buildInputs(); a.response.update();
  assert.match($('simEmptyText').textContent, /for the passive radiator: Resonance Fs, Mechanical Qms, Cone area Sd, moving mass/);
  Object.assign(s.radiator, { fs: 20, qms: 8, sd: 330, mms: 90, added: 60, xmax: 12 }); a.response.update(); const { result, sum } = a.response.last;
  near(result.system.radiator.mms, .15); near(result.system.radiator.sd, .033); near(result.system.radiator.fs, 20 * Math.sqrt(90 / 150)); assert.equal($('simCharts').children.length, 7); assert.ok(sum.radiator.peak > 0);
  const { toCSV } = require('../assets/js/simulation.js'), rows = toCSV(result, ['Port']).trim().split('\r\n').map(r => r.split(',')), column = rows[0].indexOf('Passive radiator excursion one way peak (mm)'); assert.ok(rows.every(r => r.length === rows[0].length)); near(+rows[50][column] / result.rows[49].radiatorPeak / 1000, 1, 1e-5);
  s.radiator.xmax = .5; a.response.update(); const limited = a.response.last.sum; near(limited.excursionVoltage, 2.83 * .0005 / limited.radiator.peak, 1e-9); assert.ok(limited.excursionVoltage < sum.excursionVoltage);
  s.radiator.vas = 1; a.response.update(); assert.match(textOf($('simResults')), /mass and equivalent volume contradict/); s.radiator.vas = null;
  for (const kind of ['Sealed', 'Infinite baffle', 'Ported']) { s.kind = kind; a.response.update(); const lines = toCSV(a.response.last.result, ['Port']).trim().split('\r\n').map(r => r.split(',').length); assert.ok(lines.every(n => n === lines[0]), kind); }
  const old = JSON.parse(a.exportBuild()); delete old.state.simulation.radiator; delete old.state.simulation.panel; a.importBuild(JSON.stringify(old)); assert.equal(a.state.simulation.radiator.fs, null); assert.equal(a.state.simulation.panel.modulus, null);
});
test('the mark on a required value goes away once a value that replaces it is entered', () => {
  const a = makeApp(); openResponse(a); const row = label => a.document.getElementById('simDriver').children.find(r => r.children?.[0]?.textContent === label), mark = label => row(label).children[0].children[0].textContent;
  assert.equal(mark('Equivalent volume Vas (L)'), 'required'); const mms = row('Moving mass Mms (g)').children[1]; mms.value = '20'; mms.onchange(); assert.equal(mark('Equivalent volume Vas (L)'), ''); assert.equal(mark('Moving mass Mms (g)'), ''); assert.equal(mark('Resonance Fs (Hz)'), 'required');
});
test('panel resonances need entered material values and rise with bracing', () => {
  const a = makeApp(); openResponse(a); const out = () => textOf(a.document.getElementById('simPanelOut')), t = a.state.simulation.panel; assert.match(out(), /Still needed: elastic modulus, density, Poisson/);
  Object.assign(t, { modulus: 4, density: 750, poisson: .3 }); a.response.update(); const low = () => Number(/(\d+)–(\d+) Hz/.exec(out())[1]), before = low(); assert.match(out(), /Front and back, 199 × 397 mm/); near(before, Math.PI / 2 * Math.sqrt(4e9 * .013 ** 2 / (12 * .91 * 750)) * (1 / .199 ** 2 + 1 / .397 ** 2), .5); t.bracesH = 1; a.response.update(); assert.ok(low() > before);
});
test('an impedance file fills the driver, and a bad file changes nothing', () => {
  const a = makeApp(); openResponse(a); const { freeAir } = require('../assets/js/physics/impedance.js'), d = () => a.state.simulation.driver, fit = a.document.getElementById('simFit'), real = { re: 5.8, fs: 32, qms: 4.2, qes: .38, le: .0004, l2: .0009, r2: 4 };
  const text = Array.from({ length: 200 }, (_, i) => { const f = 4 * 1000 ** (i / 199), z = freeAir(real, f); return [f, Math.hypot(...z), Math.atan2(z[1], z[0]) * 180 / Math.PI].join(' '); }).join('\n');
  Object.assign(d(), { sd: 200, mms: 30, bl: 99, qts: 9 }); a.response.importDriver('w.zma', text); near(d().fs, 32, .01); near(d().qes, .38, .001); near(d().le, .4, .002); assert.deepEqual([d().sd, d().mms, d().bl, d().qts], [200, 30, null, null]); assert.ok(a.response.last);
  assert.equal(fit.hidden, false); assert.match(textOf(fit), /close fit/); const before = JSON.stringify(d()); a.response.importDriver('x.zma', 'nothing'); a.response.importDriver('w.frd', text); a.response.importDriver('x.json', '{"format":"other"}'); a.response.importDriver('x.json', '{broken'); a.response.importDriver('x.json', '{"format":"speaker-driver","version":1}'); assert.equal(JSON.stringify(d()), before);
  a.document.getElementById('simExample').onclick(); assert.equal(fit.hidden, true);
});
test('drivers are saved in the browser, loaded, replaced, removed and exchanged as files', () => {
  const a = makeApp(); openResponse(a); const p = a.document.getElementById('simDriver'), d = a.state.simulation.driver, list = () => p.children[1].children[1], names = () => list().children.map(o => o.textContent), pick = n => { const e = list(); e.value = String(names().indexOf(n) - 1); e.onchange(); };
  pick('Dayton Audio RS100-4'); assert.equal(d.fs, 84.79); assert.ok(a.response.last.sum.f3 > 30 && a.response.last.sum.f3 < 60); assert.ok(a.response.last.result.system.driver.checks.every(c => c.level === 'ok'));
  Object.assign(d, { maker: 'Me', model: 'One', fs: 40 }); findButton(p, 'Save to library').onclick(); d.fs = 41; findButton(p, 'Save to library').onclick(); assert.equal(names().filter(n => n === 'Me One').length, 1);
  findButton(p, 'Clear driver').onclick(); assert.equal(d.fs, null); pick('Me One'); assert.equal(d.fs, 41); a.response.importDriver('d.json', JSON.stringify({ format: 'speaker-driver', version: 1, driver: { ...d, fs: 33 } })); assert.equal(d.fs, 33);
  findButton(p, 'Remove from library').onclick(); assert.ok(!names().includes('Me One')); a.stored.set('drivers', '[{"fs":"x"},5]'); a.response.buildInputs(); assert.equal(names().length, 3);
});
test('a free-standing speaker uses the modelled box, and older files stay in a large wall', () => {
  const a = makeApp(); openResponse(a); const $ = id => a.document.getElementById(id), s = a.state.simulation; $('simExample').onclick(); const wall = a.response.last.result.rows, f3 = a.response.last.sum.f3; assert.equal(s.space, 'In a large wall');
  s.space = 'Free-standing'; a.response.buildInputs(); a.response.update(); const { result, sum } = a.response.last; const at = result.rows.findIndex(r => r.f > 45); near(result.rows[at].splCone, wall[at].splCone - 6.02, .15); near(result.rows[at].splPort, wall[at].splPort - 6.02, .15);
   near(sum.f3, f3, 1e-9); assert.ok(sum.step > 100 && sum.step < 700, 'step ' + sum.step); assert.equal($('simCharts').children.length, 8);
  const cone = result.system.space.cone; a.response.update(); assert.equal(a.response.last.result.system.space.cone, cone); a.state.box.w += 60; a.response.update(); assert.ok(a.response.last.sum.step < sum.step);
  a.state.speakers[0].x = 200; a.response.update(); assert.match($('simEmptyText').textContent, /past the edge of the front/); a.state.speakers[0].x = 0;
  const old = JSON.parse(a.exportBuild()); assert.equal(old.state.simulation.space, 'Free-standing'); delete old.state.simulation.space; a.importBuild(JSON.stringify(old)); assert.equal(a.state.simulation.space, 'In a large wall');
});
