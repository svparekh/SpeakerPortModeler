/* The solver's view of an imported enclosure, against shapes whose spaces are known exactly. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { box } = require('./helpers/mesh-files.cjs');
const { flowCase, smallBox } = require('./helpers/flow.cjs');
const mesh = require('../assets/js/geometry/mesh-file.js');
const flat = t => Float32Array.from(t.flat(3)), turned = t => t.map(([a, b, c]) => [a, c, b]), bounds = p => { const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; p.forEach((x, i) => { lo[i % 3] = Math.min(lo[i % 3], x); hi[i % 3] = Math.max(hi[i % 3], x); }); return { positions: p, min: lo, max: hi }; };
const whole = [[-60, 0, 0], [60, 120, 120]], inner = [[-56, 4, 4], [56, 116, 116]];
test('a box mesh gives the solver the same air as the box entered by hand', () => {
  const { spec } = smallBox(), by = flowCase.build(spec);
  for (const [name, p] of [['outside only', flat(box(...whole))], ['outer and inner surface', flat([...box(...whole), ...turned(box(...inner))])]]) {
    const k = flowCase.build({ ...spec, mesh: bounds(p) }); assert.deepEqual(k.grid.n, by.grid.n, name); let unlike = 0; for (let c = 0; c < k.grid.count; c++) if (k.grid.label[c] !== by.grid.label[c] || Math.abs(k.grid.volume[c] - by.grid.volume[c]) > 1e-3 * by.grid.volume[c]) unlike++; assert.equal(unlike, 0, name);
    for (let a = 0; a < 3; a++) { let off = 0; for (let c = 0; c < k.grid.count; c++) off = Math.max(off, Math.abs(k.grid.area[a][c] - by.grid.area[a][c])); assert.ok(off < 1e-9, name + ' faces along ' + a); }
  }
  assert.throws(() => flowCase.build({ ...spec, volume: spec.volume * 1.3, mesh: bounds(flat(box(...whole))) }), /air space found in the mesh/);
});
test('points in a round shell land in wall, air or outside by their distance', () => {
  // A ball of many flat faces: its inscribed radius is found from the faces themselves.
  const R = 100, wall = 12, n = 48, m = 24, at = (i, j) => { const u = 2 * Math.PI * (i % n) / n, v = Math.PI * j / m; return [R * Math.sin(v) * Math.cos(u), R * Math.cos(v), R * Math.sin(v) * Math.sin(u)].map(x => Math.round(x * 1e4) / 1e4); }, t = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) { if (j) t.push([at(i, j), at(i + 1, j), at(i, j + 1)]); if (j < m - 1) t.push([at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]); }
  const p = flat(t), s = mesh.space(p, wall), least = Math.min(...t.map(([a, b, c]) => { const u = b.map((x, k) => x - a[k]), v = c.map((x, k) => x - a[k]), q = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; return Math.abs(q.reduce((sum, x, k) => sum + x * a[k], 0)) / Math.hypot(...q); }));
  assert.ok(least < R && least > .98 * R); let seed = 1; const next = () => (seed = seed * 16807 % 2147483647) / 2147483647, seen = [0, 0, 0];
  for (let i = 0; i < 40000; i++) { const q = [0, 1, 2].map(() => (2 * next() - 1) * 1.1 * R), r = Math.hypot(...q), got = s.at(...q); if (r > R) assert.equal(got, 1); else if (r < least - 1e-3 && r > R - wall + 1e-3) assert.equal(got, 0, 'wall at ' + q); else if (r < least - wall - 1e-3) assert.equal(got, 2, 'air at ' + q); else continue; seen[got]++; }
  assert.ok(Math.min(...seen) > 500, String(seen));
});
test('only the largest hollow is the air space, and loose solids in it are solid', () => {
  const s = mesh.space(flat([...box([0, 0, 0], [200, 100, 100]), ...turned(box([5, 5, 5], [150, 95, 95])), ...turned(box([160, 5, 5], [195, 95, 95])), ...box([40, 40, 40], [60, 60, 60])]), 5);
  assert.deepEqual([[-1, 50, 50], [2, 50, 50], [100, 50, 50], [50, 50, 50], [180, 50, 50], [155, 50, 50]].map(p => s.at(...p)), [1, 0, 2, 0, 0, 0]);
  assert.throws(() => mesh.space(flat(box([0, 0, 0], [1, 1, 1]).slice(1)), 1), /not closed/);
});
