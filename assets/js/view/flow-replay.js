/* The airflow view: offers and runs the flow solver, and replays the cycle it returns with tracers and a colored slice. Everything drawn comes from the solution.
   Time in the replay is counted in steps of 1/480 cycle, and a tracer's place depends on the step alone, so that playback speed and display rate change nothing. */
(function (root) {
  'use strict';
  const VERSION = 1; // of the solver: raise it when solutions change, so that a kept one is not taken for a new one
  const BYTES = 132; // memory per cell, as flow-gpu.js allocates it
  const STEPS = 480, TRAIL = 18, EVERY = 3, MOST = 4000, SPREAD = [140, 330]; // points of a trail, steps between them, most tracers, life of a tracer in steps
  const hash = (a, b) => { let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x3c6ef372, 0xc2b2ae35); h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
  /* Reads a solution: sample(x, y, z, step, out) gives velocity and pressure over density in SI units, blended in space and time; false outside the grid or in solid. */
  function reader({ edges, frames, open }) {
    const [nx, ny, nz] = edges.map(e => e.length - 1), many = frames.length, FINE = 4096, axes = edges.map(e => { const lo = e[0], hi = e[e.length - 1], mid = Float64Array.from({ length: e.length - 1 }, (_, i) => (e[i] + e[i + 1]) / 2), at = new Uint16Array(FINE + 1); let i = 0; for (let k = 0; k <= FINE; k++) { const x = lo + (hi - lo) * k / FINE; while (i < mid.length - 1 && e[i + 1] <= x) i++; at[k] = i; } return { e, lo, hi, mid, at, scale: FINE / (hi - lo) }; }), index = [0, 0, 0], share = [0, 0, 0];
    const cell = (k, x) => { const a = axes[k]; let i = a.at[Math.floor((x - a.lo) * a.scale)]; while (i < a.mid.length - 1 && a.e[i + 1] <= x) i++; return i; };
    const inside = (x, y, z) => x > axes[0].lo && x < axes[0].hi && y > axes[1].lo && y < axes[1].hi && z > axes[2].lo && z < axes[2].hi, isOpen = (x, y, z) => inside(x, y, z) && !!open[cell(0, x) + nx * (cell(1, y) + ny * cell(2, z))];
    function sample(x, y, z, step, out) {
      out[0] = out[1] = out[2] = out[3] = 0; if (!isOpen(x, y, z)) return false; const p = [x, y, z];
      for (let k = 0; k < 3; k++) { const a = axes[k], i = cell(k, p[k]), low = p[k] < a.mid[i] ? i - 1 : i, j = Math.max(0, Math.min(a.mid.length - 2, low)); index[k] = j; share[k] = Math.max(0, Math.min(1, (p[k] - a.mid[j]) / (a.mid[j + 1] - a.mid[j]))); }
      const t = ((step / STEPS * many - 1) % many + many) % many, f = Math.floor(t), one = frames[f], two = frames[(f + 1) % many], w2 = t - f, w1 = 1 - w2; let air = 0;
      for (let q = 0; q < 8; q++) { const c = index[0] + (q & 1) + nx * (index[1] + (q >> 1 & 1) + ny * (index[2] + (q >> 2))), w = (q & 1 ? share[0] : 1 - share[0]) * (q & 2 ? share[1] : 1 - share[1]) * (q & 4 ? share[2] : 1 - share[2]); if (!w || !open[c]) continue; air += w; const i = 4 * c, a = w * w1 * one.top / 32767, b = w * w2 * two.top / 32767; for (let k = 0; k < 3; k++) out[k] += a * one.data[i + k] + b * two.data[i + k]; out[3] += w * (w1 * one.high * one.data[i + 3] + w2 * two.high * two.data[i + 3]) / 32767; }
      if (air) out[3] /= air; return true; // velocity falls to zero toward solid cells, pressure does not
    }
    return { sample, isOpen, axes, size: [nx, ny, nz] };
  }
  /* The tracers. at(step) brings them there, by going on from where they are or by starting each from its birth. */
  function tracers(solution) {
    const { frames, open, frequency } = solution, field = reader(solution), [nx, ny, nz] = field.size, dt = 1 / frequency / STEPS, v = [0, 0, 0, 0], points = new Float32Array(MOST * TRAIL * 3), speeds = new Float32Array(MOST * TRAIL), head = new Float32Array(MOST * 3), before = new Float32Array(MOST * 3), fast = new Float32Array(MOST), dead = new Uint8Array(MOST), born = new Int32Array(MOST); let now = null, amount = 0;
    // Most start where air moves at some time in the cycle, the rest anywhere near.
    const lively = [], cumulative = [], top = Math.max(...frames.map(f => f.top)); { const peak = new Float32Array(open.length); for (let f = 0; f < frames.length; f += 4) { const { data, top: t } = frames[f]; for (let c = 0; c < open.length; c++) if (open[c]) peak[c] = Math.max(peak[c], t / 32767 * Math.hypot(data[4 * c], data[4 * c + 1], data[4 * c + 2])); } let sum = 0; const e = solution.edges; for (let c = 0; c < open.length; c++) { if (!open[c] || peak[c] < .003 * top) continue; const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / nx / ny); lively.push(c); sum += (e[0][i + 1] - e[0][i]) * (e[1][j + 1] - e[1][j]) * (e[2][k + 1] - e[2][k]) * Math.sqrt(peak[c]); cumulative.push(sum); } }
    const life = i => Math.round(SPREAD[0] + (SPREAD[1] - SPREAD[0]) * hash(i, 1)), offset = i => Math.floor(hash(i, 2) * life(i));
    function start(i, generation) {
      born[i] = generation * life(i) - offset(i); dead[i] = lively.length ? 0 : 1; if (dead[i]) return; const want = hash(i, 3 + 4 * generation) * cumulative[cumulative.length - 1]; let a = 0, b = cumulative.length - 1; while (a < b) { const m = a + b >> 1; if (cumulative[m] < want) a = m + 1; else b = m; }
      const c = lively[a], e = solution.edges, at = [c % nx, Math.floor(c / nx) % ny, Math.floor(c / nx / ny)]; for (let k = 0; k < 3; k++) head[3 * i + k] = before[3 * i + k] = e[k][at[k]] + (e[k][at[k] + 1] - e[k][at[k]]) * hash(i, 4 + 4 * generation + k); fast[i] = 0;
      for (let j = 0; j < TRAIL; j++) { const o = 3 * (i * TRAIL + j); points[o] = head[3 * i]; points[o + 1] = head[3 * i + 1]; points[o + 2] = head[3 * i + 2]; speeds[i * TRAIL + j] = 0; }
    }
    function move(i, step) { // midpoint rule from step to step + 1
      const o = 3 * i, x = head[o], y = head[o + 1], z = head[o + 2]; before[o] = x; before[o + 1] = y; before[o + 2] = z; if (dead[i]) return;
      if (!field.sample(x, y, z, step, v) || !field.sample(x + v[0] * dt / 2, y + v[1] * dt / 2, z + v[2] * dt / 2, step + .5, v)) { fast[i] = 0; if (!field.isOpen(x, y, z)) dead[i] = 1; return; } const a = x + v[0] * dt, b = y + v[1] * dt, c = z + v[2] * dt; fast[i] = Math.hypot(v[0], v[1], v[2]); if (field.isOpen(a, b, c)) { head[o] = a; head[o + 1] = b; head[o + 2] = c; }
    }
    const generation = (i, step) => Math.floor((step + offset(i)) / life(i));
    function one(i, step) { // from step − 1 to step
      if (generation(i, step) !== generation(i, step - 1)) { start(i, generation(i, step)); return; } move(i, step - 1);
      if (step % EVERY === 0) { const o = i * TRAIL; points.copyWithin(3 * (o + 1), 3 * o, 3 * (o + TRAIL - 1)); speeds.copyWithin(o + 1, o, o + TRAIL - 1); points[3 * o] = head[3 * i]; points[3 * o + 1] = head[3 * i + 1]; points[3 * o + 2] = head[3 * i + 2]; speeds[o] = fast[i]; }
    }
    function at(step, count) {
      const fresh = now === null || step < now || step - now > 60; for (let i = 0; i < count; i++) { let s = now; if (fresh || i >= amount) { const g = generation(i, step); start(i, g); s = born[i]; } while (s < step) one(i, ++s); } now = step; amount = count;
    }
    /* Fills the buffer of the ribbons for a time between step and step + 1: x, y, z in scene mm, and fade with speed. */
    function draw(out, step, part, count) {
      at(step + 1, count); for (let i = 0; i < count; i++) {
        const age = step + part - born[i], fade = dead[i] ? 0 : Math.round(100 * Math.max(0, Math.min(1, age / 24, (life(i) - age) / 24))), o = 3 * i, q = 4 * i * TRAIL, put = (j, x, y, z, s) => { out[q + 4 * j] = x * 1e3; out[q + 4 * j + 1] = y * 1e3; out[q + 4 * j + 2] = -z * 1e3; out[q + 4 * j + 3] = fade + Math.min(.999, s / 200); };
        put(0, before[o] + (head[o] - before[o]) * part, before[o + 1] + (head[o + 1] - before[o + 1]) * part, before[o + 2] + (head[o + 2] - before[o + 2]) * part, fast[i]); const skip = (step + 1) % EVERY === 0 ? 1 : 0; // the newest stored point lies ahead of a head between steps
        for (let j = 1; j < TRAIL; j++) { const k = i * TRAIL + Math.min(TRAIL - 1, j - 1 + skip); put(j, points[3 * k], points[3 * k + 1], points[3 * k + 2], speeds[k]); }
      }
    }
    return { at, draw, field, head, get step() { return now; } };
  }
  const qualities = [['Draft', 10], ['Standard', 16], ['Fine', 25], ['Maximum', 40]];
  /* Seconds a calculation may take: [least, most]. times: measured { cells, ms per step }, joined by a line; cycles run from the fewest to the most. */
  function duration(times, cells, stepsPerCycle, [few, many]) {
    if (!times?.length) return null; const sorted = [...times].sort((a, b) => a.cells - b.cells), a = sorted[0], b = sorted[sorted.length - 1]; let ms = b.ms * cells / b.cells;
    if (cells < b.cells && b.cells > a.cells) { const i = Math.max(1, sorted.findIndex(t => t.cells >= cells)), p = sorted[i - 1], q = sorted[i]; ms = Math.max(.2 * p.ms, p.ms + (q.ms - p.ms) * (cells - p.cells) / (q.cells - p.cells)); } return [few, many].map(c => c * stepsPerCycle * ms / 1e3);
  }
  const clock = s => s < 90 ? Math.max(1, Math.round(s)) + ' s' : s < 5400 ? (s / 60).toFixed(s < 600 ? 1 : 0) + ' min' : (s / 3600).toFixed(1) + ' h', span = ([a, b]) => { const [x, y] = [clock(a), clock(b)], unit = t => t.split(' ')[1]; return x === y ? 'about ' + x : unit(x) === unit(y) ? x.split(' ')[0] + ' to ' + y : x + ' to ' + y; };
  /* The latest solution, kept in the browser so that closing the page does not lose it. */
  const store = {
    open() { return new Promise((yes, no) => { const r = root.indexedDB.open('airflow', 1); r.onupgradeneeded = () => r.result.createObjectStore('latest'); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); }); },
    async put(key, result) { const db = await this.open(); await new Promise((yes, no) => { const t = db.transaction('latest', 'readwrite'), s = t.objectStore('latest'); s.clear(); s.put(key, 'key'); s.put(result, 'result'); t.oncomplete = yes; t.onerror = t.onabort = () => no(t.error); }); db.close(); },
    async get(name) { const db = await this.open(); try { return await new Promise((yes, no) => { const r = db.transaction('latest').objectStore('latest').get(name); r.onsuccess = () => yes(r.result); r.onerror = () => no(r.error); }); } finally { db.close(); } }
  };
  /* tools: page helpers. cone(share): moves the drawn cones, inward positive. throat(): number of the port to report on. problem(cells) → { spec } or { error }. confirm(start): calls start, at once or after a question. changed: after a solution came, went or grew old. */
  function create({ THREE, $, node, button, note, table, fmt, clamp, scene, planes, order, colors, viewPanel, playbackControl, error, problem, confirm, throat, cone, changed, redraw, showPlayback }) {
    const { flowCase } = root.SPM, defaults = { slow: 100, count: 2400, trail: 12, slice: 'Side', shade: 'Speed', scale: null };
    const view = { ...defaults, on: true, running: false, paused: false, frequency: null, tuning: NaN, step: 0, part: 0, last: 0, result: null, stale: false, panel: null, busy: null, quality: 0 };
    let worker = null, trouble = '', key = '', resultKey = '', keptKey = null, air = null, ask = null, progress = null, speeds = {}; try { speeds = JSON.parse(localStorage.getItem('flowSpeed')) || {}; } catch { } const usable = 'gpu' in (root.navigator ?? {}), device = () => speeds[usable ? 'card' : 'processor'];
    const mesh = (() => {
      const g = new THREE.InstancedBufferGeometry(), points = new THREE.InstancedInterleavedBuffer(new Float32Array(MOST * TRAIL * 4), 4); points.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3)); g.setIndex([0, 2, 1, 1, 2, 3]); // one instance per piece of a trail, joining two neighboring points of the buffer
      g.setAttribute('head', new THREE.InterleavedBufferAttribute(points, 4, 0)); g.setAttribute('tail', new THREE.InterleavedBufferAttribute(points, 4, 4)); g.setAttribute('age', new THREE.InstancedBufferAttribute(Float32Array.from({ length: MOST * TRAIL }, (_, i) => i % TRAIL / (TRAIL - 1)), 1)); g.instanceCount = 0;
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, clipping: true, clippingPlanes: planes, uniforms: { view: { value: new THREE.Vector2(1, 1) }, top: { value: 30 }, trail: { value: 1 }, ramp: { value: colors.map(c => new THREE.Color(c)) } },
        // w packs the fade (whole part, 0–100) and the speed (fraction of 200 m/s).
        vertexShader: `
        #include <clipping_planes_pars_vertex>
        attribute vec4 head, tail; attribute float age; uniform vec2 view; uniform float top, trail; varying float vSpeed, vAlpha, vWide, vReach; varying vec2 vPlace;
        void main() {
          bool atTail = position.x > .5; vec4 at = atTail ? tail : head;
          vec4 mvPosition = modelViewMatrix * vec4(at.xyz, 1.), a = projectionMatrix * modelViewMatrix * vec4(head.xyz, 1.), b = projectionMatrix * modelViewMatrix * vec4(tail.xyz, 1.);
          #include <clipping_planes_vertex>
          vSpeed = clamp(fract(at.w) * 200. / top, 0., 1.); float old = min(1., (age + (atTail ? 1. / ${(TRAIL - 1).toFixed(1)} : 0.)) / trail);
          vAlpha = floor(at.w) / 100. * (1. - old) * mix(.55, 1., sqrt(vSpeed)); if (age > trail - .001 || a.w < 1. || b.w < 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          gl_Position = atTail ? b : a; vec2 along = (a.xy / a.w - b.xy / b.w) * view; float reach = length(along); along = reach > .01 ? along / reach : vec2(1., 0.);
          float wide = clamp(1.1 * projectionMatrix[1][1] * view.y / gl_Position.w, .8, 3.5) * (1. - .6 * old);
          // The first piece is a stroke with round ends, so it is a dot where the air rests and the direction then makes no difference. Later pieces thin out as they get too short to have a direction.
          bool first = age == 0.; if (!first) wide *= min(1., 2. * reach / wide); float past = first ? (atTail ? -wide : wide) : 0.;
          gl_Position.xy += (vec2(-along.y, along.x) * position.y * wide + along * past) / view * gl_Position.w; vWide = max(wide, 1e-3); vReach = first ? reach : 0.; vPlace = vec2(first ? (atTail ? 0. : reach) + past : 0., position.y * wide);
        }`,
        fragmentShader: `
        #include <clipping_planes_pars_fragment>
        uniform vec3 ramp[${colors.length}]; varying float vSpeed, vAlpha, vWide, vReach; varying vec2 vPlace;
        void main() {
          #include <clipping_planes_fragment>
          float side = length(vPlace - vec2(clamp(vPlace.x, 0., vReach), 0.)) / vWide; if (side > 1.) discard;
          vec3 color = ramp[0]; for (int i = 1; i < ${colors.length}; i++) color = mix(color, ramp[i], clamp(vSpeed * ${(colors.length - 1).toFixed(1)} - float(i - 1), 0., 1.));
          gl_FragColor = vec4(color, vAlpha * (1. - side * side * .7));
        }`
      })); m.frustumCulled = false; m.visible = false; m.layers.set(1); m.renderOrder = 2; scene.add(m); return m;
    })();
    // The slice: a picture of the plane through the chosen port, colored by speed or by pressure.
    const SIDE = 220, picture = new Uint8Array(4 * SIDE * SIDE), texture = new THREE.DataTexture(picture, SIDE, SIDE, THREE.RGBAFormat); texture.magFilter = texture.minFilter = THREE.LinearFilter;
    const slice = new THREE.Group(), sheets = Object.entries(order.cuts).map(([zone, cuts]) => { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false, side: THREE.DoubleSide, clippingPlanes: [...planes, ...cuts] })); m.layers.set(1); m.frustumCulled = false; m.userData.zone = zone; slice.add(m); return m; }); // one piece for each stretch of the depth, so that the walls can be drawn between them
    slice.visible = false; scene.add(slice); let sheet = null, cut = '';
    const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), ramp = colors.map(rgb), poles = ['#2a78d6', '#8f8f8a', '#d03b3b'].map(rgb), mix = (list, t) => { const x = clamp(t, 0, 1) * (list.length - 1), i = Math.min(list.length - 2, Math.floor(x)); return list[i].map((c, k) => c + (list[i + 1][k] - c) * (x - i)); };
    const top = () => view.scale ?? Math.max(5, Math.ceil(view.result.top / 5) * 5), pressTop = () => Math.max(1, ...view.result.pressure.map(Math.abs));
    function placeSlice() {
      const { spec } = view.result, { box, port } = { box: spec.box, port: spec.ports[Math.min(spec.ports.length - 1, throat())] }, level = view.slice === 'Side', lo = view.result.edges.map(e => e[0] * 1e3), hi = view.result.edges.map(e => e[e.length - 1] * 1e3), mouth = box.d + port.shift, reach = 8 * Math.sqrt(root.SPM.portShape.throatArea(port) / Math.PI), u0 = Math.max(lo[2], -.2 * box.d), u1 = Math.min(hi[2], mouth + reach), v0 = level ? Math.max(lo[1], 0) : Math.max(lo[0], -box.w / 2), v1 = level ? Math.min(hi[1], box.h) : Math.min(hi[0], box.w / 2), name = [view.slice, u0, u1, v0, v1, port.x, port.h].join();
      sheet = { level, at: level ? port.x : port.h, u0, u1, v0, v1 }; order.setSheet({ axis: level ? 0 : 1, at: sheet.at }); if (name === cut) return; cut = name; const g = new THREE.BufferGeometry(), corner = (u, v) => level ? [port.x, v, -u] : [v, port.h, -u]; g.setAttribute('position', new THREE.Float32BufferAttribute([...corner(u0, v0), ...corner(u1, v0), ...corner(u1, v1), ...corner(u0, v1)], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2)); g.setIndex([0, 1, 2, 0, 2, 3]); sheets[0].geometry.dispose(); for (const m of sheets) m.geometry = g;
    }
    function paint(step) {
      const { level, at, u0, u1, v0, v1 } = sheet, v = [0, 0, 0, 0], speed = view.shade === 'Speed', high = speed ? top() : pressTop(), rho = view.result.density;
      for (let b = 0, o = 0; b < SIDE; b++) for (let a = 0; a < SIDE; a++, o += 4) { const z = (u0 + (u1 - u0) * (a + .5) / SIDE) / 1e3, w = (v0 + (v1 - v0) * (b + .5) / SIDE) / 1e3; if (!air.field.sample(level ? at / 1e3 : w, level ? w : at / 1e3, z, step, v)) { picture[o + 3] = 0; continue; } const t = speed ? Math.hypot(v[0], v[1], v[2]) / high : .5 + .5 * rho * v[3] / high, c = mix(speed ? ramp : poles, t); picture[o] = c[0]; picture[o + 1] = c[1]; picture[o + 2] = c[2]; picture[o + 3] = 205; } texture.needsUpdate = true;
    }
    /* Value of a list over the cycle at the present moment. */
    const present = list => { const n = list.length, t = ((view.step + view.part) / STEPS * n - 1 + n) % n, i = Math.floor(t); return list[i] + (list[(i + 1) % n] - list[i]) * (t - i); };
    function show() {
      if (!view.running) return; if (mesh.visible) { const buffer = mesh.geometry.getAttribute('head').data; air.draw(buffer.array, view.step, view.part, view.count); buffer.needsUpdate = true; } if (slice.visible) paint(view.step + view.part); cone(-Math.cos(2 * Math.PI * (view.step + view.part) / STEPS)); readout(); redraw();
    }
    function readout() {
      const r = view.result, i = Math.min(r.flows.length - 1, throat()), v = present(r.flows[i]) / r.area[i], p = present(r.pressure), at = ((view.step + view.part) % STEPS) / STEPS;
      view.panel.readout.textContent = (r.flows.length > 1 ? r.spec.ports[i].name + ' throat' : 'Throat') + ': ' + fmt(Math.abs(v), 1) + ' m/s ' + (v >= 0 ? 'out' : 'in') + '. Box pressure ' + (p < 0 ? '−' : '+') + fmt(Math.abs(p), 0) + ' Pa.'; ui.scrub.value = Math.round(at * STEPS); ui.moment.textContent = Math.round(at * 360) + '° · ' + fmt(at * 1000 / r.frequency, 1) + ' ms'; cycleMarks.forEach(m => m(at));
    }
    /* Playback in simulated time: a cycle lasts slow / frequency seconds. Returns whether something moved. */
    function advance(now) {
      const passed = Math.min(.1, (now - view.last) / 1000); view.last = now; if (view.paused || !view.running) return; const t = view.part + passed * view.result.frequency * STEPS / view.slow, whole = Math.floor(t); view.step += whole; view.part = t - whole; if (view.step >= 1e7) view.step %= STEPS; show();
    }
    function nudge() { view.part = 0; view.step += STEPS / 48; show(); }
    function apply() {
      const r = view.result; view.running = view.on && !!r; mesh.visible = view.running && view.count > 0; slice.visible = view.running && view.slice !== 'None'; if (!slice.visible) order.setSheet(null); if (view.running) { mesh.geometry.instanceCount = view.count * TRAIL - 1; mesh.material.uniforms.trail.value = (view.trail - 1) / (TRAIL - 1); mesh.material.uniforms.top.value = top(); if (slice.visible) placeSlice(); legend(); view.panel.controls.forEach(f => f()); view.last = performance.now(); show(); } else cone(0); redraw();
    }
    function legend() {
      const p = view.panel, press = view.slice !== 'None' && view.shade === 'Pressure'; p.bar.style.background = 'linear-gradient(90deg,' + colors.join(',') + ')'; p.scale.replaceChildren(); for (const f of [0, .5, 1]) { const tick = node('span', '', fmt(f * top(), top() < 20 ? 1 : 0) + (f === 1 ? ' m/s' : '')); tick.style.left = 100 * f + '%'; tick.style.transform = f === 0 ? 'none' : f === 1 ? 'translateX(-100%)' : 'translateX(-50%)'; p.scale.append(tick); }
      ui.press.hidden = !press; if (press) { ui.pressBar.style.background = 'linear-gradient(90deg,rgb(' + poles.map(c => c.join(' ')).join('),rgb(') + '))'; ui.pressText.textContent = 'Slice: pressure from −' + fmt(pressTop(), 0) + ' to +' + fmt(pressTop(), 0) + ' Pa'; }
    }
    /* What the solution says, for the results panel. */
    let cycleMarks = []; const facts = result => { const { flow, push, area, spec } = result, square = flow.map(([a, b]) => a * a + b * b); return flow.map((q, i) => ({ name: spec.ports[i].name, amplitude: Math.sqrt(square[i]), speed: Math.sqrt(square[i]) / area[i], pressure: Math.hypot(...push), resistance: (push[0] * q[0] + push[1] * q[1]) / square[i], local: result.peaks[i]?.length ? Math.max(...result.peaks[i].map(x => Math.max(...x))) : NaN })); };
    function cycleChart(parent, title, unit, values, places) {
      const W = 340, H = 104, left = 36, right = 8, topPad = 8, bottom = 18, high = Math.max(...values.map(Math.abs)) * 1.05 || 1, x = t => left + t * (W - left - right), y = v => topPad + (1 - v / high) / 2 * (H - topPad - bottom), all = [values[values.length - 1], ...values], card = node('figure', 'sim-chart'), head = node('figcaption'), plot = node('div', 'plot'), cross = node('i'), value = node('b');
      let svg = ''; for (const v of [-high, 0, high]) svg += '<path class="rule" d="M' + left + ' ' + y(v) + 'H' + (W - right) + '"/><text x="' + (left - 6) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + fmt(v, places).replace('-', '−') + '</text>'; for (const a of [0, 90, 180, 270, 360]) svg += '<text x="' + x(a / 360) + '" y="' + (H - 4) + '" text-anchor="' + (a === 360 ? 'end' : 'middle') + '">' + a + '°</text>';
      svg += '<path class="series s1" d="M' + all.map((v, i) => x(i / values.length).toFixed(1) + ' ' + y(v).toFixed(1)).join('L') + '"/>'; plot.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + title + ' in ' + unit + ' over one cycle"><g>' + svg + '</g></svg>'; plot.append(cross); cross.style.opacity = 1; head.append(node('strong', '', title), node('span', 'note', unit), value); card.append(head, plot); parent.append(card);
      plot.onclick = e => { const r = plot.getBoundingClientRect(), t = ((e.clientX - r.left) / r.width * W - left) / (W - left - right); if (t >= 0 && t <= 1) { view.step = Math.round(t * STEPS); view.part = 0; show(); } }; cycleMarks.push(at => { cross.style.left = x(at) / W * 100 + '%'; value.textContent = fmt(present(values), places).replace('-', '−'); });
    }
    /* Four times area over edge, m, as for the port flow numbers of the driver calculation. */
    const hydraulic = (p, area) => root.SPM.portShape.isRect(p) ? 2 * area / ((p.rw + p.rh) / 1000) : 2 * Math.sqrt(area / Math.PI);
    function drawResults(host, labels) {
      cycleMarks = []; host.replaceChildren(); const r = view.result; if (!r) { note(host, view.busy ? 'Calculating.' : 'Not calculated yet. Choose a quality in the airflow panel and press Run solver.'); return; }
      if (view.stale) note(host, 'Out of date: the design or drive changed after this calculation.', 'error'); if (!r.settled) note(host, 'The flow had not settled after ' + r.cycles + ' cycles; the last two differ by ' + fmt(100 * r.change, 1) + '%. Fast flow in a port is never exactly periodic.', 'error');
      const list = facts(r), rows = [['Frequency', fmt(r.frequency, 1) + ' Hz']]; list.forEach((q, i) => { const who = list.length > 1 ? q.name + ': ' : ''; rows.push([who + 'peak air speed in the throat', labels.speed(q.speed, i)], [who + 'highest local speed', labels.local(q.local, i)], [who + 'Reynolds number', labels.reynolds(q.speed * hydraulic(r.spec.ports[i], r.area[i]) / r.viscosity, i)]); }); rows.push(['Peak box pressure', labels.pressure(list[0].pressure)]); table(host, rows);
      r.flows.forEach((q, i) => cycleChart(host, (list.length > 1 ? list[i].name + ': a' : 'A') + 'ir speed in the throat', 'm/s, outward, ' + labels.text(i), q.map(v => v / r.area[i]), 1)); cycleChart(host, 'Box pressure', 'Pa, ' + labels.text(0), r.pressure, 0);
      table(host, [['Grid', r.across + ' cells across the bore, ' + (r.cells / 1e6).toFixed(2) + ' million in all'], ['Cycles, steps in each', r.cycles + ', ' + r.steps], ['Change over the last cycle', fmt(100 * r.change, 1) + '%'], ['Largest leftover flow in a cell', r.residual.toExponential(0) + ' of the largest'], ['Time taken', clock(r.seconds) + ', ' + (r.device === 'Processor' ? 'processor' : 'graphics card')]]); if (view.running) readout();
    }
    /* Running it. */
    const ui = {}, expected = [5, 9]; let sizes = new Map();
    function estimate(cells) { if (!sizes.has(cells)) { const { spec } = problem(cells); if (!spec) return null; const { axes, finest } = flowCase.axesOf(spec); sizes.set(cells, { cells: axes.reduce((n, a) => n * (a.length + 1), 1), steps: flowCase.stepsPerCycle(spec, finest) }); } return sizes.get(cells); }
    function drawRun() {
      const { error: why } = ask ?? { error: 'Loading.' }, busy = view.busy; ui.why.textContent = trouble || why || (view.stale ? 'Out of date: the design changed. Run it again for the present one.' : view.result ? '' : 'The flow is calculated first and then replayed.'); ui.why.className = trouble || why || view.stale ? 'note error' : 'note'; ui.why.hidden = !ui.why.textContent;
      qualities.forEach(([, cells], i) => { const b = ui.picks[i], e = why ? null : estimate(cells), time = e && duration(device(), e.cells, e.steps, expected); b.disabled = !!busy || !!why; b.className = i === view.quality ? 'active' : ''; b.setAttribute('aria-pressed', String(i === view.quality)); b.time.textContent = e ? time ? span(time) : 'time not measured yet' : '—'; b.memory.textContent = e ? ((e.cells * BYTES + 48 * 8 * Math.min(1e6, e.cells)) / 1e9).toFixed(1) + ' GB' : ''; });
      ui.run.disabled = !!why || !!busy; ui.measure.hidden = !!device() || !!busy; ui.measure.disabled = !!why; ui.working.hidden = !busy; const bars = [ui.bar, $('solverProgress')]; ui.start.hidden = !!busy; ui.pause.textContent = busy === 'paused' ? 'Resume' : 'Pause'; ui.pause.hidden = ui.stop.hidden = busy === 'measuring';
      let text = ''; if (busy === 'measuring') text = 'Measuring the speed of this computer, a few seconds.'; else if (busy && !progress) text = 'Preparing the grid.'; else if (busy) { const c = progress.cycle, share = Math.min(.98, c / Math.max(expected[0], c + (progress.change > .01 || !(progress.change >= 0) ? 1 : .2))), rest = Math.max(.5, (progress.change < .03 ? Math.ceil(c) + 1 : Math.max(7, Math.ceil(c) + 1)) - c), left = progress.seconds / Math.max(.02, c) * rest; for (const bar of bars) bar.value = share; text = (busy === 'paused' ? 'Paused in' : 'Cycle') + ' ' + fmt(Math.floor(c) + 1, 0) + (busy === 'paused' ? '' : ', about ' + clock(left) + ' left') + (progress.change >= 0 ? '. Last change ' + fmt(100 * progress.change, 1) + '%' : ''); } if (!progress) for (const bar of bars) bar.removeAttribute?.('value'); $('solverProgress').hidden = !busy;
      ui.status.textContent = text; $('solverStatus').textContent = busy ? 'Airflow: ' + text : view.result && !view.stale ? 'Airflow solved' : view.result ? 'Airflow solution out of date' : ''; showPlayback();
    }
    function finish(message = '') { view.busy = null; progress = null; trouble = message; drawRun(); changed(); }
    function send(message, transfer) {
      if (!worker) {
        try { worker = new Worker('assets/js/solver/worker.js'); } catch { worker = null; } if (!worker) { finish('The browser does not start background work for a page opened as a file. Open the program from a web server, for example with "python -m http.server" in its folder.'); return false; }
        worker.onerror = e => { e.preventDefault?.(); worker = null; finish(root.location?.protocol === 'file:' ? 'The browser does not start background work for a page opened as a file. Open the program from a web server, for example with "python -m http.server" in its folder.' : 'The calculation could not start. ' + (e.message ?? '')); }; worker.onmessage = receive;
      } worker.postMessage(message, transfer ?? []); return true;
    }
    function remember(times) { speeds[usable ? 'card' : 'processor'] = times; try { localStorage.setItem('flowSpeed', JSON.stringify(speeds)); } catch { } }
    function receive({ data }) {
      if (data.type === 'started') { view.deviceName = data.device; if (usable && data.device === 'Processor') trouble = 'The graphics card cannot be used here, or does not agree with the processor, so the processor does the work. That takes far longer.'; drawRun(); }
      else if (data.type === 'progress') { progress = data; drawRun(); } else if (data.type === 'cancelled') finish(); else if (data.type === 'error') { finish(data.message); worker?.terminate(); worker = null; }
      else if (data.type === 'measured') { remember(data.times); finish(); }
      else if (data.type === 'done') {
        const result = { ...data.result, spec: view.asked.spec, viscosity: view.asked.spec.air.viscosity / view.asked.spec.air.density }; remember([...(device() ?? []).filter(t => Math.abs(t.cells / result.cells - 1) > .2), { cells: result.cells, ms: result.stepMs }]); adopt(result, view.asked.key); finish(trouble);
        if (root.indexedDB) store.put(resultKey, result).then(() => { keptKey = resultKey; }, () => { trouble = 'The browser has no room to keep this solution. It lasts until the page closes.'; drawRun(); });
      }
    }
    function adopt(result, itsKey) { view.result = result; resultKey = itsKey; view.stale = resultKey !== key; air = tracers(result); view.step = view.part = 0; cut = ''; apply(); }
    function run() { if (!view.busy && !ask?.error) confirm(start); }
    function start() { if (view.busy || ask?.error) return; const { spec } = problem(qualities[view.quality][1]); if (!spec) return; trouble = ''; view.asked = { spec, key }; view.busy = 'running'; progress = null; if (send({ type: 'solve', spec, useGpu: usable })) drawRun(); }
    function measure() { if (view.busy || ask?.error) return; trouble = ''; view.busy = 'measuring'; if (send({ type: 'measure', spec: problem(10).spec, useGpu: usable })) drawRun(); }
    function pause() { if (view.busy === 'measuring' || !view.busy) return; const go = view.busy === 'paused'; view.busy = go ? 'running' : 'paused'; send({ type: go ? 'resume' : 'pause' }); drawRun(); }
    function build() {
      const legendBox = $('flowLegend'), solve = node('div', 'solve flow-group'), picks = node('div', 'solve-picks'); picks.setAttribute('role', 'group'); picks.setAttribute('aria-label', 'Quality of the airflow calculation');
      ui.why = node('p', 'note'); ui.start = node('div', 'solve-work'); ui.picks = qualities.map(([name, cells], i) => { const b = button(picks, '', () => { view.quality = i; drawRun(); }); b.title = cells + ' cells across the narrowest port'; b.time = node('span', 'note'); b.memory = node('span', 'note'); b.append(node('span', '', name), b.time, b.memory); return b; });
      const row = node('div', 'solve-buttons'); ui.run = button(row, 'Run solver', run); ui.measure = button(row, 'Measure speed', measure); ui.measure.title = 'Runs the solver for a few seconds to estimate the times above'; ui.start.append(picks, row);
      ui.working = node('div', 'solve-work'); ui.status = node('p', 'note'); ui.bar = node('progress'); ui.bar.max = 1; ui.bar.setAttribute('aria-label', 'Progress of the airflow calculation'); const stop = node('div', 'solve-buttons'); ui.pause = button(stop, 'Pause', pause); ui.stop = button(stop, 'Cancel', () => { send({ type: 'cancel' }); }); ui.working.append(ui.status, ui.bar, stop); const heading = node('div'); heading.append(node('strong', '', 'Solve'), error); solve.append(heading, ui.why, ui.start, ui.working); legendBox.append(solve);
      const p = view.panel = viewPanel('flowLegend', view, 'Air speed', nudge, () => { Object.assign(view, defaults, { step: 0, part: 0, frequency: null }); apply(); changed(); }, apply); ui.scrub = node('input'); ui.scrub.type = 'range'; ui.scrub.min = 0; ui.scrub.max = STEPS; ui.scrub.step = 1; ui.scrub.setAttribute('aria-label', 'Moment in the cycle'); ui.scrub.addEventListener('input', () => { view.step = Number(ui.scrub.value); view.part = 0; show(); }); ui.moment = node('span', 'note'); const time = node('label', 'range-field flow-row'); time.append(node('span', '', 'Moment'), ui.moment, ui.scrub);
      ui.press = node('div'); ui.pressBar = node('div', 'flow-bar'); ui.pressText = node('p', 'note'); ui.press.append(ui.pressBar, ui.pressText);
      const group = (label, key, names) => { const row = node('div', 'flow-pick three'); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label); const list = names.map(name => button(row, name, () => { view[key] = name; apply(); })); p.rows.append(node('span', 'note', label), row); return () => list.forEach((b, i) => { const on = view[key] === names[i]; b.className = on ? 'active' : ''; b.setAttribute('aria-pressed', String(on)); }); };
      const pace = playbackControl(p, view), speed = p.rows.children[p.rows.children.length - 1];
      p.controls.push(group('Slice through the port', 'slice', ['None', 'Side', 'Top']), group('Slice shows', 'shade', ['Speed', 'Pressure']), pace, p.control('Top of the speed scale', () => [5, Math.max(10, Math.ceil(view.result.top * 1.2 / 5) * 5)], top, () => fmt(top(), 0) + ' m/s', v => view.scale = v), p.control('Tracers', () => [0, MOST], () => view.count, () => String(view.count), v => view.count = v), p.control('Trail length', () => [2, TRAIL], () => view.trail, () => fmt((view.trail - 1) * EVERY / STEPS * 360, 0) + '° of the cycle', v => view.trail = v));
      const playing = node('div', 'flow-group'), display = node('div', 'flow-group'); playing.append(node('strong', '', 'Playback'), p.readout, time, p.buttons, speed); p.more.children[0].textContent = 'Display options'; display.append(p.title, p.bar, p.scale, ui.press, p.more); p.title.textContent = 'Display: air speed'; p.body.replaceChildren(playing, display); p.body.hidden = true; p.warning.hidden = true;
    }
    /* After an edit is finished: does the solution still fit, is another one kept? */
    function update(live) {
      $('flowLegend').hidden = !view.on; if (live === true) return; sizes = new Map(); ask = problem(10); key = ask.spec ? VERSION + JSON.stringify({ ...ask.spec, cells: 0, speed: 0 }, (k, v) => k === 'name' || k === 'positions' ? undefined : v) : ''; const was = view.stale; view.stale = !!view.result && resultKey !== key; if (trouble && !view.busy && was !== view.stale) trouble = '';
      if ((!view.result || view.stale) && !view.busy && root.indexedDB && key) { const mine = key, take = () => { if (keptKey === mine) store.get('result').then(r => { if (r && key === mine && !view.busy) { adopt(r, mine); drawRun(); changed(); } }, () => { }); }; if (keptKey === null) { keptKey = ''; store.get('key').then(k => { keptKey = k ?? ''; take(); }, () => { }); } else take(); }
      view.panel.body.hidden = !view.result; apply(); view.panel.body.hidden = !view.result; drawRun();
    }
    return { view, build, update, advance, drawResults, facts, run, pause, trouble: () => ask?.error ?? (ask ? '' : 'Loading.'), material: mesh.material, sheets };
  }
  const api = { create, reader, tracers, duration, span, clock, qualities, STEPS, TRAIL }; if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).flowReplay = api;
})(globalThis);
