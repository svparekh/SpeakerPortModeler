/* The sound view: waves in the room, drawn on slices through it. For display; no result depends on it. */
(function (root) {
  'use strict';
  /* tools: page helpers, the room and cabinet geometry of app.js, state: the current build, fade(): how far the room has faded in, redraw(): asks for a new frame, air(): the entered air,
     swept(speaker, frequency): its volume each way in m³, resonance(): port flow over cone flow at the tuning, portShare(i): the share of each port, 0 when plugged. */
  function create({ THREE, $, node, button, fmt, clamp, scene, camera, state, colors, viewPanel, playbackControl, roomGrid, between, roomError, cabinetBox, swept, portShare, resonance, air, error, toRoom, mouthGap, showViewButtons, resize, fade, redraw }) {
    /* Sound view: the wave equation solved in time on the room grid, driven by the calculated cone and port displacement.
       The surfaces absorb by a real admittance, constant over frequency. Pressures are in Pa. */
    const soundDefaults = { slow: 100, frequency: null, signal: 'Tone', view: 'Pressure', height: 700, upright: false };
    const soundColors = { Pressure: ['#2f6fed', '#8fb4e8', '#e9edef', '#f0a27a', '#d9402b'], Loudness: colors }, soundRange = 30;
    const sound = { ...soundDefaults, on: false, running: false, paused: false, tuning: NaN, key: '', grid: null, sources: [], time: 0, phase: 0, swell: 0, lag: 0, last: 0, box: [0, 0], moved: [[0, 0], [0, 0]], count: 0, scale: 0, loudest: 0, panel: null };
    const soundShell = new THREE.Group(), soundInner = new THREE.Group(); soundShell.add(soundInner); scene.add(soundShell);
    const soundSlices = ['y', 'x'].map(axis => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 128, 128), new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, extensions: { derivatives: true },
        uniforms: { field: { value: null }, cells: { value: new THREE.Vector2(1, 1) }, size: { value: new THREE.Vector2(1, 1) }, scale: { value: 1 }, top: { value: 0 }, loud: { value: 0 }, relief: { value: 0 }, fade: { value: 0 }, ramp: { value: soundColors.Pressure.map(c => new THREE.Color(c)) } },
        // A cubic B-spline over the cells gives smooth values and slopes. Texels hold pressure, mean square pressure and openness.
        vertexShader: `
          uniform sampler2D field; uniform vec2 cells; uniform float scale, relief; varying vec2 vUv;
          void main() { vUv = uv;
            vec2 p = uv * cells - .5, f = smoothstep(0., 1., fract(p)), o = (floor(p) + .5) / cells, d = 1. / cells;
            float v = clamp(mix(mix(texture2D(field, o).r, texture2D(field, o + vec2(d.x, 0.)).r, f.x), mix(texture2D(field, o + vec2(0., d.y)).r, texture2D(field, o + d).r, f.x), f.y) / scale, -1., 1.);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position + vec3(0., 0., v * relief), 1.); }`,
        fragmentShader: `
          uniform sampler2D field; uniform vec2 cells, size; uniform float scale, top, loud, fade; uniform vec3 ramp[5]; varying vec2 vUv;
          vec4 basis(float t) { float s = 1. - t; return vec4(s * s * s, 3. * t * t * t - 6. * t * t + 4., 3. * s * s * s - 6. * s * s + 4., t * t * t) / 6.; }
          vec4 slope(float t) { float s = 1. - t; return vec4(-s * s, 3. * t * t - 4. * t, 4. * s - 3. * s * s, t * t) / 2.; }
          void main() {
            vec2 p = vUv * cells - .5, i = floor(p), f = p - i; vec4 bx = basis(f.x), by = basis(f.y), sx = slope(f.x), sy = slope(f.y); vec3 v = vec3(0.); vec2 g = vec2(0.);
            for (int b = 0; b < 4; b++) for (int a = 0; a < 4; a++) { vec3 t = texture2D(field, (i + vec2(float(a), float(b)) - .5) / cells).rgb; v += t * bx[a] * by[b]; g += t.r * vec2(sx[a] * by[b], bx[a] * sy[b]); }
            float at, alpha; vec3 shade = vec3(1.);
            if (loud > .5) {
              float level = 10. * log(max(v.g, 1e-20) / 4e-10) / log(10.); at = clamp(1. + (level - top) / ${soundRange.toFixed(1)}, 0., 1.); alpha = .82;
              float line = abs(fract(level / 3. + .5) - .5) * 3. / max(fwidth(level), 1e-4); shade = vec3(mix(.72, 1., clamp(line, 0., 1.))); // a contour every 3 dB
            } else {
              float x = clamp(v.r / scale, -1., 1.); at = .5 + .5 * x; alpha = .16 + .76 * pow(abs(x), .6);
              vec2 tilt = g * cells / size / scale * .22; shade = vec3(clamp(.92 + dot(normalize(vec3(-tilt, 1.)), normalize(vec3(-.5, .6, .9))) * .5 - .37, .6, 1.25));
            }
            vec3 color = ramp[0]; for (int n = 1; n < 5; n++) color = mix(color, ramp[n], clamp(at * 4. - float(n - 1), 0., 1.));
            gl_FragColor = vec4(color * shade, alpha * v.b * fade);
          }`
      }));
      mesh.layers.set(1); mesh.renderOrder = 1; mesh.frustumCulled = false; mesh.visible = false; soundInner.add(mesh);
      if (axis === 'y') mesh.rotation.x = -Math.PI / 2; else mesh.rotation.y = Math.PI / 2;
      return { axis, mesh, data: null, map: null };
    });
    /* Fits the simulation to the current room and results. The waves start over when an edit changes the room or the sources. */
    function setSound(m) {
      const r = state.room, panel = sound.panel; if (!r.on) sound.on = false;
      $('soundLegend').hidden = !sound.on; sound.running = false; soundSlices.forEach(s => s.mesh.visible = false); showViewButtons(); if (!!camera.view?.enabled !== sound.on) resize(); if (!sound.on) return;
      sound.air = air(); const airSpeed = sound.air.speed, cones = state.speakers.filter(s => s.active && swept(s, m.fb) > 0), problem = roomError() || (!Number.isFinite(m.fb) ? 'A valid tuning estimate is required.' : !cones.length ? 'Select a speaker with excursion under Air velocity.' : '');
      panel.body.hidden = !!problem; panel.warning.hidden = !problem; if (problem) { panel.warning.textContent = 'No sound. ' + problem; return; }
      const { min, max } = cabinetBox(), key = JSON.stringify([r, state.furniture, state.box.d, min, max, airSpeed]);
      if (key !== sound.key) {
        const g = sound.grid = roomGrid(Math.max(.05, Math.cbrt(r.w * r.h * r.l / 1e9 / 60000)), true); sound.key = key;
        sound.dt = .98 * 2 / (airSpeed * Math.sqrt(g.stiffest)); sound.damp = g.loss.map((a, n) => g.volume[n] ? airSpeed * a * sound.dt / (2 * g.volume[n]) : 0); sound.gain = g.volume.map(v => v ? (airSpeed * sound.dt) ** 2 / v : 0);
        clearSound();
        // The coarsest cell needs eight to a wavelength.
        sound.highest = Math.min(300, Math.floor(airSpeed / 8 / Math.max(...g.axes.flatMap(a => a.d))));
      }
      // Each source feeds the open cell nearest to a point just in front of its opening.
      const g = sound.grid, step = 500 * Math.max(...g.axes.map(a => a.d[0])), cell = v => {
        const q = toRoom(v), x = [q.x / 1000, q.y / 1000, q.z / 1000]; let best = -1, near = Infinity; const [a, b, c] = g.axes;
        for (let k = 0; k < c.n; k++) for (let j = 0; j < b.n; j++) for (let i = 0; i < a.n; i++) { const n = g.at(i, j, k), d = (a.center[i] - x[0]) ** 2 + (b.center[j] - x[1]) ** 2 + (c.center[k] - x[2]) ** 2; if (d < near && g.volume[n]) { near = d; best = n; } }
        return best;
      };
      sound.sources = [...cones.map((s, i) => ({ part: 0, speaker: s, share: 1, cell: cell({ x: s.x, y: s.h, z: -step }) })),
      ...state.ports.map((p, i) => ({ part: 1, share: portShare(i, m), cell: cell({ x: p.x, y: p.h, z: state.box.d + p.shift + Math.min(step, mouthGap(p) / 2) }) }))];
      if (sound.sources.some(s => s.cell < 0) || !g.stiffest) { panel.body.hidden = true; panel.warning.hidden = false; panel.warning.textContent = 'No sound. There is too little open air around the cabinet.'; return; }
      sound.tuning = m.fb; setVolumes(); const drive = JSON.stringify([m.fb, sound.sources.map(({ speaker, ...rest }) => rest)]); if (drive !== sound.drive) { sound.drive = drive; clearSound(); }
      sound.running = true;
      soundShell.position.set(0, -r.y, -state.box.d / 2); soundShell.rotation.y = -r.turn * Math.PI / 180; soundInner.position.set(-r.x, 0, -r.z);
      const cells = g.axes.map(a => clamp(a.n, 4, 128));
      for (const s of soundSlices) {
        const [u, v] = s.axis === 'y' ? [cells[0], cells[2]] : [cells[2], cells[1]], [w, h] = s.axis === 'y' ? [r.w, r.l] : [r.l, r.h];
        if (s.u !== u || s.v !== v) { s.map?.dispose(); s.u = u; s.v = v; s.data = new Float32Array(u * v * 4); s.map = new THREE.DataTexture(s.data, u, v, THREE.RGBAFormat, THREE.FloatType); }
        const e = s.mesh.material.uniforms; e.field.value = s.map; e.cells.value.set(u, v); e.size.value.set(w / 1000, h / 1000); s.mesh.scale.set(w, h, 1);
        // Texel rows and columns run along the plane's own axes: the floor plane's v points toward the wall behind, the upright plane's u likewise.
        const L = g.axes.map(a => a.edge[a.n]), line = (n, k, flip) => Array.from({ length: n }, (_, i) => between(g.axes[k], L[k] * (flip ? 1 - (i + .5) / n : (i + .5) / n)));
        [s.across, s.along] = s.axis === 'y' ? [line(u, 0, false), line(v, 2, true)] : [line(u, 2, true), line(v, 1, false)];
      }
      applySound();
    }
    /* What each source moves at the chosen frequency. The travel of a real cone depends on it. */
    function setVolumes() {
      const cones = sound.sources.filter(s => !s.part), f = soundFrequency(); for (const s of cones) s.volume = swept(s.speaker, f); const total = cones.reduce((sum, s) => sum + s.volume, 0);
      for (const s of sound.sources) if (s.part) s.volume = total * s.share; sound.ring = resonance();
    }
    function clearSound() {
      const n = sound.grid.volume.length; sound.now = new Float32Array(n); sound.before = new Float32Array(n); sound.square = new Float32Array(n);
      Object.assign(sound, { time: 0, phase: 0, swell: 0, lag: 0, box: [0, 0], moved: [[0, 0], [0, 0]], count: 0, scale: 0, loudest: 0 });
    }
    function soundFrequency() { return Math.min(sound.frequency ?? sound.tuning, sound.highest); }
    function pulseGap() { const r = state.room; return 3 / soundFrequency() + 3 * Math.hypot(r.w, r.h, r.l) / 1000 / sound.air.speed; }
    function applySound() {
      setVolumes();
      const r = state.room, loud = sound.view === 'Loudness', height = Math.min(sound.height, r.h);
      for (const s of soundSlices) {
        const e = s.mesh.material.uniforms, flat = s.axis === 'y'; s.mesh.visible = flat || sound.upright; s.at = flat ? height / 1000 : r.x / 1000; s.mesh.position.set(flat ? r.w / 2 : r.x, flat ? height : r.h / 2, r.l / 2);
        e.loud.value = +loud; e.relief.value = flat && !loud ? 110 : 0; e.ramp.value = soundColors[sound.view].map(c => new THREE.Color(c));
      }
      sound.panel.bar.style.background = 'linear-gradient(90deg,' + soundColors[sound.view].join(',') + ')'; sound.panel.title.textContent = loud ? 'Sound level' : 'Sound pressure'; sound.panel.ticks = '';
      sound.panel.controls.forEach(show => show()); drawSound();
    }
    /* One time step. The cones follow the signal at their entered excursion. The port air is a mass on the spring of the box
       air: y″ + ω_b y′/Q + ω_b² y = −ω_b² x. Q is the port flow over the cone flow at the tuning: from the driver calculation, or 1 without it. Only volume displacement
       enters the room, so no steady pressure builds up. */
    function stepSound() {
      const g = sound.grid, dt = sound.dt, f = soundFrequency(), { now, before, square, damp, gain } = sound, [lx, ly, lz] = g.link, [, dy, dz] = g.stride;
      let cone;
      if (sound.signal === 'Tone') { sound.phase = (sound.phase + 2 * Math.PI * f * dt) % (2 * Math.PI); sound.swell += (1 - sound.swell) * Math.min(1, .7 * f * dt); cone = sound.swell * Math.sin(sound.phase); }
      else cone = Math.exp(-((Math.PI * f * (sound.time - 1.1 / f)) ** 2));
      sound.time += dt; if (sound.signal === 'Pulse' && sound.time > pulseGap()) sound.time = 0;
      const wb = 2 * Math.PI * sound.tuning, parts = Math.ceil(wb * dt / .2), h = dt / parts, box = sound.box;
      for (let i = 0; i < parts; i++) { box[1] = (box[1] - h * wb * wb * (box[0] + cone)) / (1 + h * wb / sound.ring); box[0] += h * box[1]; }
      const push = [cone, box[0]].map((x, i) => { const [one, two] = sound.moved[i]; sound.moved[i] = [x, one]; return x - 2 * one + two; });
      const window = 6 * Math.max(1 / f, sound.signal === 'Pulse' ? pulseGap() : 0) / dt, share = 1 / Math.min(++sound.count, window);
      for (let n = g.start; n < g.end; n++) {
        const p = now[n], flow = lx[n] * (now[n + 1] - p) + lx[n - 1] * (now[n - 1] - p) + ly[n] * (now[n + dy] - p) + ly[n - dy] * (now[n - dy] - p) + lz[n] * (now[n + dz] - p) + lz[n - dz] * (now[n - dz] - p);
        before[n] = (2 * p - (1 - damp[n]) * before[n] + gain[n] * flow) / (1 + damp[n]);
      }
      for (const s of sound.sources) before[s.cell] += sound.air.density * sound.air.speed ** 2 * s.volume * push[s.part] / g.volume[s.cell] / (1 + damp[s.cell]);
      for (let n = g.start; n < g.end; n++) square[n] += (before[n] * before[n] - square[n]) * share;
      sound.now = before; sound.before = now;
    }
    /* Copies the shown slices to their textures, part way between the last two steps so that slow playback stays smooth. */
    function drawSound() {
      const g = sound.grid, { now, before, square } = sound, mix = clamp(sound.lag / sound.dt, 0, 1), loud = sound.view === 'Loudness'; let sum = 0, open = 0, most = 0, least = Infinity;
      for (const s of soundSlices) {
        if (!s.mesh.visible) continue; const flat = s.axis === 'y', [d0, d1, dw] = between(g.axes[flat ? 1 : 0], s.at); let o = 0;
        for (const [b0, b1, bw] of s.along) for (const [a0, a1, aw] of s.across) {
          let p = 0, q = 0, weight = 0;
          for (let c = 0; c < 8; c++) {
            const w = (c & 1 ? aw : 1 - aw) * (c & 2 ? bw : 1 - bw) * (c & 4 ? dw : 1 - dw); if (!w) continue;
            const a = c & 1 ? a1 : a0, b = c & 2 ? b1 : b0, d = c & 4 ? d1 : d0, n = flat ? g.at(a, d, b) : g.at(d, b, a); if (!g.volume[n]) continue;
            p += w * (before[n] + (now[n] - before[n]) * mix); q += w * square[n]; weight += w;
          }
          if (weight) { p /= weight; q /= weight; sum += p * p; open++; if (flat) { most = Math.max(most, q); least = Math.min(least, q); } }
          s.data[o++] = p; s.data[o++] = q; s.data[o++] = weight; s.data[o++] = 1;
        }
        s.map.needsUpdate = true;
      }
      const decibels = q => 10 * Math.log10(q / 4e-10), top = Math.ceil(decibels(most) / 3) * 3, hold = sound.signal === 'Pulse' ? 2 * pulseGap() : 4 / soundFrequency();
      // The color scale rises at once and falls slowly, so it does not flicker with the wave.
      sound.scale = Math.max(2.5 * Math.sqrt(sum / Math.max(1, open)), sound.scale * Math.exp(-(sound.elapsed || 0) / hold), 1e-6); sound.elapsed = 0;
      if (Number.isFinite(top) && (top > sound.loudest || top < sound.loudest - 5)) sound.loudest = top;
      for (const s of soundSlices) { const e = s.mesh.material.uniforms; e.scale.value = sound.scale; e.top.value = sound.loudest; }
      const digits = sound.scale < 1 ? 2 : 1, shown = loud ? [30, 20, 10, 0].map(x => sound.loudest - x) : ['−' + fmt(sound.scale, digits), '0', '+' + fmt(sound.scale, digits)], ticks = shown.join();
      if (ticks !== sound.panel.ticks) {
        sound.panel.ticks = ticks; sound.panel.scale.replaceChildren();
        shown.forEach((v, i) => { const tick = node('span', '', v + (i === shown.length - 1 ? loud ? ' dB' : ' Pa' : '')); tick.style.left = i / (shown.length - 1) * 100 + '%'; if (!i) tick.style.transform = 'none'; if (i === shown.length - 1) tick.style.transform = 'translateX(-100%)'; sound.panel.scale.append(tick); });
      }
      const spread = least > 0 ? 'At this height: ' + fmt(Math.max(0, decibels(least)), 0) + ' to ' + fmt(decibels(most), 0) + ' dB SPL' : 'Waiting for the first wave'; if (sound.panel.readout.textContent !== spread) sound.panel.readout.textContent = spread;
      redraw();
    }
    function advanceSound(now) {
      const passed = Math.min((now - sound.last) / 1000, .05) / sound.slow; sound.last = now;
      for (const s of soundSlices) s.mesh.material.uniforms.fade.value = fade();
      if (sound.paused) return;
      sound.lag += passed; sound.elapsed = passed; for (; sound.lag >= sound.dt; sound.lag -= sound.dt) stepSound();
      drawSound();
    }
    function buildSoundPanel() {
      const restart = () => { clearSound(); applySound(); };
      const p = sound.panel = viewPanel('soundLegend', sound, 'Sound pressure', () => { for (let i = 0; i < 4; i++) stepSound(); drawSound(); }, () => { Object.assign(sound, soundDefaults); restart(); }, applySound, error);
      const pick = (label, key, values, after) => {
        const row = node('div', 'flow-pick'), buttons = values.map(v => button(row, v, () => { sound[key] = v; after(); })); row.setAttribute('role', 'group'); row.setAttribute('aria-label', label); p.picks.append(row);
        return () => buttons.forEach((b, i) => { const on = sound[key] === values[i]; b.className = on ? 'active' : ''; b.setAttribute('aria-pressed', String(on)); });
      };
      const upright = node('label', 'check flow-row'), box = node('input'); box.type = 'checkbox'; box.onchange = () => { sound.upright = box.checked; applySound(); }; upright.append(box, node('span', '', 'Upright slice through the speaker'));
      p.controls.push(pick('View', 'view', ['Pressure', 'Loudness'], applySound),
        // A pulse at a bass tuning is longer than the room, so pulses start at a higher frequency that shows the wavefront.
        pick('Signal', 'signal', ['Tone', 'Pulse'], () => { sound.frequency = sound.signal === 'Pulse' ? Math.min(150, sound.highest) : null; restart(); }), playbackControl(p, sound),
        p.control('Frequency', () => [Math.min(20, Math.floor(sound.tuning)), sound.highest], soundFrequency, () => fmt(soundFrequency(), sound.frequency === null ? 1 : 0) + ' Hz' + ((sound.frequency ?? sound.tuning) > sound.highest ? ' (highest here)' : sound.frequency === null ? ' (tuning)' : ''), v => { sound.frequency = Math.abs(v - sound.tuning) <= .5 ? null : v; clearSound(); }), // the old tone would take long to fade in slow motion
        p.control('Slice height', () => [0, state.room.h], () => Math.min(sound.height, state.room.h), () => fmt(Math.min(sound.height, state.room.h), 0) + ' mm', v => sound.height = v), () => box.checked = sound.upright);
      p.rows.append(upright);
    }
    return { sound, soundSlices, setSound, applySound, soundFrequency, stepSound, clearSound, advanceSound, buildSoundPanel };
  }
  const api = { create };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).soundView = api;
})(globalThis);
