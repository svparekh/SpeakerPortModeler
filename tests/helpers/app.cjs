const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const three = require('../../assets/vendor/three/three.min.js');

/* Unless asOpened is set, tests start without driver data and with two made-up speakers, so they do not depend on the drivers the page opens with. */
const script = fs.readFileSync(path.join(__dirname, '..', '..', 'assets', 'js', 'app.js'), 'utf8'), opening = 'let state = initial()', blank = `${opening}; state.simulation = SPM.simulation.defaults();
  Object.assign(state.speakers[0], { name: 'Woofer', diam: 167, cone: 112, rear: 112, exc: 10, depth: 80 }); Object.assign(state.speakers[1], { name: 'Tweeter', diam: 100, cone: 67, rear: 67, exc: 1, depth: 42, sealed: false }); for (const s of state.speakers) s.driver = SPM.simulation.defaults().driver; let selected`;
assert.ok(script.includes(opening + ', selected'));
// The page's other own scripts, in the order the page loads them.
const modules = [...fs.readFileSync(path.join(__dirname, '..', '..', 'index.html'), 'utf8').matchAll(/<script src="(assets\/js\/.*?)"/g)].map(m => m[1]).filter(f => f !== 'assets/js/app.js')
  .map(f => ({ f, code: fs.readFileSync(path.join(__dirname, '..', '..', f), 'utf8') }));


class Element {
  constructor() { this.children = []; this.style = { setProperty() { } }; this.dataset = {}; this.parentElement = this; }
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
/* The airflow is on when the app opens; tests start with it and the room off unless asOpened is set. */
function makeApp({ theme, systemDark = true, asOpened = false, meshTools = null } = {}) {
  const elements = new Map();
  const document = {
    getElementById(id) { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); },
    createElement() { return new Element(); },
    documentElement: { dataset: theme ? { theme } : {} }
  };
  class Renderer {
    constructor() { this.state = { buffers: { stencil: { setMask() { } } } }; }
    setPixelRatio() { } setSize() { } setClearColor() { } render() { } clear() { } clearStencil() { } setRenderTarget() { } getPixelRatio() { return 1; } getDrawingBufferSize(v) { return v.set(800, 600); }
  }
  class Controls {
    constructor() { this.target = new three.Vector3(); }
    update() { } addEventListener() { }
  }
  /* Arrows that a test drags through the places given. */
  class Arrows extends three.Object3D {
    setSpace() { } setSize() { } attach(o) { this.object = o; this.visible = true; } detach() { this.object = undefined; this.visible = false; }
    drag(...places) { this.dragging = true; this.dispatchEvent({ type: 'dragging-changed', value: true }); for (const p of places) { this.object.position.set(...p); this.dispatchEvent({ type: 'objectChange' }); } this.dragging = false; this.dispatchEvent({ type: 'dragging-changed', value: false }); }
  }
  const THREE = {
    ...three, WebGLRenderer: Renderer, OrbitControls: Controls, TransformControls: Arrows,
    PMREMGenerator: class { fromScene() { return { texture: null }; } dispose() { } },
    STLLoader: class { parse() { return new three.BoxGeometry(2, 4, 6).translate(8, 9, 10); } }, ...meshTools?.THREE && Object.fromEntries(['STLLoader', 'OBJLoader', 'GLTFLoader', 'ThreeMFLoader'].map(k => [k, meshTools.THREE[k]]))
  };
  const listeners = {}, frames = [], workers = [], stored = new Map(theme ? [['theme', theme]] : []);
  const context = {
    document, THREE, fflate: meshTools?.fflate, TextDecoder, devicePixelRatio: 1, addEventListener(name, callback) { listeners[name] = callback; },
    ResizeObserver: class { observe() { } },
    requestAnimationFrame(callback) { frames.push(callback); return frames.length; },
    cancelAnimationFrame(id) { frames[id - 1] = null; },
    localStorage: { getItem(key) { return stored.get(key) ?? null; }, setItem(key, value) { stored.set(key, value); }, removeItem(key) { stored.delete(key); } },
    Worker: class { constructor() { this.sent = []; workers.push(this); } postMessage(m) { this.sent.push(m); } terminate() { this.ended = true; } },
    matchMedia(query) { return { matches: query.includes('color-scheme') ? systemDark : true, addEventListener() { } }; }, performance, btoa, atob, setTimeout() { }, clearTimeout() { }
  };
  const start = 'rebuildInputs(); resize(); buildViews(); refresh(); loop();';
  const instrumented = (asOpened ? script : script.replace(opening + ', selected', blank)).replace(start,
    'globalThis.api={noiseView,showLegend,order,selection,controls,choose,spotOf,history,plaster,sizeErrors,solveLength,drawSpeaker,moveCones,driverShape,state,calculate,effective,portLength,radiusAt,profile,pathAt,frustumVolume,peakFlow,lengthResult,speakerDistance,speakerRadius,speakerProfile,areaBounds,measure,refresh,rebuildInputs,model,planes,sectionMats,wallMat,panelMat,document,portSliceArea,rearOpening,obstructionOverlap,meshCrosses,meshPrepare,pipeResonance,geometryError,endLength,portGap,openingToArea,addPort,throatArea,cabinetGaps,mouthGap,imageDistances,mouthPoint,roomEnd,roomError,boundaryGain,nearestMode,toRoom,exportBuild,importBuild,roomGroup,flow,flowProblem,coneParts,sound,soundSlices,stepSound,clearSound,advanceSound,furnishedModes,sampleRoom,itemImages,itemGap,mouthHit,itemVolume,decayTime,addItem,newItem,duct,response,get skippedHoles(){return skippedHoles;},placeGapLabels,camera,get sectionLabels(){return sectionLabels;}}; ' + start);
  assert.notEqual(instrumented, script);
  // Looking up Math in the sandbox is very slow, so the scripts get it as an argument.
  const run = (code, filename) => vm.runInContext('(Math => {' + code + '\n})(Math);', context, { filename });
  vm.createContext(context); for (const { f, code } of modules) run(code, f);
  run(instrumented, 'assets/js/app.js');
  context.api.listeners = listeners; context.api.stored = stored; context.api.workers = workers; context.api.SPM = context.SPM;
  // Runs queued animation frames other than the render loop.
  context.api.flushFrames = () => frames.splice(0).forEach(f => { if (f && f.name !== 'loop') f(); });
  if (!asOpened) { const a = context.api; a.state.room.on = a.flow.view.on = false; a.rebuildInputs(); a.refresh(); }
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
/* Speed of sound in the default air, 20 °C, 1013.25 hPa, 50 %. By hand: vapour 0.5 · 2339 Pa / 101325 Pa = 1.154 % by volume, so M = 28.839 g/mol, cp = 3.5062 R,
   γ = 1.3990 and c = √(1.3990 · 8.31446 · 293.15 / 0.028839) = 343.86 m/s. The program's own digits are used, so that tests of geometry are exact. */
const SPEED = require('../../assets/js/physics/air.js').air().speed; assert.ok(Math.abs(SPEED - 343.86) < .01);
function near(actual, expected, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `expected ${expected}, got ${actual}`);
}
function airflowButton(a) { return a.document.getElementById('views').children.find(b => b.id === 'airflow'); }
/* A made-up solution of a coarse grid around the present design: air moves evenly along the depth with sin of the phase, up to the given speed, and all cells hold air. */
function madeUpFlow(spec, speed = 10) {
  const n = 12, line = (a, b) => Float32Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n), edges = [line(-.3, .3), line(-.1, .6), line(-.2, .8)], N = 48, wave = Array.from({ length: N }, (_, i) => Math.sin(2 * Math.PI * (i + 1) / N)), area = spec.ports.map(() => .001);
  const frames = wave.map(w => { const data = new Int16Array(4 * n ** 3); for (let c = 0; c < n ** 3; c++) { data[4 * c + 2] = Math.round(32767 * w); data[4 * c + 3] = 16384; } return { data, top: speed, high: 100 }; });
  return { frequency: spec.frequency, cells: 1e6, across: 10, finest: .004, steps: 480, cycles: 5, change: .004, settled: true, seconds: 40, stepMs: 15, sweeps: 12, residual: 1e-4, halvings: 0, density: 1.2, area, drive: wave, flows: area.map(A => wave.map(w => w * speed * A)), pressure: wave.map(w => 500 * w), top: 1.5 * speed, flow: area.map(A => [speed * A, 0]), push: [500, 0], lengths: spec.ports.map(() => 150), peaks: area.map(() => wave.map(w => Float32Array.from({ length: 40 }, () => Math.abs(w) * speed))), frames, edges, open: new Uint8Array(n ** 3).fill(1), device: 'Test' };
}
/* Turns the airflow view on, runs the solver and answers for it. The solver needs driver data, so a build without gets those of the example. */
function solveFlow(a, speed) {
  const d = a.state.simulation.driver; if (d.fs === null) Object.assign(d, a.SPM.simulation.example);
  if (!a.flow.view.on) airflowButton(a).onclick(); else a.refresh(); a.flow.run(); const worker = a.workers.at(-1), { spec } = worker.sent.filter(m => m.type === 'solve').at(-1); worker.onmessage({ data: { type: 'started', device: 'Test' } }); worker.onmessage({ data: { type: 'done', result: madeUpFlow(spec, speed) } }); return spec;
}
/* A room without obstructions, with the sound view on and no absorption unless given. */
function soundRoom(room = {}) {
  const a = makeApp(); Object.assign(a.state.room, { on: true, w: 3000, l: 4000, h: 2400, x: 1500, z: 1000, y: 800, absorb: 0 }, room); a.sound.on = true; a.refresh(); return a;
}
const flat = e => [e, ...(e.children || []).flatMap(flat)], textOf = e => flat(e).map(x => typeof x === 'string' ? x : x.textContent || '').join(' ');
module.exports = { makeApp, fieldInput, findButton, rowValue, FREE, FLANGED, SPEED, near, flat, textOf, solveFlow, madeUpFlow, airflowButton, soundRoom, three };
