/* What the flow solver is given: air spaces, grid, moving cones, time step. Pure functions of a plain description, so that a worker can build it too. The description is in mm, everything returned in SI units.
   spec: { box: { w, h, d, t }, ports: as in a build, recesses: [{ x, h, depth, outer, radii }] cut from the front, solids: [{ lo, hi }] in the cabinet, cones: [{ x, h, front, rear: depth of the back, back: radius there, flow: peak m³/s }],
     room: null or { w, l, h, x, y, z, turn, items: [{ lo, hi }] in room coordinates }, mesh: null or { positions: triangle corners, min, max }, volume: net m³, compliance, damping: left out, or { resistivity: Pa·s/m², layers: [{ lo, hi }], qa: its loss at the tuning, for the start only }, ql, tuning, frequency, speed: expected peak in the narrowest place m/s, cells: across the smallest bore, air, growth: of the spacing per distance }.
   Coordinates: x across from the middle, y up from the base, z back from the front. */
(function (root) {
  'use strict';
  const node = typeof module === 'object', shape = node ? require('../geometry/port-shape.js') : root.SPM.portShape, meshFile = node ? require('../geometry/mesh-file.js') : root.SPM.meshFile, portModel = node ? require('./port.js') : root.SPM.port, grids = node ? require('./flow-grid.js') : root.SPM.flowGrid;
  const OUTSIDE = 1, CABINET = 2, BORE = 3; // air spaces; the bore of port i is BORE + i
  /* Place in a port of a point given in the port's own axes: from the outside mouth, a inward, b toward the bend, e across. Calls hit(s, b offset, e) for each stretch the point can belong to; ends when that returns true. */
  function along(p, a, b, e, hit) {
    const first = p.flare + p.straight, angle = Math.abs(p.angle) * Math.PI / 180, L = shape.portLength(p); if (!angle) return a <= L && hit(a, b, e);
    if (a <= first && hit(a, b, e)) return true;
    const turn = Math.atan2(a - first, p.radius - b); if (turn > 0 && turn < angle && hit(first + p.radius * turn, p.radius - Math.hypot(a - first, p.radius - b), e)) return true;
    const x = a - first - p.radius * Math.sin(angle), y = b - p.radius * (1 - Math.cos(angle)), s = x * Math.cos(angle) + y * Math.sin(angle); return s >= 0 && first + p.radius * angle + s <= L && hit(first + p.radius * angle + s, y * Math.cos(angle) - x * Math.sin(angle), e);
  }
  const ways = { Down: [0, -1], Up: [0, 1], Left: [1, 0], Right: [-1, 0] };
  /* { region(x, y, z), at(i, x, y, z): place along port i or NaN, extent of each port }, all in metres. */
  function spaces(spec) {
    const { box, recesses, solids, room } = spec, mesh = spec.mesh && meshFile.space(spec.mesh.positions, box.t), half = box.w / 2, t = box.t, ports = spec.ports.map(p => {
      const [wx, wy] = ways[p.dir], sign = p.angle < 0 ? -1 : 1, dx = wx * sign, dy = wy * sign, L = shape.portLength(p), start = Math.min(0, p.shift), lo = [Infinity, Infinity, Infinity], hi = lo.map(x => -x);
      for (let i = 0; i <= 200; i++) { const s = L * i / 200, q = shape.path(s, p).p, w = Math.hypot(...shape.sectionHalf(s, p)) + 1; [p.x + q[0], p.h + q[1], box.d + p.shift + q[2]].forEach((v, k) => { lo[k] = Math.min(lo[k], v - w); hi[k] = Math.max(hi[k], v + w); }); }
      const m = Math.ceil(L / .05), halves = [false, true].map(outer => { const out = new Float32Array(2 * m + 4); for (let i = 0; i <= m; i++) { const [w, h] = shape.sectionHalf(L * i / m, p, outer); out[2 * i] = w; out[2 * i + 1] = h; } out[2 * m + 2] = out[2 * m]; out[2 * m + 3] = out[2 * m + 1]; return out; }); // looked up below, every 0.05 mm
      hi[2] = Math.max(hi[2], box.d); return { p, halves, m, dx, dy, L, start, lo, hi, z0: box.d + p.shift, rect: shape.isRect(p), upright: !!dy };
    });
    /* 0 beside the port, 1 in its wall, 2 in its bore. */
    let place = 0; const inPort = (q, x, y, z, loose = 1) => {
      const { lo, hi, p } = q; if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) return 0; let found = 0;
      const X = x - p.x, Y = y - p.h; along(p, q.z0 - z, X * q.dx + Y * q.dy, X * q.dy - Y * q.dx, (s, b, e) => {
        if (s < q.start) return false; const at = Math.max(0, s) / q.L * q.m, i = 2 * Math.floor(at), part = at % 1, u = Math.abs(q.upright ? e : b), v = Math.abs(q.upright ? b : e), within = list => { const w = (list[i] + (list[i + 2] - list[i]) * part) * loose, h = (list[i + 1] + (list[i + 3] - list[i + 1]) * part) * loose; return q.rect ? u < w && v < h : u * u + v * v < w * w; };
        if (within(q.halves[0])) { found = 2; place = s; return true; } if (s >= 0 && within(q.halves[1])) found = 1; return false;
      }); return found;
    };
    const turned = room && { c: Math.cos(room.turn * Math.PI / 180), s: Math.sin(room.turn * Math.PI / 180) };
    const region = (xm, ym, zm) => {
      const x = xm * 1e3, y = ym * 1e3, z = zm * 1e3; let wall = false;
      for (let i = 0; i < ports.length; i++) { const f = inPort(ports[i], x, y, z); if (f === 2) return BORE + i; if (f) wall = true; } if (wall) return 0;
      const space = mesh ? mesh.at(x, y, z) : x < -half || x > half || y < 0 || y > box.h || z < 0 || z > box.d ? OUTSIDE : x > t - half && x < half - t && y > t && y < box.h - t && z > t && z < box.d - t ? CABINET : 0;
      if (space !== OUTSIDE) {
        for (const r of recesses) if (z <= r.depth && z >= 0) { const first = z <= r.outer, [a, b, c, d] = r.radii, share = first ? (r.outer ? z / r.outer : 0) : (z - r.outer) / (r.depth - r.outer), R = first ? a + (b - a) * share : c + (d - c) * share; if ((x - r.x) ** 2 + (y - r.h) ** 2 < R * R) return 0; }
        for (const { lo, hi } of solids) if (x > lo[0] && x < hi[0] && y > lo[1] && y < hi[1] && z > lo[2] && z < hi[2]) return 0; return space;
      }
      if (room) { const f = box.d / 2 - z, rx = room.x + x * turned.c + f * turned.s, ry = room.y + y, rz = room.z - x * turned.s + f * turned.c; if (rx < 0 || rx > room.w || ry < 0 || ry > room.h || rz < 0 || rz > room.l) return 0; for (const { lo, hi } of room.items) if (rx > lo[0] && rx < hi[0] && ry > lo[1] && ry < hi[1] && rz > lo[2] && rz < hi[2]) return 0; }
      return OUTSIDE;
    };
    /* The air space of a whole cell when nothing can cut it, otherwise −1. */
    const busy = [...ports.map(q => ({ lo: q.lo, hi: q.hi })), ...recesses.map(r => { const R = Math.max(...r.radii); return { lo: [r.x - R, r.h - R, 0], hi: [r.x + R, r.h + R, r.depth] }; }), ...solids], body = mesh ? { lo: mesh.min, hi: mesh.max } : { lo: [-half, 0, 0], hi: [half, box.h, box.d] };
    const plain = (x0, x1, y0, y1, z0, z1) => {
      const lo = [x0 * 1e3, y0 * 1e3, z0 * 1e3], hi = [x1 * 1e3, y1 * 1e3, z1 * 1e3], meets = b => { for (let k = 0; k < 3; k++) if (hi[k] <= b.lo[k] || lo[k] >= b.hi[k]) return false; return true; };
      if (busy.some(meets)) return -1; if (!meets(body)) return room ? -1 : OUTSIDE; return !mesh && lo[0] >= t - half && hi[0] <= half - t && lo[1] >= t && hi[1] <= box.h - t && lo[2] >= t && hi[2] <= box.d - t ? CABINET : -1;
    };
    return { region, plain, ports, at: (i, x, y, z) => inPort(ports[i], x * 1e3, y * 1e3, z * 1e3, 1.5) === 2 ? place / 1e3 : NaN };
  }
  /* Grid lines: even across the ports and their mouths, wider by a fixed share per distance from there. The outer sides lie eight mouth diameters from the ports, and one and a half cone diameters from the cones. */
  function axesOf(spec) {
    const { box, ports, cones, recesses, solids, growth = .07 } = spec, mm = 1e-3, bore = p => shape.isRect(p) ? Math.min(p.rw, p.rh) : 2 * p.r, h = Math.min(...ports.map(bore)) / spec.cells, near = [[], [], []], lo = [-box.w / 2, 0, 0], hi = [box.w / 2, box.h, box.d];
    if (spec.mesh) for (let k = 0; k < 3; k++) { lo[k] = spec.mesh.min[k]; hi[k] = spec.mesh.max[k]; } const cuts = [[lo[0], lo[0] + box.t, hi[0] - box.t, hi[0]], [lo[1], lo[1] + box.t, hi[1] - box.t, hi[1]], [lo[2], lo[2] + box.t, hi[2] - box.t, hi[2]]];
    for (const p of ports) {
      const L = shape.portLength(p), from = [Infinity, Infinity, Infinity], to = from.map(x => -x); for (let i = 0; i <= 60; i++) { const s = L * i / 60, q = shape.path(s, p), w = shape.sectionHalf(s, p, false), base = shape.sectionHalf(L / 2, p, false); [p.x + q.p[0], p.h + q.p[1], box.d + p.shift + q.p[2]].forEach((v, k) => { const r = Math.min(Math.max(...w), 1.25 * Math.max(...base)) * Math.sqrt(Math.max(0, 1 - q.t[k] ** 2)); from[k] = Math.min(from[k], v - r); to[k] = Math.max(to[k], v + r); }); }
      const D = 2 * Math.sqrt(shape.mouths(p)[1].area / Math.PI), at = [p.x, p.h, box.d + p.shift]; for (let k = 0; k < 3; k++) { near[k].push([from[k] - .15 * bore(p), to[k] + .15 * bore(p)]); lo[k] = Math.min(lo[k], at[k] - 8 * D); hi[k] = Math.max(hi[k], at[k] + 8 * D); }
      cuts[2].push(at[2]); if (!p.angle) cuts[2].push(at[2] - L); if (!p.angle) near[2].push([box.d + p.shift, box.d + p.shift + .5 * D]);
    }
    for (const c of cones) { [c.x, c.h].forEach((v, k) => { lo[k] = Math.min(lo[k], v - 3 * c.front); hi[k] = Math.max(hi[k], v + 3 * c.front); }); lo[2] = Math.min(lo[2], -3 * c.front); }
    for (const r of recesses) cuts[2].push(r.outer, r.depth); for (const s of [...solids, ...spec.damping?.layers ?? []]) for (let k = 0; k < 3; k++) cuts[k].push(s.lo[k], s.hi[k]);
    const open = [1, 1, 1, 1, 1, 1];
    if (spec.room) { // only as far as the room reaches; its walls and what stands in it are solid
      const { w, l, h: tall, x, y, z, turn } = spec.room, a = turn * Math.PI / 180, corners = [0, w].flatMap(X => [0, l].map(Z => { const dx = X - x, dz = Z - z; return [dx * Math.cos(a) - dz * Math.sin(a), box.d / 2 - dx * Math.sin(a) - dz * Math.cos(a)]; }));
      [[Math.min(...corners.map(c => c[0])), Math.max(...corners.map(c => c[0]))], [-y, tall - y], [Math.min(...corners.map(c => c[1])), Math.max(...corners.map(c => c[1]))]].forEach(([A, B], k) => { if (A > lo[k]) { lo[k] = A; open[2 * k] = 0; } if (B < hi[k]) { hi[k] = B; open[2 * k + 1] = 0; } });
    }
    const widest = Math.max(...hi.map((x, k) => x - lo[k])) / 12, axes = [0, 1, 2].map(k => {
      const stops = cuts[k].sort((a, b) => a - b).filter((x, i, all) => !i || x - all[i - 1] > .6 * h); // lines closer than the grid would only shorten the time step
      return grids.axis(lo[k] * mm, hi[k] * mm, stops.map(x => x * mm), x => mm * Math.min(widest, h + growth * Math.min(...near[k].map(([a, b]) => Math.max(0, a - x / mm, x / mm - b)))));
    });
    return { axes, open, finest: h * mm };
  }
  /* The whole case for the solver. */
  function build(spec) {
    const scene = spaces(spec), { axes, open, finest } = axesOf(spec), { box, cones, air, frequency, ports } = spec, w = 2 * Math.PI * frequency, mouths = ports.map(p => [p.x / 1e3, p.h / 1e3, (box.d + p.shift) / 1e3]), center = [0, 1, 2].map(k => mouths.reduce((sum, m) => sum + m[k], 0) / mouths.length);
    const grid = grids.build(axes, { region: scene.region, plain: scene.plain, open, center }), { n, middle, label, volume, stride, area } = grid, [nx, ny, nz] = n; let inside = 0; for (let c = 0; c < grid.count; c++) if (label[c] === CABINET) inside += volume[c];
    if (spec.mesh && !(Math.abs(inside / spec.volume - 1) < .15)) throw RangeError('The air space found in the mesh is ' + (inside * 1e3).toFixed(1) + ' L, but the build uses ' + (spec.volume * 1e3).toFixed(1) + ' L. The solver needs the outside of the enclosure and the right wall thickness, or a mesh with both an outer and an inner surface.');
    // A moving cone pushes air into the cells right behind it, and takes it from those in front.
    const weight = new Float32Array(grid.count), into = (x, y, r, z, step, want, amount) => {
      const cells = []; let sum = 0; for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) if ((middle[0][i] - x) ** 2 + (middle[1][j] - y) ** 2 < r * r) for (let k = step > 0 ? 1 : nz - 2; k > 0 && k < nz - 1; k += step) { if (step * (middle[2][k] - z) <= 0) continue; const c = i + nx * (j + ny * k); if (label[c] !== want) continue; const A = grid.width[0][i] * grid.width[1][j]; cells.push([c, A]); sum += A; break; }
      if (!sum) throw RangeError('A cone has no air next to it.'); for (const [c, A] of cells) weight[c] += amount * A / sum;
    };
    for (const c of cones) { into(c.x / 1e3, c.h / 1e3, c.back / 1e3, c.rear / 1e3, 1, CABINET, c.flow); into(c.x / 1e3, c.h / 1e3, c.front / 1e3, 0, -1, OUTSIDE, -c.flow); }
    const c2 = air.speed ** 2, beta = spec.volume * spec.compliance / inside, leak = spec.ql ? 2 * Math.PI * spec.tuning * spec.volume * spec.compliance / (c2 * spec.ql) / inside : 0;
    // Faces between the two halves of each bore: the port flow is what passes them, outward.
    const middles = ports.map((p, i) => { const mid = shape.portLength(p) / 2e3, pick = [[], [], []], sign = [[], [], []]; for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let x = 1; x < nx - 1; x++) { const c = x + nx * (j + ny * k); if (label[c] !== BORE + i) continue; const idx = [x, j, k], s = scene.at(i, middle[0][x], middle[1][j], middle[2][k]); for (let a = 0; a < 3; a++) { const m = c + stride[a]; if (label[m] !== BORE + i || !area[a][c]) continue; const q = idx.slice(); q[a]++; const s2 = scene.at(i, middle[0][q[0]], middle[1][q[1]], middle[2][q[2]]); if (s < mid !== s2 < mid) { pick[a].push(c); sign[a].push(s2 < mid ? 1 : -1); } } } return { pick, sign }; });
    // Damping material fills the cells of the box whose middle lies in it: not those of ports, recesses or solids. The box pressure is that of the open air, because what drops inside the material belongs to its own losses.
    const soaked = spec.damping && Uint8Array.from(label, (l, c) => { if (l !== CABINET) return 0; const p = [middle[0][c % nx], middle[1][Math.floor(c / nx) % ny], middle[2][Math.floor(c / nx / ny)]]; return spec.damping.layers.some(({ lo, hi }) => p.every((x, k) => x * 1e3 > lo[k] && x * 1e3 < hi[k])) ? 1 : 0; });
    const everywhere = !soaked || !label.some((l, c) => l === CABINET && !soaked[c]), heard = c => label[c] === CABINET && (everywhere || !soaked[c]);
    return { grid, center, scene, finest, inside, weight, middles, heard, filling: soaked ? { cells: soaked, pull: spec.damping.resistivity / air.density } : null, storage: r => r === CABINET ? { beta, leak } : { beta: 1, leak: 0 }, omega: w, air: { viscosity: air.viscosity / air.density, speed: air.speed }, density: air.density, steps: stepsPerCycle(spec, finest) };
  }
  /* A share of the finest cell per step at one and a half times the expected speed, and at least 200 steps in a cycle. */
  function stepsPerCycle({ speed, frequency }, finest) { return Math.max(200, Math.ceil(1.5 * speed / (.3 * finest * frequency))); }
  /* The start. A box at its tuning would take many cycles to swing up under a steady drive, so the first two cycles are driven differently: sin + window · (a sin + b cos), with a and b such that a simple model, one air mass
     on the box air with the wall loss of port.js and a guessed loss at the mouths, reaches its steady swing at their end. Only the way there depends on that model; what the solver settles at does not. */
  const RAMP = 2, GUESS = .6; // guess: loss coefficient at the mouths, on the throat speed
  function drive(spec) {
    const { air, frequency, ports } = spec, w = 2 * Math.PI * frequency, rho = air.density, C = spec.volume * spec.compliance / (rho * air.speed ** 2), leak = 2 * Math.PI * spec.tuning * C * ((spec.ql ? 1 / spec.ql : 0) + (spec.damping?.qa ? 1 / spec.damping.qa : 0)), q = spec.cones.reduce((sum, c) => sum + c.flow, 0);
    const ducts = ports.map(p => shape.duct(p, { flanged: p.shift <= 0 && p.shift >= -spec.box.t })), M = 1 / ducts.reduce((sum, d) => sum + 1 / portModel.portMass(d, air), 0), S = ports.reduce((sum, p) => sum + shape.throatArea(p) / 1e6, 0), R = 1 / ducts.reduce((sum, d) => { const r = portModel.portResponse(d, w, air); return sum + 1 / (r.impedance[0] - r.radiation); }, 0);
    const window = x => x < RAMP ? Math.sin(Math.PI * x / RAMP) ** 2 : 0, shaped = (x, a, b) => { const s = Math.sin(2 * Math.PI * x); return s + window(x) * (a * s + b * Math.cos(2 * Math.PI * x)); }, n = 400, h = 1 / frequency / n;
    const run = (p, U, cycles, a, b) => { for (let i = 0; i < cycles * n; i++) { U = (U + h / M * (p + h / C * (q * shaped((i + .5) / n, a, b) - U))) / (1 + h / M * (R + .5 * rho * GUESS * Math.abs(U) / S ** 2)); p = (p + h / C * (q * shaped((i + .5) / n, a, b) - U)) / (1 + h * leak / C); } return [p, U]; }; // one cycle looks like the next after the window
    let steady = [0, 0]; for (let i = 0; i < 200; i++) steady = run(...steady, 1, 0, 0); const miss = (a, b) => { const [p, U] = run(0, 0, RAMP, a, b); return [(p - steady[0]) * w * C / q, (U - steady[1]) / q]; }; let a = 0, b = 0;
    for (let i = 0; i < 30; i++) { const m = miss(a, b), e = .01, da = miss(a + e, b).map((x, k) => (x - m[k]) / e), db = miss(a, b + e).map((x, k) => (x - m[k]) / e), det = da[0] * db[1] - db[0] * da[1]; if (Math.hypot(...m) < 1e-6 || !det) break; const x = -(m[0] * db[1] - db[0] * m[1]) / det, y = -(da[0] * m[1] - m[0] * da[1]) / det; a += x; b += y; }
    return Number.isFinite(a + b) ? x => shaped(x, a, b) : x => shaped(x, 0, 0);
  }
  /* Outward flow through the middle of a bore. */
  function portFlow({ grid, middles }, u, i) { const { pick, sign } = middles[i]; let sum = 0; for (let a = 0; a < 3; a++) pick[a].forEach((c, k) => sum += sign[a][k] * grid.area[a][c] * u[a][c]); return sum; }
  /* Mean over the box, or with damping material over the air outside it. */
  function boxPressure({ grid, heard }, p) { let sum = 0, all = 0; for (let c = 0; c < grid.count; c++) if (heard(c)) { sum += p[c] * grid.volume[c]; all += grid.volume[c]; } return sum / all; }
  const api = { CABINET, BORE, spaces, axesOf, build, drive, stepsPerCycle, portFlow, boxPressure };
  if (node) module.exports = api; else (root.SPM ||= {}).flowCase = api;
})(globalThis);
