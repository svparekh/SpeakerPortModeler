/* Sound of a source on the wall of a free-standing rectangular box, far away on the axis of its front, against the same source in an infinite wall.
   All values SI. Origin: middle of the front; x sideways, y up, z forward, so the box fills −d < z < 0.
   Method: reciprocity. A source on the box is heard far away as strongly as the box's surface at that place hears a plane wave from there. The surface
   pressure under that wave comes from the Helmholtz boundary integral for a rigid body, with constant pressure on each element. The wave and the box
   are symmetric, so a quarter of the surface is solved. Interior points (CHIEF) remove the false solutions at the box's inner resonances.
   Assumes a rigid box with sharp edges, no floor or walls, still air, and a listener far away. Leaves out openings, the cone's shape and parts mounted outside. */
(function (root) {
  'use strict';
  const node = typeof module === 'object';
  /* Solid angle of the rectangle u0..u1 × v0..v1 seen from height c above the origin of its plane. */
  function solidAngle(u0, u1, v0, v1, c) { const F = (a, b) => Math.atan2(a * b, c * Math.sqrt(a * a + b * b + c * c)); return F(u1, v1) - F(u0, v1) - F(u1, v0) + F(u0, v0); }
  /* Elements of a quarter of the surface: normal axis and side, middle and half sizes along x, y, z. */
  function mesh({ w, h, d }, size) {
    const cut = (from, to) => { const n = Math.max(3, Math.ceil((to - from) / size)); return Array.from({ length: n }, (_, i) => ({ mid: from + (i + .5) * (to - from) / n, half: (to - from) / n / 2 })); };
    const flat = plane => [{ mid: plane, half: 0 }], X = cut(0, w / 2), Y = cut(0, h / 2), Z = cut(-d, 0), list = [];
    const face = (axis, side, a, b, c) => { for (const x of a) for (const y of b) for (const z of c) list.push({ axis, side, mid: [x.mid, y.mid, z.mid], half: [x.half, y.half, z.half] }); };
    face(2, 1, X, Y, flat(0)); face(2, -1, X, Y, flat(-d)); face(0, 1, flat(w / 2), Y, Z); face(1, 1, X, flat(h / 2), Z); return list;
  }
  /* How each point sees every element and its three mirror images: solid angle / 4π and distance, four of each per element. */
  function view(points, elements) {
    const n = elements.length, part = new Float64Array(points.length * n * 4), range = new Float64Array(points.length * n * 4); let k = 0;
    for (const p of points) for (const { axis, side, mid, half } of elements) for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const r = [mid[0] * sx - p[0], mid[1] * sy - p[1], mid[2] - p[2]], facing = side * [sx, sy, 1][axis], c = r[axis] * facing, [u, v] = [0, 1, 2].filter(i => i !== axis);
      part[k] = Math.abs(c) < 1e-9 ? 0 : solidAngle(r[u] - half[u], r[u] + half[u], r[v] - half[v], r[v] + half[v], c) / (4 * Math.PI); range[k++] = Math.hypot(...r);
    }
    return { part, range, rows: points.length, n };
  }
  /* The double-layer matrix at wavenumber k. The static part is exact; the rest is smooth and taken at the middle of each element. */
  function layer({ part, range, rows, n }, k) {
    const re = new Float64Array(rows * n), im = new Float64Array(rows * n);
    for (let i = 0, j = 0; i < re.length; i++) for (let m = 0; m < 4; m++, j++) if (part[j]) { const x = k * range[j], c = Math.cos(x), s = Math.sin(x); re[i] += part[j] * (c + x * s); im[i] += part[j] * (x * c - s); }
    return { re, im };
  }
  /* Solves a complex system in place by elimination with row exchange. */
  function solve(A, B, N, re, im) {
    for (let c = 0; c < N; c++) {
      let best = c, most = 0; for (let r = c; r < N; r++) { const m = A[r * N + c] ** 2 + B[r * N + c] ** 2; if (m > most) { most = m; best = r; } }
      if (best !== c) { for (let j = c; j < N; j++) { let t = A[c * N + j]; A[c * N + j] = A[best * N + j]; A[best * N + j] = t; t = B[c * N + j]; B[c * N + j] = B[best * N + j]; B[best * N + j] = t; } [re[c], re[best]] = [re[best], re[c]]; [im[c], im[best]] = [im[best], im[c]]; }
      const pr = A[c * N + c] / most, pi = -B[c * N + c] / most;
      for (let r = c + 1; r < N; r++) {
        const a = A[r * N + c], b = B[r * N + c], fr = a * pr - b * pi, fi = a * pi + b * pr;
        for (let j = c + 1, p = c * N + j, q = r * N + j; j < N; j++, p++, q++) { const x = A[p], y = B[p]; A[q] -= fr * x - fi * y; B[q] -= fr * y + fi * x; }
        re[r] -= fr * re[c] - fi * im[c]; im[r] -= fr * im[c] + fi * re[c];
      }
    }
    for (let r = N - 1; r >= 0; r--) {
      let x = re[r], y = im[r]; for (let j = r + 1; j < N; j++) { const a = A[r * N + j], b = B[r * N + j]; x -= a * re[j] - b * im[j]; y -= a * im[j] + b * re[j]; }
      const a = A[r * N + r], b = B[r * N + r], m = a * a + b * b; re[r] = (x * a + y * b) / m; im[r] = (y * a - x * b) / m;
    }
  }
  /* box: { w, h, d } outside; sources: lists of points on its surface, each list averaged as one source; k: highest wavenumber needed; size: element size.
     Returns one function of the wavenumber per source: the complex ratio to a source in an infinite wall, 0.5 at the lowest frequencies. */
  function freeStanding(box, sources, k, size = elementSize(box, k)) {
    const { w, h, d } = box; if (![w, h, d].every(x => x > 0 && x < Infinity)) throw RangeError('The box dimensions must be positive.');
    if (sources.some(list => list.some(([x, y]) => Math.abs(x) > w / 2 || Math.abs(y) > h / 2))) throw RangeError('A driver or port reaches past the edge of the box. Check its position and the cone area.');
    const elements = mesh(box, size), n = elements.length, inside = [[0, 0, -.5], [.31, .23, -.29], [.17, .57, -.67], [.61, .13, -.41], [.43, .71, -.83], [.77, .37, -.19], [.29, .87, -.47], [.83, .61, -.59], [.13, .43, -.91]].map(([x, y, z]) => [x * w / 2, y * h / 2, z * d]), extra = inside.length, N = n + extra;
    const own = view(elements.map(e => e.mid), elements), hidden = view(inside, elements), spots = sources.flat(), seen = view(spots, elements);
    // The answers are smooth in k, so they are solved at Chebyshev points and interpolated.
    const count = Math.ceil(12 + k * (d + Math.hypot(w, h) / 2)), at = Array.from({ length: count }, (_, i) => k / 2 * (1 - Math.cos(Math.PI * (i + .5) / count))), weight = at.map((_, i) => (i % 2 ? -1 : 1) * Math.sin(Math.PI * (i + .5) / count));
    const values = at.map(q => {
      const A = new Float64Array(N * N), B = new Float64Array(N * N), re = new Float64Array(N), im = new Float64Array(N), M = layer(own, q), C = layer(hidden, q);
      for (let r = 0; r < n; r++) { for (let c = 0; c < n; c++) { A[r * N + c] = M.re[r * n + c]; B[r * N + c] = M.im[r * n + c]; } A[r * N + r] += .5; re[r] = Math.cos(q * elements[r].mid[2]); im[r] = Math.sin(q * elements[r].mid[2]); }
      // Interior points, where the total field is zero, as side conditions with their own multipliers.
      for (let r = 0; r < extra; r++) { for (let c = 0; c < n; c++) { const x = C.re[r * n + c], y = C.im[r * n + c]; A[(n + r) * N + c] = A[c * N + n + r] = x; B[(n + r) * N + c] = y; B[c * N + n + r] = -y; } re[n + r] = Math.cos(q * inside[r][2]); im[n + r] = Math.sin(q * inside[r][2]); }
      solve(A, B, N, re, im); const S = layer(seen, q);
      // On the surface: p / 2 = wave − layer, which is also the ratio wanted.
      const p = spots.map((s, i) => { let x = Math.cos(q * s[2]), y = Math.sin(q * s[2]); for (let c = 0; c < n; c++) { const a = S.re[i * n + c], b = S.im[i * n + c]; x -= a * re[c] - b * im[c]; y -= a * im[c] + b * re[c]; } return [x, y]; });
      let i = 0; return sources.map(list => { const sum = [0, 0]; for (const _ of list) { sum[0] += p[i][0] / list.length; sum[1] += p[i++][1] / list.length; } return sum; });
    });
    return sources.map((_, s) => q => {
      if (!(q >= 0 && q <= k * 1.001)) throw RangeError('The frequency is above the range solved.');
      let x = 0, y = 0, total = 0; for (let i = 0; i < count; i++) { const gap = q - at[i]; if (gap === 0) return values[i][s]; const t = weight[i] / gap; x += t * values[i][s][0]; y += t * values[i][s][1]; total += t; } return [x / total, y / total];
    });
  }
  /* About 140 elements, or up to 220 where those would be larger than an eighth of the shortest wavelength. */
  function elementSize({ w, h, d }, k) { const quarter = (w * h + w * d + h * d) / 2; return Math.max(Math.sqrt(quarter / 220), Math.min(Math.sqrt(quarter / 140), 2 * Math.PI / k / 8)); }
  const api = { freeStanding, elementSize };
  if (node) module.exports = api; else (root.SPM ||= {}).diffraction = api;
})(globalThis);
