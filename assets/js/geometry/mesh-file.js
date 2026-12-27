/* Mesh files: reading 3MF, OBJ, GLB and STL into triangles, and what can be told from the triangles: whether the surface is sealed, and the volume of the air inside.
   Triangles are flat arrays of nine coordinates each, in the units of the file until placed. */
(function (root) {
  'use strict';
  const MOST = 2e6, units = { Millimetres: 1, Centimetres: 10, Metres: 1000, Inches: 25.4, Feet: 304.8 };
  const kinds = { stl: { unit: 'Millimetres', up: 'Y' }, obj: { unit: 'Millimetres', up: 'Y' }, glb: { unit: 'Metres', up: 'Y', known: true }, '3mf': { unit: 'Millimetres', up: 'Z', known: true } }; // STL and OBJ name no unit; millimetres are a proposal
  const named3mf = { micron: null, millimeter: 'Millimetres', centimeter: 'Centimetres', meter: 'Metres', inch: 'Inches', foot: 'Feet' };
  /* { kind, unit, up, known: the format fixes the unit, factor, parts: [{ name, color, positions }] }. tools: { THREE with its loaders, fflate }. Throws with a reason. */
  async function read({ THREE, fflate }, name, buffer) {
    const kind = /\.([^.]+)$/.exec(name)?.[1].toLowerCase(), about = kinds[kind]; if (!about) throw Error('Choose a 3MF, OBJ, GLB or STL file.');
    if (!buffer.byteLength) throw Error('The file is empty.'); if (buffer.byteLength > 3e8) throw Error('The file is larger than 300 MB.');
    const tooMany = n => { if (n > MOST) throw Error('The mesh has ' + (n / 1e6).toFixed(1) + ' million triangles. At most 2 million can be used. Simplify it first.'); };
    let scene, unit = about.unit, factor = 1;
    if (kind === 'stl') { if (buffer.byteLength > 84) { const n = new DataView(buffer).getUint32(80, true); if (84 + 50 * n === buffer.byteLength) tooMany(n); } scene = new THREE.Mesh(new THREE.STLLoader().parse(buffer)); }
    else if (kind === 'obj') scene = new THREE.OBJLoader().parse(new TextDecoder().decode(buffer));
    else if (kind === 'glb') {
      if (new TextDecoder().decode(buffer.slice(0, 4)) !== 'glTF') throw Error('It is not a readable GLB file.');
      // A file may name others on the internet. Only what it holds itself is read.
      const manager = new THREE.LoadingManager(); manager.setURLModifier(url => /^(blob|data):/.test(url) ? url : 'data:,');
      scene = await new Promise((done, fail) => new THREE.GLTFLoader(manager).parse(buffer, '', gltf => done(gltf.scene || gltf.scenes[0]), e => fail(e instanceof Error ? e : Error(e?.message || 'It is not a readable GLB file.'))));
    } else {
      let files; try { files = fflate.unzipSync(new Uint8Array(buffer)); } catch { throw Error('It is not a readable 3MF file.'); }
      const model = Object.keys(files).find(f => /^3D\/.*\.model$/i.test(f)); if (!model) throw Error('The 3MF file holds no model.');
      const said = /<(?:\w+:)?model\b[^>]*?\bunit\s*=\s*["'](\w+)["']/.exec(new TextDecoder().decode(files[model]))?.[1] ?? 'millimeter'; if (!(said in named3mf)) throw Error('The 3MF file uses the unknown unit "' + said + '".');
      unit = named3mf[said] ?? unit; if (said === 'micron') factor = .001; scene = new THREE.ThreeMFLoader().parse(buffer);
    }
    if (!scene) throw Error('The file holds no model.');
    scene.updateMatrixWorld(true); const parts = []; let count = 0;
    scene.traverse(o => {
      const at = o.isMesh && o.geometry.getAttribute('position'); if (!at) return; const { index } = o.geometry, n = Math.floor((index ? index.count : at.count) / 3), m = o.matrixWorld, flip = m.determinant() < 0, v = new THREE.Vector3(); if (!n) return;
      tooMany(count += n); const positions = new Float32Array(9 * n);
      for (let i = 0; i < 3 * n; i++) { const from = flip && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i, k = index ? index.getX(from) : from; v.set(at.getX(k), at.getY(k), at.getZ(k)).applyMatrix4(m).multiplyScalar(factor).toArray(positions, 3 * i); }
      if (!positions.every(Number.isFinite)) throw Error('The mesh holds invalid coordinates.');
      const look = [].concat(o.material)[0]; parts.push({ name: o.name || 'Part ' + (parts.length + 1), color: kind === 'stl' || kind === 'obj' || !look?.color ? '#8b9499' : '#' + look.color.getHexString(), positions });
    });
    if (!parts.length) throw Error('The file holds no triangles.'); for (const p of parts) for (let n = 2, plain = p.name; parts.some(q => q !== p && q.name === p.name); n++) p.name = plain + ' ' + n; return { kind, unit, up: about.up, known: !!about.known, parts };
  }
  /* A copy in millimetres with Y up and +Z to the front. With Z up, the front of the file is its −Y side, as in the front view of CAD programs. */
  function placed(positions, unit, up) {
    const k = units[unit], out = new Float32Array(positions.length); for (let i = 0; i < out.length; i += 3) { const [x, y, z] = [positions[i], positions[i + 1], positions[i + 2]]; out[i] = k * x; out[i + 1] = k * (up === 'Z' ? z : y); out[i + 2] = k * (up === 'Z' ? -y : z); } return out;
  }
  function merged(parts) { const out = new Float32Array(parts.reduce((n, p) => n + p.positions.length, 0)); let at = 0; for (const p of parts) { out.set(p.positions, at); at += p.positions.length; } return out; }
  function size(positions) { const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]; for (let i = 0; i < positions.length; i++) { const k = i % 3; if (positions[i] < lo[k]) lo[k] = positions[i]; if (positions[i] > hi[k]) hi[k] = positions[i]; } return hi.map((x, k) => x - lo[k]); }
  /* Corners at the same place count as one. Returns the number of each corner. */
  function weld(positions) {
    const n = positions.length / 3, clean = new Float32Array(positions), bits = new Int32Array(clean.buffer), mask = 2 ** Math.ceil(Math.log2(2 * n + 2)) - 1, table = new Int32Array(mask + 1).fill(-1), ids = new Int32Array(n), first = new Int32Array(n); let count = 0; for (let i = 0; i < clean.length; i++) clean[i] += 0; // −0 becomes 0
    for (let i = 0; i < n; i++) {
      const a = bits[3 * i], b = bits[3 * i + 1], c = bits[3 * i + 2]; let h = Math.imul(Math.imul(Math.imul(a, 2654435761 | 0) + b | 0, 2246822519 | 0) + c | 0, 3266489917 | 0); h = (h ^ h >>> 16) & mask;
      for (; table[h] >= 0; h = h + 1 & mask) { const j = 3 * first[table[h]]; if (bits[j] === a && bits[j + 1] === b && bits[j + 2] === c) break; } if (table[h] < 0) { table[h] = count; first[count++] = i; } ids[i] = table[h];
    }
    return { ids, count, first };
  }
  const tetra = (p, i) => (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) + p[i + 1] * (p[i + 5] * p[i + 6] - p[i + 3] * p[i + 8]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) / 6;
  /* Sealed: every edge is shared by exactly two triangles that run along it in opposite directions. Self-intersection is not checked.
     { triangles, sealed, open: line segments of the other edges, repeated, flat: triangles without area, shells: [{ volume in cubed units, depth: how many others it lies in, inside: the one next around it }] }. */
  function inspect(positions) {
    const triangles = positions.length / 9, { ids, count, first } = weld(positions), parent = Int32Array.from({ length: count }, (_, i) => i), find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
    const mask = 2 ** Math.ceil(Math.log2(6 * triangles + 2)) - 1, keys = new Float64Array(mask + 1).fill(-1), ways = new Int32Array(2 * mask + 2), seen = new Int32Array(mask + 1).fill(-1), real = new Uint8Array(triangles); let repeated = 0, flat = 0;
    for (let t = 0; t < triangles; t++) {
      const c = [ids[3 * t], ids[3 * t + 1], ids[3 * t + 2]], i = 9 * t, p = positions, ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2], vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
      const same = c[0] === c[1] || c[1] === c[2] || c[2] === c[0], cross = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); if (same || cross <= 1e-7 * (ux * ux + uy * uy + uz * uz + vx * vx + vy * vy + vz * vz)) flat++; if (same) continue; real[t] = 1;
      let same3 = (Math.imul(c[0] + c[1] + c[2], 2654435761 | 0) ^ Math.imul(c[0] ^ c[1] ^ c[2], 40503)) & mask; for (; seen[same3] >= 0; same3 = same3 + 1 & mask) { const o = 3 * seen[same3]; if (c.includes(ids[o]) && c.includes(ids[o + 1]) && c.includes(ids[o + 2])) break; } if (seen[same3] >= 0) repeated++; else seen[same3] = t; parent[find(c[1])] = find(c[0]); parent[find(c[2])] = find(c[0]);
      for (let e = 0; e < 3; e++) { const a = c[e], b = c[(e + 1) % 3], lo = Math.min(a, b), key = lo * count + Math.max(a, b); let h = (Math.imul(a + b, 2654435761 | 0) ^ Math.imul(lo, 40503)) & mask; while (keys[h] !== -1 && keys[h] !== key) h = h + 1 & mask; keys[h] = key; ways[2 * h + +(a !== lo)]++; }
    }
    const open = [], spoiled = new Set(); for (let h = 0; h <= mask; h++) if (keys[h] !== -1 && !(ways[2 * h] === 1 && ways[2 * h + 1] === 1)) { const lo = Math.floor(keys[h] / count), hi = keys[h] - lo * count; for (const c of [lo, hi]) for (let k = 0; k < 3; k++) open.push(positions[3 * first[c] + k]); spoiled.add(find(lo)); }
    const groups = new Map(), o = positions.slice(0, 3); for (let t = 0; t < triangles; t++) if (real[t]) { const g = find(ids[3 * t]); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
    const sealed = !open.length && groups.size > 0; let shells = [];
    if (sealed) {
      const near = new Float64Array(9); // measured from a corner of the mesh, which keeps the digits of a mesh far from the origin
      shells = [...groups.values()].map(list => { let v = 0; const lo = [Infinity, Infinity, Infinity], hi = lo.map(x => -x); for (const t of list) { for (let k = 0; k < 9; k++) { const x = positions[9 * t + k]; near[k] = x - o[k % 3]; lo[k % 3] = Math.min(lo[k % 3], x); hi[k % 3] = Math.max(hi[k % 3], x); } v += tetra(near, 0); } return { list, volume: Math.abs(v), outward: v > 0, lo, hi }; }).sort((a, b) => b.volume - a.volume);
      if (shells.length <= 200) shells.forEach((s, i) => { const around = shells.slice(0, i).filter(b => s.lo.every((x, k) => x >= b.lo[k] && s.hi[k] <= b.hi[k]) && within(positions, b.list, [0, 1, 2].map(k => positions[9 * s.list[0] + k]))); s.depth = around.length; s.inside = around[around.length - 1] ?? null; });
    }
    return { triangles, sealed, open: Float32Array.from(open), repeated, flat, shells };
  }
  /* Whether a point lies inside a sealed shell: an oblique ray leaves it an odd number of times. */
  function within(p, list, [x, y, z]) {
    const [dx, dy, dz] = [.5377, .2113, .8162]; let hits = 0;
    for (const t of list) {
      const i = 9 * t, e = [0, 1, 2].map(k => p[i + 3 + k] - p[i + k]), f = [0, 1, 2].map(k => p[i + 6 + k] - p[i + k]), q = [dy * f[2] - dz * f[1], dz * f[0] - dx * f[2], dx * f[1] - dy * f[0]], det = e[0] * q[0] + e[1] * q[1] + e[2] * q[2]; if (!det) continue;
      const s = [x - p[i], y - p[i + 1], z - p[i + 2]], u = (s[0] * q[0] + s[1] * q[1] + s[2] * q[2]) / det; if (u < 0 || u > 1) continue; const r = [s[1] * e[2] - s[2] * e[1], s[2] * e[0] - s[0] * e[2], s[0] * e[1] - s[1] * e[0]], v = (dx * r[0] + dy * r[1] + dz * r[2]) / det; if (v < 0 || u + v > 1) continue;
      if ((f[0] * r[0] + f[1] * r[1] + f[2] * r[2]) / det > 0) hits++;
    }
    return hits % 2 === 1;
  }
  /* The air space of an enclosure: { kind: 'cavity', volume } for an outer shell with an inner one, less solids that lie loose in it; { kind: 'single' } for one shell, which may be either
     the outside or the air; { kind: 'unknown', why }. */
  function airSpace({ sealed, shells }) {
    if (!sealed) return { kind: 'unknown', why: 'The surface is not closed, so its volume cannot be calculated.' }; if (shells.length > 200) return { kind: 'unknown', why: 'The mesh has more than 200 separate bodies.' };
    const cavities = shells.filter(s => s.depth === 1); if (cavities.length) return { kind: 'cavity', count: cavities.length, volume: cavities[0].volume - shells.filter(s => s.inside === cavities[0]).reduce((sum, s) => sum + s.volume, 0) };
    return shells.length === 1 ? { kind: 'single', volume: shells[0].volume } : { kind: 'unknown', why: 'The mesh has several separate bodies and no closed space inside one of them.' };
  }
  /* Volume left inside a shell when every face moves inward by the wall thickness: each corner moves to where its moved faces meet. Exact for flat walls whose corners stay apart. NaN when no space is left. */
  function insideWall(positions, wall) {
    const { ids, count } = weld(positions), n = positions.length / 9, q = new Float64Array(9), c = new Float64Array(3), sums = new Float64Array(9 * count), moves = new Float64Array(3 * count), [ox, oy, oz] = positions, o = [ox, oy, oz];
    const load = (t, moved) => { for (let k = 0; k < 9; k++) q[k] = positions[9 * t + k] - o[k % 3] + (moved ? moves[3 * ids[3 * t + (k - k % 3) / 3] + k % 3] : 0); }; let sum = 0; for (let t = 0; t < n; t++) { load(t); sum += tetra(q, 0); }
    const way = Math.sign(sum), normal = () => { const ux = q[3] - q[0], uy = q[4] - q[1], uz = q[5] - q[2], vx = q[6] - q[0], vy = q[7] - q[1], vz = q[8] - q[2]; c[0] = uy * vz - uz * vy; c[1] = uz * vx - ux * vz; c[2] = ux * vy - uy * vx; return Math.hypot(c[0], c[1], c[2]); };
    // Per corner the sums xx, xy, xz, yy, yz, zz and x, y, z of the outward normals around it.
    for (let t = 0; t < n; t++) { load(t); const l = normal() * way; if (!l) continue; const [x, y, z] = [c[0] / l, c[1] / l, c[2] / l]; for (let k = 0; k < 3; k++) { const s = 9 * ids[3 * t + k]; sums[s] += x * x; sums[s + 1] += x * y; sums[s + 2] += x * z; sums[s + 3] += y * y; sums[s + 4] += y * z; sums[s + 5] += z * z; sums[s + 6] += x; sums[s + 7] += y; sums[s + 8] += z; } }
    // Least squares of normal · move = −wall; the tiny term keeps a corner within a flat face from sliding along it.
    for (let i = 0; i < count; i++) {
      const s = 9 * i, a = sums[s] + 1e-9, b = sums[s + 1], d = sums[s + 2], e = sums[s + 3] + 1e-9, f = sums[s + 4], g = sums[s + 5] + 1e-9, x = -wall * sums[s + 6], y = -wall * sums[s + 7], z = -wall * sums[s + 8];
      const A = e * g - f * f, B = d * f - b * g, C = b * f - d * e, all = a * A + b * B + d * C; moves[3 * i] = (A * x + B * y + C * z) / all; moves[3 * i + 1] = (B * x + (a * g - d * d) * y + (b * d - a * f) * z) / all; moves[3 * i + 2] = (C * x + (b * d - a * f) * y + (a * e - b * b) * z) / all;
    }
    let inner = 0, turned = false; for (let t = 0; t < n; t++) { load(t); if (!normal()) continue; const [x, y, z] = c; load(t, true); inner += tetra(q, 0); normal(); if (c[0] * x + c[1] * y + c[2] * z < 0) turned = true; }
    return turned || !(inner * way > 1e-6 * Math.abs(sum)) ? NaN : Math.abs(inner);
  }
  /* Which space a point belongs to, for the flow solver: 0 in the wall, 1 outside, 2 in the air space. With an inner shell the largest one is the air space; loose solids in it and other hollows are solid.
     A single shell is taken as the outside, and the air space is what lies at least the wall thickness from it. Positions in mm. Points are found by counting, along z, the triangles behind them. */
  function space(positions, wall) {
    const found = inspect(positions), air = airSpace(found); if (air.kind === 'unknown') throw RangeError(air.why); const { shells } = found, single = air.kind === 'single', chosen = single ? shells[0] : shells.find(s => s.depth === 1), kinds = shells.map(s => s === chosen ? 2 : s.depth === 0 ? 1 : s.inside === chosen ? 3 : 0);
    const owner = new Int16Array(positions.length / 9).fill(-1); shells.forEach((s, i) => { for (const t of s.list) owner[t] = i; }); const reach = single ? wall : 0, lo = [Infinity, Infinity, Infinity], hi = lo.map(x => -x); for (let i = 0; i < positions.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], positions[i]); hi[k] = Math.max(hi[k], positions[i]); }
    // Blocks of space list the triangles near them; a block without any lies in one space as a whole. Columns along z list the triangles above them.
    const size = Math.max(...hi.map((x, k) => x - lo[k])) / 80, n = hi.map((x, k) => Math.floor((x - lo[k]) / size) + 1), [nx, ny] = n, near = Array(n[0] * n[1] * n[2]), columns = Array(nx * ny), whole = new Int8Array(near.length).fill(-1), half = size / 2, a = new Float64Array(9);
    const load = t => { for (let k = 0; k < 9; k++) a[k] = positions[9 * t + k]; }, low = k => Math.min(a[k], a[k + 3], a[k + 6]), high = k => Math.max(a[k], a[k + 3], a[k + 6]), cell = (x, k) => Math.max(0, Math.min(n[k] - 1, Math.floor((x - lo[k]) / size)));
    for (let t = 0; t < owner.length; t++) {
      if (owner[t] < 0) continue; load(t); const pad = reach + 1e-3, from = [0, 1, 2].map(k => cell(low(k) - pad, k)), to = [0, 1, 2].map(k => cell(high(k) + pad, k)), ux = a[3] - a[0], uy = a[4] - a[1], uz = a[5] - a[2], vx = a[6] - a[0], vy = a[7] - a[1], vz = a[8] - a[2], cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, l = Math.hypot(cx, cy, cz), far = pad * l + half * (Math.abs(cx) + Math.abs(cy) + Math.abs(cz));
      for (let j = from[1]; j <= to[1]; j++) for (let i = from[0]; i <= to[0]; i++) { (columns[i + nx * j] ||= []).push(t); for (let k = from[2]; k <= to[2]; k++) if (Math.abs((lo[0] + (i + .5) * size - a[0]) * cx + (lo[1] + (j + .5) * size - a[1]) * cy + (lo[2] + (k + .5) * size - a[2]) * cz) <= far) (near[i + nx * (j + ny * k)] ||= []).push(t); }
    }
    const inside = new Uint8Array(shells.length), side = (px, py, i, k) => { const flip = a[i] > a[k] || (a[i] === a[k] && a[i + 1] > a[k + 1]), [p, q] = flip ? [k, i] : [i, k], d = (a[q] - a[p]) * (py - a[p + 1]) - (a[q + 1] - a[p + 1]) * (px - a[p]) >= 0; return d !== flip; }; // the same answer for both triangles at an edge
    const count = (x, y, z) => {
      const px = x + 1.37e-6, py = y + 2.11e-6; inside.fill(0); for (const t of columns[cell(x, 0) + nx * cell(y, 1)] ?? []) { load(t); const s = side(px, py, 0, 3); if (s !== side(px, py, 3, 6) || s !== side(px, py, 6, 0)) continue; const ux = a[3] - a[0], uy = a[4] - a[1], vx = a[6] - a[0], vy = a[7] - a[1], d = ux * vy - uy * vx; if (!d) continue; const u = ((px - a[0]) * vy - (py - a[1]) * vx) / d, v = (ux * (py - a[1]) - uy * (px - a[0])) / d; if (a[2] + u * (a[5] - a[2]) + v * (a[8] - a[2]) > z) inside[owner[t]] ^= 1; }
      let out = true, held = false; for (let i = 0; i < inside.length; i++) if (inside[i]) { out = false; if (kinds[i] === 2) held = true; } if (out) return 1; if (!held) return 0; for (let i = 0; i < inside.length; i++) if (inside[i] && kinds[i] === 3) return 0; return 2;
    };
    const at = (x, y, z) => {
      if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) return 1; const b = cell(x, 0) + nx * (cell(y, 1) + ny * cell(z, 2)), list = near[b]; if (!list) return whole[b] >= 0 ? whole[b] : whole[b] = count(x, y, z);
      const r = count(x, y, z); if (r !== 2 || !reach) return r; for (const t of list) { load(t); if (distance2(a, x, y, z) < reach * reach) return 0; } return 2;
    };
    return { at, min: lo, max: hi };
  }
  /* Squared distance from a point to a triangle. */
  function distance2(a, x, y, z) {
    const ux = a[3] - a[0], uy = a[4] - a[1], uz = a[5] - a[2], vx = a[6] - a[0], vy = a[7] - a[1], vz = a[8] - a[2], wx = x - a[0], wy = y - a[1], wz = z - a[2], uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz, wu = wx * ux + wy * uy + wz * uz, wv = wx * vx + wy * vy + wz * vz, det = uu * vv - uv * uv;
    if (det > 0) { const s = (vv * wu - uv * wv) / det, t = (uu * wv - uv * wu) / det; if (s >= 0 && t >= 0 && s + t <= 1) return (wx - s * ux - t * vx) ** 2 + (wy - s * uy - t * vy) ** 2 + (wz - s * uz - t * vz) ** 2; }
    let best = Infinity; for (let i = 0; i < 9; i += 3) { const k = (i + 3) % 9, ex = a[k] - a[i], ey = a[k + 1] - a[i + 1], ez = a[k + 2] - a[i + 2], l = ex * ex + ey * ey + ez * ez, qx = x - a[i], qy = y - a[i + 1], qz = z - a[i + 2], s = l ? Math.max(0, Math.min(1, (qx * ex + qy * ey + qz * ez) / l)) : 0; best = Math.min(best, (qx - s * ex) ** 2 + (qy - s * ey) ** 2 + (qz - s * ez) ** 2); } return best;
  }
  const api = { MOST, space, units, extensions: Object.keys(kinds), read, placed, merged, size, inspect, airSpace, insideWall };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).meshFile = api;
})(globalThis);
