(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const navigationHint = 'Drag to orbit · right-drag to pan · scroll to zoom · arrows nudge selection';
  /* Low-frequency end corrections in mouth radii: unflanged (free) end, Levine & Schwinger 1948, and flanged end,
     8/(3π) for a piston in an infinite baffle (Rayleigh). */
  const FREE_END = 0.6133, FLANGED_END = 8 / (3 * Math.PI);
  const initial = () => ({
    box: { w: 225, h: 423, d: 227, t: 13, opacity: .32, goal: 40, meshVolume: 0 },
    speakers: [
      { name: 'Woofer', diam: 167, cone: 112, rear: 112, exc: 10, depth: 80, outerDepth: 40, x: 0, h: 163.5, shape: 'Trapezoid', recess: true, active: true, color: '#d98b3a' },
      { name: 'Tweeter', diam: 100, cone: 67, rear: 67, exc: 1, depth: 42, outerDepth: 13, x: 0, h: 333, shape: 'Two cylinders', recess: true, active: false, color: '#8e6fd0' }
    ],
    ports: [{ name: 'Port', section: 'Round', x: 0, h: 321, shift: 46, r: 20.4, rw: 60, rh: 22, thick: 4, flare: 51, straight: 51, innerStraight: 0, angle: 0, radius: 51 * 2 / Math.PI, dir: 'Down', inside: 1.9, outside: 2.5, shape: 'S-curve', color: '#1d9ec7' }],
    activePort: 0,
    /* The port being edited and positioned; calculations use every port. */
    get port() { return this.ports[this.activePort]; },
    /* Speaker location: cabinet center from the left wall and the wall behind it, base height above the floor. */
    room: { on: false, w: 4000, l: 5000, h: 2400, x: 1200, z: 600, y: 500, turn: 0 },
    slice: { x: { on: false, v: 0, flip: false }, h: { on: false, v: 211, flip: false }, d: { on: false, v: 113, flip: false } },
    areas: [{ name: 'Amp plate', face: 'Back', u: 0, v: 204.5, w: 155, h: 155, depth: 0 }],
    target: 50, flareCount: 2, mesh: null, meshName: '', meshScale: 1, meshRot: { x: 0, y: 0, z: 0 }, meshPos: { x: 0, y: 0, z: 0 }
  });
  let preparedMesh = null, originalMesh = null, rectDims = null, skippedHoles = [], lastLength = null;
  let state = initial(), selected = 'Port', picking = false, meshTriangles = [], dirty = true;
  const fmt = (v, n = 1) => Number.isFinite(v) ? v.toFixed(n) : '—';
  const signed = (v, n = 1) => (v < 0 ? '−' : '+') + fmt(Math.abs(v), n);
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  function node(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; }
  function note(parent, txt, cls = 'note') { parent.append(node('p', cls, txt)); }
  /* A footnote card of display equations: [MathML body or array of lines, optional plain-text caption]. The MathML
     is fixed text written in this file, never user input. */
  function equations(parent, items) {
    const box = node('div', 'eqs'); box.append(node('p', 'eqs-title', 'Equations'));
    for (const [math, caption] of items) {
      const m = node('div', 'eq'); m.innerHTML = [].concat(math).map(line => '<math display="block">' + line + '</math>').join(''); box.append(m);
      if (caption) box.append(node('p', 'eq-caption', caption));
    }
    parent.append(box);
  }
  /* Collapsed notes. Results are rebuilt on every edit, so the open ones are remembered by key. */
  const openNotes = new Set();
  function notes(parent, key, lines, eqs) {
    const d = node('details', 'more'); d.open = openNotes.has(key);
    d.ontoggle = () => { if (d.open) openNotes.add(key); else openNotes.delete(key); };
    d.append(node('summary', '', eqs ? 'Notes and equations' : 'Notes'));
    const body = node('div', 'more-body'); lines.forEach(x => note(body, x)); if (eqs) equations(body, eqs);
    d.append(body); parent.append(d);
  }
  function field(parent, label, value, change, opts = {}) {
    const row = node(opts.range ? 'div' : 'label', opts.range ? 'field range-field' : 'field'); row.append(node('span', '', label));
    let input;
    if (opts.choices) { input = node('select'); opts.choices.forEach(v => { const o = node('option', '', v); o.value = v; input.append(o); }); }
    else { input = node('input'); input.type = opts.type || 'number'; if (input.type === 'number') { input.step = opts.step || 'any'; if (opts.min !== undefined) input.min = opts.min; if (opts.max !== undefined) input.max = opts.max; } }
    input.value = value; input.lastValue = value;
    let syncRange = () => { };
    if (opts.range) {
      let [lo, hi, step] = opts.range; const range = node('input'); range.type = 'range';
      range.min = Math.min(lo, value); range.max = Math.max(hi, value); range.step = step; range.value = value;
      range.setAttribute('aria-label', label); input.setAttribute('aria-label', label + ' value');
      range.addEventListener('input', () => { input.value = input.lastValue = range.value; change(Number(range.value)); refreshLive(); });
      range.addEventListener('change', () => refresh());
      syncRange = v => { range.min = Math.min(lo, v); range.max = Math.max(hi, v); range.value = v; };
      input.setRangeMax = max => { hi = max; syncRange(Number(input.value)); };
      row.append(range);
    }
    // Invalid entries revert to the last applied value, which live edits and programmatic updates keep current.
    // Both branches refresh, so results from earlier live edits are never left stale.
    input.addEventListener('change', () => {
      input.liveDirty = false;
      if (!input.reportValidity() || input.value === '') input.value = input.lastValue;
      else { input.lastValue = input.value; change(input.type === 'number' ? Number(input.value) : input.value); }
      if (input.type === 'number') syncRange(Number(input.value));
      refresh();
    });
    if (opts.live) {
      input.addEventListener('input', () => { if (input.value === '' || !input.checkValidity()) return; input.lastValue = input.value; input.liveDirty = true; change(input.type === 'number' ? Number(input.value) : input.value); refreshLive(); });
      // Typing back to the starting value fires no change event; finish the live edit on blur instead.
      input.addEventListener('blur', () => { if (input.liveDirty) { input.liveDirty = false; refresh(); } });
    }
    row.append(input); parent.append(row); return input;
  }
  function check(parent, label, value, change) { const row = node('label', 'check'), c = node('input'); c.type = 'checkbox'; c.checked = value; c.onchange = () => { change(c.checked); refresh(); }; row.append(c, node('span', '', label)); parent.append(row); return c; }
  function button(parent, label, fn) { const b = node('button', '', label); b.type = 'button'; b.onclick = fn; parent.append(b); return b; }
  function numeric(parent, label, obj, key, min, max, step) {
    const b = state.box, p = state.port, room = state.room;
    const portRanges = {
      r: [15, 30, .1], rw: [20, 200, 1], rh: [10, 100, 1], thick: [1, 8, .5], flare: [20, 80, 1], straight: [0, 150, 1],
      innerStraight: [0, 150, 1], angle: [-360, 360, 1], radius: [20, 90, .5], inside: [1, 3, .05], outside: [1, 3, .05]
    };
    let range = obj === p ? portRanges[key] : null;
    if (parent.id === 'position') range = ({ x: [-b.w / 2, b.w / 2, .5], h: [0, b.h, .5], shift: [-30, 40, .5] })[key];
    if (obj === b) range = ({ opacity: [.05, 1, .05], goal: [10, 80, 1] })[key];
    if (obj === room) range = ({ w: [2000, 10000, 10], l: [2000, 10000, 10], h: [2000, 4000, 10], x: [0, room.w, 5], z: [0, room.l, 5], y: [0, 1500, 5], turn: [-180, 180, 1] })[key];
    for (const k of ['x', 'h', 'd']) if (obj === state.slice[k] && key === 'v')
      range = k === 'x' ? [-b.w / 2, b.w / 2, .5] : [0, k === 'h' ? b.h : b.d, .5];
    return field(parent, label, obj[key], v => obj[key] = v, { min, max, step, range, live: true });
  }
  function textField(parent, label, obj, key) { return field(parent, label, obj[key], v => obj[key] = v, { type: 'text' }); }
  function choice(parent, label, obj, key, choices, after) { return field(parent, label, obj[key], v => { obj[key] = v; if (after) after(); }, { choices }); }
  function clear(id) { const e = $(id); e.replaceChildren(); return e; }
  /* After moving the position target from code, also rebuild the speaker cards so their X and height match. */
  function refreshMoved() { if (selected !== 'Port') rebuildInputs(); refresh(); }
  const meshInputs = { dims: [], vol: null };
  /* Rebuilds the mesh from the original: scale, rotate (XYZ), re-seat on the floor centered in X with the
     front face at depth 0, then add the offset. */
  function updateMesh(resetVolume) {
    const box = state.box, s = state.meshScale, r = state.meshRot, t = state.meshPos, rad = Math.PI / 180;
    const g = originalMesh.clone(); g.scale(s, s, s);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r.x * rad, r.y * rad, r.z * rad)));
    g.computeBoundingBox(); const bb = g.boundingBox, size = bb.getSize(new THREE.Vector3());
    g.translate(-(bb.min.x + bb.max.x) / 2 + t.x, -bb.min.y + t.y, -bb.max.z + t.z);
    if (state.mesh) state.mesh.dispose();
    state.mesh = g; box.w = size.x; box.h = size.y; box.d = size.z;
    if (resetVolume) box.meshVolume = 0;
    if (meshInputs.vol) meshInputs.vol.value = meshInputs.vol.lastValue = box.meshVolume;
    meshInputs.dims.forEach((input, i) => input.value = input.lastValue = [box.w, box.h, box.d][i]);
  }
  function rebuildInputs() {
    const sp = clear('speakers');
    state.speakers.forEach((s, i) => {
      const card = node('div', 'card'); sp.append(card);
      textField(card, 'Name', s, 'name'); field(card, 'Color', s.color, v => s.color = v, { type: 'color', live: true }); numeric(card, 'Frame diameter (mm)', s, 'diam', 1);
      field(card, 'Cone diameter (mm)', s.cone, v => { s.cone = v; rebuildInputs(); }, { min: 1 });
      field(card, 'Cone area (cm²)', Number((Math.PI * (s.cone / 20) ** 2).toFixed(2)), v => { s.cone = 20 * Math.sqrt(v / Math.PI); rebuildInputs(); }, { min: .01 });
      numeric(card, 'Excursion peak (mm)', s, 'exc', 0);
      if (s.shape !== 'Cylinder') numeric(card, 'Rear recess diameter (mm)', s, 'rear', 1);
      field(card, 'Depth (mm)', s.depth, v => { s.depth = v; s.outerDepth = Math.min(s.outerDepth, v); rebuildInputs(); }, { min: 0 });
      numeric(card, 'Center X (mm)', s, 'x'); numeric(card, 'Height (mm)', s, 'h');
      choice(card, 'Recess shape', s, 'shape', ['Trapezoid', 'Two cylinders', 'Cylinder'], rebuildInputs);
      if (s.shape === 'Two cylinders') numeric(card, 'Outside cylinder depth (mm)', s, 'outerDepth', 0, s.depth);
      check(card, 'Enable', s.recess, v => s.recess = v);
      button(card, 'Remove speaker', () => {
        state.speakers.splice(i, 1);
        if (selected !== 'Port') { const k = +selected; selected = k === i ? 'Port' : k > i ? String(k - 1) : selected; }
        rebuildInputs(); refresh();
      });
    });
    notes(sp, 'speakers', ['Cone diameter sets the air-flow estimate. Rear recess diameter sets the recess shape: the back of the trapezoid, or the inner cylinder.']);
    button(sp, 'Add speaker', () => { state.speakers.push({ name: 'Speaker ' + (state.speakers.length + 1), diam: 100, cone: 80, rear: 80, exc: 5, depth: 40, outerDepth: 20, x: 0, h: state.box.h / 2, shape: 'Trapezoid', recess: true, active: false, color: ['#d98b3a', '#8e6fd0', '#3aa86b', '#d9534f'][state.speakers.length % 4] }); rebuildInputs(); refresh(); });
    buildPosition();
    const sl = clear('slices');
    for (const [k, label] of [['x', 'Width'], ['h', 'Height'], ['d', 'Depth']]) {
      const a = state.slice[k], card = node('div', 'card'); sl.append(card);
      check(card, 'Cut ' + label.toLowerCase(), a.on, v => a.on = v);
      numeric(card, 'Position (mm)', a, 'v'); check(card, 'Flip side', a.flip, v => a.flip = v);
    }
    buildLength();
    const g = clear('geometry'), p = state.port;
    let activeChip, remove; const chips = node('div', 'buttons'); g.append(chips);
    state.ports.forEach((q, i) => {
      const chip = button(chips, q.name, () => { state.activePort = i; selected = 'Port'; picking = false; rebuildInputs(); refresh(); });
      chip.setAttribute('aria-pressed', String(i === state.activePort));
      if (i === state.activePort) { chip.className = 'active'; activeChip = chip; }
    });
    button(chips, '+ Add port', addPort);
    field(g, 'Name', p.name, v => { p.name = activeChip.textContent = v; if (remove) remove.textContent = 'Remove ' + v; }, { type: 'text' });
    choice(g, 'Cross-section', p, 'section', ['Round', 'Rectangular'], rebuildInputs);
    if (isRect(p)) { numeric(g, 'Throat width (mm)', p, 'rw', 1); numeric(g, 'Throat height (mm)', p, 'rh', 1); }
    else numeric(g, 'Throat radius (mm)', p, 'r', 0.1);
    numeric(g, 'Thickness (mm)', p, 'thick', 0.1);
    numeric(g, 'Flare length each (mm)', p, 'flare', 0); numeric(g, 'Outer straight (mm)', p, 'straight', 0);
    numeric(g, 'Inner straight (mm)', p, 'innerStraight', 0); numeric(g, 'Bend angle (°)', p, 'angle', -360, 360);
    numeric(g, 'Bend radius (mm)', p, 'radius', 0.1); choice(g, 'Bend direction', p, 'dir', ['Down', 'Up', 'Left', 'Right']);
    numeric(g, 'Inside mouth ×', p, 'inside', 1); numeric(g, 'Outside mouth ×', p, 'outside', 1);
    choice(g, 'Flare shape', p, 'shape', ['S-curve', 'Exponential', 'Linear']);
    field(g, 'Color', p.color, v => p.color = v, { type: 'color', live: true });
    if (state.ports.length > 1) remove = button(g, 'Remove ' + p.name, () => {
      state.ports.splice(state.activePort, 1); state.activePort = Math.min(state.activePort, state.ports.length - 1);
      picking = false; rebuildInputs(); refresh();
    });
    notes(g, 'geometry', ['Bend direction is viewed from outside the back panel. A negative angle reverses the chosen direction. Straights lie on either side of the bend.',
      'Mouth × multiplies the throat radius, or both the width and height of a rectangular throat. Width stays horizontal at the back panel.',
      'A new port copies the selected one and goes beside, below or above it. It avoids other ports, and additional areas where possible, but not speakers. Check the clearances after adding one.']);
    buildRoom();
    const b = clear('cabinet'), box = state.box;
    meshInputs.dims = []; meshInputs.vol = null;
    for (const [label, key] of [['Width (mm)', 'w'], ['Height (mm)', 'h'], ['Depth (mm)', 'd']]) {
      const input = numeric(b, label, box, key, 1); input.disabled = !!state.mesh; meshInputs.dims.push(input);
    }
    numeric(b, 'Wall thickness (mm)', box, 't', 0.1); numeric(b, 'Wall opacity (0–1)', box, 'opacity', 0, 1);
    numeric(b, 'Clearance goal (mm)', box, 'goal', 0);
    // Volume scales with the cube of the linear scale change.
    field(b, 'STL scale multiplier', state.meshScale, v => { const k = v / state.meshScale; state.meshScale = v; if (state.mesh) { box.meshVolume *= k ** 3; updateMesh(); } }, { min: 0.000001, live: true });
    const file = node('input'); file.type = 'file'; file.accept = '.stl'; b.append(file);
    file.onchange = async () => {
      if (!file.files[0]) return; try {
        const geom = new THREE.STLLoader().parse(await file.files[0].arrayBuffer()); geom.computeBoundingBox();
        const sz = new THREE.Vector3(); geom.boundingBox.getSize(sz);
        if (!sz.x || !sz.y || !sz.z) throw Error('Mesh needs nonzero width, height and depth.');
        if (originalMesh) originalMesh.dispose(); originalMesh = geom;
        if (!state.mesh) rectDims = { w: box.w, h: box.h, d: box.d };
        state.meshName = file.files[0].name; updateMesh(true);
        rebuildInputs(); refresh();
      } catch (e) { note(b, 'Mesh import failed: ' + e.message, 'error'); }
    };
    note(b, state.mesh ? 'Imported ' + state.meshName + '. STL coordinates use X for width, Y for height and +Z for front.' : 'Import an STL enclosure or use the rectangular dimensions.');
    notes(b, 'cabinet', ['Any holes in the mesh act as holes in clearance calculations, including holes that will be covered later.']);
    if (state.mesh) {
      for (const k of ['x', 'y', 'z']) field(b, 'Rotate ' + k.toUpperCase() + ' (°)', state.meshRot[k], v => { state.meshRot[k] = v; updateMesh(); }, { min: -360, max: 360, live: true, range: [-180, 180, 1] });
      for (const k of ['x', 'y', 'z']) field(b, 'Offset ' + k.toUpperCase() + ' (mm)', state.meshPos[k], v => { state.meshPos[k] = v; updateMesh(); }, { live: true, range: [-100, 100, .5] });
      notes(b, 'mesh', ['Rotation (XYZ order) and offset apply after scaling. The mesh is centered in X, set on the floor, and its front face placed at depth 0 before the offset. Offset Z is positive toward the front. Ports, speakers and areas do not move with the mesh.',
        'Enter gross interior volume before subtracting modeled recesses and ports. Wall thickness and the bounding box are used for approximate displacement.']);
      meshInputs.vol = numeric(b, 'Mesh interior volume (L)', box, 'meshVolume', 0);
      button(b, 'Use rectangular cabinet', () => {
        state.mesh.dispose(); originalMesh.dispose(); originalMesh = null; state.mesh = null; state.meshName = '';
        Object.assign(box, rectDims); rectDims = null; state.meshRot = { x: 0, y: 0, z: 0 }; state.meshPos = { x: 0, y: 0, z: 0 };
        rebuildInputs(); refresh();
      });
    }
    buildAreas();
  }
  function buildAreas() {
    const a = clear('areas');
    state.areas.forEach((v, i) => {
      const c = node('div', 'card'); a.append(c); textField(c, 'Name', v, 'name');
      choice(c, 'Face', v, 'face', ['Back', 'Front', 'Left', 'Right', 'Top', 'Bottom']);
      numeric(c, 'Horizontal center (mm)', v, 'u'); numeric(c, 'Vertical center (mm)', v, 'v', 0);
      numeric(c, 'Width (mm)', v, 'w', 1); numeric(c, 'Height (mm)', v, 'h', 1); numeric(c, 'Inward depth (mm)', v, 'depth', 0);
      button(c, 'Remove area', () => { state.areas.splice(i, 1); buildAreas(); refresh(); });
    });
    button(a, 'Add area', () => { state.areas.push({ name: 'Area', face: 'Back', u: 0, v: state.box.h / 2, w: 50, h: 50, depth: 0 }); buildAreas(); refresh(); });
    note(a, 'Areas are visual. Volume and tuning treat them as plain enclosure wall; only the clearances that name an area use it.');
    notes(a, 'areas', ['Horizontal center is measured from the face center, positive to the right as seen from outside that face (top and bottom: as seen from the front). Vertical center is measured from the bottom; top and bottom use depth from the front instead. Depth is measured inward from the outside face.']);
  }
  let roomInputs = {};
  function buildRoom() {
    const p = clear('room'), r = state.room;
    roomInputs = {};
    const toggle = check(p, 'Place the speaker in a room', r.on, v => {
      r.on = v; buildRoom().focus();
      if (!v) setView([viewDirection.x, viewDirection.y, viewDirection.z], true); // the camera may be framing the room
    });
    if (!r.on) { note(p, 'Off: the speaker stands in open air and no wall affects the results.'); return toggle; }
    p.append(node('h3', '', 'Room size'));
    numeric(p, 'Width (mm)', r, 'w', 500, 20000); numeric(p, 'Length (mm)', r, 'l', 500, 20000); numeric(p, 'Height (mm)', r, 'h', 500, 20000);
    p.append(node('h3', '', 'Speaker location'));
    roomInputs = { x: numeric(p, 'From left wall (mm)', r, 'x', 0), z: numeric(p, 'From wall behind (mm)', r, 'z', 0) };
    numeric(p, 'Base above floor (mm)', r, 'y', 0); numeric(p, 'Rotation (°)', r, 'turn', -180, 180);
    notes(p, 'room', ['Wall distances are to the center of the cabinet. Left and right are as seen by a listener facing the front of the speaker. Length runs from the wall behind the speaker to the wall it faces.',
      'Positive rotation turns the front toward the right wall. The port exits toward the wall behind.']);
    return toggle;
  }
  /* Copies the active port to a free spot beside, below or above it, preferably clear of back-face areas. When
     nothing fits it goes below, and the results report the conflict. */
  function addPort() {
    let n = state.ports.length + 1; while (state.ports.some(q => q.name === 'Port ' + n)) n++;
    const p = { ...state.port, name: 'Port ' + n, color: ['#1d9ec7', '#3aa88a', '#7c8fd6', '#c78a5a'][(n - 1) % 4] };
    const b = state.box, k = Math.max(...mouthScale(p)), [hx, hy] = sectionHalf(portLength(p) / 2, p, false).map(v => v * k + p.thick);
    const { x, h } = p, sx = 2 * hx + 10, sy = 2 * hy + 10;
    const free = [[sx, 0], [-sx, 0], [0, -sy], [0, sy]].map(([dx, dh]) => ({ x: x + dx, h: h + dh })).filter(q =>
      Math.abs(q.x) + hx <= b.w / 2 - b.t && q.h - hy >= b.t && q.h + hy <= b.h - b.t && state.ports.every(o => portGap({ ...p, ...q }, o) >= 0));
    const clear = free.find(q => { const o = rearOpening({ ...p, ...q }); return !o || state.areas.every(a => a.face !== 'Back' || openingToArea(o, a) >= 0); });
    Object.assign(p, clear || free[0] || { h: clamp(h - sy, b.t + hy, Math.max(b.t + hy, b.h - b.t - hy)) });
    state.ports.push(p); state.activePort = state.ports.length - 1; selected = 'Port'; picking = false;
    rebuildInputs(); refresh();
  }

  /* Build files: the whole state as JSON, with an imported enclosure's original triangles embedded. */
  const stateKeys = ['box', 'speakers', 'ports', 'activePort', 'room', 'slice', 'areas', 'target', 'flareCount', 'meshName', 'meshScale', 'meshRot', 'meshPos'];
  const limits = {
    box: { w: [0], h: [0], d: [0], t: [.1], opacity: [0, 1], goal: [0], meshVolume: [0] },
    speakers: { diam: [1], cone: [.1], rear: [1], exc: [0], depth: [0], outerDepth: [0] },
    ports: { r: [.1], rw: [1], rh: [1], thick: [.1], flare: [0], straight: [0], innerStraight: [0], angle: [-360, 360], radius: [.1], inside: [1], outside: [1] },
    room: { w: [500, 20000], l: [500, 20000], h: [500, 20000], x: [0], z: [0], y: [0], turn: [-180, 180] },
    areas: { v: [0], w: [1], h: [1], depth: [0] }, target: [.1], meshScale: [.000001]
  };
  const options = {
    speakers: { shape: ['Trapezoid', 'Two cylinders', 'Cylinder'] },
    ports: { section: ['Round', 'Rectangular'], dir: ['Down', 'Up', 'Left', 'Right'], shape: ['S-curve', 'Exponential', 'Linear'] },
    areas: { face: ['Back', 'Front', 'Left', 'Right', 'Top', 'Bottom'] }, flareCount: [0, 1, 2],
    placement: { mode: ['Center', 'Edge'], edge: ['Left', 'Right', 'Top', 'Bottom'] }
  };
  function exportBuild() {
    const saved = {}; for (const k of stateKeys) saved[k] = state[k];
    let mesh = null;
    if (originalMesh) {
      const g = originalMesh.index ? originalMesh.toNonIndexed() : originalMesh, bytes = new Uint8Array(new Float32Array(g.getAttribute('position').array).buffer);
      let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      mesh = btoa(text);
    }
    return JSON.stringify({ format: 'speaker-port-calculator', version: 1, state: saved, selected, placement, rectDims, mesh }, null, 1);
  }
  /* Copies the parts of data that match the template, or throws naming the first problem. */
  function conform(template, data, path, limit, option) {
    const fail = why => { throw Error(path + ' ' + why + '.'); };
    if (Array.isArray(template)) {
      if (!Array.isArray(data)) fail('is missing or is not a list');
      return data.map((x, i) => conform(template[0], x, path + ' ' + (i + 1), limit, option));
    }
    if (typeof template === 'object') {
      if (!data || typeof data !== 'object') fail('is missing');
      const out = {}; for (const k of Object.keys(template)) out[k] = conform(template[k], data[k], path + ' › ' + k, limit?.[k], option?.[k]); return out;
    }
    if (typeof data !== typeof template || (typeof data === 'number' && !Number.isFinite(data))) fail('is missing or has the wrong type');
    if (Array.isArray(limit) && (data < limit[0] || data > (limit[1] ?? Infinity))) fail('is out of range');
    if (Array.isArray(option) && !option.includes(data)) fail('is not a known option');
    if (/color$/.test(path) && !/^#[0-9a-f]{6}$/i.test(data)) fail('is not a color');
    return data;
  }
  /* Checks the whole file before changing anything, so a bad file leaves the current build alone. */
  function importBuild(text) {
    let file; try { file = JSON.parse(text); } catch { throw Error('This is not a build file.'); }
    if (file?.format !== 'speaker-port-calculator') throw Error('This is not a build file.');
    if (file.version !== 1) throw Error('This build file needs a newer version of the calculator.');
    const defaults = initial(), next = {};
    for (const k of stateKeys) next[k] = conform(defaults[k], file.state?.[k], k, limits[k], options[k]);
    if (!next.ports[next.activePort]) throw Error('The file has no selected port.');
    if (next.speakers.some(s => s.outerDepth > s.depth)) throw Error('A speaker has an outside cylinder deeper than its recess.');
    const place = conform(placement, file.placement, 'placement', { dist: [0] }, options.placement);
    const target = file.selected === 'Port' || (String(+file.selected) === file.selected && next.speakers[+file.selected]) ? file.selected : 'Port';
    let mesh = null, dims = null;
    if (file.mesh) {
      dims = conform({ w: 1, h: 1, d: 1 }, file.rectDims, 'rectDims', { w: [0], h: [0], d: [0] });
      let positions; try { positions = new Float32Array(Uint8Array.from(atob(file.mesh), c => c.charCodeAt(0)).buffer); } catch { throw Error('The enclosure mesh is damaged.'); }
      if (!positions.length || positions.length % 9 || !positions.every(Number.isFinite)) throw Error('The enclosure mesh is damaged.');
      mesh = new THREE.BufferGeometry(); mesh.setAttribute('position', new THREE.BufferAttribute(positions, 3)); mesh.computeVertexNormals(); mesh.computeBoundingBox();
      const size = mesh.boundingBox.getSize(new THREE.Vector3()); if (!size.x || !size.y || !size.z) throw Error('The enclosure mesh has no width, height or depth.');
    }
    const { w, h, d } = next.box; if (!mesh && Math.min(w, h, d) < 1) throw Error('The cabinet dimensions are out of range.');
    if (originalMesh) { originalMesh.dispose(); state.mesh.dispose(); }
    originalMesh = mesh; rectDims = dims; state.mesh = null; Object.assign(state, next); selected = target; placement = place; picking = false;
    if (mesh) updateMesh();
    rebuildInputs(); refresh();
  }
  let messageTimer = 0;
  function message(text, bad) {
    const m = $('message'); m.textContent = text; m.className = 'message show' + (bad ? ' bad' : '');
    clearTimeout(messageTimer); messageTimer = setTimeout(() => m.className = 'message', bad ? 8000 : 3000);
  }
  function buildFileButtons() {
    const bar = $('files'), picker = node('input'); picker.type = 'file'; picker.accept = '.json,application/json'; picker.hidden = true;
    picker.onchange = async () => {
      const file = picker.files[0]; if (!file) return;
      try { importBuild(await file.text()); message('Loaded ' + file.name); } catch (e) { message('Could not load ' + file.name + '. ' + e.message, true); }
      picker.value = '';
    };
    button(bar, 'Import build', () => picker.click());
    button(bar, 'Export build', () => {
      const link = node('a'), url = URL.createObjectURL(new Blob([exportBuild()], { type: 'application/json' }));
      link.href = url; link.download = 'speaker-build-' + new Date().toISOString().slice(0, 10) + '.json'; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000); message('Exported ' + link.download);
    }).className = 'active';
    bar.append(picker);
  }

  const presets = [
    ['Above plate, 2.5× outside, 1.9× inside', { x: 0, h: 343, shift: 0, outside: 2.5, inside: 1.9, angle: 0, straight: 51, innerStraight: 0 }],
    ['Above plate, bent down (51 mm arc)', { x: 0, h: 343, shift: 0, outside: 2.5, inside: 1.9, angle: 90, radius: 51 * 2 / Math.PI, dir: 'Down', straight: 0, innerStraight: 0 }],
    ['Above plate, 2.5× both ends', { x: 0, h: 343, shift: 0, outside: 2.5, inside: 2.5, angle: 0, straight: 51, innerStraight: 0 }],
    ['Above plate, 2.5× both ends, bent down (51 mm arc)', { x: 0, h: 343, shift: 0, outside: 2.5, inside: 2.5, angle: 90, radius: 51 * 2 / Math.PI, dir: 'Down', straight: 0, innerStraight: 0 }],
    ['Straight, outside flare 38 mm proud of back', { x: 0, h: 316, shift: 38, outside: 2.5, inside: 1.9, angle: 0, straight: 51, innerStraight: 0 }],
    ['Compact: 2.0× outside, 1.5× inside', { x: 0, h: 333, shift: 0, outside: 2, inside: 1.5, angle: 0, straight: 51, innerStraight: 0 }],
    ['Below plate, 2.5× both ends (does not fit)', { x: 0, h: 66, shift: 0, outside: 2.5, inside: 2.5, angle: 0, straight: 51, innerStraight: 0 }]
  ];
  let placement = { mode: 'Center', edge: 'Left', dist: 0 };
  function buildPosition() {
    const p = clear('position'), b = state.box;
    $('hint').textContent = picking ? 'Click the ' + (selected === 'Port' ? 'back' : 'front') + ' face to place the selection.' : navigationHint;
    const targets = [...state.ports.map((q, i) => ['p' + i, q.name]), ...state.speakers.map((s, i) => [String(i), s.name])];
    const select = node('select'); targets.forEach(([value, name]) => { const o = node('option', '', name); o.value = value; select.append(o); });
    select.value = selected === 'Port' ? 'p' + state.activePort : selected;
    select.onchange = () => {
      const port = select.value[0] === 'p'; selected = port ? 'Port' : select.value; picking = false;
      if (port) { state.activePort = +select.value.slice(1); rebuildInputs(); }
      refresh();
    };
    const row = node('label', 'field'); row.append(node('span', '', 'Position target'), select); p.append(row);
    const obj = selected === 'Port' ? state.port : state.speakers[+selected];
    numeric(p, 'Center X (mm)', obj, 'x'); numeric(p, 'Height (mm)', obj, 'h');
    if (selected === 'Port') numeric(p, 'Depth shift (mm)', obj, 'shift');
    for (const [key, label] of [['x', 'Nudge X'], ['h', 'Nudge height'], ...(selected === 'Port' ? [['shift', 'Nudge depth']] : [])]) {
      const row = node('div', 'nudge'); p.append(row); row.append(node('b', '', label));
      for (const d of [-5, -1, -.5, .5, 1, 5]) button(row, (d > 0 ? '+' : '') + d, () => { obj[key] += d; refreshMoved(); });
    }
    button(p, picking ? 'Cancel mesh selection' : '⌖ Select on model', () => {
      picking = !picking; refresh();
    });
    // Half-width and half-height of the opening on its face.
    const [rx, ry] = selected === 'Port' ? sectionHalf(Math.min(Math.max(0, obj.shift), portLength()), obj) : [speakerRadius(obj, 0), speakerRadius(obj, 0)];
    choice(p, 'Measure to', placement, 'mode', ['Center', 'Edge']);
    choice(p, 'Reference edge', placement, 'edge', ['Left', 'Right', 'Top', 'Bottom']);
    numeric(p, 'Distance (mm)', placement, 'dist', 0);
    button(p, 'Apply edge distance', () => {
      const half = placement.edge === 'Left' || placement.edge === 'Right' ? rx : ry, d = placement.dist + (placement.mode === 'Edge' ? half : 0);
      const sign = selected === 'Port' ? -1 : 1;
      if (placement.edge === 'Left') obj.x = sign * (-b.w / 2 + d);
      if (placement.edge === 'Right') obj.x = sign * (b.w / 2 - d);
      if (placement.edge === 'Top') obj.h = b.h - d;
      if (placement.edge === 'Bottom') obj.h = d;
      picking = false; refreshMoved();
    });
    const err = node('p', 'note', 'Edge distances are viewed from outside the selected face. Center X increases to the right in the front view.'); p.append(err);
    if (obj.x - rx < -b.w / 2 || obj.x + rx > b.w / 2 || obj.h - ry < 0 || obj.h + ry > b.h) {
      err.textContent = 'The selected opening extends beyond the face.'; err.className = 'error';
    }
    const edges = node('div', 'card'); p.append(edges); note(edges, 'Check four edge gaps (mm). Leave an unknown gap blank.');
    const sign = selected === 'Port' ? -1 : 1;
    const gaps = { Left: sign * obj.x + b.w / 2 - rx, Right: b.w / 2 - sign * obj.x - rx, Top: b.h - obj.h - ry, Bottom: obj.h - ry };
    const inputs = {};
    for (const k of ['Left', 'Right', 'Top', 'Bottom']) {
      const line = node('label', 'field'); line.append(node('span', '', k)); const input = node('input'); input.type = 'number'; input.step = 'any'; input.value = fmt(gaps[k], 2); line.append(input); edges.append(line); inputs[k] = input;
    }
    const message = node('p', 'error'); edges.append(message);
    button(edges, 'Apply gaps', () => {
      const g = {}; for (const k of Object.keys(inputs)) { const v = inputs[k].value; g[k] = v === '' ? null : Number(v); }
      if (Object.values(g).some(v => v !== null && (!Number.isFinite(v) || v < 0))) { message.textContent = 'Gaps must be nonnegative.'; return; }
      const tol = .01;
      if ((g.Left !== null && g.Right !== null && Math.abs(g.Left + 2 * rx + g.Right - b.w) > tol) ||
        (g.Top !== null && g.Bottom !== null && Math.abs(g.Top + 2 * ry + g.Bottom - b.h) > tol)) {
        message.textContent = 'Opposite gaps plus the opening size must equal the face dimension (within 0.01 mm).'; return;
      }
      if (g.Left !== null) obj.x = sign * (-b.w / 2 + rx + g.Left); else if (g.Right !== null) obj.x = sign * (b.w / 2 - rx - g.Right);
      if (g.Bottom !== null) obj.h = ry + g.Bottom; else if (g.Top !== null) obj.h = b.h - ry - g.Top;
      refreshMoved();
    });
    const pr = node('div', 'presets'); p.append(pr);
    note(pr, 'Presets: example port placements for the default 225 × 423 × 227 mm cabinet. They replace the selected port\'s position, flare ratios, bend and straight lengths, including an applied calculated length.');
    presets.forEach(([label, values]) => button(pr, label, () => {
      Object.assign(state.port, values); selected = 'Port'; picking = false; rebuildInputs(); refresh();
    }));
  }
  function buildLength() {
    const p = clear('length');
    numeric(p, 'Target tuning (Hz)', state, 'target', 0.1);
    field(p, 'Flares', String(state.flareCount), v => { state.flareCount = Number(v); buildLength(); }, { choices: ['0', '1', '2'] });
    const out = node('div'); out.id = 'lengthOut'; p.append(out);
    button(p, 'Apply calculated length', () => {
      const result = lengthResult(); if (!result || result.straight < 0) return;
      for (const q of state.ports) {
        q.inside = state.flareCount === 2 ? Math.max(1, q.inside) : 1;
        q.outside = state.flareCount > 0 ? Math.max(1, q.outside) : 1;
        if (!state.flareCount) q.flare = 0;
        q.straight = result.straight;
      }
      rebuildInputs(); refresh();
    });
    notes(p, 'length', ['One flare means the outside end. The estimate recalculates net volume as length changes. End corrections are 0.613 mouth radii at a free end and 0.849 at an outside mouth flush with or recessed into the back panel (depth shift from 0 down to minus the wall thickness).',
      'With several ports, one outer straight length is solved and applied to all of them. Each keeps its own throat, bend and inner straight.']);
  }
  function profile(t, shape) { t = clamp(t, 0, 1); return shape === 'Linear' ? t : shape === 'Exponential' ? Math.expm1(3 * t) / Math.expm1(3) : t * t * t * (10 + t * (-15 + 6 * t)); }
  function radiusAt(s, port = state.port) {
    const f = port.flare, mid = port.straight + port.innerStraight + Math.abs(port.angle) * Math.PI / 180 * port.radius, L = 2 * f + mid;
    if (f > 0 && s < f) return port.r * (1 + (port.outside - 1) * profile(1 - s / f, port.shape));
    if (f > 0 && s > L - f) return port.r * (1 + (port.inside - 1) * profile((s - (L - f)) / f, port.shape));
    return port.r;
  }
  /* Half the throat size within the bend plane: half the height for up and down bends, half the width for left and right. */
  function bendHalf(p) { return !isRect(p) ? p.r : (p.dir === 'Up' || p.dir === 'Down' ? p.rh : p.rw) / 2; }
  function portLength(p = state.port) { return 2 * p.flare + p.straight + p.innerStraight + Math.abs(p.angle) * Math.PI / 180 * p.radius; }
  /* Mouth radius multipliers [inside, outside]; ratios only apply when the port has flares. */
  function mouthScale(p) { return p.flare > 0 ? [p.inside, p.outside] : [1, 1]; }
  function isRect(p) { return p.section === 'Rectangular'; }
  function throatArea(p) { return isRect(p) ? p.rw * p.rh : Math.PI * p.r * p.r; }
  /* Half-width and half-height of the cross-section at s; both equal the radius for a round port. */
  function sectionHalf(s, p, outer = true) {
    const k = radiusAt(s, p) / p.r, t = outer ? p.thick : 0;
    return isRect(p) ? [p.rw / 2 * k + t, p.rh / 2 * k + t] : [p.r * k + t, p.r * k + t];
  }
  /* The outside mouth acts as flanged when it sits at the back panel's outer face or recessed within the panel;
     protruding, or beyond the panel into the cabinet, it is a free end. */
  function outsideFlanged(p) { return p.shift <= 0 && p.shift >= -state.box.t; }
  /* End correction in mm for an opening the size of the throat; it grows in proportion to the mouth multiplier.
     Rectangle: radiation mass of a w × h piston in an infinite baffle, 1/(2πS) ∬∬ dS dS'/|r − r'|, the same integral
     that gives 8r/(3π) for a circle. Its free-end value uses the round free-to-flanged ratio, an approximation. */
  function endLength(p, flanged) {
    if (!isRect(p)) return (flanged ? FLANGED_END : FREE_END) * p.r;
    const w = p.rw, h = p.rh;
    const baffled = (w * Math.asinh(h / w) + h * Math.asinh(w / h) + (w ** 3 + h ** 3 - Math.hypot(w, h) ** 3) / (3 * w * h)) / Math.PI;
    return flanged ? baffled : baffled * FREE_END / FLANGED_END;
  }
  function effective(p = state.port) {
    const L = portLength(p), n = Math.max(1, Math.min(4000, Math.ceil(L / .5))), ds = L / n, [ki, ko] = mouthScale(p);
    let sum = 0; for (let i = 0; i < n; i++)sum += ds * (p.r / radiusAt((i + .5) * ds, p)) ** 2;
    // An end correction δ·m at mouth area A_t·m² equals δ/m at throat area.
    return sum + endLength(p, false) / ki + endLength(p, outsideFlanged(p)) / ko + roomEnd(p);
  }
  /* First open-open pipe resonance: half a wavelength over the physical length plus both physical end corrections. */
  function pipeResonance(p = state.port) {
    const [ki, ko] = mouthScale(p);
    return 343000 / (2 * (portLength(p) + endLength(p, false) * ki + endLength(p, outsideFlanged(p)) * ko + roomEnd(p) * ko ** 2));
  }

  /* Room geometry. Points are cabinet coordinates (x, height, depth from front); room coordinates start at the left
     wall, the floor and the wall behind the speaker. */
  const wallNames = { left: 'left wall', right: 'right wall', behind: 'wall behind', ahead: 'wall ahead', floor: 'floor', ceiling: 'ceiling' };
  function toRoom(v) {
    const r = state.room, a = r.turn * Math.PI / 180, forward = state.box.d / 2 - v.z;
    return { x: r.x + v.x * Math.cos(a) + forward * Math.sin(a), y: r.y + v.y, z: r.z - v.x * Math.sin(a) + forward * Math.cos(a) };
  }
  function wallGaps(v) {
    const r = state.room, q = toRoom(v);
    return { left: q.x, right: r.w - q.x, behind: q.z, ahead: r.l - q.z, floor: q.y, ceiling: r.h - q.y };
  }
  /* Cabinet clearance to each surface: { gap, at }, where at is the middle of the closest corners. */
  function cabinetGaps() {
    const { min, max } = cabinetBox(), corners = [];
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) corners.push(new THREE.Vector3(x, y, z));
    const gaps = corners.map(wallGaps), out = {};
    for (const wall of Object.keys(wallNames)) {
      const gap = Math.min(...gaps.map(g => g[wall])), near = corners.filter((c, i) => gaps[i][wall] - gap < 1e-6);
      out[wall] = { gap, at: near.reduce((sum, c) => sum.add(c), new THREE.Vector3()).divideScalar(near.length) };
    }
    return out;
  }
  function mouthPoint(p) { return { x: p.x, y: p.h, z: state.box.d + p.shift }; }
  /* Distance from the center of the outside mouth, straight out along its axis, to the first wall. */
  function mouthGap(p) {
    const r = state.room, a = r.turn * Math.PI / 180, q = toRoom(mouthPoint(p)), dx = -Math.sin(a), dz = -Math.cos(a);
    const reach = (d, pos, size) => Math.abs(d) < 1e-9 ? Infinity : (d < 0 ? -pos : size - pos) / d;
    return Math.min(reach(dx, q.x, r.w), reach(dz, q.z, r.l));
  }
  /* Distances to the seven mirror images of a point in the nearest wall of each pair: one wall, two, then the corner. */
  function imageDistances(v) {
    const g = wallGaps(v), d = [Math.min(g.left, g.right), Math.min(g.behind, g.ahead), Math.min(g.floor, g.ceiling)];
    if (Math.min(...d) <= 0) return [];
    return [1, 2, 3, 4, 5, 6, 7].map(mask => 2 * Math.hypot(...d.filter((_, i) => mask & 1 << i)));
  }
  /* Extra effective length at throat area from the outside mouth's images. In the low-frequency limit a mouth of
     volume flow U adds pressure ρU'/(4πR) at distance R, so each image adds A_mouth/(4πR), or A_throat/(4πR) here. */
  function roomEnd(p) {
    if (!state.room.on) return 0;
    return throatArea(p) * imageDistances(mouthPoint(p)).reduce((sum, R) => sum + 1 / (4 * Math.PI * R), 0);
  }
  function roomError() {
    for (const [wall, { gap }] of Object.entries(cabinetGaps())) if (gap < -1e-6) return 'The cabinet passes through the ' + wallNames[wall] + '. Move it or enlarge the room.';
    for (const p of state.ports) if (mouthGap(p) <= 0 || outline(0, p, 24).some(v => Math.min(...Object.values(wallGaps(v))) <= 0))
      return p.name + ': the outside mouth touches or passes through a wall.';
    return '';
  }
  /* Radiated power near the three closest walls relative to open air, in dB, for a source small against the wavelength. */
  function boundaryGain(distances, f) {
    const k = 2 * Math.PI * f / 343000;
    return 10 * Math.log10(1 + distances.reduce((sum, R) => sum + Math.sin(k * R) / (k * R), 0));
  }
  /* Rigid-wall mode of the room closest to f: { f, n: [width, height, length] }. */
  function nearestMode(f) {
    const r = state.room, size = [r.w, r.h, r.l], most = size.map(L => Math.min(60, Math.ceil(2 * f * L / 343000) + 1)); let best = null;
    for (let x = 0; x <= most[0]; x++) for (let y = 0; y <= most[1]; y++) for (let z = 0; z <= most[2]; z++) {
      if (!(x || y || z)) continue;
      const mode = 343000 / 2 * Math.hypot(x / size[0], y / size[1], z / size[2]);
      if (!best || Math.abs(mode - f) < Math.abs(best.f - f)) best = { f: mode, n: [x, y, z] };
    }
    return best;
  }

  /* Solves one outer straight length shared by every port. The reported lengths are the active port's. */
  function lengthResult() {
    const count = state.flareCount, solve = change => solveLength(state.ports.map(p => ({ ...p, straight: 0, ...change(p) })));
    const result = solve(p => ({ flare: count ? p.flare : 0, inside: count === 2 ? p.inside : 1, outside: count ? p.outside : 1 }));
    if (!result) return null;
    const plain = solve(() => ({ flare: 0, inside: 1, outside: 1 })), plainOk = plain && plain.straight >= 0;
    return { ...result, without: plainOk ? plain.total : NaN, withoutEffective: plainOk ? plain.effective : NaN };
  }
  function solveLength(ports) {
    const k2 = (2 * Math.PI * state.target / 343000) ** 2;
    const at = straight => { ports.forEach(p => p.straight = straight); return calculate(ports); };
    // Positive when the ports tune below the target, so they are too long.
    const residual = m => m.volume > 0 ? k2 * m.volume * 1e6 - m.conductance : NaN;
    const first = at(0); if (!(first.volume > 0)) return null;
    if (residual(first) > 0)
      return { straight: -1, effective: ports.length === 1 ? throatArea(ports[0]) / (k2 * first.volume * 1e6) : NaN, total: NaN };
    let lo = 0, hi = 1, value = residual(at(hi));
    for (let i = 0; i < 24 && value < 0; i++) { lo = hi; hi *= 2; value = residual(at(hi)); }
    if (!(value >= 0)) return null;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (residual(at(mid)) > 0) hi = mid; else lo = mid; }
    const m = at((lo + hi) / 2);
    return { straight: (lo + hi) / 2, effective: m.le, total: m.L };
  }

  /* Coordinates are millimetres: X centered, height from bottom, depth from front. */
  const canvas = $('c'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, alpha: true });
  renderer.localClippingEnabled = true; renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputEncoding = THREE.sRGBEncoding; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  // The page background shows through behind the model.
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 1, 100000);
  const linear = color => new THREE.Color(color).convertSRGBToLinear();
  /* Layers: 0 shown and sectioned, 1 shown only, 2 sectioned only, 3 hatched cut faces. */
  camera.layers.mask = 11;
  const controls = new THREE.OrbitControls(camera, canvas); controls.enableDamping = true;
  /* Soft studio reflections: a gray room with bright panels, rendered once into an environment map. */
  scene.environment = (() => {
    const studio = new THREE.Scene(), panel = (w, h, d, x, y, z, light) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(light, light, light), side: THREE.DoubleSide })); m.position.set(x, y, z); studio.add(m);
    };
    panel(20, 12, 20, 0, 4, 0, .32); panel(9, .1, 7, 0, 9.5, 1, 7); panel(.1, 5, 7, -9.5, 4, 2, 4); panel(.1, 6, 3, 9.5, 4, -3, 2.5); panel(6, 4, .1, 2, 4, 9.5, 2);
    const generator = new THREE.PMREMGenerator(renderer), map = generator.fromScene(studio, .04).texture;
    studio.children.forEach(m => { m.geometry.dispose(); m.material.dispose(); }); generator.dispose(); return map;
  })();
  renderer.autoClear = false;
  const light = new THREE.DirectionalLight(0xffffff, 1.1); light.position.set(300, 700, 500); scene.add(light);
  const fill = new THREE.DirectionalLight(0xdfeaf2, .45); fill.position.set(-500, 250, -500); scene.add(fill);
  function drawnTexture(size, draw) {
    const c = document.createElement('canvas'); c.width = c.height = size; draw(c.getContext('2d'), size);
    const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return t;
  }
  /* Open-air ground: a fine grid that fades out with distance, and a soft contact shadow under the speaker. */
  const flat = (map, opacity) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map, opacity, transparent: true, depthWrite: false, toneMapped: false })); m.rotation.x = -Math.PI / 2; m.layers.set(1); m.renderOrder = -1; scene.add(m); return m; };
  const ground = flat(drawnTexture(2048, (g, n) => {
    g.strokeStyle = '#7f9296'; g.lineWidth = 2; g.beginPath();
    for (let i = 0; i <= 40; i++) { const at = 1 + i * (n - 2) / 40; g.moveTo(at, 0); g.lineTo(at, n); g.moveTo(0, at); g.lineTo(n, at); } g.stroke();
    g.globalCompositeOperation = 'destination-in'; const fade = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    fade.addColorStop(0, 'rgba(0,0,0,1)'); fade.addColorStop(.35, 'rgba(0,0,0,.55)'); fade.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = fade; g.fillRect(0, 0, n, n);
  }), .42);
  const shadow = flat(drawnTexture(256, (g, n) => {
    const fade = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    fade.addColorStop(0, 'rgba(0,0,0,.75)'); fade.addColorStop(.5, 'rgba(0,0,0,.42)'); fade.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = fade; g.fillRect(0, 0, n, n);
  }), .6);
  const planes = [0, 1, 2].map(() => new THREE.Plane(new THREE.Vector3(1, 0, 0), 1e8));
  /* Cut faces: each slice plane first marks the pixels where it passes through a solid (an odd number of surfaces
     lies behind it), then a hatched quad on the plane is drawn only where that mark is set. The marking and the
     hatch are done once per part (cabinet, port, each speaker) so each cut face takes that part's color. */
  const hatch = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 32; const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 32, 32); g.strokeStyle = '#7a7a7a'; g.lineWidth = 3; g.beginPath();
    for (const k of [0, 32, 64]) { g.moveTo(-8, k + 8); g.lineTo(k + 8, -8); } g.stroke();
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
  })();
  const caps = planes.map((p, i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: hatch, toneMapped: false, side: THREE.DoubleSide,
      clippingPlanes: planes.filter(o => o !== p), stencilWrite: true, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc, stencilRef: 1 << i, stencilFuncMask: 1 << i
    }));
    m.layers.set(3); m.visible = false; scene.add(m); return m;
  });
  const sectionMats = planes.map((p, i) => new THREE.MeshBasicMaterial({
    side: THREE.DoubleSide, depthTest: false, depthWrite: false, colorWrite: false,
    clippingPlanes: [p], stencilWrite: true, stencilWriteMask: 1 << i, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.InvertStencilOp
  }));
  function material(color, opacity = 1, roughness = .8, metalness = 0, depthWrite = opacity === 1) {
    return new THREE.MeshStandardMaterial({ color: linear(color), roughness, metalness, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite, clippingPlanes: planes });
  }
  const wallMat = material(0x8d999d, .32, .42), panelMat = material(0x7f8b8f, .5, .42);
  const edgeMat = new THREE.LineBasicMaterial({ color: linear(0x8fa0a5), transparent: true, opacity: .55, clippingPlanes: planes });
  // Bias cabinet faces slightly away from coincident port surfaces to prevent depth fighting.
  for (const mat of [wallMat, panelMat]) {
    mat.envMapIntensity = .6; mat.polygonOffset = true; mat.polygonOffsetFactor = 1; mat.polygonOffsetUnits = 1;
  }
  const coneMat = material(0x2c3134, 1, .7, .1), capMat = material(0x3a4145, 1, .32, .35), rubberMat = material(0x17191a, 1, .85), frameMat = material(0x4a5357, 1, .3, .8);
  const plateMat = material(0x343b3f, 1, .5, .55);
  /* One material per colored item (port or speaker), kept across redraws. */
  const colorMats = new WeakMap();
  function colorMat(item) { let m = colorMats.get(item); if (!m) { m = material(item.color, 1, .42, .05); colorMats.set(item, m); } m.color.copy(linear(item.color)); return m; }
  const model = new THREE.Group(); scene.add(model);
  const world = (x, h, d) => new THREE.Vector3(x, h, -d);
  const physical = v => new THREE.Vector3(v.x, v.y, -v.z);
  function wipe() { while (model.children.length) { const child = model.children[0]; model.remove(child); child.traverse(o => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); } }
  function add(geometry, mat, pos, group) { const m = new THREE.Mesh(geometry, mat); if (pos) m.position.copy(pos); if (group) m.userData.group = group; model.add(m); return m; }
  function pathAt(s, p = state.port) {
    const b = state.box, angle = Math.abs(p.angle) * Math.PI / 180, arc = angle * p.radius;
    const t = new THREE.Vector3(0, 0, -1);
    const dirs = { Down: [0, -1, 0], Up: [0, 1, 0], Left: [1, 0, 0], Right: [-1, 0, 0] };
    const dir = new THREE.Vector3(...dirs[p.dir]).multiplyScalar(p.angle < 0 ? -1 : 1);
    const origin = new THREE.Vector3(p.x, p.h, b.d + p.shift);
    const straight = p.flare + p.straight;
    if (s <= straight || angle === 0) return { p: origin.addScaledVector(t, s), t, dir };
    origin.addScaledVector(t, straight);
    const a = Math.min(angle, (s - straight) / p.radius);
    origin.addScaledVector(t, p.radius * Math.sin(a)).addScaledVector(dir, p.radius * (1 - Math.cos(a)));
    const tangent = t.clone().multiplyScalar(Math.cos(a)).addScaledVector(dir, Math.sin(a));
    if (s > straight + arc) origin.addScaledVector(tangent, s - straight - arc);
    return { p: origin, t: tangent, dir };
  }
  /* Axes of the cross-section at a path point and the half-sizes along them: normal is across the bend plane, side
     within it. Up and down bends keep a rectangle's width across the plane; left and right bends keep its height. */
  function sectionFrame(q, s, p, outer) {
    const normal = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, -1), q.dir).normalize();
    const side = new THREE.Vector3().crossVectors(q.t, normal).normalize(), [hx, hy] = sectionHalf(s, p, outer);
    return { normal, side, half: q.dir.y ? [hx, hy] : [hy, hx] };
  }
  /* Outline points of the cross-section: n around a circle, or n / 4 per side of a rectangle starting at its corners. */
  function sectionPoints(center, { normal, side, half: [a, b] }, rect, n) {
    const corners = [[a, b], [-a, b], [-a, -b], [a, -b]], per = n / 4;
    return Array.from({ length: n }, (_, k) => {
      let u = a * Math.cos(2 * Math.PI * k / n), v = b * Math.sin(2 * Math.PI * k / n);
      if (rect) {
        const i = Math.floor(k / per), f = k % per / per, c = corners[i], d = corners[(i + 1) % 4];
        u = c[0] + (d[0] - c[0]) * f; v = c[1] + (d[1] - c[1]) * f;
      }
      return center.clone().addScaledVector(normal, u).addScaledVector(side, v);
    });
  }
  function outline(s, p, n, outer = true) { const q = pathAt(s, p); return sectionPoints(q.p, sectionFrame(q, s, p, outer), isRect(p), n); }
  function rearOpening(p = state.port) {
    const b = state.box, L = portLength(p), circle = !isRect(p);
    const opening = (x, y, [rx, ry]) => ({ x, y, rx, ry, circle, radius: rx });
    if (p.shift < -b.t || !L) return null;
    if (p.shift <= 0) return opening(p.x, p.h, sectionHalf(0, p));
    let lo = 0;
    const n = Math.max(1, Math.min(4000, Math.ceil(L)));
    for (let i = 1; i <= n; i++) {
      let hi = L * i / n;
      if (pathAt(hi, p).p.z <= b.d) {
        for (let j = 0; j < 24; j++) {
          const mid = (lo + hi) / 2;
          if (pathAt(mid, p).p.z > b.d) lo = mid; else hi = mid;
        }
        // A tilted crossing stretches the hole within the bend plane; a round hole uses the longer size both ways.
        const s = (lo + hi) / 2, q = pathAt(s, p), stretch = 1 / Math.max(.01, Math.abs(q.t.z)), [hx, hy] = sectionHalf(s, p);
        return opening(q.p.x, q.p.y, [hx * (circle || !q.dir.y ? stretch : 1), hy * (circle || q.dir.y ? stretch : 1)]);
      }
      lo = hi;
    }
    return null;
  }
  /* Gap between a back opening and a back-face area, negative when they overlap. */
  function openingToArea(o, a) {
    const dx = Math.abs(o.x - faceU(a)) - a.w / 2, dy = Math.abs(o.y - a.v) - a.h / 2;
    if (o.circle) return Math.hypot(Math.max(0, dx), Math.max(0, dy)) - o.rx;
    const gx = dx - o.rx, gy = dy - o.ry;
    return gx > 0 || gy > 0 ? Math.hypot(Math.max(0, gx), Math.max(0, gy)) : Math.max(gx, gy);
  }
  /* Distance between the outer envelopes of two ports, -1 when they overlap. Skin points of each port are measured
     against closely spaced cross-sections of the other. */
  function portGap(a, b) {
    const oneWay = (from, to) => {
      const L = portLength(from), n = Math.max(1, Math.min(100, Math.ceil(L / 3))), M = portLength(to), m = Math.max(1, Math.min(100, Math.ceil(M / 3)));
      const slabs = Array.from({ length: m + 1 }, (_, i) => { const s = M * i / m, q = pathAt(s, to); return { ...q, ...sectionFrame(q, s, to) }; });
      let best = Infinity;
      for (let i = 0; i <= n; i++) for (const pt of outline(L * i / n, from, isRect(from) ? 40 : 24)) for (let j = 0; j <= m; j++) {
        const { p, t, normal, side, half } = slabs[j], x = pt.x - p.x, y = pt.y - p.y, z = pt.z - p.z;
        const u = Math.abs(x * normal.x + y * normal.y + z * normal.z), v = Math.abs(x * side.x + y * side.y + z * side.z), w = Math.abs(x * t.x + y * t.y + z * t.z);
        const across = isRect(to) ? Math.hypot(Math.max(0, u - half[0]), Math.max(0, v - half[1])) : Math.max(0, Math.hypot(u, v) - half[0]);
        if (across === 0 && w <= (j === 0 || j === m ? 1e-9 : M / m)) return -1;
        best = Math.min(best, Math.hypot(across, w));
      }
      return best;
    };
    const there = oneWay(a, b); return there < 0 ? -1 : Math.min(there, oneWay(b, a));
  }
  function drawPort(port, index) {
    const L = portLength(port), n = Math.max(12, Math.min(400, Math.ceil(L / 2))), rect = isRect(port), k = rect ? 8 : 64, positions = [], indices = [];
    // Rectangles repeat each corner, once per adjoining side, so their edges shade crisply.
    const ring = (s, outer) => rect ? outline(s, port, 4, outer).flatMap((c, i, all) => [c, all[(i + 1) % 4]]) : outline(s, port, k, outer);
    const push = points => { const start = positions.length / 3; for (const p of points) positions.push(p.x, p.y, -p.z); return start; };
    const skins = [true, false].map(outer => Array.from({ length: n + 1 }, (_, i) => push(ring(L * i / n, outer))));
    skins.forEach((rows, side) => {
      for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) {
        const j1 = (j + 1) % k, a = rows[i] + j, b = rows[i + 1] + j, c = rows[i] + j1, d = rows[i + 1] + j1;
        if (side === 0) indices.push(a, b, c, c, b, d); else indices.push(a, c, b, c, d, b);
      }
    });
    for (const s of [0, L]) {
      const outer = push(ring(s, true)), inner = push(ring(s, false));
      for (let j = 0; j < k; j++) { const j1 = (j + 1) % k; indices.push(outer + j, outer + j1, inner + j, outer + j1, inner + j1, inner + j); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setIndex(indices); g.computeVertexNormals();
    add(g, colorMat(port), undefined, 'port' + index);
  }
  function holePath(hole, p) {
    const { x, y, rx, ry } = hole;
    if (hole.circle) p.absarc(x, y, rx, 0, Math.PI * 2, true);
    else { p.moveTo(x - rx, y - ry); p.lineTo(x - rx, y + ry); p.lineTo(x + rx, y + ry); p.lineTo(x + rx, y - ry); p.closePath(); }
    return p;
  }
  /* One wall of the hollow cabinet: the full outer face, the inner face inset by the wall thickness, and the hole
     linings between them. Walls meet only at the outer and inner box edges, so no face is drawn inside the material. */
  function rectPanel(x0, x1, y0, y1, outerZ, holes, mat = wallMat) {
    const t = state.box.t, group = new THREE.Group(), accepted = [];
    for (const hole of holes) {
      const { x, y, rx, ry } = hole;
      // Holes reaching into an adjoining wall or overlapping an earlier hole are not drawn; results report them.
      if (x - rx <= x0 + t || x + rx >= x1 - t || y - ry <= y0 + t || y + ry >= y1 - t ||
        accepted.some(o => o.circle && hole.circle ? Math.hypot(o.x - x, o.y - y) < o.rx + rx : Math.abs(o.x - x) < o.rx + rx && Math.abs(o.y - y) < o.ry + ry)) { skippedHoles.push(hole.name); continue; }
      accepted.push(hole);
    }
    const part = (geometry, z, layer = 0) => { const m = new THREE.Mesh(geometry, mat); m.position.z = z; m.layers.set(layer); group.add(m); };
    const face = (a, b, c, d, z, cut) => {
      const shape = new THREE.Shape(); shape.moveTo(a, c); shape.lineTo(b, c); shape.lineTo(b, d); shape.lineTo(a, d); shape.closePath();
      shape.holes = cut.map(hole => holePath(hole, new THREE.Path())); part(new THREE.ShapeGeometry(shape, 48), z);
    };
    const lining = (hole, z, length, layer) => {
      const g = new THREE.ExtrudeGeometry(holePath(hole, new THREE.Shape()), { depth: length, bevelEnabled: false, curveSegments: 48 });
      g.setDrawRange(g.groups[1].start, g.groups[1].count); part(g, z, layer);
    };
    face(x0, x1, y0, y1, outerZ, accepted); face(x0 + t, x1 - t, y0 + t, y1 - t, t - outerZ, accepted);
    for (const hole of accepted) lining(hole, 0, t, hole.lined ? 2 : 0);
    model.add(group); return group;
  }
  function speakerProfile(s) {
    const a = s.diam / 2, c = s.shape === 'Cylinder' ? a : s.rear / 2;
    const side = s.shape !== 'Two cylinders' ? [[a, 0], [c, s.depth]] :
      s.outerDepth === 0 ? [[c, 0], [c, s.depth]] : s.outerDepth === s.depth ? [[a, 0], [a, s.depth]] :
        [[a, 0], [a, s.outerDepth], [c, s.outerDepth], [c, s.depth]];
    return [[0, 0], ...side, [0, s.depth]].filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
  }
  function drawSpeaker(s, i) {
    if (!s.recess || s.depth === 0) return;
    const points = speakerProfile(s).map(([r, d]) => new THREE.Vector2(r, d));
    // The closed recess is only sectioned; the visible shell leaves its front open for the driver.
    const lathe = (profile, mat, layer) => {
      const mesh = add(new THREE.LatheGeometry(profile, 96), mat, undefined, 'speaker' + i);
      mesh.rotation.x = -Math.PI / 2; mesh.position.set(s.x, s.h, 0); mesh.layers.set(layer);
    };
    lathe(points, colorMat(s), 2); lathe(points.slice(1), colorMat(s), 1);
    // Display-only driver. Depth is positive into the cabinet; everything stays within the opening radius R.
    const R = speakerRadius(s, 0), cone = Math.min(s.cone / 2, R * .95), step = s.shape === 'Two cylinders' && s.outerDepth > 0 ? s.outerDepth : Infinity;
    const dish = Math.min(cone * .42, s.depth * .5, step), roll = cone * .09, curve = (n, at) => Array.from({ length: n + 1 }, (_, k) => new THREE.Vector2(...at(k / n)));
    lathe(curve(12, t => [cone * .3 * Math.sin(t * Math.PI / 2), dish * .9 - cone * .13 * Math.cos(t * Math.PI / 2)]), capMat, 1);
    lathe(curve(16, t => [cone * (.28 + .58 * t), dish * (1 - t ** 1.25)]), coneMat, 1);
    lathe(curve(16, t => [cone * (.86 + .14 * t), -roll * Math.sin(t * Math.PI)]), rubberMat, 1);
    lathe([[cone, 0], [cone, -2.2], [R - .6, -2.2], [R, -1.6], [R, 0]].map(([r, d]) => new THREE.Vector2(r, d)), frameMat, 1);
  }
  /* Area horizontal center along the axis the face is laid out on (world X, or depth offset from the middle for
     side faces). Entered values are seen from outside the face, so the back and left faces are mirrored. */
  function faceU(a) { return a.face === 'Back' || a.face === 'Left' ? -a.u : a.u; }
  function areaBounds(a, b = state.box) {
    let lo, hi;
    const u = faceU(a), u0 = u - a.w / 2, u1 = u + a.w / 2, v0 = a.v - a.h / 2, v1 = a.v + a.h / 2, D = a.depth;
    switch (a.face) {
      case 'Back': lo = [u0, v0, b.d - D]; hi = [u1, v1, b.d]; break;
      case 'Front': lo = [u0, v0, 0]; hi = [u1, v1, D]; break;
      case 'Left': lo = [-b.w / 2, v0, u0 + b.d / 2]; hi = [-b.w / 2 + D, v1, u1 + b.d / 2]; break;
      case 'Right': lo = [b.w / 2 - D, v0, u0 + b.d / 2]; hi = [b.w / 2, v1, u1 + b.d / 2]; break;
      case 'Top': lo = [u0, b.h - D, v0]; hi = [u1, b.h, v1]; break;
      default: lo = [u0, 0, v0]; hi = [u1, D, v1];
    }return { lo, hi };
  }
  function drawCabinet() {
    const b = state.box;
    if (state.mesh) { const m = add(state.mesh, wallMat); m.userData.shared = true; }
    else {
      const front = state.speakers.filter(s => s.recess).map(s => ({ name: s.name, x: s.x, y: s.h, rx: speakerRadius(s, 0), ry: speakerRadius(s, 0), circle: true, lined: s.depth > 0 }));
      const back = state.ports.flatMap(p => { const o = rearOpening(p); return o ? [{ ...o, name: p.name + ' opening' }] : []; });
      rectPanel(-b.w / 2, b.w / 2, 0, b.h, b.t, front, panelMat).position.z = -b.t;
      rectPanel(-b.w / 2, b.w / 2, 0, b.h, 0, back, panelMat).position.z = -b.d;
      for (const [x, outerZ] of [[-b.w / 2, 0], [b.w / 2 - b.t, b.t]]) {
        const panel = rectPanel(-b.d / 2, b.d / 2, 0, b.h, outerZ, []);
        panel.rotation.y = Math.PI / 2; panel.position.set(x, 0, -b.d / 2);
      }
      for (const [y, outerZ] of [[0, 0], [b.h - b.t, b.t]]) {
        const panel = rectPanel(-b.w / 2, b.w / 2, -b.t, b.d - b.t, outerZ, []);
        panel.rotation.x = -Math.PI / 2; panel.position.set(0, y, -b.t);
      }
    }
    if (!state.mesh) {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b.w, b.h, b.d)), edgeMat);
      edges.position.set(0, b.h / 2, -b.d / 2); edges.layers.set(1); model.add(edges);
    }
    state.speakers.forEach(drawSpeaker);
    state.areas.forEach(drawArea);
  }
  /* Areas are display only: a plate standing 2 mm proud of an unbroken wall, extended inward by its depth. */
  function drawArea(a, i) {
    const { lo, hi } = areaBounds(a), proud = { Back: [hi, 2, 2], Front: [lo, 2, -2], Left: [lo, 0, -2], Right: [hi, 0, 2], Top: [hi, 1, 2], Bottom: [lo, 1, -2] }[a.face];
    proud[0][proud[1]] += proud[2];
    const mesh = add(new THREE.BoxGeometry(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), plateMat, undefined, 'area' + i);
    mesh.position.set((lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, -(lo[2] + hi[2]) / 2);
  }
  /* The room is placed around the fixed cabinet, so orbiting, picking and slicing work as in open air. Only inward
     faces are drawn: a wall between the camera and the speaker disappears instead of blocking the view. */
  const roomGroup = new THREE.Group(); scene.add(roomGroup);
  const surface = () => new THREE.MeshStandardMaterial({ roughness: .95, side: THREE.BackSide, transparent: true, opacity: 0, envMapIntensity: .55, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
  const plaster = surface(), floorMat = surface(), ceilingMat = surface(), darkScheme = matchMedia('(prefers-color-scheme: dark)');
  function tintRoom() {
    const [walls, floor, ceiling] = darkScheme.matches ? [0x5a6163, 0x574a3e, 0x646a6b] : [0xd9d5cd, 0xa58d74, 0xe6e4df];
    plaster.color = linear(walls); floorMat.color = linear(floor); ceilingMat.color = linear(ceiling);
    roomLineMat.color = linear(darkScheme.matches ? 0xb4bfc2 : 0x6f7c80); dirty = true;
  }
  const roomLineMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0 }), gapMat = new THREE.LineBasicMaterial({ color: linear(0x2aa3c4), transparent: true, opacity: 0, depthTest: false, toneMapped: false });
  darkScheme.addEventListener('change', tintRoom); tintRoom();
  const standMat = new THREE.MeshStandardMaterial({ color: linear(0x24292b), roughness: .5, metalness: .6 });
  const dotMat = new THREE.MeshBasicMaterial({ color: linear(0x2aa3c4), transparent: true, depthTest: false, toneMapped: false });
  let roomFade = 0, gapLabels = [];
  function drawRoom() {
    roomGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); }); roomGroup.clear(); gapLabels = []; clear('gapLabels');
    const r = state.room, b = state.box, a = r.turn * Math.PI / 180, floor = r.on ? -r.y : 0, wide = Math.max(b.w, b.d);
    ground.visible = !r.on; ground.position.set(0, -.6, -b.d / 2); ground.scale.setScalar(Math.max(2600, 5 * Math.max(wide, b.h)));
    shadow.position.set(0, floor + .5, -b.d / 2); shadow.scale.set(b.w * 1.9, b.d * 1.9, 1);
    controls.maxDistance = r.on ? 2 * Math.hypot(r.w, r.h, r.l) : Infinity;
    if (!r.on) { roomFade = 0; return; }
    const part = (object, x, y, z, parent) => { object.position.set(x, y, z); object.layers.set(1); parent.add(object); return object; };
    const shell = new THREE.Group(), inner = new THREE.Group(); shell.add(inner); roomGroup.add(shell);
    shell.position.set(0, -r.y, -b.d / 2); shell.rotation.y = -a; inner.position.set(-r.x, 0, -r.z);
    const size = new THREE.BoxGeometry(r.w, r.h, r.l), middle = [r.w / 2, r.h / 2, r.l / 2];
    // Drawn before the shadow and the translucent cabinet, which blend over it.
    part(new THREE.Mesh(size, [plaster, plaster, ceilingMat, floorMat, plaster, plaster]), ...middle, inner).renderOrder = -3;
    part(new THREE.LineSegments(new THREE.EdgesGeometry(size), roomLineMat), ...middle, inner).renderOrder = -2;
    const lines = []; for (let x = 500; x < r.w; x += 500) lines.push(x, 1, 0, x, 1, r.l); for (let z = 500; z < r.l; z += 500) lines.push(0, 1, z, r.w, 1, z);
    const tiles = new THREE.BufferGeometry(); tiles.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)); part(new THREE.LineSegments(tiles, roomLineMat), 0, 0, 0, inner).renderOrder = -2;
    if (r.y > 0) {
      const plate = Math.min(12, r.y / 2);
      part(new THREE.Mesh(new THREE.BoxGeometry(b.w * .9, plate, b.d * .9), standMat), 0, -r.y + plate / 2, -b.d / 2, roomGroup);
      part(new THREE.Mesh(new THREE.BoxGeometry(b.w * .28, r.y - plate, b.d * .28), standMat), 0, -(r.y - plate) / 2, -b.d / 2, roomGroup);
    }
    if (!validBox() || roomError()) return;
    // Dimension lines to the closer wall of each horizontal pair.
    const gaps = cabinetGaps();
    for (const [one, two, nx, nz] of [['left', 'right', -1, 0], ['behind', 'ahead', 0, -1]]) {
      const wall = gaps[one].gap <= gaps[two].gap ? one : two, sign = wall === one ? 1 : -1, { gap, at } = gaps[wall];
      const from = world(at.x, at.y, at.z), to = from.clone().add(new THREE.Vector3(sign * (nx * Math.cos(a) - nz * Math.sin(a)), 0, sign * (nx * Math.sin(a) + nz * Math.cos(a))).multiplyScalar(gap));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), gapMat); line.layers.set(1); line.renderOrder = 2; roomGroup.add(line);
      for (const end of [from, to]) { const dot = new THREE.Mesh(new THREE.SphereGeometry(6, 16, 12), dotMat); dot.renderOrder = 2; part(dot, end.x, end.y, end.z, roomGroup); }
      const label = node('span', 'gap-label', fmt(gap, 0) + ' mm to ' + wallNames[wall]); $('gapLabels').append(label);
      gapLabels.push({ label, at: from.clone().add(to).multiplyScalar(.5) });
    }
  }
  function placeGapLabels() {
    const r = canvas.parentElement.getBoundingClientRect(), placed = [];
    for (const { label, at } of gapLabels) {
      const p = at.clone().project(camera); label.hidden = p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1; if (label.hidden) continue;
      // Keep labels inside the view and off one another.
      const x = clamp((p.x + 1) / 2 * r.width, 80, r.width - 80); let y = (1 - p.y) / 2 * r.height;
      if (placed.some(q => Math.abs(q.x - x) < 160 && Math.abs(q.y - y) < 26)) y = placed[0].y + 26;
      placed.push({ x, y }); label.style.transform = 'translate(-50%, -50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    }
  }
  function validBox() { const b = state.box; return !!state.mesh || Math.min(b.w, b.h, b.d) > 2 * b.t; }
  function speakerRadius(s, d) {
    if (d < 0 || d > s.depth) return -1;
    if (s.shape === 'Cylinder' || s.depth === 0) return s.diam / 2;
    if (s.shape === 'Two cylinders') {
      if (s.outerDepth === 0) return s.rear / 2;
      if (s.outerDepth === s.depth) return s.diam / 2;
      return d === s.outerDepth ? Math.max(s.diam, s.rear) / 2 : (d < s.outerDepth ? s.diam : s.rear) / 2;
    }
    return s.depth ? s.diam / 2 + (s.rear - s.diam) / 2 * d / s.depth : s.diam / 2;
  }
  function pointSegmentDistance(x, y, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, t = dx || dy ? clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
    return Math.hypot(x - ax - t * dx, y - ay - t * dy);
  }
  function speakerDistance(p, s) {
    const r = Math.hypot(p.x - s.x, p.y - s.h), d = p.z;
    if (d >= 0 && d <= s.depth && r <= speakerRadius(s, d)) return -1;
    const profile = speakerProfile(s);
    return Math.min(...profile.slice(1).map(([r1, d1], i) => pointSegmentDistance(r, d, ...profile[i], r1, d1)));
  }
  function areaDistance(p, a) {
    const { lo, hi } = areaBounds(a), v = [p.x, p.y, p.z];
    const gaps = v.map((x, i) => Math.max(lo[i] - x, 0, x - hi[i]));
    if (gaps.every(x => x === 0) && a.depth > 0) return -1;
    return Math.hypot(...gaps);
  }
  function meshDistance(p) {
    if (!meshTriangles.length) return NaN;
    const point = world(p.x, p.y, p.z), out = new THREE.Vector3(); let best = Infinity;
    for (const tri of meshTriangles) {
      if (tri.box.distanceToPoint(point) >= best) continue;
      tri.face.closestPointToPoint(point, out); best = Math.min(best, out.distanceTo(point));
    } return best;
  }
  function meshCrosses(a, b) {
    const start = world(a.x, a.y, a.z), end = world(b.x, b.y, b.z);
    const bounds = new THREE.Box3().setFromPoints([start, end]);
    const direction = end.clone().sub(start), length = direction.length();
    if (!length) return false;
    const ray = new THREE.Ray(start, direction.divideScalar(length)), hit = new THREE.Vector3();
    return meshTriangles.some(tri => bounds.intersectsBox(tri.box) &&
      ray.intersectTriangle(tri.face.a, tri.face.b, tri.face.c, false, hit) && hit.distanceTo(start) <= length);
  }
  function meshPrepare() {
    if (preparedMesh === state.mesh) return; preparedMesh = state.mesh; meshTriangles = []; if (!state.mesh) return;
    const g = state.mesh.index ? state.mesh.toNonIndexed() : state.mesh, attr = g.getAttribute('position');
    for (let i = 0; i < attr.count; i += 3) {
      const a = new THREE.Vector3().fromBufferAttribute(attr, i), b = new THREE.Vector3().fromBufferAttribute(attr, i + 1), c = new THREE.Vector3().fromBufferAttribute(attr, i + 2);
      meshTriangles.push({ face: new THREE.Triangle(a, b, c), box: new THREE.Box3().setFromPoints([a, b, c]) });
    } if (g !== state.mesh) g.dispose();
  }
  function frustumVolume(r0, r1, len, from = 0) {
    if (len <= from) return 0;
    const a = r0 + (r1 - r0) * from / len; return Math.PI * (len - from) * (a * a + a * r1 + r1 * r1) / 3;
  }
  function peakFlow(speakers, frequency) {
    const displacement = speakers.filter(s => s.active).reduce((sum, s) => sum + Math.PI * (s.cone / 2000) ** 2 * s.exc / 1000, 0);
    return 2 * Math.PI * frequency * displacement;
  }
  /* Area of a port cross-section (from sectionFrame) that lies inside the bounds. */
  function portSliceArea(center, frame, rect, bounds) {
    const axes = ['x', 'y', 'z'], { normal, side, half: [a, b] } = frame;
    const extent = k => rect ? a * Math.abs(normal[k]) + b * Math.abs(side[k]) : a * Math.hypot(normal[k], side[k]);
    if (axes.some(k => center[k] + extent(k) <= bounds.min[k] || center[k] - extent(k) >= bounds.max[k])) return 0;
    if (axes.every(k => center[k] - extent(k) >= bounds.min[k] && center[k] + extent(k) <= bounds.max[k])) return rect ? 4 * a * b : Math.PI * a * a;
    let points = sectionPoints(center, frame, rect, rect ? 4 : 64);
    for (const k of axes) for (const [limit, sign] of [[bounds.min[k], 1], [bounds.max[k], -1]]) {
      const clipped = [];
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length];
        const da = sign * (a[k] - limit), db = sign * (b[k] - limit);
        if (da >= 0) clipped.push(a);
        if ((da < 0) !== (db < 0)) clipped.push(a.clone().lerp(b, da / (da - db)));
      }
      points = clipped;
    }
    if (points.length < 3) return 0;
    let area = 0;
    for (let i = 1; i + 1 < points.length; i++)
      area += new THREE.Vector3().crossVectors(points[i].clone().sub(points[0]), points[i + 1].clone().sub(points[0])).length() / 2;
    return area;
  }
  function obstructionOverlap() {
    const b = state.box;
    const speakers = state.speakers.filter(s => s.recess && s.depth > b.t);
    for (let i = 0; i < speakers.length; i++) for (let j = 0; j < i; j++) {
      const a = speakers[i], c = speakers[j], hi = Math.min(a.depth, c.depth);
      if (hi <= b.t) continue;
      const depths = [b.t + 1e-7, hi - 1e-7, (b.t + hi) / 2,
      a.outerDepth - 1e-7, a.outerDepth + 1e-7, c.outerDepth - 1e-7, c.outerDepth + 1e-7];
      if (depths.some(d => d > b.t && d < hi &&
        Math.hypot(a.x - c.x, a.h - c.h) < speakerRadius(a, d) + speakerRadius(c, d))) return true;
    }
    return false;
  }
  /* Geometry that would make the net volume wrong; empty when the volume can be estimated. */
  function geometryError() {
    const b = state.box;
    for (const s of state.speakers) if (s.recess && s.depth > b.d - b.t)
      return s.name + ': recess depth exceeds the interior back face (' + fmt(b.d - b.t) + ' mm from the front).';
    return obstructionOverlap() ? 'Speaker recesses overlap. Separate them to avoid subtracting the same volume twice.' : '';
  }
  /* Outside bounds of the cabinet, in (x, height, depth) coordinates. */
  function cabinetBox() {
    const b = state.box;
    if (!state.mesh) return new THREE.Box3(new THREE.Vector3(-b.w / 2, 0, 0), new THREE.Vector3(b.w / 2, b.h, b.d));
    const { min, max } = state.mesh.boundingBox;
    return new THREE.Box3(new THREE.Vector3(min.x, min.y, -max.z), new THREE.Vector3(max.x, max.y, -min.z));
  }
  /* Ports act as acoustic masses in parallel, so their conductances A/Le add. L and le are the active port's. */
  function calculate(ports = state.ports) {
    const b = state.box, each = ports.map(p => { const le = effective(p); return { L: portLength(p), le, conductance: throatArea(p) / le }; });
    const conductance = each.reduce((sum, q) => sum + q.conductance, 0), { L, le } = each[state.activePort];
    if (!validBox() || geometryError()) return { volume: NaN, L, le, fb: NaN, ports: each, conductance };
    let volume = state.mesh ? b.meshVolume : (b.w - 2 * b.t) * (b.h - 2 * b.t) * (b.d - 2 * b.t) / 1e6;
    if (state.mesh && !(volume > 0)) volume = NaN;
    for (const s of state.speakers) if (s.recess && s.depth > b.t) {
      const a = s.diam / 2, c = s.shape === 'Cylinder' ? a : s.rear / 2;
      let v;
      if (s.shape === 'Two cylinders') {
        v = Math.PI * (a * a * Math.max(0, s.outerDepth - b.t) + c * c * Math.max(0, s.depth - Math.max(b.t, s.outerDepth)));
      } else v = frustumVolume(a, c, s.depth, b.t);
      volume -= v / 1e6;
    }
    // Each port's outer envelope displaces cabinet air, including the air inside the duct.
    const bounds = cabinetBox().expandByScalar(-b.t);
    for (const p of ports) {
      const length = portLength(p), n = Math.max(1, Math.min(4000, Math.ceil(length))), ds = length / n; let displacement = 0;
      for (let i = 0; i < n; i++) {
        const s = (i + .5) * ds, q = pathAt(s, p);
        displacement += portSliceArea(q.p, sectionFrame(q, s, p), isRect(p), bounds) * ds;
      }
      volume -= displacement / 1e6;
    }
    const fb = volume > 0 ? 343000 / (2 * Math.PI) * Math.sqrt(conductance / (volume * 1e6)) : NaN;
    return { volume, L, le, fb, ports: each, conductance };
  }
  /* Live edits skip the mesh distance, which checks every triangle per sample; the final edit runs it. */
  function measure(live, p = state.port) {
    // Rectangular skins are sampled at the corners and every 8 mm or so of the throat's longer side.
    const around = isRect(p) ? 4 * clamp(Math.ceil(Math.max(p.rw, p.rh) / 8), 6, 12) : 24;
    const b = state.box, L = portLength(p), n = Math.max(8, Math.min(500, Math.ceil(L / 2))), r = {
      ceiling: Infinity, floor: Infinity, side: Infinity, front: Infinity, back: Infinity,
      speakers: state.speakers.map(() => Infinity), areas: state.areas.map(() => Infinity), mesh: live === true ? NaN : Infinity
    };
    let previous = null;
    for (let i = 0; i <= n; i++) {
      const s = L * i / n, pts = outline(s, p, around);
      const inside = pathAt(s, p).p.z <= b.d - b.t;
      for (let j = 0; j < pts.length; j++) {
        const pt = pts[j];
        if (inside) {
          if (!state.mesh) {
            r.ceiling = Math.min(r.ceiling, b.h - b.t - pt.y); r.floor = Math.min(r.floor, pt.y - b.t);
            r.side = Math.min(r.side, b.w / 2 - b.t - Math.abs(pt.x));
            r.front = Math.min(r.front, pt.z - b.t);
            // The outer flare and straight intentionally pass through the rear panel.
            if (s >= p.flare + p.straight) r.back = Math.min(r.back, b.d - b.t - pt.z);
          } else if (r.mesh >= 0) {
            const nearest = meshDistance(pt), next = pts[(j + 1) % pts.length];
            r.mesh = Math.min(r.mesh, nearest);
            if ((nearest <= pt.distanceTo(next) && meshCrosses(pt, next)) ||
              (previous && nearest <= pt.distanceTo(previous[j]) && meshCrosses(previous[j], pt))) r.mesh = -1;
          }
        }
        if (pt.z >= b.t && pt.z <= b.d - b.t) {
          state.speakers.forEach((sp, j) => { if (sp.recess) r.speakers[j] = Math.min(r.speakers[j], speakerDistance(pt, sp)); });
          state.areas.forEach((a, j) => { r.areas[j] = Math.min(r.areas[j], areaDistance(pt, a)); });
        }
      }
      previous = inside ? pts : null;
    }
    return r;
  }

  function table(parent, rows) {
    const t = node('table');
    for (const [label, value] of rows) {
      const tr = node('tr'), cell = node('td');
      if (typeof value === 'string') cell.textContent = value; else cell.append(value);
      tr.append(node('td', '', label), cell); t.append(tr);
    }
    parent.append(t);
  }
  function pill(text, kind) { return node('span', 'pill ' + kind, text); }
  function statusValue(value, goal, collision = 'overlaps') {
    if (!Number.isFinite(value)) return '—';
    const kind = value < 0 ? 'bad' : value >= goal ? 'ok' : value >= goal / 2 ? 'warn' : 'bad';
    const label = value < 0 ? 'hit' : kind === 'ok' ? 'ok' : kind === 'warn' ? 'tight' : 'low';
    const result = node('span', '', value < 0 ? collision : fmt(value) + ' mm');
    result.append(pill(label, kind)); return result;
  }
  const lastBars = new Map();
  function speedKind(speed) { return speed >= 17 ? 'bad' : speed >= 10 ? 'warn' : 'ok'; }
  function speedValue(speed) {
    const kind = speedKind(speed), value = node('span', 'vv', fmt(speed) + ' m/s');
    value.append(pill(kind === 'bad' ? 'high' : kind === 'warn' ? 'watch' : 'low', kind)); return value;
  }
  function velocityGauge(parent, label, size, speed, max) {
    const g = node('div', 'gauge'), name = node('span', 'nm', label + ' ');
    name.append(node('span', 'note', '(' + size + ')'));
    const value = speedValue(speed), kind = speedKind(speed);
    const track = node('div', 'track'), bar = node('i');
    // The gauge is rebuilt on every update; start from its last width so the change animates.
    const width = Math.min(100, speed / max * 100) + '%'; bar.style.width = lastBars.get(label) || '0%'; lastBars.set(label, width);
    requestAnimationFrame(() => { bar.style.width = width; }); bar.style.background = 'var(--' + kind + ')'; track.append(bar);
    for (const threshold of [10, 17]) { const mark = node('b'); mark.style.left = threshold / max * 100 + '%'; track.append(mark); }
    const scale = node('div', 'scale');
    for (const [n, pos] of [[0, 0], [10, 10 / max * 100], [17, 17 / max * 100], [max, 100]]) {
      const tick = node('span', '', n === max ? n + ' m/s' : String(n)); tick.style.left = pos + '%';
      if (pos === 0) tick.style.transform = 'none'; if (pos === 100) tick.style.transform = 'translateX(-100%)';
      scale.append(tick);
    }
    g.append(name, value, track, scale); parent.append(g);
  }
  /* MathML for the footnote equations; each matches the code that computes the value. */
  const mi = v => '<mi>' + v + '</mi>', mn = v => '<mn>' + v + '</mn>', mo = v => '<mo>' + v + '</mo>';
  const sub = (b, s) => '<msub>' + b + s + '</msub>', sup = (b, s) => '<msup>' + b + s + '</msup>';
  const mrow = (...xs) => '<mrow>' + xs.join('') + '</mrow>', frac = (a, b) => '<mfrac>' + a + b + '</mfrac>';
  const word = w => '<mtext>' + w + '</mtext>', paren = (...xs) => mrow(mo('('), ...xs, mo(')')), gap = '<mspace width="1em"/>', thin = '<mspace width=".2em"/>';
  const At = sub(mi('A'), mi('t')), Le = sub(mi('L'), mi('e')), fb = sub(mi('f'), mi('b'));
  const din = sub(mi('δ'), word('in')), dout = sub(mi('δ'), word('out')), mIn = sub(mi('m'), word('in')), mOut = sub(mi('m'), word('out'));
  const root = x => '<msqrt>' + x + '</msqrt>', per = (x, i) => sub(mi(x), mi(i)), droom = sub(mi('δ'), word('room'));
  const abs = (...xs) => mrow(mo('|'), ...xs, mo('|'));
  const tuningEquations = [
    [[mrow(fb, mo('='), frac(mi('c'), mrow(mn(2), mi('π'))), root(mrow(frac(mn(1), mi('V')), mo('∑'), frac(At, Le)))),
    mrow(At, mo('='), mi('π'), '<msubsup>' + mi('r') + mi('t') + mn(2) + '</msubsup>', gap, word('or'), gap, At, mo('='), mi('w'), mi('h'))],
      'Helmholtz tuning with c = 343 m/s. The sum runs over all ports: their acoustic masses act in parallel. Throat area is round or rectangular.'],
    [mrow(Le, mo('='), '<msubsup>' + mo('∫') + mn(0) + mi('L') + '</msubsup>', frac(mrow(mi('d'), mi('s')), mrow(mi('m'), sup(paren(mi('s')), mn(2)))),
      mo('+'), frac(din, mIn), mo('+'), frac(dout, mOut), mo('+'), droom),
      'Effective length at throat area: bore integral along the centerline plus end corrections. m is the size of the bore relative to the throat (1 without flares). The room term is zero in open air.'],
    [mrow(sub(mi('δ'), word('free')), mo('='), mn('0.6133'), mi('r'), mo(','), gap,
      sub(mi('δ'), word('flanged')), mo('='), frac(mrow(mn(8), mi('r')), mrow(mn(3), mi('π'))), mo('≈'), mn('0.8488'), mi('r')),
      'Round port. The inside end is always free. The outside end is flanged when −t ≤ depth shift ≤ 0, otherwise free.'],
    [[mrow(sub(mi('δ'), word('flanged')), mo('='), frac(mn(1), mi('π')), mo('['), mi('w'), thin, sup(mi('sinh'), mn('−1')), frac(mi('h'), mi('w')), mo('+'), mi('h'), thin, sup(mi('sinh'), mn('−1')), frac(mi('w'), mi('h'))),
    mrow(mo('+'), frac(mrow(sup(mi('w'), mn(3)), mo('+'), sup(mi('h'), mn(3)), mo('−'), sup(paren(sup(mi('w'), mn(2)), mo('+'), sup(mi('h'), mn(2))), mn('3/2'))), mrow(mn(3), mi('w'), mi('h'))), mo(']'))],
      'Rectangular port: radiation mass of a w × h piston in a baffle. The free end is this value × 0.6133 / 0.8488, an approximation that reads increasingly high for throats wider than about 5:1.'],
    [[mrow(sub(mi('V'), word('gross')), mo('='), paren(mi('W'), mo('−'), mn(2), mi('t')), paren(mi('H'), mo('−'), mn(2), mi('t')),
      paren(mi('D'), mo('−'), mn(2), mi('t'))),
    mrow(mi('V'), mo('='), sub(mi('V'), word('gross')), mo('−'), mo('∑'), sub(mi('V'), word('recess')),
      mo('−'), mo('∑'), sub(mi('V'), word('port')))],
      'Net volume. For an STL, the entered interior volume is the gross volume. Additional areas are not subtracted.'],
    [mrow(sub(mi('V'), word('recess')), mo('='), frac(mrow(mi('π'), mi('h')), mn(3)),
      paren(sup(mi('a'), mn(2)), mo('+'), mi('a'), mi('b'), mo('+'), sup(mi('b'), mn(2)))),
      'Trapezoid recess behind the front wall: a = radius at the inner face, b = rear radius, h = depth − t. Cylinders use πr²h for each step.'],
    [mrow(sub(mi('V'), word('port')), mo('='), '<msubsup>' + mo('∫') + mn(0) + mi('L') + '</msubsup>',
      sub(mi('A'), word('outer')), paren(mi('s')), mi('d'), mi('s')),
      'The port’s outer cross-section clipped to the interior.'],
    [mrow(sub(mi('f'), mi('p')), mo('='), frac(mi('c'), mrow(mn(2), paren(mi('L'), mo('+'), din, mIn, mo('+'), dout, mOut, mo('+'), droom, '<msubsup>' + mi('m') + word('out') + mn(2) + '</msubsup>')))),
      'First open-pipe resonance, using physical length and physical end corrections.']
  ];
  const clearanceEquations = [
    [[mrow(sub(mi('δ'), word('wall')), mo('='), mi('min'), paren(sub(mi('δ'), word('side')), mo(','), sub(mi('δ'), word('bottom')), mo(','), sub(mi('δ'), word('top')))),
    mrow(sub(mi('δ'), word('side')), mo('='), frac(mi('W'), mn(2)), mo('−'), mi('t'), mo('−'), abs(mi('x')), mo('−'), mi('R')),
    mrow(sub(mi('δ'), word('bottom')), mo('='), mi('y'), mo('−'), mi('t'), mo('−'), mi('R'), mo(','), gap,
      sub(mi('δ'), word('top')), mo('='), mi('H'), mo('−'), mi('t'), mo('−'), mi('y'), mo('−'), mi('R'))],
      'Back-hole edge to the inside walls: hole center (x, y) and radius R. A rectangular hole uses its half-width for the side and half-height for the top and bottom.'],
    [[mrow(mi('Δ'), mi('x'), mo('='), mi('max'), paren(mn(0), mo(','), abs(mi('x'), mo('−'), mi('u')), mo('−'), frac(mi('w'), mn(2)))),
    mrow(mi('Δ'), mi('y'), mo('='), mi('max'), paren(mn(0), mo(','), abs(mi('y'), mo('−'), mi('v')), mo('−'), frac(mi('h'), mn(2)))),
    mrow(sub(mi('δ'), word('area')), mo('='), '<msqrt>' + mrow(sup(mrow(mi('Δ'), mi('x')), mn(2)), mo('+'), sup(mrow(mi('Δ'), mi('y')), mn(2))) + '</msqrt>',
      mo('−'), mi('R'))],
      'Round back-hole edge to a back-face area centered at (u, v), size w × h. A rectangular hole subtracts its half-sizes inside Δx and Δy instead.'],
    [mrow(word('ok:'), gap, mi('δ'), mo('≥'), mi('g'), mo(','), gap, word('tight:'), gap, frac(mi('g'), mn(2)), mo('≤'), mi('δ'), mo('<'), mi('g'),
      mo(','), gap, word('hit:'), gap, mi('δ'), mo('<'), mn(0)),
      'Status against goal g; anything else is low.']
  ];
  const velocityEquations = [
    [mrow(mi('U'), mo('='), mn(2), mi('π'), fb, mo('∑'), sub(mi('S'), mi('d')), sub(mi('x'), word('peak')), mo(','), gap,
      sub(mi('S'), mi('d')), mo('='), frac(mrow(mi('π'), sup(mi('d'), mn(2))), mn(4))),
      'Peak volume velocity of the selected cones, cone diameter d.'],
    [mrow(per('U', 'i'), mo('='), mi('U'), frac(mrow(per('A', 'i'), mo('/'), per('L', 'i')), mrow(mo('∑'), mi('A'), mo('/'), mi('L')))),
      'Share of port i. All ports see the same box pressure, so flow divides by throat area over effective length.'],
    [mrow(mi('v'), mo('='), frac(per('U', 'i'), mrow(At, sup(mi('m'), mn(2)))), mo(','), gap,
      frac(sub(mi('v'), word('throat')), sub(mi('v'), word('mouth'))), mo('='), sup(mi('m'), mn(2))),
      'Air speed where the bore is m times the throat size; a flare slows the air by m².']
  ];
  const roomEquations = [
    [mrow(droom, mo('='), At, '<munderover>' + mo('∑') + mrow(mi('i'), mo('='), mn(1)) + mn(7) + '</munderover>', frac(mn(1), mrow(mn(4), mi('π'), per('R', 'i')))),
      'Extra effective length from the walls, at throat area. R is the distance from the mouth to each of its mirror images in the closest wall of each pair.'],
    [mrow(mi('G'), mo('='), mn(10), sub(mi('log'), mn(10)), paren(mn(1), mo('+'), '<munderover>' + mo('∑') + mrow(mi('i'), mo('='), mn(1)) + mn(7) + '</munderover>', frac(mrow(mi('sin'), mi('k'), per('R', 'i')), mrow(mi('k'), per('R', 'i')))), mo(','), gap, mi('k'), mo('='), frac(mrow(mn(2), mi('π'), mi('f')), mi('c'))),
      'Radiated power near three perpendicular walls relative to open air. It approaches +9 dB at very low frequency.'],
    [mrow(sub(mi('f'), word('cancel')), mo('='), frac(mi('c'), mrow(mn(4), mi('d')))),
      'The reflection from the wall behind travels 2d further and arrives half a wavelength late. d is measured from the front of the driver.'],
    [mrow(sub(mi('f'), word('mode')), mo('='), frac(mi('c'), mn(2)), root(mrow(sup(paren(frac(per('n', 'w'), mi('W'))), mn(2)), mo('+'), sup(paren(frac(per('n', 'h'), mi('H'))), mn(2)), mo('+'), sup(paren(frac(per('n', 'l'), mi('L'))), mn(2))))),
      'Modes of a rectangular room with rigid walls. W, H and L are the room width, height and length. Strength at the mouth is the product of |cos(πn × distance ÷ size)| over the three directions, with distances from the left wall, the floor and the wall behind.'],
    [mrow(sub(mi('A'), word('exit')), mo('='), mi('P'), mi('g'), mo(','), gap, sub(mi('v'), word('exit')), mo('='), frac(per('U', 'i'), mrow(mi('P'), mi('g')))),
      'Air leaves through the band between the mouth edge (inner perimeter P) and the wall at gap g.']
  ];
  /* Boundary gain against frequency for one source position, with a pointer readout. */
  function boundaryChart(parent, distances) {
    const lo = 20, hi = 500, W = 320, H = 132, left = 26, bottom = 18, at = t => lo * (hi / lo) ** t;
    const data = Array.from({ length: 200 }, (_, i) => boundaryGain(distances, at(i / 199))), low = data.indexOf(Math.min(...data));
    const min = Math.min(-6, Math.floor(data[low] / 3) * 3), max = 9.1, x = t => left + t * (W - left - 6), y = v => 6 + (max - v) / (max - min) * (H - bottom - 6);
    const ticks = []; for (let v = 9; v >= min; v -= max - min > 18 ? 6 : 3) ticks.push(v);
    const box = node('div', 'chart'), read = node('p', 'note'), plot = node('div', 'plot'), line = node('i');
    plot.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Boundary gain from 20 to 500 hertz">' +
      ticks.map(v => '<path class="' + (v === 0 ? 'zero' : 'rule') + '" d="M' + left + ' ' + y(v) + 'H' + (W - 6) + '"/><text x="' + (left - 5) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + (v > 0 ? '+' : '') + v + '</text>').join('') +
      [20, 50, 100, 200, 500].map(f => { const t = Math.log(f / lo) / Math.log(hi / lo); return '<text x="' + x(t) + '" y="' + (H - 4) + '" text-anchor="' + (t === 1 ? 'end' : 'middle') + '">' + f + (t === 1 ? ' Hz' : '') + '</text>'; }).join('') +
      '<path class="line" d="M' + data.map((v, i) => x(i / 199).toFixed(1) + ' ' + y(v).toFixed(1)).join('L') + '"/></svg>';
    const show = i => { read.textContent = fmt(at(i / 199), 0) + ' Hz: ' + signed(data[i]) + ' dB'; line.style.left = x(i / 199) / W * 100 + '%'; };
    const rest = () => { line.style.opacity = 0; show(low); read.textContent = 'Deepest dip, ' + read.textContent; };
    plot.onpointermove = e => { const r = plot.getBoundingClientRect(); line.style.opacity = 1; show(Math.round(clamp(((e.clientX - r.left) / r.width * W - left) / (W - left - 6), 0, 1) * 199)); };
    plot.onpointerleave = rest; rest();
    plot.append(line); box.append(plot, read); parent.append(box);
  }
  function showRoom(m, flows) {
    $('roomResults').hidden = !state.room.on; const c = clear('roomOut'); if (!state.room.on) return;
    const error = roomError(); if (error) { note(c, error, 'error'); return; }
    const r = state.room, many = state.ports.length > 1, gaps = cabinetGaps(), mm = v => fmt(Math.max(0, v), 0) + ' mm';
    c.append(node('h3', '', 'Cabinet to walls'));
    table(c, Object.keys(wallNames).map(wall => [wallNames[wall][0].toUpperCase() + wallNames[wall].slice(1), mm(gaps[wall].gap)]));
    c.append(node('h3', '', 'Port airflow'));
    state.ports.forEach((p, i) => {
      const gap = mouthGap(p), k = mouthScale(p)[1], area = throatArea(p) * k * k, edge = (isRect(p) ? 2 * (p.rw + p.rh) : 2 * Math.PI * p.r) * k;
      const ratio = edge * gap / area, kind = ratio >= 4 ? 'ok' : ratio >= 1 ? 'warn' : 'bad', value = node('span', '', mm(gap)), name = many ? p.name + ': ' : '';
      value.append(pill(kind === 'ok' ? 'clear' : kind === 'warn' ? 'tight' : 'blocked', kind));
      const rows = [[name + 'Mouth to wall', value], [name + 'Exit area ÷ mouth area', fmt(ratio, 1) + '×']];
      if (flows) rows.push([name + 'Air speed at the exit', fmt(flows[i] / (edge * gap / 1e6), 2) + ' m/s']);
      table(c, rows);
      if (kind === 'bad') note(c, p.name + ': the space to the wall is smaller than the mouth, so the wall chokes the port. Move the speaker away.', 'error');
    });
    if (Number.isFinite(m.fb)) {
      const open = state.ports.reduce((sum, p, i) => sum + throatArea(p) / (m.ports[i].le - roomEnd(p)), 0), shift = m.fb * (1 - Math.sqrt(open / m.conductance));
      const mouth = toRoom(mouthPoint(state.port)), mode = nearestMode(m.fb), [nw, nh, nl] = mode.n;
      const strength = Math.abs(Math.cos(Math.PI * nw * mouth.x / r.w) * Math.cos(Math.PI * nh * mouth.y / r.h) * Math.cos(Math.PI * nl * mouth.z / r.l));
      c.append(node('h3', '', 'Around the tuning frequency'));
      table(c, [['Tuning shift from walls', (Math.abs(shift) < .005 ? '0.00' : signed(shift, 2)) + ' Hz'],
      ['Wall gain at ' + (many ? state.port.name + ' mouth' : 'port mouth'), signed(boundaryGain(imageDistances(mouthPoint(state.port)), m.fb)) + ' dB'],
      ['Nearest room mode (length, width, height)', fmt(mode.f) + ' Hz (' + [nl, nw, nh].join(',') + ')'], ['Mode strength at the mouth', fmt(strength * 100, 0) + '%']]);
    }
    c.append(node('h3', '', 'First room modes'));
    table(c, [['Length', fmt(343000 / 2 / r.l) + ' Hz'], ['Width', fmt(343000 / 2 / r.w) + ' Hz'], ['Height', fmt(343000 / 2 / r.h) + ' Hz']]);
    const cones = state.speakers.filter(s => s.active), driver = (cones.length ? cones : state.speakers).reduce((best, s) => !best || s.cone > best.cone ? s : best, null);
    if (driver) {
      const point = { x: driver.x, y: driver.h, z: 0 };
      c.append(node('h3', '', 'Wall gain at ' + driver.name));
      const distances = imageDistances(point); if (distances.length) boundaryChart(c, distances);
      table(c, [['First cancellation, wall behind', fmt(343000 / 4 / wallGaps(point).behind, 0) + ' Hz']]);
    }
    notes(c, 'roomOut', ['Clear means the exit area is at least four times the mouth area, which for a round mouth is a gap of one mouth diameter. Blocked means it is smaller than the mouth itself. The gap is measured from the mouth center along its axis.',
      'The tuning shift treats the port mouth as a small source with mirror images in the three closest walls. It is usually very small. It understates the shift when the mouth is closer to the wall than about its own radius, when the cabinet back is close to the wall, or when several ports sit close together, because each port counts only its own images.',
      'Wall gain covers radiated power only, for rigid walls and a source small against the wavelength. It is not the response at a listening position, and it leaves out cabinet diffraction, furniture and absorption.',
      'The wall-behind cancellation applies to a distant listener on the far side of the speaker from that wall.',
      'Sources: Waterhouse, JASA 30, 4 (1958) and Allison, JAES 22 (1974) for power near boundaries; Kuttruff, Room Acoustics, for rectangular room modes.'], roomEquations);
  }
  function showResults(live) {
    const m = calculate(), b = state.box, many = state.ports.length > 1;
    const t = clear('tuning'), c = clear('clearances'), v = clear('velocity'), l = clear('lengthOut');
    // The length solve runs the full volume calculation many times, so live edits reuse the last result.
    if (live !== true) lastLength = lengthResult();
    const result = lastLength;
    if (result) {
      const ok = result.straight >= 0, plainOk = result.without >= 0;
      table(l, [['Without flares, physical', plainOk ? fmt(result.without) + ' mm' : 'Infeasible'],
      ['Without flares, effective', plainOk ? fmt(result.withoutEffective) + ' mm' : 'Infeasible'],
      ['With selected flares, physical', ok ? fmt(result.total) + ' mm' : 'Infeasible'],
      ['With selected flares, effective', ok ? fmt(result.effective) + ' mm' : 'Infeasible']]);
      if (many) note(l, 'Lengths shown for ' + state.port.name + '. ' + (ok ? 'Every port gets an outer straight of ' + fmt(result.straight) + ' mm.' : ''));
      if (!ok) note(l, many ? 'The ports already tune below the target without any outer straight length.' : 'The selected flares and bend already exceed the needed effective length of ' + fmt(result.effective) + ' mm.', 'error');
    } else note(l, 'No feasible length was found for the current geometry and volume.', 'error');
    if (live === true) note(l, 'The length estimate updates when the edit is finished.');
    const valid = validBox() && m.volume > 0;
    if (!valid) {
      note(t, (validBox() && geometryError()) ||
        'Net volume must be positive. For a rectangular cabinet, each dimension must exceed twice the wall thickness. For a mesh, enter its interior volume.', 'error');
    } else {
      table(t, [['Tuning (rough)', fmt(m.fb) + ' Hz'], ['Net enclosure volume (rough)', fmt(m.volume, 2) + ' L']]);
      state.ports.forEach((p, i) => {
        const inner = pathAt(portLength(p), p).p;
        if (many) t.append(node('h3', '', p.name));
        table(t, [['Port length (physical)', fmt(m.ports[i].L) + ' mm'], ['Effective port length (rough)', fmt(m.ports[i].le) + ' mm'],
        ['Interior flare axis depth', fmt(inner.z) + ' mm'], ['Interior mouth height', fmt(inner.y) + ' mm'],
        ['First port pipe resonance (rough)', fmt(pipeResonance(p)) + ' Hz']]);
      });
    }
    for (const p of state.ports) if (p.angle !== 0 && p.radius <= bendHalf(p) + p.thick)
      note(t, p.name + ': bend radius is smaller than the throat outer half-width. The port may intersect itself.', 'error');
    for (const s of state.speakers) {
      if (s.cone > s.diam) note(t, s.name + ': cone diameter exceeds the frame diameter. Check the speaker inputs.', 'error');
      if (Math.abs(s.x) + s.diam / 2 > b.w / 2 || s.h - s.diam / 2 < 0 || s.h + s.diam / 2 > b.h)
        note(t, s.name + ': the frame extends beyond the front face.', 'error');
    }
    const misplaced = state.room.on && roomError(); if (misplaced) note(t, misplaced, 'error');
    if (skippedHoles.length)
      note(t, 'Not drawn, because each reaches into an adjoining wall or overlaps another opening: ' + [...new Set(skippedHoles)].join(', ') + '. Move or resize it.', 'error');
    const measures = state.ports.map(p => measure(live, p)), distance = (x, goal = b.goal, collision = 'overlaps') => statusValue(x, goal, collision);
    if (measures.some(r => r.speakers.some(x => x < 0)))
      note(t, 'A port overlaps a speaker recess. Net volume and tuning may double-count the overlap.', 'error');
    if (valid) notes(t, 'tuning', [
      'Helmholtz estimate at 343 m/s. Effective length integrates the inverse bore area and adds end corrections, expressed at throat area. Round ports use 0.613 mouth radii at a free end and 0.849 at an outside mouth flush with or recessed into the back panel. Nearby walls at the inside mouth and coupling between neighboring ports are not modeled; both lower the real tuning slightly. Net volume subtracts speaker recesses and port envelopes. Additional areas, other hardware, stuffing and overlaps are not included.',
      'Pipe resonance is the first open-pipe mode, c / 2(L + end corrections), using physical mouth sizes. It is approximate for flared ports.',
      'Numerical integration uses midpoint samples up to 0.5 mm for effective length and 1 mm for port displacement, capped at 4,000 samples each. Partial cross-sections are clipped to the cabinet bounds. For STL imports, displacement uses the inset bounding box and remains approximate.',
      'Sources: Small, Vented-Box Loudspeaker Systems, JAES 21 (1973) for the tuning model; Levine and Schwinger, Phys. Rev. 73, 383 (1948) for the free end; Rayleigh, Theory of Sound, for the baffled piston.'], tuningEquations);
    const rows = [];
    // Each row shows the port with the least clearance.
    const least = (label, get, ...args) => {
      const values = measures.map(get), i = values.reduce((best, x, j) => x < values[best] ? j : best, 0);
      rows.push([label + (many ? ' · ' + state.ports[i].name : ''), distance(values[i], ...args)]); return values[i];
    };
    for (const p of state.ports) {
      let bend = 'Straight';
      if (p.angle) {
        const ratio = p.radius / (2 * bendHalf(p)), kind = ratio >= 1 ? 'ok' : ratio >= .5 ? 'warn' : 'bad';
        bend = node('span', '', fmt(p.radius) + ' mm = ' + fmt(ratio, 2) + ' D');
        bend.append(pill(kind === 'ok' ? 'ok' : kind === 'warn' ? 'tight' : 'low', kind));
      }
      rows.push(['Bend radius (centerline)' + (many ? ' · ' + p.name : ''), bend]);
    }
    let tightest = Infinity;
    if (state.mesh) { if (live === true) { tightest = NaN; rows.push(['Port to mesh', 'Updates when the edit is finished']); } else tightest = least('Port to mesh', r => r.mesh); }
    else tightest = Math.min(least('Ceiling to port', r => r.ceiling), least('Floor to port', r => r.floor),
      least('Nearest side wall to port', r => r.side), least('Port to front panel', r => r.front), least('Port to back wall', r => r.back));
    state.speakers.forEach((s, i) => { if (s.recess) tightest = Math.min(tightest, least('Port to ' + s.name + ' recess', r => r.speakers[i], b.goal, 'collides')); else rows.push(['Port to ' + s.name + ' recess', 'No recess']); });
    let portsOverlap = false;
    for (let i = 0; i < state.ports.length; i++) for (let j = 0; j < i; j++) {
      const gap = portGap(state.ports[i], state.ports[j]); portsOverlap ||= gap < 0; tightest = Math.min(tightest, gap);
      rows.push([state.ports[j].name + ' to ' + state.ports[i].name, distance(gap)]);
    }
    state.areas.forEach((a, i) => { if (a.depth > 0) tightest = Math.min(tightest, least('Port to ' + a.name, r => r.areas[i])); });
    // Measured to the inside faces of the side, top and bottom walls, which the hole must not cut into.
    const openings = state.ports.map(p => rearOpening(p)).filter(Boolean), backAreas = state.areas.filter(a => a.face === 'Back');
    const face = Math.min(...openings.map(o => Math.min(b.w / 2 - b.t - Math.abs(o.x) - o.rx, o.y - b.t - o.ry, b.h - b.t - o.y - o.ry)));
    const web = Math.min(...openings.flatMap(o => backAreas.map(a => openingToArea(o, a))));
    if (openings.length && backAreas.length) rows.push(['Back-hole edge to back-face areas', distance(web, 10)]);
    if (openings.length) rows.push(['Back-hole edge to inside walls', distance(face, 5)]);
    table(c, rows);
    for (const p of state.ports) if (p.shift < 0) note(c, p.name + ': the outside mouth is inside the back panel. Check the port connection.', 'error');
    if (portsOverlap) note(c, 'Two ports overlap. Move them apart; their shared volume is subtracted twice.', 'error');
    if (face < 0) note(c, 'A back opening cuts into the side, top or bottom walls.', 'error');
    if (web < 0) note(c, 'A back opening overlaps an additional area. Tuning is unaffected, because areas are treated as wall.', 'error');
    notes(c, 'clearances', ['Clearances sample the port outer skin at 24 points or more per ring and up to 500 axial intervals. Wall checks exclude the rear-panel entry. Goal: ' + fmt(b.goal) + ' mm. Mesh holes remain open in distance checks.',
      'Sampling can miss narrow collisions. There is no guaranteed clearance tolerance. Verify tight fits in CAD or on the physical parts.'], clearanceEquations);
    note(v, 'Select speakers contributing to port flow. Frequency follows the calculated tuning.');
    state.speakers.forEach(s => check(v, s.name, s.active, x => s.active = x));
    const f = m.fb;
    const U = Number.isFinite(f) ? peakFlow(state.speakers, f) : NaN, flows = m.ports.map(q => U * q.conductance / m.conductance);
    const throats = state.ports.map((p, i) => flows[i] / (throatArea(p) / 1e6)), fastest = Math.max(...throats);
    showRoom(m, Number.isFinite(f) ? flows : null);
    headline([['Tuning', fmt(f), 'Hz'], ['Net volume', fmt(m.volume, 2), 'L'], ['Port air speed', fmt(fastest), 'm/s', Number.isFinite(f) ? speedKind(fastest) : ''],
    ['Tightest port clearance', tightest < 0 ? 'Overlap' : fmt(tightest), tightest < 0 || !Number.isFinite(tightest) ? '' : 'mm', !Number.isFinite(tightest) ? '' : tightest >= b.goal ? 'ok' : tightest >= b.goal / 2 ? 'warn' : 'bad']]);
    if (!Number.isFinite(f)) { note(v, 'A valid tuning estimate is required.', 'error'); return; }
    const p = state.port, own = state.activePort, [ki, ko] = mouthScale(p), size = k => isRect(p) ? fmt(p.rw * k) + ' × ' + fmt(p.rh * k) + ' mm' : fmt(2 * p.r * k) + ' mm';
    table(v, [['Frequency (calculated)', fmt(f) + ' Hz']]);
    if (many) {
      table(v, state.ports.map((q, i) => [q.name + ' throat, ' + fmt(m.ports[i].conductance / m.conductance * 100, 0) + '% of flow', speedValue(throats[i])]));
      v.append(node('h3', '', p.name));
    }
    const max = Math.max(30, Math.ceil(fastest * 1.15 / 5) * 5);
    for (const [label, k] of [['Inside flare mouth', ki], ['Throat (narrowest point)', 1], ['Outside flare mouth', ko]])
      velocityGauge(v, label, size(k), throats[own] / k ** 2, max);
    table(v, [['Peak volume velocity (heuristic)', fmt(U * 1000, 2) + ' L/s'], ['Inside flare mouth/throat', fmt(ki ** 2, 2) + '×'],
    ['Outside flare mouth/throat', fmt(ko ** 2, 2) + '×']]);
    notes(v, 'velocity', ['Heuristic: assumes the selected cones move in phase at their entered peak excursion at the tuning frequency. Cone diameter is treated as effective piston diameter. Near tuning, cone excursion is at a minimum and port flow is set by the box resonance, so actual port velocity can be higher or lower. Use a simulation with the driver\'s Thiele/Small parameters for design limits.',
      'The 17 m/s mark is about 5% of the speed of sound, the vent limit in Small, Vented-Box Loudspeaker Systems, JAES 21 (1973). 10 m/s is a more cautious mark for quiet ports.'], velocityEquations);
  }
  /* Persistent summary in the top bar: [label, value, unit, status]. */
  function headline(items) {
    const h = clear('headline');
    for (const [label, value, unit, kind] of items) {
      const item = node('div', 'stat'), text = node('strong', '', value); if (unit) text.append(node('small', '', ' ' + unit));
      item.append(node('span', '', label), text); if (kind) item.setAttribute('data-kind', kind); h.append(item);
    }
  }
  function applyClip() {
    const s = state.slice, b = state.box, center = new THREE.Vector3(0, b.h / 2, -b.d / 2), size = 3 * Math.hypot(b.w, b.h, b.d);
    const defs = [['x', new THREE.Vector3(-1, 0, 0), s.x.v], ['h', new THREE.Vector3(0, -1, 0), s.h.v], ['d', new THREE.Vector3(0, 0, 1), s.d.v]];
    hatch.repeat.set(size / 5, size / 5);
    defs.forEach(([k, n, v], i) => {
      const a = s[k], p = planes[i], cap = caps[i]; cap.visible = a.on; if (!a.on) { p.normal.set(1, 0, 0); p.constant = 1e8; return; }
      p.normal.copy(n); p.constant = v; if (a.flip) { p.normal.negate(); p.constant = -v; }
      p.projectPoint(center, cap.position); cap.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), p.normal); cap.scale.set(size, size, 1);
    });
  }
  // Live edits (sliders, typing, color pickers) skip rebuilding the Position panel and refitting the camera,
  // and are coalesced to one update per animation frame.
  // A full refresh cancels a pending live one, so a live render never lands after the final full results.
  let liveFrame = 0;
  function refreshLive() { if (liveFrame) return; liveFrame = requestAnimationFrame(() => { liveFrame = 0; refresh(true); }); }
  function refresh(live) {
    if (live !== true && liveFrame) { cancelAnimationFrame(liveFrame); liveFrame = 0; }
    meshPrepare();
    if (live !== true) buildPosition();
    // Draw first: drawing records holes it could not place, which the results report.
    wipe(); skippedHoles = [];
    if (validBox()) { drawCabinet(); state.ports.forEach(drawPort); }
    if (roomInputs.x) { roomInputs.x.setRangeMax(state.room.w); roomInputs.z.setRangeMax(state.room.l); }
    drawRoom(); showResults(live); $('roomView').hidden = !state.room.on;
    const b = state.box, dimensions = [b.w, b.h, b.d].join(',');
    if (live !== true && dimensions !== fittedDimensions) setView([viewDirection.x, viewDirection.y, viewDirection.z]);
    wallMat.opacity = state.box.opacity; wallMat.transparent = state.box.opacity < 1; wallMat.depthWrite = state.box.opacity >= 1;
    panelMat.opacity = Math.min(1, state.box.opacity + .2); panelMat.transparent = panelMat.opacity < 1; panelMat.depthWrite = panelMat.opacity >= 1;
    applyClip(); dirty = true;
  }
  const target = new THREE.Vector3(0, 211, -113); let viewDirection = new THREE.Vector3(1, .55, 1), fittedDimensions = '';
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let flight = null;
  /* Moves the camera to look at a point from a direction, far enough to fit a sphere. Animated moves turn around
     the target rather than cutting through the model. */
  function fly(center, direction, radius, animate) {
    const vertical = 40 * Math.PI / 360, horizontal = Math.atan(Math.tan(vertical) * Math.max(.01, camera.aspect));
    const distance = radius * 1.12 / Math.sin(Math.min(vertical, horizontal));
    const from = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target)), to = new THREE.Spherical().setFromVector3(direction.clone().setLength(distance));
    to.theta = from.theta + Math.atan2(Math.sin(to.theta - from.theta), Math.cos(to.theta - from.theta));
    flight = { start: performance.now(), length: animate && !calm.matches ? 650 : 0, from, to, center: center.clone(), origin: controls.target.clone() };
    if (!flight.length) advance(flight.start);
  }
  function advance(now) {
    const { start, length, from, to, center, origin } = flight, t = length ? clamp((now - start) / length, 0, 1) : 1, k = t < .5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    const mix = key => from[key] + (to[key] - from[key]) * k;
    controls.target.lerpVectors(origin, center, k);
    camera.position.setFromSphericalCoords(mix('radius'), mix('phi'), mix('theta')).add(controls.target); dirty = true;
    if (t === 1) flight = null;
  }
  function setView(direction, animate) {
    const b = state.box; viewDirection.set(...direction).normalize();
    fittedDimensions = [b.w, b.h, b.d].join(',');
    target.set(0, b.h / 2, -b.d / 2);
    fly(target, viewDirection, Math.hypot(b.w, b.h, b.d) / 2 + Math.max(0, ...state.ports.map(p => p.shift)), animate);
  }
  function setRoomView() {
    const r = state.room, a = r.turn * Math.PI / 180, dx = r.w / 2 - r.x, dz = r.l / 2 - r.z, turned = (x, y, z) => new THREE.Vector3(x * Math.cos(a) - z * Math.sin(a), y, x * Math.sin(a) + z * Math.cos(a));
    fly(turned(dx, r.h / 2 - r.y, dz).add(new THREE.Vector3(0, 0, -state.box.d / 2)), turned(.75, .75, 1), Math.hypot(r.w, r.h, r.l) / 2, true);
  }
  function buildViews() {
    const v = $('views');
    for (const [name, dir] of [['Iso', [1, .55, 1]], ['Front', [0, 0, 1]], ['Back', [0, 0, -1]], ['Left', [-1, 0, 0]], ['Right', [1, 0, 0]], ['Top', [0, 1, .0001]]])
      button(v, name, () => setView(dir, true));
    const room = button(v, 'Room', setRoomView); room.id = 'roomView'; room.hidden = true;
    setView([1, .55, 1]);
  }
  const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(); let down = null;
  canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; flight = null; });
  canvas.addEventListener('wheel', () => { flight = null; }, { passive: true });
  canvas.addEventListener('pointerup', e => {
    if (!picking || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const rect = canvas.getBoundingClientRect(); pointer.set((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
    ray.setFromCamera(pointer, camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), selected === 'Port' ? state.box.d : 0), hit = new THREE.Vector3();
    if (state.mesh) {
      const hits = ray.intersectObjects(model.children, false).filter(h => h.object.geometry === state.mesh);
      if (!hits.length) { $('hint').textContent = 'Click the enclosure mesh to place the selection.'; return; }
      const faceZ = selected === 'Port' ? -state.box.d : 0;
      hits.sort((a, b) => Math.abs(a.point.z - faceZ) - Math.abs(b.point.z - faceZ)); hit.copy(hits[0].point);
    } else if (!ray.ray.intersectPlane(plane, hit)) return;
    const b = state.box; if (Math.abs(hit.x) > b.w / 2 || hit.y < 0 || hit.y > b.h) return;
    const obj = selected === 'Port' ? state.port : state.speakers[+selected]; obj.x = hit.x; obj.h = hit.y;
    picking = false; refreshMoved();
  });
  addEventListener('keydown', e => {
    if (e.key === 'Escape' && picking) {
      picking = false; refresh(); return;
    }
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName || '')) return;
    // Moves the position target; left and right follow Center X, which increases to the right in the front view.
    const delta = e.shiftKey ? 5 : e.altKey ? .5 : 1, p = selected === 'Port' ? state.port : state.speakers[+selected];
    const moves = {
      ArrowUp: () => p.h += delta, ArrowDown: () => p.h -= delta,
      ArrowLeft: () => p.x -= delta, ArrowRight: () => p.x += delta
    };
    if (moves[e.key]) { e.preventDefault(); moves[e.key](); refreshMoved(); }
  });
  function resize() {
    const r = canvas.parentElement.getBoundingClientRect(); renderer.setSize(r.width, r.height, false);
    camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); dirty = true;
  }
  new ResizeObserver(resize).observe(canvas.parentElement);
  controls.addEventListener('change', () => dirty = true);
  function loop() {
    requestAnimationFrame(loop); if (flight) advance(performance.now()); controls.update();
    if (state.room.on && roomFade < 1) {
      roomFade = calm.matches ? 1 : Math.min(1, roomFade + .05); dirty = true;
      for (const m of [plaster, floorMat, ceilingMat]) m.opacity = roomFade;
      roomLineMat.opacity = roomFade * .22; gapMat.opacity = dotMat.opacity = roomFade;
    }
    if (dirty) {
      const stencil = renderer.state.buffers.stencil;
      stencil.setMask(0xff); renderer.clear();
      const meshes = []; model.traverse(o => { if (o.isMesh) meshes.push(o); });
      const groups = [['cabinet', 0xb8c3c6], ...state.ports.map((p, k) => ['port' + k, p.color]), ...state.speakers.map((s, k) => ['speaker' + k, s.color]), ...state.areas.map((a, k) => ['area' + k, 0x5c666a])];
      caps.forEach(c => c.userData.show = c.visible);
      caps.forEach((cap, i) => {
        if (!cap.userData.show) return;
        for (const [name, color] of groups) {
          meshes.forEach(m => m.visible = (m.userData.group || 'cabinet') === name);
          stencil.setMask(0xff); renderer.clearStencil();
          camera.layers.mask = 5; scene.overrideMaterial = sectionMats[i]; renderer.render(scene, camera);
          scene.overrideMaterial = null;
          caps.forEach((c, j) => c.visible = j === i);
          cap.material.color.copy(linear(color)); camera.layers.mask = 8; renderer.render(scene, camera);
        }
      });
      meshes.forEach(m => m.visible = true); caps.forEach(c => c.visible = c.userData.show);
      camera.layers.mask = 3; renderer.render(scene, camera); placeGapLabels(); dirty = false;
    }
  }
  buildFileButtons();
  rebuildInputs(); resize(); buildViews(); refresh(); loop();
})();