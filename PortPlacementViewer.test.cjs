const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, 'PortPlacementViewer.html'), 'utf8');
const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];

class Vector3 {
  constructor(x = 0, y = 0, z = 0) { this.set(x, y, z); }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { return this.set(v.x, v.y, v.z); }
  clone() { return new Vector3().copy(this); }
  addScaledVector(v, n) { return this.set(this.x + v.x*n, this.y + v.y*n, this.z + v.z*n); }
  multiplyScalar(n) { return this.set(this.x*n, this.y*n, this.z*n); }
  crossVectors(a, b) { return this.set(a.y*b.z-a.z*b.y, a.z*b.x-a.x*b.z, a.x*b.y-a.y*b.x); }
  normalize() { const n = Math.hypot(this.x, this.y, this.z); return n ? this.multiplyScalar(1/n) : this; }
  negate() { return this.multiplyScalar(-1); }
}
class Object3D {
  constructor(geometry, material) {
    this.geometry = geometry; this.material = material; this.children = [];
    this.position = new Vector3(); this.rotation = {}; this.userData = {};
  }
  add(o) { this.children.push(o); }
  remove(o) { this.children.splice(this.children.indexOf(o), 1); }
  traverse(fn) { fn(this); this.children.forEach(c => c.traverse(fn)); }
  setAttribute() {} setIndex() {} computeVertexNormals() {} dispose() {}
}
class Geometry extends Object3D {}
class Element {
  constructor() { this.children = []; this.style = {}; this.parentElement = this; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  addEventListener() {} setAttribute() {}
  getBoundingClientRect() { return {width: 800, height: 600}; }
}
function makeApp() {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    createElement() { return new Element(); }
  };
  class Renderer {
    constructor() {} setPixelRatio() {} setSize() {} setClearColor() {} render() {}
  }
  class Controls {
    constructor() { this.target = new Vector3(); }
    update() {} addEventListener() {}
  }
  class Shape {
    constructor() { this.holes = []; }
    moveTo() {} lineTo() {} closePath() {}
  }
  class Path extends Shape { constructor() { super(); } absarc() {} }
  const THREE = {
    Vector3, Vector2: class {}, WebGLRenderer: Renderer, OrbitControls: Controls,
    Scene: Object3D, Group: Object3D, Mesh: Object3D, HemisphereLight: Object3D,
    GridHelper: class extends Object3D { constructor() { super(); this.material = {}; } },
    DirectionalLight: Object3D, Plane: class { constructor(normal, constant) { this.normal = normal; this.constant = constant; } },
    PerspectiveCamera: class extends Object3D { updateProjectionMatrix() {} },
    MeshStandardMaterial: class { constructor(o) { Object.assign(this, o); } },
    BoxGeometry: Geometry, LatheGeometry: Geometry, ExtrudeGeometry: Geometry,
    BufferGeometry: Geometry, Float32BufferAttribute: class {},
    Shape, Path, DoubleSide: 2, Raycaster: class {}
  };
  const context = {document, THREE, devicePixelRatio: 1, addEventListener() {},
    ResizeObserver: class { observe() {} }, requestAnimationFrame() {},
    getComputedStyle() { return {getPropertyValue() { return '#ffffff'; }}; }};
  const instrumented = script.replace('rebuildInputs();resize();buildViews();refresh();loop();',
    'globalThis.api={state,calculate,effective,portLength,radiusAt,profile,pathAt,ringAt,frustumVolume,peakFlow,lengthResult,speakerDistance,areaBounds,measure,refresh,rebuildInputs}; rebuildInputs();resize();buildViews();refresh();loop();');
  vm.runInNewContext(instrumented, context, {filename: 'PortPlacementViewer.html'});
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
