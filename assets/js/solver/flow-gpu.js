/* The flow solver on the graphics card (WebGPU). Every kernel follows a part of physics/flow-solver.js, which describes the method and is the check on it; names are the same where possible.
   Per cell: velocity and acceleration at two times each, forces, links, pressure at two times, right side, inverse diagonal, eddy viscosity and packed geometry, 132 bytes in all.
   Work is submitted in batches of a few steps. Sweeps of the pressure stop by themselves through indirect dispatch when the leftover flow is small enough. */
(function (root) {
  'use strict';
  const { layerOf } = root.SPM.flowSolver, SLOTS = 32; // numbers recorded per step: largest flow, leftover, sweeps, courant, top speed, box pressure, then port flows
  const common = `
struct Setup { n: vec3i, count: i32, center: vec3f, dt: f32, viscosity: f32, omega: f32, store: f32, eddies: f32, cabinetStore: f32, cabinetLeak: f32, tolerance: f32, samples: u32, ends: vec4i, groups: vec4u, halfGroups: vec4u, soaked: f32 }
struct Step { factor: f32, drive: f32, slot: u32, fresh: u32, parity: i32, a: i32, b: i32, c: i32 }
@group(0) @binding(0) var<uniform> S: Setup;
@group(0) @binding(1) var<uniform> axis: array<vec4f, 4096>;
@group(1) @binding(0) var<uniform> T: Step;
fn at(i: vec3i) -> i32 { return i.x + S.n.x * (i.y + S.n.y * i.z); }
fn wide(k: i32, i: i32) -> f32 { return axis[S.ends[k] + i].x; }
fn mid(k: i32, i: i32) -> f32 { return axis[S.ends[k] + i].y; }
const unit = array<vec3i, 3>(vec3i(1, 0, 0), vec3i(0, 1, 0), vec3i(0, 0, 1));
fn strides() -> vec3i { return vec3i(1, S.n.x, S.n.x * S.n.y); }
fn full(k: i32, i: vec3i) -> f32 { let w = vec3f(wide(0, i.x), wide(1, i.y), wide(2, i.z)); return select(select(w.x * w.y, w.x * w.z, k == 1), w.y * w.z, k == 0); }
fn inner(i: vec3i) -> bool { return all(i > vec3i(0)) && all(i < S.n - 1); }
`, geometry = `
fn area(k: i32, i: vec3i) -> f32 { if (any(i < vec3i(0)) || any(i >= S.n)) { return 0; } let g = geo[at(i)]; let raw = select(select(g.y & 0xffffu, g.x >> 16u, k == 1), g.x & 0xffffu, k == 0); return f32(raw) / 65535 * full(k, i); }
fn room(i: vec3i) -> f32 { return f32(geo[at(i)].y >> 16u) / 65535 * wide(0, i.x) * wide(1, i.y) * wide(2, i.z); }
fn drag(k: i32, i: vec3i) -> f32 { let g = geo[at(i)]; if (k == 2) { return unpack2x16float(g.w).x; } return unpack2x16float(g.z)[k]; }
fn host(k: i32, i: vec3i) -> i32 { return i32((geo[at(i)].w >> (16u + 3u * u32(k))) & 7u); }
fn cabinet(i: vec3i) -> bool { return (geo[at(i)].w & 0x2000000u) != 0u; }
fn fibers(k: i32, i: vec3i) -> f32 { if (S.soaked == 0) { return 0; } let m = i + unit[k]; let a = room(i); let b = room(m); return S.soaked * (select(0, a, (geo[at(i)].w & 0x8000000u) != 0u) + select(0, b, (geo[at(m)].w & 0x8000000u) != 0u)) / max(a + b, 1e-30); }
fn air(i: vec3i) -> bool { if (any(i < vec3i(0)) || any(i >= S.n)) { return false; } return (geo[at(i)].w & 0x4000000u) != 0u; }
fn way(w: i32) -> vec3i { return unit[w >> 1u] * ((w & 1) * 2 - 1); }
fn space(k: i32, i: vec3i) -> f32 {
  let low = i[k] == 0; let high = i[k] == S.n[k] - 2; if (!low && !high) { return mid(k, i[k] + 1) - mid(k, i[k]); }
  var v = vec3f(mid(0, i.x), mid(1, i.y), mid(2, i.z)); v[k] = select(mid(k, i[k]) + wide(k, i[k]) / 2, mid(k, 0) + wide(k, 0) / 2, low); v -= S.center; return wide(k, select(i[k], 1, low)) / 2 + dot(v, v) / max(abs(v[k]), 1e-9);
}
`, kernels = {
    // Eddy viscosity (WALE).
    eddy: { size: [8, 4, 4], use: { geo: 'r', u: 'r', eddy: 'w' }, code: `
  if (!inner(i) || !air(i) || S.eddies == 0) { eddy[c] = 0; return; } var g: array<vec3f, 3>;
  for (var a = 0; a < 3; a++) { let s = unit[a]; let own1 = u[c][a]; let own0 = u[at(i - s)][a]; for (var b = 0; b < 3; b++) { if (a == b) { g[a][b] = (own1 - own0) / wide(a, i[a]); continue; }
    let t = unit[b]; var hi = own1 + own0; var lo = hi; if (air(i + t)) { hi = u[at(i + t)][a] + u[at(i + t - s)][a]; } if (air(i - t)) { lo = u[at(i - t)][a] + u[at(i - t - s)][a]; } let h = wide(b, i[b]); g[a][b] = .5 * (hi - lo) / ((h + wide(b, i[b] + 1)) / 2 + (h + wide(b, i[b] - 1)) / 2); } }
  var q: array<vec3f, 3>; for (var a = 0; a < 3; a++) { for (var b = 0; b < 3; b++) { q[a][b] = g[a][0] * g[0][b] + g[a][1] * g[1][b] + g[a][2] * g[2][b]; } } let trace = (q[0][0] + q[1][1] + q[2][2]) / 3; var ss = 0f; var dd = 0f;
  for (var a = 0; a < 3; a++) { for (var b = 0; b < 3; b++) { let x = (g[a][b] + g[b][a]) / 2; let d = (q[a][b] + q[b][a]) / 2 - select(0, trace, a == b); ss += x * x; dd += d * d; } }
  let size = pow(room(i), 1f / 3); let root = sqrt(ss) + 1e-12; let ratio = sqrt(dd) / (root * root); eddy[c] = pow(.325 * size, 2) * root * pow(ratio, 3) / (1 + pow(ratio, 2.5));` }, // the same as dd^1.5 / (ss^2.5 + dd^1.25), without leaving the range of f32
    // Advection and diffusion through the six sides of each face's volume.
    force: { size: [8, 4, 4], use: { geo: 'r', u: 'r', eddy: 'r', raw: 'w', link: 'w' }, extra: `
fn carried(up2: f32, up: f32, down: f32) -> f32 { let d = down - up; if (d == 0) { return up; } let r = (up - up2) / d; return up + .5 * max(0, min(2 * r, min((1 + 2 * r) / 3, 2))) * d; }`, code: `
  var total = vec3f(0); var rates = vec3f(0);
  for (var a = 0; a < 3; a++) { let Ac = area(a, i); if (Ac == 0) { continue; } let s = unit[a]; let m = i + s; let low = !inner(i); let high = !inner(m); let uc = u[c][a]; var flow = 0f; var rate = 0f;
    for (var b = 0; b < 3; b++) { let t = unit[b]; for (var w = 1; w > -2; w -= 2) { let q = i + w * t; let Aq = area(a, q); var through: f32; var area2: f32; var dist: f32; var nu: f32; let uq = select(0, u[at(q)][a], Aq > 0);
      if (a == b) { if (low || high) { continue; } let e = select(i, m, w > 0); through = f32(w) * .5 * (Ac * uc + Aq * uq); dist = wide(a, e[a]); area2 = room(e) / dist; nu = eddy[at(e)]; }
      else { let g = select(q, i, w > 0); let e = select(g, g + s, low); let o = select(g + s, g, high); let Be = area(b, e); let Bo = area(b, o); through = f32(w) * .5 * (Be * u[at(e)][b] + Bo * u[at(o)][b]); area2 = .5 * (Be + Bo); dist = (wide(b, i[b]) + wide(b, q[b])) / 2; nu = .25 * (eddy[c] + eddy[at(m)] + eddy[at(q)] + eddy[at(q + s)]); }
      if (area2 == 0) { continue; } var value: f32;
      if (through > 0) { let r = i - w * t; var far = uc; if (area(a, r) > 0) { far = u[at(r)][a]; } value = carried(far, uc, uq); } else { let r = q + w * t; var far = uq; if (area(a, r) > 0) { far = u[at(r)][a]; } value = carried(far, uq, uc); }
      if (Aq > 0 || a == b) { let d = (S.viscosity + nu) * area2 / dist; flow += d * (uq - uc); rate += 2 * d; } flow -= through * (value - uc); rate += abs(through); } }
    total[a] = flow; rates[a] = rate; }
  raw[c] = vec4f(total, 0); link[c] = vec4f(rates, 0);` },
    // Small pieces share the acceleration of their neighbour.
    share: { size: [8, 4, 4], use: { geo: 'r', raw: 'r', link: 'r', now: 'w' }, extra: `
fn size(a: i32, i: vec3i) -> f32 { return (room(i) + room(i + unit[a])) / 2; }`, code: `
  var out = vec3f(0); for (var a = 0; a < 3; a++) { if (area(a, i) == 0) { continue; } var to = i; let h = host(a, i); if (h > 0) { to += way(h - 1); } var f = raw[at(to)][a]; var r = link[at(to)][a]; var v = size(a, to);
    for (var w = 0; w < 6; w++) { let q = to + way(w); if (area(a, q) > 0 && host(a, q) == (w ^ 1) + 1) { f += raw[at(q)][a]; r += link[at(q)][a]; v += size(a, q); } } out[a] = f / max(v, S.dt * r / 1.2); }
  now[c] = vec4f(out, 0);` },
    // Friction at walls, and the velocity before the pressure acts.
    predict: { size: [8, 4, 4], use: { geo: 'r', u: 'r', before: 'r', now: 'r', last: 'r', link: 'w', raw: 'w' }, extra: `
fn fast(k: i32, a: i32, i: vec3i) -> f32 { var sum = 0f; var m = 0f; for (var j = 0; j < 4; j++) { let e = i - unit[k] * (j & 1) + unit[a] * (j >> 1u); if (area(k, e) > 0) { let c = at(e); sum += 2 * u[c][k] - before[c][k]; m += 1; } } return select(0, sum / m, m > 0); }
fn layer(g: f32) -> vec2f { let k = S.viscosity * g * g; if (S.omega == 0) { return vec2f(2 * k, 0); } let x = sqrt(S.omega / (2 * S.viscosity)) / g; if (x < 1e-3) { return vec2f(2 * k, 2f / 3 * k * x / S.omega); }
  let e = exp(-x); let er = 1 - e * cos(x); let ei = e * sin(x); let dr = 1 - (er + ei) / (2 * x); let di = (er - ei) / (2 * x); let all = dr * dr + di * di; return k * x * vec2f(dr + di, (dr - di) / S.omega) / all; }`, code: `
  let s = 2 * S.dt / 3; var next = vec3f(0); var links = vec3f(0);
  for (var a = 0; a < 3; a++) { let A = area(a, i); if (A == 0) { continue; } var held = 1f; var yields = 1f; let g = drag(a, i); let v = u[c][a]; let old = before[c][a]; let more = fibers(a, i);
    if (g > 0) { let b = (a + 1) % 3; let d = (a + 2) % 3; let l = layer(g); let thin = S.viscosity * g; let here = length(vec3f(2 * v - old, fast(b, a, i), fast(d, a, i))); var pull = l.x; if (here > 69.74 * thin) { pull = max(pull, g * pow(7.20213 * pow(thin, 8f / 7) + .1376936 * pow(thin, 1f / 7) * here, 1.75) / here); }
      let mass = 1 + l.y; yields = 1 / (mass + s * (pull + more)); held = mass * yields; }
    else if (more > 0) { yields = 1 / (1 + s * more); held = yields; }
    let f = select(2 * now[c][a] - last[c][a], now[c][a], T.fresh == 1u); next[a] = held * (4 * v - old) / 3 + s * yields * f; links[a] = A * s * yields / space(a, i); }
  raw[c] = vec4f(next, 0); link[c] = vec4f(links, 0);` },
    // They also take the mean velocity of the group.
    join: { size: [8, 4, 4], use: { geo: 'r', raw: 'r', last: 'w' }, extra: `
fn size(a: i32, i: vec3i) -> f32 { return (room(i) + room(i + unit[a])) / 2; }`, code: `
  var out = raw[c].xyz; for (var a = 0; a < 3; a++) { if (area(a, i) == 0) { continue; } var to = i; let h = host(a, i); if (h > 0) { to += way(h - 1); } var v = size(a, to); var sum = v * raw[at(to)][a]; var alone = true;
    for (var w = 0; w < 6; w++) { let q = to + way(w); if (area(a, q) > 0 && host(a, q) == (w ^ 1) + 1) { let more = size(a, q); v += more; sum += more * raw[at(q)][a]; alone = false; } } if (!alone) { out[a] = sum / v; } }
  last[c] = vec4f(out, 0);` },
    // Right side of the pressure equation; q holds the older pressure and becomes the guess for the new one.
    balance: { size: [8, 4, 4], use: { geo: 'r', last: 'r', link: 'r', p: 'r', q: 'rw', right: 'w', diagonal: 'w', rec: 'a' }, reduce: ['0'], code: `
  if (inner(i) && air(i)) { var sum = 0f; var size = 0f; var links = 0f; for (var a = 0; a < 3; a++) { let e = i - unit[a]; let x = area(a, i) * last[c][a]; let y = area(a, e) * last[at(e)][a]; sum += x - y; size = max(size, max(abs(x), abs(y))); links += link[c][a] + link[at(e)][a]; }
    let v = room(i); let store = v * select(S.store, S.cabinetStore, cabinet(i)); let leak = select(0, v * S.cabinetLeak, cabinet(i)); right[c] = store * (4 * p[c] - q[c]) / (2 * S.dt) - sum; diagonal[c] = 1 / (links + 1.5 * store / S.dt + leak); q[c] = 2 * p[c] - q[c]; found[0] = size; } else { diagonal[c] = 0; }` },
    source: { size: [64, 1, 1], use: { list: 'r', right: 'rw', rec: 'a' }, list: true, code: `if (id.x < arrayLength(&list)) { let e = list[id.x]; right[u32(e.x)] += e.y * T.drive; atomicMax(&rec[T.slot * ${SLOTS}u], bitcast<u32>(abs(e.y * T.drive))); }` },
    sweep: { size: [4, 4, 4], half: true, use: { link: 'r', right: 'r', diagonal: 'r', q: 'rw' }, code: `
  let d = diagonal[c]; if (d == 0) { return; } let y = S.n.x; let z = y * S.n.y; let L = link[c]; let left = right[c] + L.x * q[c + 1] + link[c - 1].x * q[c - 1] + L.y * q[c + y] + link[c - y].y * q[c - y] + L.z * q[c + z] + link[c - z].z * q[c - z]; q[c] += T.factor * (left * d - q[c]);` },
    leftover: { size: [8, 4, 4], use: { link: 'r', right: 'r', diagonal: 'r', q: 'r', rec: 'a' }, reduce: ['1'], code: `
  let d = diagonal[c]; if (d > 0) { let y = S.n.x; let z = y * S.n.y; let L = link[c]; found[0] = abs(right[c] + L.x * q[c + 1] + link[c - 1].x * q[c - 1] + L.y * q[c + y] + link[c - y].y * q[c - y] + L.z * q[c + z] + link[c - z].z * q[c - z] - q[c] / d); }` },
    // a: 1 to start a step, 0 to decide after a check, 8 sweeps apart.
    decide: { size: [1, 1, 1], list: true, use: { rec: 'a', args: 'rw' }, code: `
  if (T.a == 1) { args[0] = S.halfGroups.x; args[1] = S.halfGroups.y; args[2] = S.halfGroups.z; args[4] = S.groups.x; args[5] = S.groups.y; args[6] = S.groups.z; return; } if (args[0] == 0u) { return; }
  let slot = T.slot * ${SLOTS}u; atomicAdd(&rec[slot + 2u], 8u); let left = bitcast<f32>(atomicLoad(&rec[slot + 1u])) / max(1e-30, bitcast<f32>(atomicLoad(&rec[slot]))); if (left <= S.tolerance || T.b == 1) { args[0] = 0u; args[4] = 0u; atomicStore(&rec[slot + 1u], bitcast<u32>(left)); } else { atomicStore(&rec[slot + 1u], 0u); }` },
    // The pressure sets the air in motion.
    correct: { size: [8, 4, 4], use: { geo: 'r', last: 'rw', link: 'r', q: 'r', rec: 'a' }, reduce: ['3', '4'], code: `
  var v = last[c]; var rate = 0f; for (var a = 0; a < 3; a++) { let A = area(a, i); if (A > 0) { v[a] -= link[c][a] / A * (q[at(i + unit[a])] - q[c]); rate += abs(v[a]) / min(wide(a, i[a]), wide(a, i[a] + 1)); } } last[c] = v; found[0] = rate * S.dt; found[1] = length(v.xyz);` },
    measure: { size: [1, 1, 1], list: true, use: { geo: 'r', last: 'r', q: 'r', faces: 'r', rec: 'a' }, code: `
  var sum = 0f; var all = 0f; for (var j = 0u; j < S.samples; j++) { let c = faces[j].x; let i = vec3i(c % S.n.x, (c / S.n.x) % S.n.y, c / (S.n.x * S.n.y)); let v = room(i); sum += v * q[c]; all += v; } atomicStore(&rec[T.slot * ${SLOTS}u + 5u], bitcast<u32>(sum / max(all, 1e-30)));
  var flows: array<f32, ${SLOTS - 6}>; for (var j = S.samples; j < arrayLength(&faces); j++) { let f = faces[j]; let c = f.x; let i = vec3i(c % S.n.x, (c / S.n.x) % S.n.y, c / (S.n.x * S.n.y)); flows[f.z] += f32(f.w) * area(f.y, i) * last[c][f.y]; } for (var k = 0u; k < ${SLOTS - 6}u; k++) { atomicStore(&rec[T.slot * ${SLOTS}u + 6u + k], bitcast<u32>(flows[k])); }` },
    halve: { size: [8, 4, 4], use: { u: 'r', before: 'rw', p: 'r', q: 'rw' }, code: `before[c] = (before[c] + u[c]) / 2; q[c] = (q[c] + p[c]) / 2;` }
  }, types = { geo: 'vec4u', eddy: 'f32', p: 'f32', q: 'f32', right: 'f32', diagonal: 'f32', list: 'vec2f', args: 'u32', faces: 'vec4i', rec: 'atomic<u32>' };
  function source(name) {
    const { size, use, code, extra = '', half, list, reduce = [] } = kernels[name], bind = Object.entries(use).map(([k, mode], j) => '@group(2) @binding(' + j + ') var<storage, ' + (mode === 'r' ? 'read' : 'read_write') + '> ' + k + ': array<' + (types[k] || 'vec4f') + '>;').join('\n');
    const fold = reduce.length ? 'var<workgroup> most: array<atomic<u32>, ' + reduce.length + '>;\nvar<private> found: array<f32, ' + reduce.length + '>;\n' : '', index = list ? '' : half ? 'var i = vec3i(id) * vec3i(2, 1, 1); i.x += (i.y + i.z + T.parity) & 1; if (!inner(i)) { return; } let c = at(i);' : 'let i = vec3i(id); let c = at(i);';
    const body = reduce.length ? 'if (all(i < S.n)) { cell(i, c); }\n' + reduce.map((slot, j) => 'atomicMax(&most[' + j + '], bitcast<u32>(found[' + j + ']));').join('') + ' workgroupBarrier(); if (local == 0u) { ' + reduce.map((slot, j) => 'atomicMax(&rec[T.slot * ' + SLOTS + 'u + ' + slot + 'u], atomicLoad(&most[' + j + ']));').join('') + ' }' : list ? code : 'if (any(i >= S.n)) { return; }' + code;
    return common + bind + (use.geo ? geometry : '') + extra + '\n' + fold + (reduce.length ? 'fn cell(i: vec3i, c: i32) {' + code + '}\n' : '') + '@compute @workgroup_size(' + size + ') fn main(@builtin(global_invocation_id) id: vec3u, @builtin(local_invocation_index) local: u32) {' + index + body + '}';
  }
  /* What a grid of this many cells needs, and whether the card can hold it. */
  function fits(limits, cells) { const largest = 16 * cells; return largest <= limits.maxStorageBufferBindingSize && largest <= limits.maxBufferSize; }
  async function open(gpu = navigator.gpu) {
    const adapter = await gpu?.requestAdapter({ powerPreference: 'high-performance' }); if (!adapter) return null; const { maxStorageBufferBindingSize, maxBufferSize, maxStorageBuffersPerShaderStage } = adapter.limits; if (maxStorageBuffersPerShaderStage < 8) return null;
    const device = await adapter.requestDevice({ requiredLimits: { maxStorageBufferBindingSize, maxBufferSize } }), info = adapter.info; return { device, name: [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(' ') || 'graphics card', limits: device.limits };
  }
  const packed = (grid, cabinet, soaked) => {
    const { count, n, area, volume, width, drag, host, label } = grid, out = new Uint32Array(4 * count), short = x => Math.round(65535 * Math.min(1, x)), half = new Float32Array(1), bits = new Uint32Array(half.buffer), f16 = x => { half[0] = Math.min(65000, x); const b = bits[0], e = (b >>> 23) - 112; return x <= 0 || e < 1 ? 0 : e << 10 | b >>> 13 & 1023; };
    for (let k = 0, c = 0; k < n[2]; k++) for (let j = 0; j < n[1]; j++) for (let i = 0; i < n[0]; i++, c++) { if (!label[c]) continue; const x = width[0][i], y = width[1][j], z = width[2][k];
      out[4 * c] = (short(area[0][c] / (y * z)) | short(area[1][c] / (x * z)) << 16) >>> 0; out[4 * c + 1] = (short(area[2][c] / (x * y)) | short(volume[c] / (x * y * z)) << 16) >>> 0; out[4 * c + 2] = (f16(drag[0][c]) | f16(drag[1][c]) << 16) >>> 0; out[4 * c + 3] = (f16(drag[2][c]) | host[0][c] << 16 | host[1][c] << 19 | host[2][c] << 22 | (label[c] === cabinet ? 1 << 25 : 0) | 1 << 26 | (soaked?.[c] ? 1 << 27 : 0)) >>> 0; }
    return out;
  };
  /* problem: from flowCase.build. Returns { run(drives) → one record per step, read(what), time, dt, setSweeps, halve, destroy }. */
  async function create({ device }, problem, { dt, eddies = true, tolerance = 1e-4, most = 400, cabinet = 2 }) {
    const { grid, air, omega, weight, middles, storage, filling, heard } = problem, { count, n } = grid, U = GPUBufferUsage, make = (size, usage = U.STORAGE | U.COPY_SRC | U.COPY_DST) => device.createBuffer({ size: Math.max(16, Math.ceil(size / 4) * 4), usage });
    device.pushErrorScope('out-of-memory'); device.pushErrorScope('validation');
    const vec = [0, 1, 2, 3].map(() => make(16 * count)), one = { raw: make(16 * count), link: make(16 * count), geo: make(16 * count), eddy: make(4 * count), right: make(4 * count), diagonal: make(4 * count) }, press = [make(4 * count), make(4 * count)], BATCH = 64;
    device.queue.writeBuffer(one.geo, 0, packed(grid, cabinet, filling?.cells)); const entries = []; for (let c = 0; c < count; c++) if (weight?.[c]) entries.push(c, weight[c]); one.list = make(4 * entries.length); device.queue.writeBuffer(one.list, 0, new Float32Array(entries.length ? entries : [0, 0])); // cell numbers stay exact in f32 up to 16 million
    const boxCells = []; for (let c = 0; c < count; c++) if (heard ? heard(c) : grid.label[c] === cabinet) boxCells.push(c); const stride = Math.max(1, Math.floor(boxCells.length / 4096)), faces = []; for (let i = 0; i < boxCells.length; i += stride) faces.push(boxCells[i], 0, 0, 0); const samples = faces.length / 4;
    middles.forEach(({ pick, sign }, i) => pick.forEach((list, a) => list.forEach((c, k) => faces.push(c, a, i, sign[a][k])))); one.faces = make(4 * faces.length); device.queue.writeBuffer(one.faces, 0, new Int32Array(faces));
    one.args = make(32, U.STORAGE | U.INDIRECT | U.COPY_DST); device.queue.writeBuffer(one.args, 0, new Uint32Array(8)); one.rec = make(4 * SLOTS * BATCH); const staging = make(4 * SLOTS * BATCH, U.MAP_READ | U.COPY_DST);
    const setup = make(192, U.UNIFORM | U.COPY_DST), axes = make(65536, U.UNIFORM | U.COPY_DST), lines = new Float32Array(16384), ends = []; let used = 0; for (let k = 0; k < 3; k++) { ends.push(used); for (let i = 0; i < n[k]; i++) { lines[4 * used] = grid.width[k][i]; lines[4 * used + 1] = grid.middle[k][i]; used++; } } if (used > 4096) throw RangeError('Too many grid lines.'); device.queue.writeBuffer(axes, 0, lines);
    let radius = 0; const [outside, inside] = [storage(1), storage(cabinet)], c2 = air.speed ** 2;
    const groupsOf = ([x, y, z], half) => [Math.ceil(n[0] / (half ? 2 : 1) / x), Math.ceil(n[1] / y), Math.ceil(n[2] / z)];
    /* Bound of the Jacobi radius, as in the reference: of any cell, links over links and storage. */
    function prepare() {
      const s = 2 * dt / 3, { area, space, volume, label, stride: st } = grid; radius = 0; for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) { const c = i + n[0] * (j + n[1] * k); if (!label[c]) continue; let sum = 0; for (let a = 0; a < 3; a++) { const e = c - st[a]; if (area[a][c]) sum += area[a][c] / space[a][c]; if (area[a][e]) sum += area[a][e] / space[a][e]; } sum *= s; const h = label[c] === cabinet ? inside : outside, own = volume[c] * (1.5 * h.beta / c2 / dt + h.leak); radius = Math.max(radius, sum / (sum + own)); }
      const raw = new ArrayBuffer(192), f = new Float32Array(raw), I = new Int32Array(raw); I.set([...n, count]); f.set([...problem.center ?? [0, 0, 0], dt, air.viscosity, omega, outside.beta / c2, eddies ? 1 : 0, inside.beta / c2, inside.leak, tolerance], 4); I[15] = samples; I.set([...ends, 0], 16); I.set([...groupsOf([8, 4, 4]), 0], 20); I.set([...groupsOf([4, 4, 4], true), 0], 24); f[28] = filling?.pull ?? 0; device.queue.writeBuffer(setup, 0, raw);
      // Factors of the Chebyshev acceleration, two per sweep, for as many sweeps as allowed.
      const view = new DataView(new ArrayBuffer(256 * 2 * most)); let factor = 1; for (let i = 0; i < 2 * most; i++) { view.setFloat32(256 * i, factor, true); view.setInt32(256 * i + 16, i % 2, true); factor = i === 0 ? 1 / (1 - radius ** 2 / 2) : 1 / (1 - radius ** 2 * factor / 4); } device.queue.writeBuffer(factors, 0, view.buffer);
    }
    const factors = make(256 * 2 * most, U.UNIFORM | U.COPY_DST), steps = make(256 * 3 * BATCH, U.UNIFORM | U.COPY_DST), stage = GPUShaderStage.COMPUTE;
    const g0 = device.createBindGroupLayout({ entries: [0, 1].map(binding => ({ binding, visibility: stage, buffer: { type: 'uniform' } })) }), g1 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: stage, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 32 } }] });
    const fixed = device.createBindGroup({ layout: g0, entries: [{ binding: 0, resource: { buffer: setup } }, { binding: 1, resource: { buffer: axes } }] }), [byFactor, byStep] = [factors, steps].map(buffer => device.createBindGroup({ layout: g1, entries: [{ binding: 0, resource: { buffer, size: 32 } }] }));
    const pipes = {}; await Promise.all(Object.keys(kernels).map(async name => {
      const uses = Object.entries(kernels[name].use), layout = device.createBindGroupLayout({ entries: uses.map(([, m], binding) => ({ binding, visibility: stage, buffer: { type: m === 'r' ? 'read-only-storage' : 'storage' } })) }), module = device.createShaderModule({ code: source(name), label: name });
      const pipeline = await device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [g0, g1, layout] }), compute: { module, entryPoint: 'main' }, label: name });
      // The four arrays of velocities and accelerations, and the two of pressure, change roles from step to step.
      pipes[name] = { pipeline, groups: [0, 1, 2, 3].map(turn => { const roles = ['u', 'before', 'now', 'last'], find = k => roles.includes(k) ? vec[(roles.indexOf(k) - turn + 4) % 4] : k === 'p' ? press[turn % 2] : k === 'q' ? press[1 - turn % 2] : one[k]; return device.createBindGroup({ layout, entries: uses.map(([k], binding) => ({ binding, resource: { buffer: find(k) } })) }); }), count: groupsOf(kernels[name].size, kernels[name].half) };
    }));
    prepare(); const wrong = await device.popErrorScope(), full = await device.popErrorScope(); if (full) { destroy(); throw RangeError('Not enough graphics memory.'); } if (wrong) { destroy(); throw Error('Graphics card: ' + wrong.message); }
    let turn = 0, step = 0, time = 0, cap = Math.min(most, 48);
    function destroy() { for (const b of [...vec, ...press, ...Object.values(one), staging, setup, axes, factors, steps]) b.destroy(); }
    /* Takes one step per entry of drives, at most 64. A record: { largest, residual, sweeps, courant, top, pressure (over density), flows }. */
    async function run(drives) {
      const uniforms = new DataView(new ArrayBuffer(256 * 3 * BATCH)); drives.forEach((drive, k) => { for (let j = 0; j < 3; j++) { const o = 256 * (3 * k + j); uniforms.setFloat32(o + 4, drive, true); uniforms.setUint32(o + 8, k, true); uniforms.setUint32(o + 12, step + k === 0 ? 1 : 0, true); uniforms.setInt32(o + 20, j === 0 ? 1 : 0, true); uniforms.setInt32(o + 24, j === 2 ? 1 : 0, true); } }); device.queue.writeBuffer(steps, 0, uniforms.buffer);
      const encoder = device.createCommandEncoder(); encoder.clearBuffer(one.rec); const pass = encoder.beginComputePass(); pass.setBindGroup(0, fixed); const checks = Math.ceil(cap / 8);
      drives.forEach((drive, k) => {
        const go = (name, j = 1, how) => { const { pipeline, groups, count: g } = pipes[name]; pass.setPipeline(pipeline); if (how !== undefined) pass.setBindGroup(1, byFactor, [256 * how]); else pass.setBindGroup(1, byStep, [256 * (3 * k + j)]); pass.setBindGroup(2, groups[turn]); if (name === 'sweep') pass.dispatchWorkgroupsIndirect(one.args, 0); else if (name === 'leftover') pass.dispatchWorkgroupsIndirect(one.args, 16); else if (name === 'source') pass.dispatchWorkgroups(Math.ceil(entries.length / 128)); else if (kernels[name].list) pass.dispatchWorkgroups(1); else pass.dispatchWorkgroups(...g); };
        for (const name of ['eddy', 'force', 'share', 'predict', 'join', 'balance']) go(name); if (entries.length) go('source'); go('decide', 0);
        for (let c = 0; c < checks; c++) { for (let i = 0; i < 16; i++) go('sweep', 1, 16 * c + i); go('leftover'); go('decide', c === checks - 1 ? 2 : 1); }
        go('correct'); go('measure'); turn = (turn + 1) % 4;
      }); pass.end(); encoder.copyBufferToBuffer(one.rec, 0, staging, 0, 4 * SLOTS * drives.length); device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ); const raw = staging.getMappedRange().slice(0); staging.unmap(); step += drives.length; const f = new Float32Array(raw), whole = new Uint32Array(raw);
      const list = drives.map((drive, k) => { const o = SLOTS * k; time += dt; return { time, drive, largest: f[o], residual: f[o + 1], sweeps: whole[o + 2], courant: f[o + 3], top: f[o + 4], pressure: f[o + 5], flows: middles.map((_, i) => f[o + 6 + i]) }; });
      const worst = Math.max(...list.map(r => r.sweeps)), short = list.some(r => r.residual > tolerance); cap = short ? Math.min(most, 2 * cap) : Math.min(most, Math.max(16, worst + 8 * Math.ceil(worst / 24))); return list;
    }
    async function read(what) { const buffer = what === 'u' ? vec[(4 - turn) % 4] : what === 'p' ? press[turn % 2] : one[what], out = make(buffer.size, U.MAP_READ | U.COPY_DST), encoder = device.createCommandEncoder(); encoder.copyBufferToBuffer(buffer, 0, out, 0, buffer.size); device.queue.submit([encoder.finish()]); await out.mapAsync(GPUMapMode.READ); const data = new Float32Array(out.getMappedRange().slice(0)); out.destroy(); return data; }
    function halve() { const encoder = device.createCommandEncoder(), pass = encoder.beginComputePass(), { pipeline, groups, count: g } = pipes.halve; pass.setPipeline(pipeline); pass.setBindGroup(0, fixed); pass.setBindGroup(1, byStep, [0]); pass.setBindGroup(2, groups[turn]); pass.dispatchWorkgroups(...g); pass.end(); device.queue.submit([encoder.finish()]); dt /= 2; prepare(); }
    return { run, read, halve, destroy, get dt() { return dt; }, get time() { return time; }, get radius() { return radius; }, get cap() { return cap; }, BATCH };
  }
  (root.SPM ||= {}).flowGpu = { open, create, fits, source, kernels: Object.keys(kernels) };
})(globalThis);
