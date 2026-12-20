const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const three = require('./three.min.js');

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];

class Element {
  constructor() { this.children = []; this.style = {}; this.parentElement = this; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener(name, callback) { this['on' + name] = callback; } setAttribute() {}
  reportValidity() { return true; }
  getBoundingClientRect() { return {width: 800, height: 600}; }
  getContext() { return {fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}}; }
}
function makeApp() {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    createElement() { return new Element(); }
  };
  class Renderer {
    setPixelRatio() {} setSize() {} setClearColor() {} render() {} clear() {}
  }
  class Controls {
    constructor() { this.target = new three.Vector3(); }
    update() {} addEventListener() {}
  }
  const THREE = {...three, WebGLRenderer: Renderer, OrbitControls: Controls,
    STLLoader: class { parse() { return new three.BoxGeometry(2, 4, 6).translate(8, 9, 10); } }};
  const context = {document, THREE, devicePixelRatio: 1, addEventListener() {},
    ResizeObserver: class { observe() {} }, requestAnimationFrame() {},
    getComputedStyle() { return {getPropertyValue() { return '#ffffff'; }}; }};
  const start = 'rebuildInputs(); resize(); buildViews(); refresh(); loop();';
  const instrumented = script.replace(start,
    'globalThis.api={state,calculate,effective,portLength,radiusAt,profile,pathAt,ringAt,frustumVolume,peakFlow,lengthResult,speakerDistance,speakerRadius,speakerProfile,areaBounds,measure,refresh,rebuildInputs,model,planes,sectionMats,wallMat,panelMat,document}; ' + start);
  assert.notEqual(instrumented, script);
  vm.runInNewContext(instrumented, context, {filename: 'index.html'});
  return context.api;
}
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
  Object.assign(p, {inside: 1, outside: 1, flare: 0, straight: 100, innerStraight: 0, angle: 0});
  near(a.effective(), 100 + 1.2*p.r);
  const m = a.calculate();
  near(m.fb, 343000/(2*Math.PI)*Math.sqrt(Math.PI*p.r**2/(m.volume*1e6*m.le)));
});
test('flare profiles and frustum volume match boundaries', () => {
  const a = makeApp();
  for (const shape of ['S-curve', 'Exponential', 'Linear']) {
    near(a.profile(0, shape), 0); near(a.profile(1, shape), 1);
  }
  near(a.frustumVolume(2, 2, 5), 20*Math.PI);
  near(a.frustumVolume(2, 4, 3), 28*Math.PI);
});
test('bend direction, sign and centerline length', () => {
  const a = makeApp(), p = a.state.port;
  Object.assign(p, {flare: 0, straight: 0, innerStraight: 0, radius: 20, angle: 90, dir: 'Down'});
  near(a.portLength(), 10*Math.PI);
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
  a.state.box.w = 2*a.state.box.t;
  assert.ok(Number.isNaN(a.calculate().fb));
  assert.equal(a.lengthResult(), null);
  a.refresh();
});
test('speaker recess collision and separation', () => {
  const a = makeApp(), s = a.state.speakers[0];
  assert.equal(a.speakerDistance({x:s.x,y:s.h,z:20}, s), -1);
  assert.ok(a.speakerDistance({x:s.x+200,y:s.h,z:20}, s) > 0);
  s.shape = 'Two cylinders';
  assert.equal(a.speakerDistance({x:s.x,y:s.h,z:60}, s), -1);
});
test('peak flow sums only selected speakers in SI units', () => {
  const a = makeApp();
  const s = {cone: 100, exc: 10, active: true};
  const expected = 2 * Math.PI * 50 * Math.PI * 0.05**2 * 0.01;
  near(a.peakFlow([s, {...s, active: false}], 50), expected);
  near(a.peakFlow([s, s], 50), 2 * expected);
  near(a.peakFlow([], 50), 0);
});
test('each flare count reaches the requested tuning', () => {
  const a = makeApp();
  for (const count of [0, 1, 2]) {
    a.state.flareCount = count;
    const result = a.lengthResult();
    assert.ok(result && result.straight >= 0);
    const p = {...a.state.port, straight: result.straight,
      flare: count ? a.state.port.flare : 0,
      inside: count === 2 ? a.state.port.inside : 1,
      outside: count ? a.state.port.outside : 1};
    near(a.calculate(p).fb, a.state.target, 0.01);
  }
});

test('two-cylinder depth controls the step, clearance and displaced volume', () => {
  const a = makeApp(), s = a.state.speakers[0];
  Object.assign(s, {shape: 'Two cylinders', diam: 100, cone: 60, depth: 80, outerDepth: 20});
  assert.equal(a.speakerRadius(s, 19), 50);
  assert.equal(a.speakerRadius(s, 21), 30);
  assert.equal(a.speakerDistance({x: s.x + 40, y: s.h, z: 25}, s), 5);
  const before = a.calculate().volume;
  s.outerDepth = 50;
  near(before - a.calculate().volume, Math.PI * (50**2 - 30**2) * 30 / 1e6);
  assert.equal(a.speakerDistance({x: s.x + 40, y: s.h, z: 25}, s), -1);
  s.outerDepth = 0;
  near(a.speakerDistance({x: s.x + 40, y: s.h, z: 1}, s), 10);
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
  file.files = [{name: 'box.stl', async arrayBuffer() { return new ArrayBuffer(0); }}];
  await file.onchange();
  near(a.state.box.w, 20); near(a.state.box.h, 40); near(a.state.box.d, 60);
  a.state.box.meshVolume = 1;
  changeScale(0.5);
  near(a.state.box.w, 1); near(a.state.box.h, 2); near(a.state.box.d, 3);
  assert.equal(a.state.box.meshVolume, 0);
  changeScale(10);
  near(a.state.box.w, 20); near(a.state.box.h, 40); near(a.state.box.d, 60);
});
