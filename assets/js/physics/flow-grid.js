/* Grid of the flow solver: stretched axes, and how much of each cell and of each face is open. SI units. Curved surfaces cut through cells; the open fractions keep areas and volumes right without steps.
   One layer of cells around the outside belongs to the boundary: closed walls, or open air at zero pressure. Runs in Node. */
(function (root) {
  'use strict';
  /* Cell edges from lo to hi that hit every cut. size(x) is the wanted spacing at x; it should change gently. */
  function axis(lo, hi, cuts, size) {
    const stops = [lo, ...cuts.filter(x => x > lo + 1e-9 && x < hi - 1e-9).sort((a, b) => a - b), hi].filter((x, i, all) => !i || x - all[i - 1] > 1e-9), edges = [lo];
    for (let i = 1; i < stops.length; i++) {
      const a = stops[i - 1], b = stops[i], m = 200, sum = [0]; for (let k = 0; k < m; k++) sum.push(sum[k] + (b - a) / m / size(a + (b - a) * (k + .5) / m)); // number of cells up to each place
      const n = Math.max(1, Math.round(sum[m])); let k = 0;
      for (let j = 1; j < n; j++) { const want = sum[m] * j / n; while (sum[k + 1] < want) k++; edges.push(a + (b - a) * (k + (want - sum[k]) / (sum[k + 1] - sum[k])) / m); } edges.push(b);
    }
    return Float64Array.from(edges);
  }
  /* axes: three arrays of edges. region(x, y, z): 0 in solid, otherwise the number of the air space there, 1 to 255. open: which of the six outer sides [x−, x+, y−, y+, z−, z+] are open air.
     center: where the sound of all sources seems to come from, for the pressure beyond open sides; without it the pressure is zero at the side itself. plain(x0, x1, y0, y1, z0, z1): optional quick answer for a whole cell, −1 if unsure. slip: leaves out friction at walls.
     Arrays run over the padded grid, x fastest. Face k of a cell lies toward the next cell along axis k. */
  function build(axes, { region, open = [], center = null, plain = () => -1, slip = false, fine = 8 }) {
    const n = axes.map(e => e.length + 1), [nx, ny, nz] = n, stride = [1, nx, nx * ny], count = nx * ny * nz, make = () => new Float32Array(count);
    const width = axes.map(e => { const d = new Float64Array(e.length + 1); for (let i = 1; i < e.length; i++) d[i] = e[i] - e[i - 1]; d[0] = d[1]; d[e.length] = d[e.length - 1]; return d; });
    const middle = axes.map((e, k) => Float64Array.from({ length: e.length + 1 }, (_, i) => i === 0 ? e[0] - width[k][0] / 2 : i === e.length ? e[i - 1] + width[k][i] / 2 : (e[i] + e[i - 1]) / 2));
    const label = new Uint8Array(count), volume = make(), area = [make(), make(), make()], drag = [make(), make(), make()], space = [make(), make(), make()], cut = new Uint8Array(count);
    // Cells whose corners and center agree lie in one air space or in solid. The others are sampled.
    const corner = new Uint8Array((nx - 1) * (ny - 1) * (nz - 1)), cx = nx - 1, cy = ny - 1, inset = 1e-7; // a hair inside, so that a face on a wall is not undecided
    const at = (i, j, k) => i + nx * (j + ny * k); let mixed = 0;
    for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
      const c = at(i, j, k), x0 = axes[0][i - 1], x1 = axes[0][i], y0 = axes[1][j - 1], y1 = axes[1][j], z0 = axes[2][k - 1], z1 = axes[2][k], easy = plain(x0, x1, y0, y1, z0, z1); if (easy >= 0) { label[c] = easy; volume[c] = easy ? (x1 - x0) * (y1 - y0) * (z1 - z0) : 0; continue; } const first = region(middle[0][i], middle[1][j], middle[2][k]); let same = true;
      for (let m = 0; m < 8 && same; m++) same = region(m & 1 ? x1 - inset : x0 + inset, m & 2 ? y1 - inset : y0 + inset, m & 4 ? z1 - inset : z0 + inset) === first;
      const whole = (x1 - x0) * (y1 - y0) * (z1 - z0); if (same) { label[c] = first; volume[c] = first ? whole : 0; continue; }
      mixed++; cut[c] = 1; const seen = new Map(); for (let a = 0; a < fine; a++) for (let b = 0; b < fine; b++) for (let d = 0; d < fine; d++) { const r = region(x0 + (x1 - x0) * (a + .5) / fine, y0 + (y1 - y0) * (b + .5) / fine, z0 + (z1 - z0) * (d + .5) / fine); if (r) seen.set(r, (seen.get(r) || 0) + 1); }
      let best = 0, most = 0; for (const [r, m] of seen) if (m > most) { best = r; most = m; } if (most < .03 * fine ** 3) continue; label[c] = best; volume[c] = whole * most / fine ** 3; // slivers count as solid
    }
    // Open sides copy the air space of the cell inside them.
    const cells = [0, 0, 0], sides = [];
    for (let axisNo = 0; axisNo < 3; axisNo++) for (const end of [0, 1]) if (open[2 * axisNo + end]) {
      const [p, q] = [0, 1, 2].filter(k => k !== axisNo); for (cells[p] = 1; cells[p] < n[p] - 1; cells[p]++) for (cells[q] = 1; cells[q] < n[q] - 1; cells[q]++) { cells[axisNo] = end ? n[axisNo] - 1 : 0; const g = at(...cells), inner = g + (end ? -1 : 1) * stride[axisNo]; if (label[inner]) { label[g] = label[inner]; volume[g] = volume[inner]; sides.push(g); } }
    }
    const probe = new Float64Array(3), more = 8;
    const openShare = (c, m, k, i) => { // of the face between cells c and m along axis k; i: indices of c
      const A = label[c], B = label[m]; if (!A || !B) return 0; if (A === B && !cut[c] && !cut[m]) return 1; const [p, q] = [0, 1, 2].filter(a => a !== k), e = axes[k][i[k]], lo = [axes[p][i[p] - 1], axes[q][i[q] - 1]], w = [width[p][i[p]], width[q][i[q]]], h0 = width[k][i[k]] / 2, h1 = width[k][i[k] + 1] / 2; let hits = 0;
      const see = d => { probe[k] = e + d; return region(probe[0], probe[1], probe[2]); };
      for (let a = 0; a < more; a++) for (let b = 0; b < more; b++) {
        probe[p] = lo[0] + w[0] * (a + .5) / more; probe[q] = lo[1] + w[1] * (b + .5) / more; const r0 = see(-inset), r1 = see(inset);
        if (A === B) { if (r0 === A && r1 === A) hits++; continue; } if (!r0 || !r1) continue; // two air spaces meet only where a line leads from one into the other without touching anything solid
        const back = [r0, ...[-.25, -.5, -.75, -1].map(f => see(f * h0))], on = [r1, ...[.25, .5, .75, 1].map(f => see(f * h1))]; if (back.includes(A) && on.includes(B) && back.every(Boolean) && on.every(Boolean)) hits++;
      }
      return hits / more ** 2;
    };
    const i = [0, 0, 0];
    for (let k = 0; k < 3; k++) { const [p, q] = [0, 1, 2].filter(a => a !== k); for (i[2] = k === 2 ? 0 : 1; i[2] < nz - 1; i[2]++) for (i[1] = k === 1 ? 0 : 1; i[1] < ny - 1; i[1]++) for (i[0] = k === 0 ? 0 : 1; i[0] < nx - 1; i[0]++) {
      const c = at(...i), m = c + stride[k], edge = i[k] === 0 || i[k] === n[k] - 2; let share = 0;
      if (edge) { const inner = i[k] === 0 ? m : c, g = i[k] === 0 ? c : m; if (label[g] && label[inner]) share = volume[inner] / (width[0][i[0] + (k === 0 && i[k] === 0 ? 1 : 0)] * width[1][i[1] + (k === 1 && i[k] === 0 ? 1 : 0)] * width[2][i[2] + (k === 2 && i[k] === 0 ? 1 : 0)]); } else share = openShare(c, m, k, i);
      area[k][c] = share * width[p][i[p]] * width[q][i[q]];
    } }
    // Distance over which the pressure falls across each face. Beyond an open side it dies away as from a small source: p ∝ 1/r is zero after r²/(r·n).
    for (let k = 0; k < 3; k++) for (i[2] = 0; i[2] < nz; i[2]++) for (i[1] = 0; i[1] < ny; i[1]++) for (i[0] = 0; i[0] < nx; i[0]++) {
      const c = at(...i); if (!area[k][c]) continue; const low = i[k] === 0, high = i[k] === n[k] - 2; space[k][c] = middle[k][i[k] + 1] - middle[k][i[k]]; if (!low && !high) continue;
      const v = [0, 1, 2].map(a => (a === k ? axes[k][low ? 0 : i[k]] : middle[a][i[a]]) - (center?.[a] ?? 0)), r2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2, out = Math.abs(v[k]); space[k][c] = width[k][low ? 1 : i[k]] / 2 + (center && out > 1e-9 ? r2 / out : 0);
    }
    /* Small pieces left by curved walls move with a neighbour: they share its velocity, acceleration and friction before the pressure acts. That keeps them stable, and a sliver on its own would lie inside the layer along the wall and feel too little friction.
       Faces that are under 0.05 open count as small too: air on its own in a slit speeds up to three times its surroundings.
       A neighbour between the same two air spaces goes first: at a mouth the rim belongs with the air of the bore, not with the still air outside.
       host: 0, or which neighbour, counted −x, +x, −y, +y, −z, +z from 1. */
    const host = [0, 1, 2].map(() => new Uint8Array(count)), size = (c, k) => (volume[c] + volume[c + stride[k]]) / 2;
    const along = make(), room = make(), wall = [0, 0, 0], face = c => { for (let k = 0; k < 3; k++) wall[k] = area[k][c] - area[k][c - stride[k]]; return Math.hypot(...wall); };
    for (let k = 0; k < 3; k++) {
      along.fill(0); const each = f => { for (i[2] = k === 2 ? 0 : 1; i[2] < nz - 1; i[2]++) for (i[1] = k === 1 ? 0 : 1; i[1] < ny - 1; i[1]++) for (i[0] = k === 0 ? 0 : 1; i[0] < nx - 1; i[0]++) { const c = at(...i); if (area[k][c]) f(c); } };
      const [p, q] = [0, 1, 2].filter(a => a !== k), full = () => width[p][i[p]] * width[q][i[q]] * (width[k][i[k]] + width[k][i[k] + 1]) / 2, small = new Uint8Array(count);
      each(c => { // the solid surface in a cell is what its open faces leave unbalanced
        room[c] = size(c, k); small[c] = room[c] < .5 * full() || area[k][c] < .05 * width[p][i[p]] * width[q][i[q]] ? 1 : 0; if (!slip) for (const b of [i[k] === 0 ? c + stride[k] : c, i[k] === n[k] - 2 ? c : c + stride[k]]) { const all = face(b); if (all > 1e-9 * width[0][1] ** 2) along[c] += (all * all - wall[k] ** 2) / all / 2; }
      });
      each(c => { if (!small[c]) return; let best = 0, most = 0; for (let w = 0; w < 6; w++) { const a = w >> 1, b = c + (w & 1 ? 1 : -1) * stride[a], e = w & 1 ? c : b; if (b < 0 || b >= count || !area[k][b] || small[b] || a !== k && !(area[a][e] || area[a][e + stride[k]])) continue; const fit = size(b, k) * (label[b] === label[c] && label[b + stride[k]] === label[c + stride[k]] ? 1e3 : 1); if (fit > most) { most = fit; best = w + 1; } } host[k][c] = best; });
      const to = c => { const w = host[k][c] - 1; return w < 0 ? c : c + (w & 1 ? 1 : -1) * stride[w >> 1]; };
      each(c => { if (host[k][c]) { along[to(c)] += along[c]; room[to(c)] += room[c]; } }); each(c => { drag[k][c] = along[to(c)] / room[to(c)]; });
    }
    return { n, stride, count, axes, width, middle, label, volume, area, space, drag, host, mixed, sides };
  }
  const api = { axis, build };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).flowGrid = api;
})(globalThis);
