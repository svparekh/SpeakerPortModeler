/* Runs one airflow calculation: builds the case, drives the cones until the port flow repeats, and keeps the last cycle for the replay. In a Web Worker it answers messages; the functions also run in Node for the tests.
   Messages in: { type: 'solve', spec, useGpu } , { type: 'measure', spec, useGpu }, { type: 'pause' }, 'resume', 'cancel'. Out: { type: 'started' | 'progress' | 'done' | 'measured' | 'cancelled' | 'error', … }. */
(function (root) {
  'use strict';
  const node = typeof module === 'object', worker = !node && typeof importScripts === 'function';
  if (worker) importScripts('../physics/complex.js', '../physics/air.js', '../physics/port.js', '../geometry/port-shape.js', '../geometry/mesh-file.js', '../physics/flow-grid.js', '../physics/flow-solver.js', '../physics/flow-case.js', 'flow-gpu.js');
  const flowCase = node ? require('../physics/flow-case.js') : root.SPM.flowCase, flowSolver = node ? require('../physics/flow-solver.js') : root.SPM.flowSolver;
  const FRAMES = 48, MOST_CELLS = 1e6, BINS = 40, FEWEST = 4, LONGEST = 10, SETTLED = .01;
  /* The reference solver behind the same interface as the graphics card. */
  function onProcessor(problem, { dt, tolerance = 1e-4 }) {
    const s = flowSolver.create(problem.grid, { air: problem.air, dt, omega: problem.omega, storage: problem.storage, source: problem, filling: problem.filling }), { count } = problem.grid;
    return {
      BATCH: 1, get dt() { return s.dt; }, halve: s.halve, destroy() { },
      async run(drives) { return drives.map(drive => { const r = s.advance(drive, { tolerance }); let top = 0; for (let a = 0; a < 3; a++) for (const c of s.faces[a]) top = Math.max(top, Math.abs(s.u[a][c])); return { ...r, time: s.time, drive, courant: s.courant(), top, pressure: flowCase.boxPressure(problem, s.p), flows: problem.middles.map((_, i) => flowCase.portFlow(problem, s.u, i)) }; }); },
      async read(what) { if (what === 'p') return s.p; const out = new Float32Array(4 * count); for (let a = 0; a < 3; a++) for (const c of s.faces[a]) out[4 * c + a] = s.u[a][c]; return out; }
    };
  }
  /* How the solver's cells are joined for the replay: edges of the coarser grid, and for each axis the coarse cell of every fine one. */
  function thinned({ n, axes }) {
    const factor = [1, 1, 1]; while (factor.reduce((v, f, k) => v * Math.ceil((n[k] - 2) / f), 1) > MOST_CELLS) { const k = [0, 1, 2].reduce((a, b) => (n[b] / factor[b] > n[a] / factor[a] ? b : a)); factor[k]++; }
    return { edges: axes.map((e, k) => Float32Array.from(Array.from(e).filter((_, i) => i % factor[k] === 0 || i === e.length - 1))), into: axes.map((e, k) => Int32Array.from({ length: e.length - 1 }, (_, i) => Math.floor(i / factor[k]))) };
  }
  /* One frame: velocity in the middle of each cell and pressure, averaged by volume over joined cells, as shares of the largest in 16 bits. */
  function frame({ grid }, thin, u, p) {
    const { n, volume, stride } = grid, [mx, my, mz] = thin.edges.map(e => e.length - 1), size = mx * my * mz, sum = new Float32Array(4 * size), all = new Float32Array(size);
    for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1, c = 1 + n[0] * (j + n[1] * k); i < n[0] - 1; i++, c++) { const v = volume[c]; if (!v) continue; const m = thin.into[0][i - 1] + mx * (thin.into[1][j - 1] + my * thin.into[2][k - 1]); all[m] += v; for (let a = 0; a < 3; a++) sum[4 * m + a] += v * (u[4 * c + a] + u[4 * (c - stride[a]) + a]) / 2; sum[4 * m + 3] += v * p[c]; }
    let top = 1e-9, high = 1e-9; for (let m = 0; m < size; m++) if (all[m]) { for (let a = 0; a < 4; a++) sum[4 * m + a] /= all[m]; top = Math.max(top, Math.abs(sum[4 * m]), Math.abs(sum[4 * m + 1]), Math.abs(sum[4 * m + 2])); high = Math.max(high, Math.abs(sum[4 * m + 3])); }
    const data = new Int16Array(4 * size); for (let m = 0; m < size; m++) for (let a = 0; a < 4; a++) data[4 * m + a] = Math.round(32767 * sum[4 * m + a] / (a < 3 ? top : high)); return { data, top, high };
  }
  /* Joined cells that hold air: 1, others 0. */
  function airOf({ grid }, thin) { const { n, volume } = grid, [mx, my, mz] = thin.edges.map(e => e.length - 1), out = new Uint8Array(mx * my * mz); for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) if (volume[i + n[0] * (j + n[1] * k)]) out[thin.into[0][i - 1] + mx * (thin.into[1][j - 1] + my * thin.into[2][k - 1])] = 1; return out; }
  /* Cells of each bore with their stretch along the port, for the highest speed there. */
  function stretches({ grid, scene }) {
    const { n, middle, label } = grid, lists = scene.ports.map(() => []); for (let k = 1; k < n[2] - 1; k++) for (let j = 1; j < n[1] - 1; j++) for (let i = 1; i < n[0] - 1; i++) { const c = i + n[0] * (j + n[1] * k), q = label[c] - flowCase.BORE; if (q < 0) continue; const s = scene.at(q, middle[0][i], middle[1][j], middle[2][k]); if (s === s) lists[q].push(c, Math.max(0, Math.min(BINS - 1, Math.floor(s * 1e3 / scene.ports[q].L * BINS)))); } return lists;
  }
  /* Size and phase of one frequency in evenly spaced values over a whole cycle: [a, b] of a·sin + b·cos. */
  function fundamental(values) { let a = 0, b = 0; const n = values.length; values.forEach((v, i) => { const x = 2 * Math.PI * (i + 1) / n; a += v * Math.sin(x); b += v * Math.cos(x); }); return [2 * a / n, 2 * b / n]; }
  const now = () => performance.now(), problemOf = spec => { const problem = flowCase.build(spec); problem.steps = Math.ceil(problem.steps / FRAMES) * FRAMES; return problem; };
  async function backend(problem, dt, card) { if (card && !root.SPM.flowGpu.fits(card.limits, problem.grid.count)) throw new Error('This grid is too large for the graphics card. Choose the next lower quality.'); return card ? root.SPM.flowGpu.create(card, problem, { dt }) : onProcessor(problem, { dt }); }
  /* tell(progress) is called about once a second. gate() is awaited between batches and returns true to stop. Returns null when stopped. */
  async function solve(spec, { card = null, tell = () => { }, gate = async () => false, frames: keep = true, longest = LONGEST } = {}) {
    const begun = now(), problem = problemOf(spec), { grid } = problem; let steps = problem.steps, sim = await backend(problem, 1 / spec.frequency / steps, card), cycle = [], done = 0, last = null, change = NaN, settled = false, cycles = 0, told = 0, batch = 1, stopped = 0, total = 0, sweeps = 0, worst = 0, halvings = 0;
    const started = now(), thin = thinned(grid), bores = stretches(problem), drive = flowCase.drive(spec); let frames = [], peaks = [];
    try {
      while (true) {
        const before = now(); if (await gate()) return null; stopped += now() - before;
        const block = steps / FRAMES, room = block - done % block, many = Math.min(batch, room, sim.BATCH), drives = Array.from({ length: many }, (_, i) => drive(cycles + (done + i + 1) / steps));
        const from = now(), list = await sim.run(drives), took = now() - from; if (took < 25) batch = Math.min(64, batch * 2); else if (took > 50) batch = Math.max(1, Math.floor(batch / 2));
        cycle.push(...list); done += many; total += many; for (const r of list) { sweeps += r.sweeps; worst = Math.max(worst, total > 5 ? r.residual : 0); }
        const fast = Math.max(...list.map(r => r.courant)); if (!list.every(r => Number.isFinite(r.top) && Number.isFinite(r.pressure))) throw Error('The calculation became unstable. Try a higher quality.');
        // Faster air than expected: half the step, joined to the same moment of the cycle.
        if (fast > .75) { if (++halvings > 5) throw Error('The air moves too fast for this grid. Try a higher quality.'); sim.halve(); steps *= 2; done *= 2; cycle = cycle.flatMap(r => [r, r]); }
        if (done % (steps / FRAMES) === 0 && cycles >= Math.min(FEWEST, longest) - 1 && keep && many) {
          const u = await sim.read('u'), i = done / (steps / FRAMES) - 1, { stride } = grid; frames[i] = frame(problem, thin, u, await sim.read('p'));
          bores.forEach((cells, q) => { const row = (peaks[q] ||= [])[i] = new Float32Array(BINS); for (let k = 0; k < cells.length; k += 2) { const c = cells[k]; let sum = 0; for (let a = 0; a < 3; a++) sum += ((u[4 * c + a] + u[4 * (c - stride[a]) + a]) / 2) ** 2; row[cells[k + 1]] = Math.max(row[cells[k + 1]], Math.sqrt(sum)); } });
        }
        if (now() - told > 1000) { told = now(); tell({ cycle: cycles + done / steps, change, steps, seconds: (now() - started - stopped) / 1e3, cells: grid.count, top: Math.max(...cycle.map(r => r.top)), residual: worst }); }
        if (done < steps) continue;
        const flow = problem.middles.map((_, i) => fundamental(cycle.map(r => r.flows[i]))), size = Math.hypot(...flow.flat()); change = last ? Math.hypot(...flow.flat().map((x, i) => x - last[i])) / size : NaN; last = flow.flat(); cycles++; settled = change < SETTLED;
        if (cycles >= FEWEST && settled || cycles >= longest) break; done = 0; cycle = [];
      }
    } finally { sim.destroy(); }
    const every = steps / FRAMES, area = spec.ports.map(p => (node ? require('../geometry/port-shape.js') : root.SPM.portShape).throatArea(p) / 1e6), moments = Array.from({ length: FRAMES }, (_, i) => cycle[(i + 1) * every - 1]);
    return {
      frequency: spec.frequency, cells: grid.count, across: spec.cells, finest: problem.finest, steps, cycles, change, settled, seconds: (now() - begun - stopped) / 1e3, stepMs: (now() - started - stopped) / total, sweeps: sweeps / total, residual: worst, halvings, density: problem.density, area,
      drive: moments.map(r => r.drive), flows: spec.ports.map((_, i) => moments.map(r => r.flows[i])), pressure: moments.map(r => r.pressure * problem.density), top: Math.max(...cycle.map(r => r.top)),
      flow: spec.ports.map((_, i) => fundamental(cycle.map(r => r.flows[i]))), push: fundamental(cycle.map(r => r.pressure * problem.density)), lengths: spec.ports.map((_, i) => problem.scene.ports[i].L), peaks, frames, edges: thin.edges, open: airOf(problem, thin), device: card?.name ?? 'Processor'
    };
  }
  /* Milliseconds per step at two sizes of the same case, for the time estimate. */
  async function measure(spec, card) {
    const out = []; for (const cells of card ? [6, 10] : [4, 5]) { const problem = problemOf({ ...spec, cells }), sim = await backend(problem, 1 / spec.frequency / problem.steps, card); let n = 0; const drive = m => Array.from({ length: m }, () => Math.sin(2 * Math.PI * ++n / problem.steps)); try { await sim.run(drive(card ? 16 : 2)); const from = now(); let steps = 0; while (now() - from < 1200) { const m = card ? 8 : 1; await sim.run(drive(m)); steps += m; } out.push({ cells: problem.grid.count, ms: (now() - from) / steps }); } finally { sim.destroy(); } }
    return out;
  }
  /* Shader faults differ between graphics cards. The first steps of a coarse case, on the card and on the processor: largest difference in port flow and box pressure, as a share. */
  async function unlike(spec, card) {
    const problem = problemOf({ ...spec, cells: 4 }), drives = Array.from({ length: 12 }, (_, i) => Math.sin(2 * Math.PI * (i + 1) / problem.steps)), dt = 1 / spec.frequency / problem.steps, runs = [];
    for (const use of [card, null]) { const sim = await backend(problem, dt, use); try { runs.push(await sim.run(drives)); } finally { sim.destroy(); } }
    const off = get => { const [a, b] = runs.map(r => r.map(get)); return Math.max(...a.map((x, i) => Math.abs(x - b[i]))) / Math.max(...b.map(Math.abs)); }; return Math.max(off(r => r.pressure), ...problem.middles.map((_, i) => off(r => r.flows[i])));
  }
  const api = { solve, measure, unlike, onProcessor, fundamental, thinned, frame, problemOf, FRAMES, BINS, FEWEST };
  if (node) { module.exports = api; return; } (root.SPM ||= {}).flowRun = api; if (!worker) return;
  let paused = false, cancelled = false, wake = null, card = null; const trusted = {}; // by whether the case has damping material
  const gate = async () => { if (paused) await new Promise(go => wake = go); await new Promise(go => setTimeout(go)); return cancelled; };
  root.onmessage = async ({ data }) => {
    if (data.type === 'pause') paused = true; else if (data.type === 'resume' || data.type === 'cancel') { paused = false; if (data.type === 'cancel') cancelled = true; wake?.(); wake = null; }
    else if (data.type === 'solve' || data.type === 'measure') {
      cancelled = paused = false;
      try {
        if (data.useGpu && !card) { card = await root.SPM.flowGpu.open(root.navigator.gpu); card?.device.lost.then(({ message, reason }) => { card = null; if (reason !== 'destroyed') root.postMessage({ type: 'error', message: 'The graphics card stopped responding. ' + message }); }); }
        if (data.useGpu && card) trusted[!!data.spec.damping] ??= await unlike(data.spec, card) < 1e-3; const use = data.useGpu && trusted[!!data.spec.damping] ? card : null; // a card that disagrees with the processor is not used
        root.postMessage({ type: 'started', device: use?.name ?? 'Processor' });
        if (data.type === 'measure') { root.postMessage({ type: 'measured', device: use?.name ?? 'Processor', times: await measure(data.spec, use) }); return; }
        const result = await solve(data.spec, { card: use, gate, tell: progress => root.postMessage({ type: 'progress', ...progress }) });
        if (!result) root.postMessage({ type: 'cancelled' }); else root.postMessage({ type: 'done', result }, [...result.frames.map(f => f.data.buffer)]);
      } catch (e) { root.postMessage({ type: 'error', message: e.message }); }
    }
  };
})(globalThis);
