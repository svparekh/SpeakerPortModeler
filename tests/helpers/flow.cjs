/* Shared by the flow solver tests: even grids, and a small box with one port, cheap enough for the processor. */
const path = require('node:path'), at = f => require(path.join(__dirname, '../../assets/js', f));
const grids = at('physics/flow-grid.js'), solver = at('physics/flow-solver.js'), flowCase = at('physics/flow-case.js'), shape = at('geometry/port-shape.js'), portModel = at('physics/port.js'), { air } = at('physics/air.js');
const even = (a, b, n) => Float64Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
/* A 120 mm cube, 4 mm walls, with a 24 mm port of 40 mm through the back. The frequency is the tuning that port.js gives. */
function smallBox({ cells = 6, flow = 1e-6, growth = .35, ...change } = {}) {
  const p = { name: 'Port', section: 'Round', x: 0, h: 60, shift: 0, r: 12, rw: 24, rh: 24, thick: 4, flare: 0, straight: 40, innerStraight: 0, angle: 0, radius: 25, dir: 'Down', inside: 1, outside: 1, shape: 'S-curve', edgeInside: 'None', edgeOutside: 'None', ...change }, a = air();
  const volume = (112 ** 3 - Math.PI * 16 ** 2 * (shape.portLength(p) - p.shift - 4)) * 1e-9, duct = shape.duct(p, { flanged: p.shift <= 0 }), mass = portModel.portMass(duct, a), w = a.speed * Math.sqrt(a.density / (mass * volume)), frequency = w / 2 / Math.PI;
  return { duct, mass, w, spec: { box: { w: 120, h: 120, d: 120, t: 4 }, ports: [p], recesses: [], solids: [], cones: [{ x: 0, h: 60, front: 30, rear: 4, back: 30, flow }], room: null, mesh: null, volume, compliance: 1, ql: null, tuning: frequency, frequency, speed: .01, cells, growth, air: a } };
}
module.exports = { at, grids, solver, flowCase, shape, portModel, air, even, smallBox };
