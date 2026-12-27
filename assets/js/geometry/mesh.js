/* Geometry of an imported mesh: distances from points and crossings of its surface. Points are cabinet coordinates (x, height, depth from the front). */
(function (root) {
  'use strict';
  /* tools: { THREE, world: cabinet coordinates to scene coordinates }. */
  function create({ THREE, world }) {
    let preparedMesh = null, at = null, order = null, tree = null; // tree: per node its box (6 numbers); the halves of node i are 2i + 1 and 2i + 2
    const LEAF = 8, face = new THREE.Triangle(), load = t => { const i = 9 * t; face.a.fromArray(at, i); face.b.fromArray(at, i + 3); face.c.fromArray(at, i + 6); };
    /* Calls leaf with every triangle in the nodes that enter lets through, the nearer half first; enter gives a distance, or Infinity to leave a node out. A leaf that returns true ends the search. */
    function walk(enter, leaf) {
      const visit = (node, from, to) => {
        if (to - from <= LEAF) { for (let k = from; k < to; k++) if (leaf(order[k])) return true; return false; }
        const mid = from + to >> 1, a = 2 * node + 1, da = enter(a), db = enter(a + 1), first = da <= db;
        for (const left of [first, !first]) { const d = left ? da : db; if (d < Infinity && enter(left ? a : a + 1) < Infinity && (left ? visit(a, from, mid) : visit(a + 1, mid, to))) return true; } return false;
      };
      return enter(0) < Infinity && visit(0, 0, order.length);
    }
    function meshDistance(p) {
      if (!order?.length) return NaN;
      const point = world(p.x, p.y, p.z), out = new THREE.Vector3(); let best = Infinity;
      walk(n => { let sum = 0; for (let k = 0; k < 3; k++) { const x = point.getComponent(k), d = Math.max(tree[6 * n + k] - x, 0, x - tree[6 * n + 3 + k]); sum += d * d; } const d = Math.sqrt(sum); return d < best ? d : Infinity; },
        t => { load(t); face.closestPointToPoint(point, out); best = Math.min(best, out.distanceTo(point)); }); return best;
    }
    function meshCrosses(a, b) {
      const start = world(a.x, a.y, a.z), end = world(b.x, b.y, b.z), direction = end.clone().sub(start), length = direction.length();
      if (!length || !order?.length) return false;
      const ray = new THREE.Ray(start, direction.divideScalar(length)), hit = new THREE.Vector3(), lo = start.clone().min(end), hi = start.clone().max(end);
      return walk(n => { for (let k = 0; k < 3; k++) if (tree[6 * n + k] > hi.getComponent(k) || tree[6 * n + 3 + k] < lo.getComponent(k)) return Infinity; return 0; },
        t => { load(t); return ray.intersectTriangle(face.a, face.b, face.c, false, hit) && hit.distanceTo(start) <= length; });
    }
    /* Halves the triangles again and again across the longest side of their centers, so that a search looks at few of them. */
    function meshPrepare(mesh) {
      if (preparedMesh === mesh) return; preparedMesh = mesh; at = order = tree = null; if (!mesh) return;
      const g = mesh.index ? mesh.toNonIndexed() : mesh; at = g.getAttribute('position').array; if (g !== mesh) g.dispose();
      const n = Math.floor(at.length / 9), center = new Float32Array(3 * n); for (let t = 0; t < n; t++) for (let k = 0; k < 3; k++) center[3 * t + k] = (at[9 * t + k] + at[9 * t + 3 + k] + at[9 * t + 6 + k]) / 3;
      order = Uint32Array.from({ length: n }, (_, t) => t); let levels = 0; while (n / 2 ** levels > LEAF) levels++; tree = new Float32Array(6 * (2 ** (levels + 2) - 1));
      const build = (node, from, to) => {
        const o = 6 * node, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], leaf = to - from <= LEAF;
        if (leaf) for (let i = from; i < to; i++) for (let k = 0; k < 9; k++) { const x = at[9 * order[i] + k], j = k % 3; if (x < lo[j]) lo[j] = x; if (x > hi[j]) hi[j] = x; }
        else {
          for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) { const x = center[3 * order[i] + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
          const k = [0, 1, 2].reduce((a, b) => hi[b] - lo[b] > hi[a] - lo[a] ? b : a), mid = from + to >> 1; select(from, to - 1, mid, i => center[3 * i + k]); build(2 * node + 1, from, mid); build(2 * node + 2, mid, to);
          for (let j = 0; j < 3; j++) { lo[j] = Math.min(tree[o + 6 * node + 6 + j], tree[o + 6 * node + 12 + j]); hi[j] = Math.max(tree[o + 6 * node + 9 + j], tree[o + 6 * node + 15 + j]); }
        }
        for (let j = 0; j < 3; j++) { tree[o + j] = lo[j]; tree[o + 3 + j] = hi[j]; }
      };
      if (n) build(0, 0, n);
    }
    /* Quickselect: afterwards the triangles before place mid have no larger value than those after it. */
    function select(lo, hi, mid, value) {
      while (lo < hi) {
        const pivot = value(order[lo + hi >> 1]); let i = lo, j = hi; while (i <= j) { while (value(order[i]) < pivot) i++; while (value(order[j]) > pivot) j--; if (i <= j) { const x = order[i]; order[i++] = order[j]; order[j--] = x; } }
        if (mid <= j) hi = j; else if (mid >= i) lo = i; else return;
      }
    }
    return { meshPrepare, meshDistance, meshCrosses };
  }
  const api = { create };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).mesh = api;
})(globalThis);
