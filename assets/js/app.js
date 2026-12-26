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
    room: { on: false, w: 4000, l: 5000, h: 2400, x: 1200, z: 600, y: 500, turn: 0, absorb: 10 },
    /* Obstructions in the room, described at newItem. */
    furniture: [],
    slice: { x: { on: false, v: 0, flip: false }, h: { on: false, v: 211, flip: false }, d: { on: false, v: 113, flip: false } },
    areas: [{ name: 'Amp plate', face: 'Back', u: 0, v: 204.5, w: 155, h: 155, depth: 0 }],
    target: 50, flareCount: 2, simulation: SPM.simulation.defaults(), mesh: null, meshName: '', meshScale: 1, meshRot: { x: 0, y: 0, z: 0 }, meshPos: { x: 0, y: 0, z: 0 }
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
    if (obj === room) range = ({ w: [2000, 10000, 10], l: [2000, 10000, 10], h: [2000, 4000, 10], x: [0, room.w, 5], z: [0, room.l, 5], y: [0, 1500, 5], turn: [-180, 180, 1], absorb: [0, 95, 1] })[key];
    if (state.furniture.includes(obj)) range = ({ w: [50, 3000, 10], l: [50, 3000, 10], h: [10, room.h, 10], x: [0, room.w, 10], z: [0, room.l, 10], y: [0, room.h, 10], absorb: [0, 95, 1] })[key];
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
  let roomInputs = {}, itemInputs = [], soundButton = null;
  function buildRoom() {
    const p = clear('room'), r = state.room;
    roomInputs = {}; itemInputs = [];
    const toggle = check(p, 'Place the speaker in a room', r.on, v => {
      r.on = v; buildRoom().focus();
      if (!v) setView([viewDirection.x, viewDirection.y, viewDirection.z], true); // the camera may be framing the room
    });
    soundButton = null;
    if (!r.on) { note(p, 'Off: the speaker stands in open air and no wall affects the results.'); return toggle; }
    soundButton = viewButton(p, 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11', () => { sound.on = !sound.on; if (sound.on) flow.on = false; refresh(); if (sound.on) setRoomView(); });
    showViewButtons();
    p.append(node('h3', '', 'Room size'));
    numeric(p, 'Width (mm)', r, 'w', 500, 20000); numeric(p, 'Length (mm)', r, 'l', 500, 20000); numeric(p, 'Height (mm)', r, 'h', 500, 20000);
    numeric(p, 'Wall absorption (%)', r, 'absorb', 0, 95);
    p.append(node('h3', '', 'Speaker location'));
    roomInputs = { x: numeric(p, 'From left wall (mm)', r, 'x', 0), z: numeric(p, 'From wall behind (mm)', r, 'z', 0) };
    numeric(p, 'Base above floor (mm)', r, 'y', 0); numeric(p, 'Rotation (°)', r, 'turn', -180, 180);
    p.append(node('h3', '', 'Obstructions')); const kinds = node('div', 'buttons'); p.append(kinds);
    for (const kind of Object.keys(itemKinds)) button(kinds, '+ ' + kind, () => { addItem(kind); buildRoom(); refresh(); });
    state.furniture.forEach((f, i) => {
      const card = node('div', 'card'); p.append(card); textField(card, 'Name', f, 'name');
      numeric(card, 'Width (mm)', f, 'w', 1); numeric(card, 'Length (mm)', f, 'l', 1); itemInputs.push(['h', numeric(card, 'Height (mm)', f, 'h', 1)],
        ['w', numeric(card, 'From left wall (mm)', f, 'x', 0)], ['l', numeric(card, 'From wall behind (mm)', f, 'z', 0)], ['h', numeric(card, 'Base above floor (mm)', f, 'y', 0)]); numeric(card, 'Absorption (%)', f, 'absorb', 0, 95);
      button(card, 'Remove obstruction', () => { state.furniture.splice(i, 1); buildRoom(); refresh(); });
    });
    notes(p, 'room', ['Wall distances are to the center of the cabinet. Left and right are as seen by a listener facing the front of the speaker. Length runs from the wall behind the speaker to the wall it faces.',
      'Positive rotation turns the front toward the right wall. The port exits toward the wall behind.',
      'Obstructions are solid boxes aligned with the walls, measured to their center. Width runs across the room and length away from the wall behind the speaker. A table is its top only; its legs are just drawn. Absorption is the share of sound energy a surface takes in: bare walls and wood are near 5–10%, upholstery near 40%. Bass is absorbed less than these typical values.']);
    return toggle;
  }
  /* Adds an obstruction at the free spot nearest the middle of the room, turned a quarter if only that fits. */
  function addItem(kind) {
    const r = state.room, f = { ...newItem(), name: kind, ...itemKinds[kind] }; let n = 1; while (state.furniture.some(o => o.name === f.name)) f.name = kind + ' ' + ++n;
    f.w = Math.min(f.w, r.w); f.l = Math.min(f.l, r.l); f.h = Math.min(f.h, r.h); f.y = Math.min(f.y, r.h - f.h);
    const spots = []; for (const [w, l] of [[f.w, f.l], [f.l, f.w]]) if (w <= r.w && l <= r.l) for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) spots.push({ w, l, x: w / 2 + Math.round((r.w - w) * i / 20), z: l / 2 + Math.round((r.l - l) * j / 20) });
    const off = q => Math.hypot(q.x - r.w / 2, q.z - r.l / 2), free = q => itemGap({ ...f, ...q }) >= 50 && state.furniture.every(o => Math.abs(o.x - q.x) >= (o.w + q.w) / 2 || Math.abs(o.z - q.z) >= (o.l + q.l) / 2);
    spots.sort((a, b) => (a.w !== f.w) - (b.w !== f.w) || off(a) - off(b)); const spot = spots.find(free); Object.assign(f, spot || spots[0]);
    if (!spot) message('No free floor space for ' + f.name + '. Move or resize it.', true); state.furniture.push(f);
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
  const stateKeys = ['box', 'speakers', 'ports', 'activePort', 'room', 'furniture', 'slice', 'areas', 'target', 'flareCount', 'simulation', 'meshName', 'meshScale', 'meshRot', 'meshPos'];
  const limits = {
    box: { w: [0], h: [0], d: [0], t: [.1], opacity: [0, 1], goal: [0], meshVolume: [0] },
    speakers: { diam: [1], cone: [.1], rear: [1], exc: [0], depth: [0], outerDepth: [0] },
    ports: { r: [.1], rw: [1], rh: [1], thick: [.1], flare: [0], straight: [0], innerStraight: [0], angle: [-360, 360], radius: [.1], inside: [1], outside: [1] },
    room: { w: [500, 20000], l: [500, 20000], h: [500, 20000], x: [0], z: [0], y: [0], turn: [-180, 180], absorb: [0, 95] },
    furniture: { w: [1], l: [1], h: [1], x: [0], z: [0], y: [0], absorb: [0, 95] },
    areas: { v: [0], w: [1], h: [1], depth: [0] }, target: [.1], meshScale: [.000001], simulation: SPM.simulation.limits
  };
  const options = {
    speakers: { shape: ['Trapezoid', 'Two cylinders', 'Cylinder'] },
    ports: { section: ['Round', 'Rectangular'], dir: ['Down', 'Up', 'Left', 'Right'], shape: ['S-curve', 'Exponential', 'Linear'] },
    areas: { face: ['Back', 'Front', 'Left', 'Right', 'Top', 'Bottom'] }, flareCount: [0, 1, 2], simulation: SPM.simulation.options,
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
  /* Copies the parts of data that match the template, or throws naming the first problem. A null in the template is an optional number. */
  function conform(template, data, path, limit, option) {
    const fail = why => { throw Error(path + ' ' + why + '.'); };
    if (template === null) { if (data === null) return null; template = 0; }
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
    // Files saved before obstructions and wall absorption existed get the defaults.
    const saved = { furniture: [], ...file.state }; if (saved.room) saved.room = { absorb: defaults.room.absorb, ...saved.room }; defaults.furniture = [newItem()];
    // Files saved before the response workspace, or an earlier version of it, get its defaults.
    const fill = (base, data) => data && typeof data === 'object' ? { ...base, ...data } : data, sim = defaults.simulation; saved.simulation = 'simulation' in saved ? fill(sim, saved.simulation) : sim;
    if (saved.simulation) for (const k of ['air', 'driver', 'radiator', 'panel']) saved.simulation[k] = fill(sim[k], saved.simulation[k]);
    for (const k of stateKeys) next[k] = conform(defaults[k], saved[k], k, limits[k], options[k]);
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
    rebuildInputs(); response.buildInputs(); refresh();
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
      download(exportBuild(), 'application/json', 'speaker-build', 'json');
    }).className = 'active';
    bar.append(picker);
  }
  function download(text, type, name, extension) {
    const link = node('a'), url = URL.createObjectURL(new Blob([text], { type }));
    link.href = url; link.download = name + '-' + new Date().toISOString().slice(0, 10) + '.' + extension; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000); message('Exported ' + link.download);
  }
  /* The theme is a preference of this browser, not part of a build. No data-theme attribute means follow the system. */
  function buildThemeButtons() {
    const root = document.documentElement, bar = $('theme'), themes = ['system', 'light', 'dark'];
    const buttons = themes.map(theme => button(bar, theme[0].toUpperCase() + theme.slice(1), () => {
      if (theme === 'system') delete root.dataset.theme; else root.dataset.theme = theme;
      show(); tintRoom();
      if (theme === 'system') localStorage.removeItem('theme'); else localStorage.setItem('theme', theme);
    }));
    const show = () => buttons.forEach((b, i) => { const on = themes[i] === (root.dataset.theme || 'system'); b.className = on ? 'active' : ''; b.setAttribute('aria-pressed', String(on)); });
    show();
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
  /* Extra air mass where a flare widens. A rectangular flare counts as a round one of equal area, an approximation. */
  function boreInertia(s, ds, p) { return ds > 0 ? SPM.port.flareInertia((radiusAt(s + ds, p) - radiusAt(s, p)) / p.r * Math.sqrt(throatArea(p) / Math.PI) / ds) : 1; }
  function effective(p = state.port) {
    const L = portLength(p), n = Math.max(1, Math.min(4000, Math.ceil(L / .5))), ds = L / n, [ki, ko] = mouthScale(p);
    let sum = 0; for (let i = 0; i < n; i++)sum += ds * (p.r / radiusAt((i + .5) * ds, p)) ** 2 * boreInertia(i * ds, ds, p);
    // An end correction δ·m at mouth area A_t·m² equals δ/m at throat area.
    return sum + endLength(p, false) / ki + endLength(p, outsideFlanged(p)) / ko + roomEnd(p);
  }
  /* The port in metres for the response model, from the outside mouth inward: short uniform segments, which never straddle the end of a flare, and
     the end correction and area of each mouth. */
  function duct(p) {
    const middle = portLength(p) - 2 * p.flare, A = throatArea(p) / 1e6, [ki, ko] = mouthScale(p), edge = isRect(p) ? 2 * (p.rw + p.rh) : 2 * Math.PI * p.r;
    const cut = (from, length, n) => Array.from({ length: n }, (_, i) => { const ds = length / n, k = radiusAt(from + (i + .5) * ds, p) / p.r; return { length: ds / 1000, area: A * k * k, perimeter: edge * k / 1000, inertia: boreInertia(from + i * ds, ds, p) }; });
    const flare = p.flare > 0 ? 40 : 0, straight = cut(p.flare, middle, middle > 0 || !flare ? clamp(Math.ceil(middle / 4), 1, 40) : 0);
    return {
      segments: [...cut(0, p.flare, flare), ...straight, ...cut(p.flare + middle, p.flare, flare)], outerArea: A * ko * ko, innerArea: A * ki * ki,
      outerEnd: (endLength(p, outsideFlanged(p)) * ko + roomEnd(p) * ko ** 2) / 1000, innerEnd: endLength(p, false) * ki / 1000, flanged: outsideFlanged(p)
    };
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
  function fromRoom(q) {
    const r = state.room, a = r.turn * Math.PI / 180, x = q.x - r.x, z = q.z - r.z;
    return { x: x * Math.cos(a) - z * Math.sin(a), y: q.y - r.y, z: state.box.d / 2 - x * Math.sin(a) - z * Math.cos(a) };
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
  /* Obstructions are boxes aligned with the room: size w × l × h (across, along, up), centered at x from the left wall
     and z from the wall behind the speaker, with the underside y above the floor. absorb is in percent. */
  const newItem = () => ({ name: 'Box', w: 500, l: 500, h: 500, x: 500, z: 500, y: 0, absorb: 10 });
  const itemKinds = { Sofa: { w: 2000, l: 900, h: 800, absorb: 40 }, Table: { w: 1400, l: 800, h: 40, y: 710, absorb: 5 }, Bookcase: { w: 900, l: 300, h: 2000 }, Bed: { w: 1600, l: 2000, h: 500, absorb: 40 }, Box: {} };
  function itemBounds(f) { return { lo: [f.x - f.w / 2, f.y, f.z - f.l / 2], hi: [f.x + f.w / 2, f.y + f.h, f.z + f.l / 2] }; }
  function itemAt(q) { return state.furniture.find(f => { const { lo, hi } = itemBounds(f); return q.x > lo[0] && q.x < hi[0] && q.y > lo[1] && q.y < hi[1] && q.z > lo[2] && q.z < hi[2]; }); }
  /* Distance between the cabinet and an obstruction, -1 when they overlap. */
  function itemGap(f) {
    const { min, max } = cabinetBox(), { lo, hi } = itemBounds(f), base = state.room.y, rise = Math.max(lo[1] - base - max.y, base + min.y - hi[1]);
    const cabinet = [[min.x, min.z], [max.x, min.z], [max.x, max.z], [min.x, max.z]].map(([x, z]) => { const q = toRoom({ x, y: 0, z }); return [q.x, q.z]; });
    const item = [[lo[0], lo[2]], [hi[0], lo[2]], [hi[0], hi[2]], [lo[0], hi[2]]], a = state.room.turn * Math.PI / 180;
    const apart = Math.max(...[[1, 0], [0, 1], [Math.cos(a), -Math.sin(a)], [Math.sin(a), Math.cos(a)]].map(([x, z]) => {
      const [c, d] = [cabinet, item].map(points => points.map(p => p[0] * x + p[1] * z)); return Math.max(Math.min(...c) - Math.max(...d), Math.min(...d) - Math.max(...c));
    }));
    if (apart < -1e-6 && rise < -1e-6) return -1;
    const near = (from, to) => Math.min(...from.flatMap(p => to.map((q, i) => pointSegmentDistance(...p, ...q, ...to[(i + 1) % 4]))));
    return Math.hypot(apart < 0 ? 0 : Math.min(near(cabinet, item), near(item, cabinet)), Math.max(0, rise));
  }
  /* First surface straight out from the center of the outside mouth, along its axis: { gap, name }. */
  function mouthHit(p) {
    const r = state.room, a = r.turn * Math.PI / 180, q = toRoom(mouthPoint(p)), dx = -Math.sin(a), dz = -Math.cos(a);
    const reach = (d, pos, size) => Math.abs(d) < 1e-9 ? Infinity : (d < 0 ? -pos : size - pos) / d;
    let hit = { gap: Math.min(reach(dx, q.x, r.w), reach(dz, q.z, r.l)), name: 'wall' };
    for (const f of state.furniture) {
      const { lo, hi } = itemBounds(f); if (q.y <= lo[1] || q.y >= hi[1]) continue;
      let enter = 0, leave = Infinity;
      for (const [d, pos, from, to] of [[dx, q.x, lo[0], hi[0]], [dz, q.z, lo[2], hi[2]]]) {
        if (Math.abs(d) < 1e-9) { if (pos <= from || pos >= to) leave = -1; continue; }
        const one = (from - pos) / d, two = (to - pos) / d; enter = Math.max(enter, Math.min(one, two)); leave = Math.min(leave, Math.max(one, two));
      }
      if (enter < leave && enter < hit.gap) hit = { gap: enter, name: f.name };
    }
    return hit;
  }
  function mouthGap(p) { return mouthHit(p).gap; }
  /* Distances to the seven mirror images of a point in the nearest wall of each pair: one wall, two, then the corner. */
  function imageDistances(v) {
    const g = wallGaps(v), d = [Math.min(g.left, g.right), Math.min(g.behind, g.ahead), Math.min(g.floor, g.ceiling)];
    if (Math.min(...d) <= 0) return [];
    return [1, 2, 3, 4, 5, 6, 7].map(mask => 2 * Math.hypot(...d.filter((_, i) => mask & 1 << i)));
  }
  /* The same low-frequency image term for the finite faces of the obstructions that face the mouth: (1/8π²) ∬ h/r⁴ dS at
     distance h, a single reflection. An endless face gives 1/(4π · 2h), the wall's image. Per mm² of throat, in 1/mm. */
  function itemImages(v) {
    const q = toRoom(v), at = [q.x, q.y, q.z]; let sum = 0;
    for (const f of state.furniture) {
      const { lo, hi } = itemBounds(f);
      for (let k = 0; k < 3; k++) {
        const h = Math.max(lo[k] - at[k], at[k] - hi[k]); if (h <= 0) continue;
        const [i, j] = [0, 1, 2].filter(n => n !== k), corner = (a, b) => {
          const s = Math.hypot(a, h), t = Math.hypot(b, h); return (a / s * Math.atan(b / s) + b / t * Math.atan(a / t)) / (2 * h);
        };
        const a0 = lo[i] - at[i], a1 = hi[i] - at[i], b0 = lo[j] - at[j], b1 = hi[j] - at[j];
        sum += corner(a1, b1) - corner(a0, b1) - corner(a1, b0) + corner(a0, b0);
      }
    }
    return sum / (8 * Math.PI ** 2);
  }
  /* Extra effective length at throat area from the outside mouth's images. In the low-frequency limit a mouth of
     volume flow U adds pressure ρU'/(4πR) at distance R, so each image adds A_mouth/(4πR), or A_throat/(4πR) here. */
  function roomEnd(p) {
    if (!state.room.on) return 0;
    return throatArea(p) * (imageDistances(mouthPoint(p)).reduce((sum, R) => sum + 1 / (4 * Math.PI * R), 0) + itemImages(mouthPoint(p)));
  }
  function roomError() {
    for (const [wall, { gap }] of Object.entries(cabinetGaps())) if (gap < -1e-6) return 'The cabinet passes through the ' + wallNames[wall] + '. Move it or enlarge the room.';
    for (const f of state.furniture) {
      const { lo, hi } = itemBounds(f), size = [state.room.w, state.room.h, state.room.l]; if (lo.some(x => x < -1e-6) || hi.some((x, k) => x > size[k] + 1e-6)) return f.name + ' reaches outside the room. Move it or make it smaller.';
      if (itemGap(f) < 0) return 'The cabinet passes through ' + f.name + '. Move one of them.';
    }
    for (const p of state.ports) if (mouthGap(p) <= 0 || outline(0, p, 24).some(v => Math.min(...Object.values(wallGaps(v))) <= 0 || itemAt(toRoom(v))))
      return p.name + ': the outside mouth touches or passes through a wall or obstruction.';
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

  /* Finite-volume grid of the room's air, in metres. Cell boundaries follow the faces of the obstructions; one thinner
     than half a cell, such as a tabletop, becomes a closed layer between two cells. The arrays have a spare layer at each end:
     link[k] is face area over center distance toward the next cell along axis k (0 where closed), volume is the cell's
     air and loss its absorbing area, weighted by the surface admittance. */
  const airSpeed = 343, airDensity = 1.2;
  function roomGrid(target, withCabinet) {
    const r = state.room, size = [r.w / 1000, r.h / 1000, r.l / 1000], boxes = state.furniture.map(f => { const { lo, hi } = itemBounds(f); return { lo: lo.map(x => x / 1000), hi: hi.map(x => x / 1000), beta: admittance(f.absorb) }; });
    const axes = size.map((L, k) => {
      const cuts = [0]; for (const x of boxes.flatMap(b => b.hi[k] - b.lo[k] < target / 2 ? [(b.lo[k] + b.hi[k]) / 2] : [b.lo[k], b.hi[k]]).sort((a, b) => a - b))
        if (x - cuts[cuts.length - 1] >= target / 2 && L - x >= target / 2) cuts.push(x);
      const edge = [0];[...cuts.slice(1), L].forEach((to, i) => { const from = cuts[i], n = Math.max(1, Math.round((to - from) / target)); for (let j = 1; j <= n; j++) edge.push(from + (to - from) * j / n); });
      const d = edge.slice(1).map((x, i) => x - edge[i]), center = d.map((x, i) => edge[i] + x / 2);
      return { edge, d, center, n: d.length, nearest: x => edge.reduce((best, e, i) => Math.abs(e - x) < Math.abs(edge[best] - x) ? i : best, 0) };
    });
    const [nx, ny, nz] = axes.map(a => a.n), stride = [1, nx, nx * ny], start = nx * ny, end = start + nx * ny * nz, make = () => new Float32Array(end + start);
    const at = (i, j, k) => start + i + nx * (j + ny * k), solid = new Uint8Array(end + start), owner = new Float32Array(end + start), link = [make(), make(), make()], volume = make(), loss = make();
    const layers = [];
    for (const b of boxes) {
      const from = axes.map((a, k) => a.nearest(b.lo[k])), to = axes.map((a, k) => a.nearest(b.hi[k])), thin = [0, 1, 2].filter(k => from[k] === to[k]);
      if (thin.length === 1) layers.push({ axis: thin[0], from, to, beta: b.beta });
      if (!thin.length) for (let k = from[2]; k < to[2]; k++) for (let j = from[1]; j < to[1]; j++) for (let i = from[0]; i < to[0]; i++) { const n = at(i, j, k); solid[n] = 1; owner[n] = b.beta; }
    }
    const walls = admittance(r.absorb), box = withCabinet && cabinetBox();
    const area = (axis, i, j, k) => [axes[1].d[j] * axes[2].d[k], axes[0].d[i] * axes[2].d[k], axes[0].d[i] * axes[1].d[j]][axis];
    const cells = visit => { for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) visit(i, j, k, at(i, j, k)); };
    if (box) cells((i, j, k, n) => { if (box.containsPoint(fromRoom({ x: axes[0].center[i] * 1000, y: axes[1].center[j] * 1000, z: axes[2].center[k] * 1000 }))) { solid[n] = 1; owner[n] = 0; } });
    cells((i, j, k, n) => {
      const place = [i, j, k]; if (!solid[n]) volume[n] = axes[0].d[i] * axes[1].d[j] * axes[2].d[k];
      for (let axis = 0; axis < 3; axis++) {
        const a = axes[axis], c = place[axis], A = area(axis, i, j, k), next = n + stride[axis];
        if (c === 0 && !solid[n]) loss[n] += A * walls;
        if (c === a.n - 1) { if (!solid[n]) loss[n] += A * walls; continue; }
        if (!solid[n] && !solid[next]) link[axis][n] = A / (a.center[c + 1] - a.center[c]);
        else if (!solid[n]) loss[n] += A * owner[next]; else if (!solid[next]) loss[next] += A * owner[n];
      }
    });
    const lined = new Set();
    for (const { axis, from, to, beta } of layers) {
      const edge = from[axis], wall = edge === 0 || edge === axes[axis].n, lo = [...from], hi = [...to]; lo[axis] = Math.max(0, edge - 1); hi[axis] = lo[axis] + 1;
      for (let k = lo[2]; k < hi[2]; k++) for (let j = lo[1]; j < hi[1]; j++) for (let i = lo[0]; i < hi[0]; i++) {
        const n = at(i, j, k);
        if (wall) { // a layer on a room surface, such as a rug, takes that surface's place
          const face = n * 6 + axis * 2 + +(edge > 0); if (!solid[n] && !lined.has(face)) { lined.add(face); loss[n] += area(axis, i, j, k) * (beta - walls); } continue;
        }
        if (!link[axis][n]) continue;
        link[axis][n] = 0; const A = area(axis, i, j, k) * beta; loss[n] += A; loss[n + stride[axis]] += A;
      }
    }
    // Twice the largest diagonal bounds the fastest vibration the grid can hold, (ω/c)².
    let stiffest = 0; const diagonal = new Float32Array(end + start);
    for (let n = start; n < end; n++) if (volume[n]) {
      let sum = 0; for (let axis = 0; axis < 3; axis++) sum += link[axis][n] + link[axis][n - stride[axis]];
      diagonal[n] = sum / volume[n]; stiffest = Math.max(stiffest, 2 * diagonal[n]);
    }
    return { axes, stride, start, end, solid, link, volume, loss, diagonal, stiffest, at };
  }
  /* Real surface admittance (relative to air) whose absorption in a diffuse field equals the entered percentage. */
  function admittance(percent) {
    const absorbed = b => b ? 8 * b * (1 - 2 * b * Math.log((1 + b) / b) + b / (1 + b)) : 0;
    let lo = 0, hi = .63; for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (absorbed(mid) < percent / 100) lo = mid; else hi = mid; } return hi < 1e-9 ? 0 : hi;
  }
  /* Two nearest cells and the weight of the second, for a position along one grid axis. */
  function between(axis, x) {
    const c = axis.center; if (x <= c[0]) return [0, 0, 0]; if (x >= c[axis.n - 1]) return [axis.n - 1, axis.n - 1, 0];
    let i = 0; while (c[i + 1] < x) i++; return [i, i + 1, (x - c[i]) / (c[i + 1] - c[i])];
  }
  /* Field value at a point in metres, from the open cells around it. */
  function sampleRoom(g, field, x, y, z) {
    const [a, b, c] = [x, y, z].map((v, k) => between(g.axes[k], v)); let sum = 0, weight = 0;
    for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) {
      const n = g.at(a[i], b[j], c[k]), w = (i ? a[2] : 1 - a[2]) * (j ? b[2] : 1 - b[2]) * (k ? c[2] : 1 - c[2]); if (g.volume[n]) { sum += w * field[n]; weight += w; }
    }
    return weight ? sum / weight : 0;
  }
  /* Eigenvalues and vectors (columns) of a small symmetric matrix, by Jacobi rotations. */
  function symmetricEigen(A) {
    const n = A.length, V = A.map((_, i) => A.map((_, j) => +(i === j)));
    for (let sweep = 0; sweep < 30; sweep++) {
      let off = 0, all = 0; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { all += A[i][j] ** 2; if (i !== j) off += A[i][j] ** 2; } if (off <= 1e-24 * all) break;
      for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) {
        if (!A[p][q]) continue;
        const h = (A[q][q] - A[p][p]) / (2 * A[p][q]), t = (h < 0 ? -1 : 1) / (Math.abs(h) + Math.hypot(h, 1)), c = 1 / Math.hypot(t, 1), s = t * c;
        for (const M of [A, V]) for (let i = 0; i < n; i++) { const x = M[i][p], y = M[i][q]; M[i][p] = c * x - s * y; M[i][q] = s * x + c * y; }
        for (let i = 0; i < n; i++) { const x = A[p][i], y = A[q][i]; A[p][i] = c * x - s * y; A[q][i] = s * x + c * y; }
      }
    }
    return { values: A.map((row, i) => row[i]), vectors: V };
  }
  /* Modes of the room with its obstructions, all surfaces rigid. The empty room's modes are refined by Chebyshev-filtered
     subspace iteration on the grid. Each frequency is the empty mode it most resembles times the ratio of the two grid results,
     which cancels most of the grid's own error. Covers modes up to the limit in Hz, or the 30 lowest. */
  function furnishedModes(limit) {
    const r = state.room, size = [r.w, r.h, r.l].map(x => x / 1000), g = roomGrid(Math.max(.05, Math.cbrt(size[0] * size[1] * size[2] / 6000)), false), { start, end, stride, volume } = g;
    const most = size.map(L => Math.ceil(2 * L * limit / airSpeed) + 2), list = [];
    for (let x = 0; x <= most[0]; x++) for (let y = 0; y <= most[1]; y++) for (let z = 0; z <= most[2]; z++) list.push({ n: [x, y, z], f: airSpeed / 2 * Math.hypot(x / size[0], y / size[1], z / size[2]) });
    list.sort((a, b) => a.f - b.f); const wanted = Math.min(31, list.filter(m => m.f <= limit).length), basis = list.slice(0, wanted + 6), m = basis.length, root = volume.map(Math.sqrt);
    const cosines = basis.map(({ n }) => g.axes.map((a, k) => a.center.map(x => Math.cos(Math.PI * n[k] * x / size[k])))), [ax, ay, az] = g.axes;
    let X = basis.map((_, i) => { const v = new Float64Array(end + start), [cx, cy, cz] = cosines[i]; for (let c = 0; c < az.n; c++) for (let b = 0; b < ay.n; b++) for (let a = 0; a < ax.n; a++) { const n = g.at(a, b, c); v[n] = root[n] * cx[a] * cy[b] * cz[c]; } return v; });
    const empty = basis.map((_, i) => { // the same grid's value for the empty room
      let up = 0, down = 1; g.axes.forEach((a, k) => { let s = 0, t = 0; const v = cosines[i][k]; for (let j = 0; j < a.n; j++) { t += a.d[j] * v[j] ** 2; if (j) s += (v[j] - v[j - 1]) ** 2 / (a.center[j] - a.center[j - 1]); } up += s / t; down *= t; }); return up;
    });
    const scaled = g.link.map((link, k) => { const s = new Float64Array(end + start); for (let n = start; n < end; n++) if (link[n]) s[n] = link[n] / (root[n] * root[n + stride[k]]); return s; });
    const [sx, sy, sz] = scaled, [, dy, dz] = stride, diagonal = Float64Array.from(g.diagonal), dot = (a, b) => { let s = 0; for (let n = start; n < end; n++) s += a[n] * b[n]; return s; };
    const apply = (x, out) => { for (let n = start; n < end; n++) out[n] = diagonal[n] * x[n] - sx[n] * x[n + 1] - sx[n - 1] * x[n - 1] - sy[n] * x[n + dy] - sy[n - dy] * x[n - dy] - sz[n] * x[n + dz] - sz[n - dz] * x[n - dz]; return out; };
    const original = X.map(v => { const s = Math.sqrt(dot(v, v)), u = v.slice(); for (let n = start; n < end; n++) u[n] /= s; return u; });
    const low = Math.max(...empty) * 1.05, half = (g.stiffest - low) / 2, middle = (g.stiffest + low) / 2, work = new Float64Array(end + start); let values = empty;
    for (let round = 0; round < 12; round++) {
      X = X.map(x => {
        let sigma = -half / middle; const first = sigma; let y = apply(x, new Float64Array(end + start)); for (let n = start; n < end; n++) y[n] = (y[n] - middle * x[n]) * sigma / half;
        for (let i = 1; i < 30; i++) {
          const next = 1 / (2 / first - sigma), a = 2 * next / half, b = sigma * next; apply(y, work);
          for (let n = start; n < end; n++) { const v = (work[n] - middle * y[n]) * a - b * x[n]; x[n] = y[n]; y[n] = v; } sigma = next;
        }
        return y;
      });
      for (let i = 0; i < m; i++) for (let pass = 0; pass < 2; pass++) { // Gram–Schmidt, repeated for accuracy
        for (let j = 0; j < i; j++) { const s = dot(X[i], X[j]); for (let n = start; n < end; n++) X[i][n] -= s * X[j][n]; }
        const s = 1 / Math.sqrt(dot(X[i], X[i])); for (let n = start; n < end; n++) X[i][n] *= s;
      }
      const AX = X.map(x => apply(x, new Float64Array(end + start))), H = X.map((x, i) => X.map((_, j) => j < i ? 0 : dot(x, AX[j]))); H.forEach((row, i) => row.forEach((_, j) => { if (j < i) row[j] = H[j][i]; }));
      const { values: found, vectors } = symmetricEigen(H), order = found.map((_, i) => i).sort((a, b) => found[a] - found[b]);
      X = order.map(c => { const v = new Float64Array(end + start); for (let j = 0; j < m; j++) { const w = vectors[j][c], x = X[j]; for (let n = start; n < end; n++) v[n] += w * x[n]; } return v; });
      const sorted = order.map(i => Math.max(0, found[i])), settled = sorted.slice(0, wanted).every((v, i) => Math.abs(v - values[i]) <= 2e-5 * low); values = sorted; if (settled) break;
    }
    const modes = X.slice(1, wanted).map((x, i) => {
      const alike = original.map(o => Math.abs(dot(o, x))); let best = 1; for (let j = 2; j < m; j++) if (alike[j] > alike[best]) best = j;
      const field = new Float32Array(end + start); let peak = 0; for (let n = start; n < end; n++) if (root[n]) { field[n] = x[n] / root[n]; peak = Math.max(peak, Math.abs(field[n])); }
      return { f: basis[best].f * Math.sqrt(values[i + 1] / empty[best]), n: basis[best].n, alike, field, peak };
    }).filter(mode => mode.f > 1); // each sealed-off part of the room adds a uniform pressure at 0 Hz, which is not a mode
    const axial = k => { const j = basis.findIndex(b => b.n.every((v, i) => v === +(i === k))); return j > 0 && j < wanted && modes.length ? modes.reduce((a, b) => b.alike[j] > a.alike[j] ? b : a).f : NaN; };
    return { grid: g, modes, top: wanted === 31 ? basis[30].f : limit, axial: [0, 1, 2].map(axial) };
  }
  /* Keeps the last result, because the solve takes a noticeable moment; live edits only reuse it. Null when not available. */
  let modeCache = null;
  function roomModes(frequency, live) {
    const { w, h, l } = state.room, key = JSON.stringify([w, h, l, state.furniture.map(({ name, absorb, ...box }) => box)]), need = 1.1 * Math.max(...[w, h, l].map(L => airSpeed * 500 / L), Number.isFinite(frequency) ? frequency : 0);
    if (modeCache?.key === key && modeCache.need >= need) return modeCache.result;
    if (live === true) return null;
    modeCache = { key, need: 1.1 * need, result: furnishedModes(1.1 * need) }; return modeCache.result;
  }
  /* Volume taken up by the obstructions in mm³, with overlaps counted once. */
  function itemVolume() {
    const boxes = state.furniture.map(itemBounds), cuts = [0, 1, 2].map(k => [...new Set(boxes.flatMap(b => [b.lo[k], b.hi[k]]))].sort((a, b) => a - b)); let sum = 0;
    for (let i = 0; i + 1 < cuts[0].length; i++) for (let j = 0; j + 1 < cuts[1].length; j++) for (let k = 0; k + 1 < cuts[2].length; k++) {
      const at = [i, j, k], from = at.map((c, n) => cuts[n][c]), to = at.map((c, n) => cuts[n][c + 1]);
      if (boxes.some(b => from.every((x, n) => x >= b.lo[n] && to[n] <= b.hi[n]))) sum += (to[0] - from[0]) * (to[1] - from[1]) * (to[2] - from[2]);
    }
    return sum;
  }
  /* Sabine estimate in seconds. Surfaces are taken as fully exposed, apart from the underside of an obstruction on the floor and the floor below it. */
  function decayTime() {
    const r = state.room; let area = 2 * (r.w * r.l + r.w * r.h + r.l * r.h) * r.absorb;
    for (const f of state.furniture) { const base = f.w * f.l; area += (2 * (f.w + f.l) * f.h + base) * f.absorb + base * (f.y > 0 ? f.absorb : -r.absorb); }
    return .161 * (r.w * r.l * r.h - itemVolume()) / 1000 / (area / 100);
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
     hatch are done once per part (cabinet, port, each speaker's recess and driver) so each cut face takes that part's color. */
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
  const coneMat = material(0x3b4449, 1, .42, .45), capMat = material(0x465157, 1, .26, .55), rubberMat = material(0x1b1f21, 1, .6), frameMat = material(0x4a5357, 1, .3, .8);
  const plateMat = material(0x343b3f, 1, .5, .55);
  /* One material per colored item (port or speaker), kept across redraws. */
  const colorMats = new WeakMap();
  function colorMat(item) { let m = colorMats.get(item); if (!m) { m = material(item.color, 1, .42, .05); colorMats.set(item, m); } m.color.copy(linear(item.color)); return m; }
  const model = new THREE.Group(); scene.add(model);
  const world = (x, h, d) => new THREE.Vector3(x, h, -d);
  const physical = v => new THREE.Vector3(v.x, v.y, -v.z);
  const coneParts = []; // the moving parts of the drawn drivers
  function wipe() { coneParts.length = 0; while (model.children.length) { const child = model.children[0]; model.remove(child); child.traverse(o => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); } }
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
    // See-through while the airflow is shown.
    const mat = colorMat(port); mat.opacity = flow.on ? .28 : 1; mat.transparent = flow.on; mat.depthWrite = !flow.on;
    add(g, mat, undefined, 'port' + index);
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
    const lathe = (profile, mat, layer, group = 'speaker' + i) => {
      const mesh = add(new THREE.LatheGeometry(profile.map(([r, d]) => new THREE.Vector2(r, d)), 96), mat, undefined, group);
      mesh.rotation.x = -Math.PI / 2; mesh.position.set(s.x, s.h, 0); mesh.layers.set(layer); return mesh;
    };
    // Display-only driver as [radius, depth] outlines that share their end points. Depth is positive into the cabinet; everything stays within the opening radius R.
    const R = speakerRadius(s, 0), cone = Math.min(s.cone / 2, R * .95), step = s.shape === 'Two cylinders' && s.outerDepth > 0 ? s.outerDepth : Infinity;
    const dish = Math.min(cone * .42, s.depth * .5, step), curve = (n, at) => Array.from({ length: n + 1 }, (_, k) => at(k / n));
    const cap = curve(12, t => [cone * .3 * t, dish - cone * .1 * (1 - t * t)]), body = curve(16, t => [cone * (.3 + .56 * t), dish * (1 - t ** 1.25)]);
    const roller = curve(16, t => [cone * (.93 - .07 * Math.cos(t * Math.PI)), -cone * .08 * Math.sin(t * Math.PI)]);
    const frame = [[cone, 0], [cone, -2.2], [R - .6, -2.2], [R, -1.6], [R, 0]];
    const moving = [lathe(roller, rubberMat, 1)];
    for (const mesh of [lathe(cap, capMat, 1), lathe(body, coneMat, 1)]) coneParts.push({ speaker: s, mesh });
    lathe(frame, frameMat, 1); lathe(speakerProfile(s).slice(1), colorMat(s), 1);
    // Closed solids, only sectioned: the driver as a thin skin, and the rest of the recess behind it.
    const front = [...cap, ...body.slice(1), ...roller.slice(1)], skin = Math.min(1 + cone * .02, s.depth * .25), back = front.map(([r, d]) => [r, d + skin]);
    moving.push(lathe([...front, ...frame.slice(1), ...back.slice().reverse()], frameMat, 2, 'driver' + i), lathe([...back, ...speakerProfile(s).slice(1)], colorMat(s), 2));
    // These bend instead of moving as a whole: the cone's share of the travel falls to zero across the surround and stays zero on the fixed parts.
    const share = ([r]) => clamp((cone - r) / (cone * .14), 0, 1), still = n => Array(n).fill(0), shares = front.map(share);
    [roller.map(share), [...shares, ...still(frame.length - 1), ...shares.slice().reverse()], [...shares, ...still(speakerProfile(s).length - 1)]]
      .forEach((share, k) => coneParts.push({ speaker: s, mesh: moving[k], base: moving[k].geometry.getAttribute('position').array.slice(), share }));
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
    const theme = document.documentElement.dataset.theme, dark = theme ? theme === 'dark' : darkScheme.matches;
    const [walls, floor, ceiling] = dark ? [0x5a6163, 0x574a3e, 0x646a6b] : [0xd9d5cd, 0xa58d74, 0xe6e4df];
    plaster.color = linear(walls); floorMat.color = linear(floor); ceilingMat.color = linear(ceiling);
    roomLineMat.color = linear(dark ? 0xb4bfc2 : 0x6f7c80); dirty = true;
  }
  const roomLineMat = new THREE.LineBasicMaterial({ transparent: true, opacity: 0 }), gapMat = new THREE.LineBasicMaterial({ color: linear(0x2aa3c4), transparent: true, opacity: 0, depthTest: false, toneMapped: false });
  darkScheme.addEventListener('change', tintRoom); tintRoom();
  const standMat = new THREE.MeshStandardMaterial({ color: linear(0x24292b), roughness: .5, metalness: .6 });
  const dotMat = new THREE.MeshBasicMaterial({ color: linear(0x2aa3c4), transparent: true, depthTest: false, toneMapped: false });
  const itemMat = color => new THREE.MeshStandardMaterial({ color: linear(color), roughness: .75, transparent: true, opacity: 0, envMapIntensity: .7 }), hardMat = itemMat(0xa67c52), softMat = itemMat(0x71808f);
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
    for (const f of state.furniture) {
      const box = new THREE.BoxGeometry(f.w, f.h, f.l), mat = f.absorb >= 25 ? softMat : hardMat; part(new THREE.Mesh(box, mat), f.x, f.y + f.h / 2, f.z, inner);
      part(new THREE.LineSegments(new THREE.EdgesGeometry(box), roomLineMat), f.x, f.y + f.h / 2, f.z, inner);
      const leg = Math.min(50, f.w / 4, f.l / 4); // legs are display only
      if (f.y > 0) for (const i of [-1, 1]) for (const j of [-1, 1]) part(new THREE.Mesh(new THREE.BoxGeometry(leg, f.y, leg), mat), f.x + i * (f.w / 2 - leg), f.y / 2, f.z + j * (f.l / 2 - leg), inner);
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
    const r = canvas.getBoundingClientRect(), placed = [];
    for (const { label, at } of gapLabels) {
      const p = at.clone().project(camera); label.hidden = sound.on || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1; if (label.hidden) continue;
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
    [mrow(Le, mo('='), '<msubsup>' + mo('∫') + mn(0) + mi('L') + '</msubsup>', frac(mrow(mi('β'), thin, mi('d'), mi('s')), mrow(mi('m'), sup(paren(mi('s')), mn(2)))),
      mo('+'), frac(din, mIn), mo('+'), frac(dout, mOut), mo('+'), droom),
      'Effective length at throat area: bore integral along the centerline plus end corrections. m is the size of the bore relative to the throat (1 without flares). The room term is zero in open air.'],
    [mrow(mi('β'), mo('='), mn(1), mo('+'), frac(mi('x'), root(mrow(mn(1), mo('+'), mi('x')))), mo(','), gap, mi('x'), mo('='), frac(mn(1), mn(2)), sup(paren(frac(mrow(mi('d'), mi('R')), mrow(mi('d'), mi('s')))), mn(2))),
      'Extra air mass in a flare whose radius R widens along the port, because the air also moves sideways. Fitted to potential-flow solutions; 1 in a straight bore.'],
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
      'Air speed where the bore is m times the throat size; a flare slows the air by m².'],
    [mrow(mi('y'), mo('″'), mo('+'), sub(mi('ω'), mi('b')), mi('y'), mo('′'), mo('='), sup(sub(mi('ω'), mi('b')), mn(2)), paren(mi('x'), mo('−'), mi('y')), mo(','), gap, sub(mi('ω'), mi('b')), mo('='), mn(2), mi('π'), fb),
      'Airflow view: the volume x the cones push into the box and the volume y that has left the ports. The difference is the squeezed air that drives the ports.']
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
      'Air leaves through the band between the mouth edge (inner perimeter P) and the wall at gap g.'],
    [mrow(sub(mi('δ'), word('object')), mo('='), At, frac(mn(1), mrow(mn(8), sup(mi('π'), mn(2)))), '<msub>' + mo('∬') + mi('S') + '</msub>', frac(mi('h'), sup(mi('r'), mn(4))), mi('d'), mi('S')),
      'Extra effective length from each face S of an obstruction that faces the mouth, at distance h from its plane. An endless face gives the same as a wall.'],
    [mrow(mi('T'), mo('='), frac(mrow(mn('0.161'), mi('V')), mrow(mo('∑'), mi('S'), mi('α'))), mo(','), gap, sub(mi('f'), word('separate')), mo('='), mn(2000), root(frac(mi('T'), mi('V')))),
      'Sabine decay time and Schroeder frequency, in metres and seconds. α is the absorption of each surface S.']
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
  function showRoom(m, flows, live) {
    $('roomResults').hidden = !state.room.on; const c = clear('roomOut'); if (!state.room.on) return;
    const error = roomError(); if (error) { note(c, error, 'error'); return; }
    const r = state.room, many = state.ports.length > 1, gaps = cabinetGaps(), mm = v => fmt(Math.max(0, v), 0) + ' mm';
    c.append(node('h3', '', 'Cabinet to walls'));
    table(c, Object.keys(wallNames).map(wall => [wallNames[wall][0].toUpperCase() + wallNames[wall].slice(1), mm(gaps[wall].gap)]));
    if (state.furniture.length) { c.append(node('h3', '', 'Cabinet to obstructions')); table(c, state.furniture.map(f => [f.name, mm(itemGap(f))])); }
    c.append(node('h3', '', 'Port airflow'));
    state.ports.forEach((p, i) => {
      const { gap, name: surface } = mouthHit(p), k = mouthScale(p)[1], area = throatArea(p) * k * k, edge = (isRect(p) ? 2 * (p.rw + p.rh) : 2 * Math.PI * p.r) * k;
      const ratio = edge * gap / area, kind = ratio >= 4 ? 'ok' : ratio >= 1 ? 'warn' : 'bad', value = node('span', '', mm(gap)), name = many ? p.name + ': ' : '';
      value.append(pill(kind === 'ok' ? 'clear' : kind === 'warn' ? 'tight' : 'blocked', kind));
      const rows = [[name + 'Mouth to ' + surface, value], [name + 'Exit area ÷ mouth area', fmt(ratio, 1) + '×']];
      if (flows) rows.push([name + 'Air speed at the exit', fmt(flows[i] / (edge * gap / 1e6), 2) + ' m/s']);
      table(c, rows);
      if (kind === 'bad') note(c, p.name + ': the space to the ' + surface + ' is smaller than the mouth, which chokes the port. Move the speaker away.', 'error');
    });
    const modes = state.furniture.length ? roomModes(m.fb, live) : null, later = state.furniture.length > 0 && !modes, wait = 'Updates when the edit is finished';
    if (Number.isFinite(m.fb)) {
      const open = state.ports.reduce((sum, p, i) => sum + throatArea(p) / (m.ports[i].le - roomEnd(p)), 0), shift = m.fb * (1 - Math.sqrt(open / m.conductance));
      const mouth = toRoom(mouthPoint(state.port)), covered = modes && m.fb <= modes.top && modes.modes.length, mode = covered ? modes.modes.reduce((a, b) => Math.abs(b.f - m.fb) < Math.abs(a.f - m.fb) ? b : a) : nearestMode(m.fb), [nw, nh, nl] = mode.n;
      const strength = covered ? Math.abs(sampleRoom(modes.grid, mode.field, mouth.x / 1000, mouth.y / 1000, mouth.z / 1000)) / mode.peak : Math.abs(Math.cos(Math.PI * nw * mouth.x / r.w) * Math.cos(Math.PI * nh * mouth.y / r.h) * Math.cos(Math.PI * nl * mouth.z / r.l));
      c.append(node('h3', '', 'Around the tuning frequency'));
      table(c, [['Tuning shift from the room', (Math.abs(shift) < .005 ? '0.00' : signed(shift, 2)) + ' Hz'],
      ['Wall gain at ' + (many ? state.port.name + ' mouth' : 'port mouth'), signed(boundaryGain(imageDistances(mouthPoint(state.port)), m.fb)) + ' dB'],
      ['Nearest room mode (length, width, height)', later ? wait : fmt(mode.f) + ' Hz (' + [nl, nw, nh].join(',') + ')'], ['Mode strength at the mouth', later ? wait : fmt(strength * 100, 0) + '%']]);
      if (modes && !covered) note(c, 'The nearest mode is for the empty room. This room has too many modes below the tuning to follow each one around the obstructions.');
    }
    c.append(node('h3', '', 'First room modes'));
    table(c, [['Length', r.l, 2], ['Width', r.w, 0], ['Height', r.h, 1]].map(([label, size, axis]) => {
      const empty = 343000 / 2 / size, moved = modes?.axial[axis]; return [label, later ? wait : Number.isFinite(moved) ? fmt(moved) + ' Hz (' + fmt(empty) + ' empty)' : fmt(empty) + ' Hz' + (modes ? ' (empty room)' : '')];
    }));
    const air = (r.w * r.l * r.h - itemVolume()) / 1e9, decay = decayTime();
    c.append(node('h3', '', 'Air and decay')); table(c, [['Air volume', fmt(air) + ' m³'], ['Decay time, 60 dB (rough)', fmt(decay, 2) + ' s'], ['Separate modes matter below (rough)', fmt(2000 * Math.sqrt(decay / air), 0) + ' Hz']]);
    const cones = state.speakers.filter(s => s.active), driver = (cones.length ? cones : state.speakers).reduce((best, s) => !best || s.cone > best.cone ? s : best, null);
    if (driver) {
      const point = { x: driver.x, y: driver.h, z: 0 };
      c.append(node('h3', '', 'Wall gain at ' + driver.name));
      const distances = imageDistances(point); if (distances.length) boundaryChart(c, distances);
      table(c, [['First cancellation, wall behind', fmt(343000 / 4 / wallGaps(point).behind, 0) + ' Hz']]);
    }
    notes(c, 'roomOut', ['Clear means the exit area is at least four times the mouth area, which for a round mouth is a gap of one mouth diameter. Blocked means it is smaller than the mouth itself. The gap is measured from the mouth center along its axis.',
      'The tuning shift treats the port mouth as a small source with mirror images in the three closest walls. It is usually very small. It understates the shift when the mouth is closer to the wall than about its own radius, when the cabinet back is close to the wall, or when several ports sit close together, because each port counts only its own images.',
      'Obstructions change the mouth and cabinet distances, the tuning shift, the modes, the air volume and the decay time. Their effect on the tuning is a single reflection from each face toward the mouth, which overstates small, distant objects; that effect is tiny either way. Wall gain and the cancellation leave them out.',
      'With obstructions, the modes come from a numerical solution of the wave equation on a grid of about 6,000 cells that follows their faces, for rigid surfaces. Gaps narrower than about half a cell, 100 mm in a typical room, count as closed. The numbers in parentheses name the empty-room mode it most resembles. Expect errors of a percent or two in how far a mode moves relative to the room size.',
      'Decay time is Sabine\'s formula with the entered absorption. It assumes a diffuse field, which small rooms do not have at bass frequencies.',
      'The Sound view solves the wave equation in the room with the same obstructions, driven by the selected cones at their entered excursion and by the ports as a damped resonance at the calculated tuning. Levels are rough upper estimates, because real excursion is lowest at the tuning. The cones and ports are small sources, and absorption is the same at every frequency.',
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
      'Helmholtz estimate at 343 m/s. Effective length integrates the inverse bore area, counts the extra air mass in the flares and adds end corrections, expressed at throat area. Round ports use 0.613 mouth radii at a free end and 0.849 at an outside mouth flush with or recessed into the back panel. Nearby walls at the inside mouth and coupling between neighboring ports are not modeled; both lower the real tuning slightly. Net volume subtracts speaker recesses and port envelopes. Additional areas, other hardware, stuffing and overlaps are not included.',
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
    const max = Math.max(30, Math.ceil(fastest * 1.15 / 5) * 5);
    showRoom(m, Number.isFinite(f) ? flows : null, live); setSound(m); setFlow(Number.isFinite(f) ? flows : null, f, max, live);
    headline([['Tuning', fmt(f), 'Hz'], ['Net volume', fmt(m.volume, 2), 'L'], ['Port air speed at full excursion', fmt(fastest), 'm/s', Number.isFinite(f) ? speedKind(fastest) : ''],
    ['Tightest port clearance', tightest < 0 ? 'Overlap' : fmt(tightest), tightest < 0 || !Number.isFinite(tightest) ? '' : 'mm', !Number.isFinite(tightest) ? '' : tightest >= b.goal ? 'ok' : tightest >= b.goal / 2 ? 'warn' : 'bad']]);
    if (!Number.isFinite(f)) { note(v, 'A valid tuning estimate is required.', 'error'); return; }
    const p = state.port, own = state.activePort, [ki, ko] = mouthScale(p), size = k => isRect(p) ? fmt(p.rw * k) + ' × ' + fmt(p.rh * k) + ' mm' : fmt(2 * p.r * k) + ' mm';
    table(v, [['Frequency (calculated)', fmt(f) + ' Hz']]);
    if (many) {
      table(v, state.ports.map((q, i) => [q.name + ' throat, ' + fmt(m.ports[i].conductance / m.conductance * 100, 0) + '% of flow', speedValue(throats[i])]));
      v.append(node('h3', '', p.name));
    }
    for (const [label, k] of [['Inside flare mouth', ki], ['Throat (narrowest point)', 1], ['Outside flare mouth', ko]])
      velocityGauge(v, label, size(k), throats[own] / k ** 2, max);
    table(v, [['Peak volume velocity (heuristic)', fmt(U * 1000, 2) + ' L/s'], ['Inside flare mouth/throat', fmt(ki ** 2, 2) + '×'],
    ['Outside flare mouth/throat', fmt(ko ** 2, 2) + '×']]);
    notes(v, 'velocity', ['Heuristic: assumes the selected cones move in phase at their entered peak excursion at the tuning frequency. Cone diameter is treated as effective piston diameter. Near tuning, cone excursion is at a minimum and port flow is set by the box resonance, so actual port velocity can be higher or lower. Use a simulation with the driver\'s Thiele/Small parameters for design limits.',
      'The 17 m/s mark is about 5% of the speed of sound, the vent limit in Small, Vented-Box Loudspeaker Systems, JAES 21 (1973). 10 m/s is a more cautious mark for quiet ports.',
      'The Airflow view plays these results in slow motion, starting from rest. The cones move first, at their entered excursion, and squeeze or stretch the air in the box. That pressure pushes the air through the ports, which follow about a quarter cycle behind at the tuning and build up to the peak above over the first cycles. Color shows the speed at each point. At another frequency r times the tuning, the cones keep their entered excursion and the port carries 1 / √((1 − r²)² + r²) of the cone flow, a damped box resonance scaled to match this estimate at the tuning. The results in this panel always use the tuning frequency. The view is a simplified flow model, not CFD. Air moves as a plug inside the port, spreads as potential flow beyond the mouths, and leaves a mouth as vortex rings when the stroke is long enough for its size.',
      'Walls, ports, driver recesses and objects in the room turn the air aside, worked out on a grid of about 9,000 cells on each side of the port. A ring that meets a wall slows, spreads along it and breaks up. Air touching a surface is at rest, with a thin slower layer above it.',
      'Turbulence is drawn as random eddies. How strong they are follows from the energy the rings lose, and they carry off, spread and die out at the usual rate for turbulence. The individual eddies are examples, not a prediction. How quickly a ring breaks up is a rough allowance. Not modeled: air moved by the front of the cones, air separating from the wall inside a flare, eddies shed by edges and objects, and the smallest eddies. Nothing in the view changes the results in this panel.',
      'Low quality leaves out the walls, the slower layer and the turbulence; walls then only stop the tracers. It needs about half the processor time. Hardware acceleration moves the tracers on the graphics card with the same calculation.',
      'Sources for the rings: Gharib, Rambod and Shariff, JFM 360 (1998) for the slug model and its four-diameter limit; Holman et al., AIAA Journal 43, 2110 (2005) for when an oscillating jet forms. Eddies: Fung et al., JFM 236 (1992). Turbulent wall layer: Fredsøe and Deigaard, Mechanics of Coastal Sediment Transport (1992).'], velocityEquations);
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
    for (const [size, input] of itemInputs) input.setRangeMax(state.room[size]);
    drawRoom(); showResults(live); if (workspace === 'Response') response.update(); $('roomView').hidden = !state.room.on;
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
  /* Airflow view: tracer particles carried by the calculated flow. The speakers start it: their cones swing at the tuning
     frequency unless another is chosen, squeeze and stretch the air in the box, and its pressure drives the air in the ports, up to the peak from the
     velocity results. All of it is replayed in slow motion. Inside a port the air moves as a plug,
     U / A(s), slowed next to the wall. Beyond each mouth it follows the potential flow of a uniform piston the size of the mouth, plus vortex
     rings shed on each outward stroke. A correction from a grid turns that flow along walls and objects. The energy the rings lose becomes
     clouds of eddies. Lengths are mm in cabinet coordinates, times are real seconds. */
  const { wallGrid, wallLayer, layerSpeed, eddies, decay, spreading } = SPM.airflow, airViscosity = (({ viscosity, density }) => viscosity / density * 1e6)(SPM.air()); // mm²/s
  const flowTick = 1 / 60, flowCount = 4000, flowTrail = 18, flowColors = ['#3f6fe0', '#1fb2d8', '#3cc47c', '#f0bd2c', '#e5382d'];
  /* Viewing controls: slow-motion factor, frequency in Hz (null follows the tuning), number of tracers, trail points. */
  const flowSlows = [1000, 500, 300, 200, 150, 100, 75, 50], flowDefaults = { slow: 100, frequency: null, count: 2400, trail: 12 };
  const flow = {
    ...flowDefaults, on: true, running: false, paused: false, tuning: NaN, phase: 0, lag: 0, last: 0, omega: 0, ducts: [], recesses: [], sources: [[], []], walls: [null, null], clouds: [[], []], seed: 0, tracers: [], panel: null, drive: null,
    // Choices for this device, kept between visits. Low quality leaves out the grid along the walls, the layers next to surfaces and the eddies.
    quality: localStorage.getItem('airflowQuality') === 'Low' ? 'Low' : 'High', accelerate: localStorage.getItem('airflowAcceleration') === 'on', gpu: null
  };
  const flowMesh = (() => {
    // One instance per trail segment; each joins two neighboring points of the same buffer. The last point of a trail has no segment.
    const g = new THREE.InstancedBufferGeometry(), points = new THREE.InstancedInterleavedBuffer(new Float32Array(flowCount * flowTrail * 4), 4);
    points.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0], 3)); g.setIndex([0, 2, 1, 1, 2, 3]);
    g.setAttribute('head', new THREE.InterleavedBufferAttribute(points, 4, 0)); g.setAttribute('tail', new THREE.InterleavedBufferAttribute(points, 4, 4));
    g.setAttribute('age', new THREE.InstancedBufferAttribute(Float32Array.from({ length: flowCount * flowTrail }, (_, i) => i % flowTrail / (flowTrail - 1)), 1));
    g.instanceCount = flowCount * flowTrail - 1;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, clipping: true, clippingPlanes: planes,
      uniforms: { view: { value: new THREE.Vector2(1, 1) }, top: { value: 30 }, trail: { value: 1 }, ramp: { value: flowColors.map(c => new THREE.Color(c)) } },
      // w packs the fade (whole part, 0–100) and the speed (fraction of 200 m/s).
      vertexShader: `
        #include <clipping_planes_pars_vertex>
        #ifdef ON_GPU
          uniform highp sampler2D points; uniform int newest, rows; uniform float longest;
          vec4 pointAt(int i, int back) { return texelFetch(points, ivec2(i % 64, i / 64 + (newest + back) % ${flowTrail} * rows), 0); }
        #else
          attribute vec4 head, tail;
        #endif
        attribute float age; uniform vec2 view; uniform float top, trail;
        varying float vSpeed, vAlpha, vSide;
        void main() {
          #ifdef ON_GPU
            int tracer = gl_InstanceID / ${flowTrail}, back = gl_InstanceID % ${flowTrail}; vec4 head = pointAt(tracer, back), tail = pointAt(tracer, min(back + 1, ${flowTrail - 1}));
            // A tracer that starts anew, or was moved by an edit, is not joined to its old place.
            if (distance(head.xyz, tail.xyz) > 5. + 2. * fract(head.w) * 200000. * longest) { gl_Position = vec4(2., 2., 2., 1.); return; }
          #endif
          bool atTail = position.x > .5; vec4 at = atTail ? tail : head;
          vec4 mvPosition = modelViewMatrix * vec4(at.xyz, 1.), a = projectionMatrix * modelViewMatrix * vec4(head.xyz, 1.), b = projectionMatrix * modelViewMatrix * vec4(tail.xyz, 1.);
          #include <clipping_planes_vertex>
          vSpeed = clamp(fract(at.w) * 200. / top, 0., 1.); vSide = position.y;
          float old = min(1., (age + (atTail ? 1. / ${(flowTrail - 1).toFixed(1)} : 0.)) / trail);
          vAlpha = floor(at.w) / 100. * (1. - old) * mix(.55, 1., sqrt(vSpeed));
          if (age > trail - .001 || a.w < 1. || b.w < 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
          gl_Position = atTail ? b : a;
          vec2 along = (a.xy / a.w - b.xy / b.w) * view; float reach = length(along); along = reach > .01 ? along / reach : vec2(1., 0.);
          float wide = clamp(1.1 * projectionMatrix[1][1] * view.y / gl_Position.w, .8, 3.5) * (1. - .6 * old);
          // The front of a trail extends by its width, so air at rest shows as a dot.
          vec2 offset = vec2(-along.y, along.x) * position.y * wide + (age == 0. && !atTail ? along * 2. * wide : vec2(0.));
          gl_Position.xy += offset / view * gl_Position.w;
        }`,
      fragmentShader: `
        #include <clipping_planes_pars_fragment>
        uniform vec3 ramp[${flowColors.length}]; varying float vSpeed, vAlpha, vSide;
        void main() {
          #include <clipping_planes_fragment>
          vec3 color = ramp[0];
          for (int i = 1; i < ${flowColors.length}; i++) color = mix(color, ramp[i], clamp(vSpeed * ${(flowColors.length - 1).toFixed(1)} - float(i - 1), 0., 1.));
          gl_FragColor = vec4(color, vAlpha * (1. - vSide * vSide * .7));
        }`
    }));
    m.frustumCulled = false; m.visible = false; m.layers.set(1); m.renderOrder = 1; scene.add(m); return m;
  })(), flowMaterials = [flowMesh.material];
  /* A flat opening that air moves through: a port mouth or the back of a driver. axis points into the air it feeds and
     peak is the flow along it, in mm³/s, while the ports blow outward. */
  function flowSource(center, axis, { normal, side, half }, rect, peak, free, reach, duct, rings = []) {
    const area = rect ? 4 * half[0] * half[1] : Math.PI * half[0] ** 2, n = 12, k = Math.sqrt(Math.PI / (n / 2 * Math.sin(2 * Math.PI / n)));
    const edge = rect ? [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([u, v]) => [u * half[0], v * half[1]]) // a circle becomes a 12-sided polygon of equal area
      : Array.from({ length: n }, (_, i) => [half[0] * k * Math.cos(2 * Math.PI * i / n), half[0] * k * Math.sin(2 * Math.PI * i / n)]);
    return { center, axis, normal, side, half, rect, edge, area, radius: Math.sqrt(area / Math.PI), peak, free, reach, duct, rings, full: peak, speed: 0 };
  }
  const flowOut = [0, 0, 0], flowVelocity = [0, 0, 0], cornerGaps = new Float64Array(12);
  /* Potential flow of a uniform piston in a baffle, in the source's (normal, side, axis) coordinates, per unit piston
     speed: (1/2π) ∫ R/|R|³ dS over the polygon, in closed form. A free end draws from all around instead of from half
     the space, so its strength falls to one half with distance. */
  function pistonField(q, u, v, w) {
    const far = Math.sqrt(u * u + v * v + w * w), a = q.radius, k = q.free ? .5 + .5 / (1 + (Math.max(0, far - a) / a) ** 2) : 1;
    if (far > 6 * a) { const f = k * q.area / (2 * Math.PI * far ** 3); flowOut[0] = u * f; flowOut[1] = v * f; flowOut[2] = w * f; return; }
    let x = 0, y = 0, re = 1, im = 0; const n = q.edge.length, depth = Math.abs(w), ends = cornerGaps;
    for (let i = 0; i < n; i++) { const e = q.edge[i], a1 = e[0] - u, b1 = e[1] - v; ends[i] = Math.sqrt(a1 * a1 + b1 * b1 + w * w); }
    // The logarithm is infinite on the edge itself; the small term keeps it finite there.
    const pull = (r1, r2, length) => (r1 + r2 + length) / (r1 + r2 - length + .002 * length);
    for (let i = 0; i < n; i++) {
      const j = i + 1 === n ? 0 : i + 1, e = q.edge[i], g = q.edge[j], u1 = e[0], v1 = e[1], u2 = g[0], v2 = g[1], a1 = u1 - u, b1 = v1 - v, a2 = u2 - u, b2 = v2 - v, r1 = ends[i], r2 = ends[j];
      // Opposite edges are parallel and equally long, so they share one logarithm.
      if (i < n / 2) {
        const o = i + n / 2, du = u2 - u1, dv = v2 - v1, length = Math.sqrt(du * du + dv * dv), both = Math.log(pull(r1, r2, length) / pull(ends[o], ends[(o + 1) % n], length)) / length; x += dv * both; y -= du * both;
      }
      // Half the solid angle of the triangle from the center to this edge is the angle of c + is; multiplying those adds the angles.
      const s = depth * (u1 * v2 - u2 * v1), c = far * r1 * r2 + (w * w - u * a1 - v * b1) * r2 + (w * w - u * a2 - v * b2) * r1 + (a1 * a2 + b1 * b2 + w * w) * far, old = re; re = old * c - im * s; im = old * s + im * c;
      const size = Math.abs(re) + Math.abs(im) || 1; re /= size; im /= size;
    }
    let angle = Math.atan2(im, re); if (angle < -1) angle += 2 * Math.PI; angle *= 2; // the whole is between 0 and 2π; rounding can turn π into −π
    const f = k / (2 * Math.PI); flowOut[0] = x * f; flowOut[1] = y * f; flowOut[2] = Math.sign(w) * angle * f;
  }
  /* Vortex rings follow the slug model: circulation ½∫v² dt over the outward stroke, up to a stroke of four mouth
     diameters, and √2 times the mouth radius once formed, which conserves the momentum of the expelled air. */
  const ringCore = .2, ringSpeed = (Math.log(8 / ringCore) - .25) / (4 * Math.PI);
  function ringScale(q, ring) { return (1 + (Math.SQRT2 - 1) * Math.min(1, ring.stroke / (2 * q.radius))) * ring.grow; }
  /* Kinetic energy of a ring per unit air density, for the same core as its speed. part keeps it within what the port supplied, which the slug model
     exceeds for long strokes. */
  function ringEnergy(q, ring) { return ring.part * (Math.log(8 / ringCore) - 1.75) / 2 * ring.circulation ** 2 * ringScale(q, ring) * q.radius; }
  function ringCenter(q, ring) { return q.center.clone().addScaledVector(q.normal, ring.u).addScaledVector(q.side, ring.v).addScaledVector(q.axis, ring.w); }
  /* At low quality rings fade with distance and before a wall instead of losing strength to eddies. */
  function ringStrength(q, ring) { return ring.circulation * (flow.quality === 'High' ? 1 : clamp(Math.min((q.reach - ring.w) / q.radius, 1 - ring.w / (16 * q.radius)), 0, 1)); }
  function ringField(q, ring, u, v, w) {
    const k = ringScale(q, ring), core = (ringCore * k * q.radius) ** 2, n = q.edge.length, z = w - ring.w, strength = ringStrength(q, ring) / (4 * Math.PI); u -= ring.u; v -= ring.v;
    const far = Math.sqrt(u * u + v * v + z * z);
    if (far > 6 * k * q.radius) { // a dipole of the same momentum
      const f = strength * q.area * k * k / far ** 3, g = 3 * f * z / far ** 2; flowOut[0] = u * g; flowOut[1] = v * g; flowOut[2] = z * g - f; return;
    }
    let x = 0, y = 0, axial = 0;
    for (let i = 0; i < n; i++) {
      const e = q.edge[i], f = q.edge[(i + 1) % n], a1 = u - e[0] * k, b1 = v - e[1] * k, a2 = u - f[0] * k, b2 = v - f[1] * k, du = a1 - a2, dv = b1 - b2;
      const cx = z * (b1 - b2), cy = z * (a2 - a1), cz = a1 * b2 - b1 * a2, r1 = Math.sqrt(a1 * a1 + b1 * b1 + z * z), r2 = Math.sqrt(a2 * a2 + b2 * b2 + z * z);
      const s = (du * (a1 / r1 - a2 / r2) + dv * (b1 / r1 - b2 / r2)) / (cx * cx + cy * cy + cz * cz + core * (du * du + dv * dv));
      x += cx * s; y += cy * s; axial += cz * s;
    }
    flowOut[0] = x * strength; flowOut[1] = y * strength; flowOut[2] = axial * strength;
  }
  /* Air velocity in mm/s at a point outside the cabinet (region 0) or inside it (region 1), without the eddies. */
  function flowAt(region, x, y, z) {
    const total = flowVelocity, walls = flow.walls[region]; if (walls) walls.grid.sample(walls.now, x, y, z, total); else total[0] = total[1] = total[2] = 0;
    for (const q of flow.sources[region]) {
      const { center: c, normal: e, side: f, axis: g } = q, dx = x - c.x, dy = y - c.y, dz = z - c.z;
      const u = dx * e.x + dy * e.y + dz * e.z, v = dx * f.x + dy * f.y + dz * f.z, w = dx * g.x + dy * g.y + dz * g.z;
      const sum = k => {
        const a = flowOut[0] * k, b = flowOut[1] * k, d = flowOut[2] * k;
        total[0] += a * e.x + b * f.x + d * g.x; total[1] += a * e.y + b * f.y + d * g.y; total[2] += a * e.z + b * f.z + d * g.z;
      };
      pistonField(q, u, v, w); sum(q.speed);
      for (const ring of q.rings) { ringField(q, ring, u, v, w); sum(1); }
    }
    return total;
  }
  /* Grows a ring at the mouth while air leaves it. When the stroke ends the ring travels on at its own speed, unless
     the returning stroke pulls it back in. Walls slow it, widen it and push it aside, and the other rings
     of its mouth carry it along. A ring loses its strength over eight mouth
     radii of its own travel, a rough allowance for breaking up; the energy goes into its cloud of eddies. */
  function stepRings(q, region, dt) {
    const high = flow.quality === 'High', drop = (ring, into) => {
      if (!high) return;
      const energy = ringEnergy(q, ring) + ring.cloud.energy; ring.cloud.ring = null;
      if (into) { q.duct.eddies += energy / (q.duct.area * q.duct.L); ring.cloud.energy = 0; } else ring.cloud.energy = energy;
    };
    if (q.speed > 0) {
      if (!q.rings[0]?.forming) {
        // Rings the return stroke moved back from where they formed have been drawn in again.
        q.rings = q.rings.filter(ring => ring.w > ring.stroke / 2 || drop(ring, true));
        const cloud = { energy: 0, size: 0, clock: 0, seed: ++flow.seed % 1000, x: 0, y: 0, z: 0 }, ring = { forming: true, u: 0, v: 0, w: 0, stroke: 0, circulation: 0, grow: 1, part: 1, supply: 0, cloud }; cloud.ring = ring;
        q.rings.unshift(ring); if (high) flow.clouds[region].push(cloud);
      }
      const ring = q.rings[0]; ring.stroke += q.speed * dt; ring.w = Math.min(ring.stroke / 2, .8 * q.reach);
      if (ring.stroke < 8 * q.radius) { ring.circulation += q.speed ** 2 / 2 * dt; ring.supply += q.speed ** 3 / 2 * q.area * dt; } ring.part *= Math.min(1 / ring.part, ring.supply / ringEnergy(q, ring)) || 1;
      const leaving = q.duct.eddies * Math.min(q.speed * q.area * dt, q.duct.area * q.duct.L); ring.cloud.energy += leaving; q.duct.eddies -= leaving / (q.duct.area * q.duct.L);
    } else if (q.rings[0]?.forming) { q.rings[0].forming = false; q.rings[0].formed = q.rings[0].circulation; }
    // Rings of one mouth carry each other along: the axial speed of the others, averaged around each ring.
    const carried = q.rings.map(ring => {
      if (!high || ring.forming) return 0; const k = ringScale(q, ring); let sum = 0;
      for (const other of q.rings) if (other !== ring) for (const [eu, ev] of q.edge) { ringField(q, other, ring.u + k * eu, ring.v + k * ev, ring.w); sum += flowOut[2]; }
      return sum / q.edge.length * dt;
    });
    for (const [i, ring] of q.rings.entries()) {
      const k = ringScale(q, ring), own = ringSpeed * ring.circulation / (k * q.radius) * dt + carried[i], before = ringEnergy(q, ring); if (high) { ring.circulation *= Math.exp(-Math.max(0, own) / (8 * q.radius)); const lost = before - ringEnergy(q, ring); ring.cloud.energy += lost; ring.supply -= lost; }
      if (!ring.forming) {
        pistonField(q, k * q.half[0], 0, ring.w); ring.w += own + flowOut[2] * q.speed * dt;
        const walls = flow.walls[region]; if (walls) {
          const c = ringCenter(q, ring), n = q.edge.length, move = [0, 0, 0]; let wider = 0;
          for (const [eu, ev] of q.edge) {
            const [x, y, z] = ['x', 'y', 'z'].map(i => c[i] + k * (eu * q.normal[i] + ev * q.side[i])), out = walls.grid.sample(walls.now, x, y, z, flowVelocity);
            const along = [q.normal, q.side, q.axis].map(e => out[0] * e.x + out[1] * e.y + out[2] * e.z); along.forEach((x, i) => move[i] += x / n * dt); wider += (along[0] * eu + along[1] * ev) / Math.hypot(eu, ev) / n * dt;
          }
          ring.u += move[0]; ring.v += move[1]; ring.w = Math.min(ring.w + move[2], q.reach); const old = ring.grow; ring.grow = Math.max(.5, old + wider * old / (k * q.radius)); ring.circulation *= Math.sqrt(old / ring.grow); // same energy
        }
      }
      const c = ringCenter(q, ring), cloud = ring.cloud; cloud.x = c.x; cloud.y = c.y; cloud.z = c.z; cloud.size = Math.max(cloud.size, k * q.radius);
    }
    // One spread to twice its width against a wall, down to 1/e of its strength, or too slow to see breaks up.
    const lasts = ring => !high || (ring.grow < 2 && ring.circulation > ring.formed / Math.E && ringSpeed * ring.circulation / (ringScale(q, ring) * q.radius) > faint);
    q.rings = q.rings.filter(ring => ring.forming || (ring.w > 0 && ring.w < 16 * q.radius && lasts(ring)) || drop(ring, ring.w <= 0));
  }
  /* Clouds of eddies: a round patch of turbulence around each ring. At distance r its speed is (1 − r²/5)² of that in the middle, in units of the ring's
     size; cloudVolume and cloudWidth are the volume integral and the variance along an axis of the energy, its square. It spreads, dies out, and drifts with
     the air once its ring is gone. energy is per unit air density, in mm⁵/s². */
  const cloudVolume = 5.190, cloudWidth = .3846, faint = 100; // eddies under 10 cm/s are left out
  function stepClouds(region, dt) {
    const loose = [];
    flow.clouds[region] = flow.clouds[region].filter(c => {
      // Old clouds that lie over each other count as one with their energy together.
      if (!c.ring) {
        const o = loose.find(o => Math.hypot(c.x - o.x, c.y - o.y, c.z - o.z) < .5 * o.size), all = o && o.energy + c.energy;
        if (all) { for (const k of ['x', 'y', 'z', 'size']) o[k] += (c[k] - o[k]) * c.energy / all; o.energy = all; return false; }
        loose.push(c);
      }
      const k = c.energy / (cloudVolume * c.size ** 3);
      c.energy *= k ? decay(k, c.size, dt) / k : 1; c.speed = Math.sqrt(2 * k / 3); c.clock += c.speed / c.size * dt;
      c.size = Math.sqrt(c.size ** 2 + 2 * spreading(k, c.size) * dt / cloudWidth);
      if (!c.ring) { const [a, b, d] = flowAt(region, c.x, c.y, c.z); c.x += a * dt; c.y += b * dt; c.z += d * dt; keepIn(region, c); }
      return c.ring || c.speed > faint;
    });
  }
  /* The eddies' velocity at a point, in mm/s. gap is the distance to the nearest surface when wallOut already holds its direction. Their potential falls to zero at a surface, so they never blow through it. */
  const eddyOut = [0, 0, 0, 0, 0, 0], wallOut = [0, 0, 0, 0], eddyVelocity = [0, 0, 0];
  function eddiesAt(region, x, y, z, gap = NaN) {
    const total = eddyVelocity; total[0] = total[1] = total[2] = 0;
    for (const c of flow.clouds[region]) {
      const R = c.size, a = (x - c.x) / R, b = (y - c.y) / R, d = (z - c.z) / R, far = a * a + b * b + d * d; if (far > 5 || !(c.speed > faint)) continue;
      if (gap !== gap) gap = wallDistance(region, x, y, z, wallOut);
      const near = clamp(gap / Math.min(.3 * R, wallReach), 0, 1), ramp = near * near * (3 - 2 * near), part = 1 - far / 5, g = part * part, fall = .8 * part, rise = 6 * near * (1 - near) * R / Math.min(.3 * R, wallReach), amount = c.speed * g * ramp;
      eddies(a, b, d, c.clock, c.seed, eddyOut); const [u, v, w, p, q, r] = eddyOut;
      // ∇ of the strength g · ramp, which adds ∇ × potential.
      const i = c.speed * (g * rise * wallOut[0] - ramp * fall * a), j = c.speed * (g * rise * wallOut[1] - ramp * fall * b), k = c.speed * (g * rise * wallOut[2] - ramp * fall * d);
      total[0] += amount * u + j * r - k * q; total[1] += amount * v + k * p - i * r; total[2] += amount * w + i * q - j * p;
    }
    return total;
  }
  /* Distance to the nearest surface and, in out, its direction of increase. Anything beyond wallReach counts as that far. Ports count by their wall, so an
     open mouth is not a surface. */
  const wallReach = 40;
  function wallDistance(region, x, y, z, out) {
    let best = wallReach; out[0] = out[1] = out[2] = 0; const near = (d, a, b, c) => { if (d < best) { best = d; out[0] = a; out[1] = b; out[2] = c; } };
    if (region) {
      const { min, max } = flow.inside; near(x - min.x, 1, 0, 0); near(max.x - x, -1, 0, 0); near(y - min.y, 0, 1, 0); near(max.y - y, 0, -1, 0); near(z - min.z, 0, 0, 1); near(max.z - z, 0, 0, -1);
      for (const { x: cx, h, depth, outer, radii: [a, b, c, d] } of flow.recesses) {
        const i = x - cx, j = y - h, r = Math.sqrt(i * i + j * j) || 1e-9; if (z > depth + best || r > Math.max(a, b, d) + best) continue;
        for (const [r0, z0, r1, z1] of [[a, 0, b, outer], [b, outer, c, outer], [c, outer, d, depth], [d, depth, 0, depth]]) {
          const dr = r1 - r0, dz = z1 - z0, t = clamp(((r - r0) * dr + (z - z0) * dz) / (dr * dr + dz * dz || 1), 0, 1), across = r - r0 - t * dr, along = z - z0 - t * dz, gap = Math.hypot(across, along); if (gap && gap < best) near(gap, across / gap * i / r, across / gap * j / r, along / gap);
        }
      }
    }
    else {
      const face = z - state.box.d; let inMouth = false;
      for (const q of flow.sources[0]) if (!q.free) { const u = x - q.center.x, v = y - q.center.y, a = u * q.normal.x + v * q.normal.y, b = u * q.side.x + v * q.side.y; if (q.rect ? Math.abs(a) < q.half[0] && Math.abs(b) < q.half[1] : Math.hypot(a, b) < q.half[0]) inMouth = true; }
      if (!inMouth && face >= 0) near(face, 0, 0, 1);
      if (state.room.on) {
        const r = state.room, q = toRoom({ x, y, z }), a = r.turn * Math.PI / 180, cos = Math.cos(a), sin = Math.sin(a), turned = (d, i, j, k) => near(d, i * cos - k * sin, j, -i * sin - k * cos);
        turned(q.x, 1, 0, 0); turned(r.w - q.x, -1, 0, 0); turned(q.z, 0, 0, 1); turned(r.l - q.z, 0, 0, -1); turned(q.y, 0, 1, 0); turned(r.h - q.y, 0, -1, 0);
        for (const f of state.furniture) {
          const { lo, hi } = itemBounds(f), [i, j, k] = [q.x, q.y, q.z].map((v, n) => v - clamp(v, lo[n], hi[n])), d = Math.hypot(i, j, k); if (d) turned(d, i / d, j / d, k / d);
        }
      }
    }
    for (const d of flow.ducts) if (x > d.near.min.x && x < d.near.max.x && y > d.near.min.y && y < d.near.max.y && z > d.near.min.z && z < d.near.max.z) for (const { p, t, normal: e, side: f, half } of d.body) {
      const i = x - p.x, j = y - p.y, k = z - p.z, w = i * t.x + j * t.y + k * t.z; if (Math.abs(w) > d.slab / 2 + best) continue;
      const u = i * e.x + j * e.y + k * e.z, v = i * f.x + j * f.y + k * f.z, along = Math.sign(w) * Math.max(0, Math.abs(w) - d.slab / 2); let a, b;
      if (isRect(d.p)) {
        a = Math.sign(u) * Math.max(0, Math.abs(u) - half[0]); b = Math.sign(v) * Math.max(0, Math.abs(v) - half[1]);
        if (!a && !b) { if (half[0] - Math.abs(u) < half[1] - Math.abs(v)) a = Math.abs(u) * Math.sign(u) - half[0] * Math.sign(u); else b = Math.abs(v) * Math.sign(v) - half[1] * Math.sign(v); }
      } else { const r = Math.hypot(u, v) || 1e-9; a = u * (1 - half[0] / r); b = v * (1 - half[0] / r); }
      const gap = Math.hypot(a, b, along); if (gap < best && gap) near(gap, (a * e.x + b * f.x + along * t.x) / gap, (a * e.y + b * f.y + along * t.y) / gap, (a * e.z + b * f.z + along * t.z) / gap);
    }
    return Math.max(0, best); // a point pushed into a surface counts as on it
  }
  /* An object thinner than a grid cell would fall between the cell centers, so it counts as one cell thick. */
  function inThinItem(at, cell) {
    const q = toRoom(at); return state.furniture.some(f => { const { lo, hi } = itemBounds(f); return [q.x, q.y, q.z].every((v, i) => Math.abs(v - (lo[i] + hi[i]) / 2) <= Math.max(hi[i] - lo[i], cell) / 2); });
  }
  /* The grids that turn the flow along the walls: the air in the cabinet, and the air around the outside mouths. Each holds the correction for the full port
     flow, for the full cone flow, and for the rings as they are now. */
  function buildWalls(region) {
    const sources = flow.sources[region], b = state.box, r = state.room, keys = ['x', 'y', 'z']; let min, max, closed = keys.map(() => [true, true]);
    if (region) { min = keys.map(k => flow.inside.min[k]); max = keys.map(k => flow.inside.max[k]); }
    else {
      const E = 8 * Math.max(...sources.map(q => q.radius)); min = keys.map(k => Math.min(...sources.map(q => q.center[k])) - E); max = keys.map(k => Math.max(...sources.map(q => q.center[k])) + E);
      closed = keys.map(() => [false, false]); min[2] = b.d; closed[2][0] = true;
      if (r.on) {
        const corners = [0, r.w].flatMap(x => [0, r.h].flatMap(y => [0, r.l].map(z => fromRoom({ x, y, z }))));
        keys.forEach((k, i) => { const lo = Math.min(...corners.map(c => c[k])), hi = Math.max(...corners.map(c => c[k])); if (lo > min[i]) { min[i] = lo; closed[i][0] = true; } if (hi < max[i]) { max[i] = hi; closed[i][1] = true; } });
      }
    }
    const size = min.map((m, i) => max[i] - m); if (Math.min(...size) <= 0) return null; // a mouth inside a room wall
    const h = Math.cbrt(size[0] * size[1] * size[2] / 9000), cells = size.map(x => clamp(Math.round(x / h), 4, 60));
    const grid = wallGrid({ min, max, cells, closed, solid: (x, y, z) => !flowOpen(region, { x, y, z }) || (!region && r.on && inThinItem({ x, y, z }, h)) }), step = Math.max(...grid.h);
    // Air passes freely through the openings themselves; everywhere else on a surface the correction cancels the flow through it.
    const local = (q, [x, y, z]) => { const a = x - q.center.x, c = y - q.center.y, d = z - q.center.z; return [q.normal, q.side, q.axis].map(e => a * e.x + c * e.y + d * e.z); };
    const mouths = grid.faces.map(f => sources.find(q => { const [u, v, w] = local(q, f.at); return Math.abs(w) < .75 * step && (q.rect ? Math.abs(u) < q.half[0] && Math.abs(v) < q.half[1] : Math.hypot(u, v) < q.half[0]); }));
    const through = (q, f) => flowOut[0] * q.normal[keys[f.axis]] + flowOut[1] * q.side[keys[f.axis]] + flowOut[2] * q.axis[keys[f.axis]];
    const steady = list => {
      const field = grid.field(); if (list.length) grid.solve(field, grid.faces.map((f, i) => list.reduce((sum, q) => { if (mouths[i] === q) return sum; pistonField(q, ...local(q, f.at)); return sum - through(q, f) * q.full / q.area; }, 0)), 150);
      return field.faces;
    };
    return { grid, ports: steady(sources.filter(q => q.duct)), cones: steady(sources.filter(q => !q.duct)), rings: grid.field(), local, mouths, through, now: grid.empty(), calm: true };
  }
  /* Updates the correction for the current speeds and rings. Rings move little in a tick, so a few sweeps every other tick keep up with them. */
  function stepWalls(region) {
    const walls = flow.walls[region]; if (!walls) return;
    const { grid, ports, cones, rings, now } = walls, { portFlow, coneFlow } = flow.drive, moving = flow.sources[region].filter(q => q.rings.length);
    if (!moving.length) { if (!walls.calm) { rings.phi.fill(0); rings.faces.forEach(f => f.fill(0)); walls.calm = true; } }
    else if ((walls.turn = !walls.turn)) {
      grid.solve(rings, grid.faces.map((f, i) => {
        if (walls.mouths[i]) return 0; let sum = 0;
        for (const q of moving) { const at = walls.local(q, f.at); for (const ring of q.rings) { ringField(q, ring, ...at); sum -= walls.through(q, f); } }
        return sum;
      }), 6); walls.calm = false;
    }
    for (let a = 0; a < 3; a++) { const to = now[a], p = ports[a], c = cones[a], m = rings.faces[a]; for (let i = 0; i < to.length; i++) to[i] = portFlow * p[i] + coneFlow * c[i] + m[i]; }
  }
  /* Everything at rest, before the speakers start to move. */
  function restFlow() {
    flow.phase = 0; flow.clouds = [[], []]; for (const d of flow.ducts) d.eddies = 0; for (const q of flow.sources.flat()) q.rings = [];
    flow.drive = { swell: 0, cone: 0, coneFlow: 0, moved: 0, rate: 0, portFlow: 0, size: 0, angle: 0 };
  }
  /* The cones follow the signal at their entered excursion, building up over the first cycles. The port air is a mass on the spring of the box air, pushed
     only by its pressure, which is in proportion to cone − moved: moved″ + ω_b moved′ = ω_b² (cone − moved), as in the sound view. cone is the
     inward cone position and moved the outward port air, as shares of the entered excursion's volume. The flows are shares of their peak at the tuning. */
  function stepDrive(dt) {
    if (!dt) return;
    const m = flow.drive, wb = 2 * Math.PI * flow.tuning, parts = Math.ceil(Math.max(wb, flow.omega) * dt / .01), h = dt / parts, from = m.cone;
    for (let i = 0; i < parts; i++) {
      flow.phase += flow.omega * h; m.swell += (1 - m.swell) * Math.min(1, .7 * flow.omega / (2 * Math.PI) * h); m.cone = m.swell * Math.sin(flow.phase);
      m.rate = (m.rate + h * wb * wb * (m.cone - m.moved)) / (1 + h * wb); m.moved += h * m.rate;
    }
    flow.phase %= 2 * Math.PI; m.coneFlow = (m.cone - from) / dt / wb; m.portFlow = m.rate / wb;
    // Size and phase of the port flow as a swing of its steady peak, for the layer on the port wall.
    const now = m.portFlow / flow.share, ahead = (wb * (m.cone - m.moved) - m.rate) / flow.omega / flow.share; m.size = Math.hypot(now, ahead); m.angle = Math.atan2(now, ahead);
  }
  /* Moves the drawn cones, true to scale. The surround follows at its inner edge and stays put at the frame. */
  function moveCones() {
    for (const { speaker: s, mesh, base, share } of coneParts) {
      const move = s.active && flow.running ? s.exc * flow.drive.cone : 0; if (!base) { mesh.position.z = -move; continue; }
      const at = mesh.geometry.getAttribute('position');
      for (let i = 0; i < at.count; i++) at.setY(i, base[3 * i + 1] + move * share[i % share.length]); at.needsUpdate = true;
    }
  }
  /* Rebuilds the flow for the current geometry and results. flows are the peak port flows in m³/s, or null without a tuning.
     During a live edit the flow around walls waits for the final value. */
  function setFlow(flows, frequency, top, live) {
    const old = flow.sources, panel = flow.panel, moving = !!flows && flows.every(U => U > 0); if (!flow.running) restFlow();
    $('flowLegend').hidden = !flow.on; flow.running = flowMesh.visible = flow.on && moving; if (!flow.on) return;
    panel.body.hidden = !moving; panel.warning.hidden = moving;
    if (!moving) { panel.warning.textContent = flows ? 'No airflow. Select a speaker with excursion under Air velocity.' : 'No airflow. A valid tuning estimate is required.'; return; }
    setAcceleration(); const b = state.box, inside = cabinetBox().expandByScalar(-b.t);
    // A driver recess is two stretches, split at depth outer, each going evenly from one radius to another.
    flow.recesses = state.speakers.filter(s => s.recess && s.depth > 0).map(s => { const two = s.shape === 'Two cylinders', a = s.diam / 2, b = s.shape === 'Cylinder' ? a : s.rear / 2; return { x: s.x, h: s.h, depth: s.depth, outer: two ? s.outerDepth : s.depth, radii: [a, two ? a : b, b, b] }; });
    flow.tuning = frequency; flow.inside = inside; flowMesh.material.uniforms.top.value = top;
    const oldPorts = flow.ducts.map(d => d.p); flow.ducts = state.ports.map((p, i) => {
      const L = portLength(p), n = 40; return {
        // A mouth recessed into the back continues straight to the outer face.
        p, L, start: Math.min(0, p.shift), area: throatArea(p), full: flows[i] * 1e9, peak: flows[i] * 1e9, slab: L / n, eddies: old[0].find(q => q.duct.p === p)?.duct.eddies ?? 0, clock: 0, travel: 0,
        body: Array.from({ length: n + 1 }, (_, j) => { const s = L * j / n, q = pathAt(s, p); return { ...q, ...sectionFrame(q, s, p) }; })
      };
    });
    for (const d of flow.ducts) { d.box = new THREE.Box3(); for (const { p, half } of d.body) d.box.expandByPoint(p.clone().addScalar(Math.hypot(...half))).expandByPoint(p.clone().addScalar(-Math.hypot(...half))); d.near = d.box.clone().expandByScalar(wallReach); }
    const mouth = (d, i, inner) => {
      const s = inner ? d.L : 0, q = pathAt(s, d.p), axis = inner ? q.t : q.t.clone().negate(); if (!inner) q.p.addScaledVector(axis, -d.start);
      const reach = inner ? Math.min(...['x', 'y', 'z'].map(k => Math.abs(axis[k]) < 1e-9 ? Infinity : ((axis[k] > 0 ? inside.max : inside.min)[k] - q.p[k]) / axis[k])) : state.room.on ? mouthGap(d.p) + d.start : Infinity;
      return flowSource(q.p, axis, sectionFrame(q, s, d.p, false), isRect(d.p), inner ? -d.peak : d.peak, inner || !outsideFlanged(d.p), reach, d, old[+inner].find(q => q.duct?.p === d.p)?.rings);
    };
    // The driver backs push air into the cabinet. At the tuning their peak flow equals that of the ports, as the velocity estimate assumes.
    const cones = state.speakers.filter(s => s.active && s.cone * s.exc > 0), axes = { normal: new THREE.Vector3(1, 0, 0), side: new THREE.Vector3(0, 1, 0) };
    const backs = cones.map(s => {
      const depth = s.recess ? s.depth : 0, r = s.recess ? speakerRadius(s, depth) : s.cone / 2;
      return flowSource(new THREE.Vector3(s.x, s.h, Math.max(b.t, depth)), new THREE.Vector3(0, 0, 1), { ...axes, half: [r, r] }, false, peakFlow([s], frequency) * 1e9, false, Infinity, null);
    });
    flow.sources = [flow.ducts.map((d, i) => mouth(d, i, false)), [...flow.ducts.map((d, i) => mouth(d, i, true)), ...backs]];
    flow.walls = [0, 1].map(region => live || flow.quality !== 'High' ? null : buildWalls(region)); if (!flow.walls.every(Boolean)) flow.walls = [null, null];
    for (const c of flow.clouds.flat()) if (c.ring && !flow.sources.flat().some(q => q.rings.includes(c.ring))) c.ring = null; // its port is gone
    // Tracers keep their place through edits unless their port is gone or the edit put them inside something.
    if (flow.gpu) { sendShape(); if (flow.ducts.length !== oldPorts.length || flow.ducts.some((d, i) => d.p !== oldPorts[i])) for (const t of flow.tracers) t.life = 0; }
    else for (const t of flow.tracers) if (t.duct) { t.duct = flow.ducts.find(d => d.p === t.duct.p); if (!t.duct || t.s > t.duct.L || t.s < t.duct.start) t.life = 0; } else if (t.life && !flowOpen(t.region, t)) t.life = 0;
    panel.scale.replaceChildren();
    for (const v of [0, 10, 17, top]) { const tick = node('span', '', v === top ? v + ' m/s' : String(v)); tick.style.left = v / top * 100 + '%'; if (!v) tick.style.transform = 'none'; if (v === top) tick.style.transform = 'translateX(-100%)'; panel.scale.append(tick); }
    applyFlow(); if (flow.paused) stepFlow(0);
  }
  /* Applies the viewing controls and finds the steady peaks. Away from the tuning the cones keep their entered excursion, so their flow follows
     the frequency ratio r. The port then carries 1 / √((1 − r²)² + r²) of the cone flow: the box resonance, damped so
     that both flows are equal at the tuning, as the velocity estimate assumes. Port speed is highest at the tuning. */
  function applyFlow() {
    const frequency = flow.frequency ?? flow.tuning, r = frequency / flow.tuning, share = flow.share = r / Math.hypot(1 - r * r, r);
    flow.omega = 2 * Math.PI * frequency;
    for (const d of flow.ducts) d.peak = d.full * share;
    for (const region of flow.sources) for (const q of region) q.peak = q.full * (q.duct ? share : r);
    flow.tracers.length = Math.min(flow.tracers.length, flow.count);
    while (flow.tracers.length < flow.count) flow.tracers.push({ fresh: true, spent: 0, life: 0 });
    flowMesh.geometry.instanceCount = flow.count * flowTrail - 1; flowMesh.material.uniforms.trail.value = (flow.trail - 1) / (flowTrail - 1);
    flow.panel.controls.forEach(show => show()); showThroat(); dirty = true;
  }
  function showThroat() {
    const d = flow.ducts[state.activePort], v = d.peak / d.area / 1000, now = d.full * flow.drive.portFlow / d.area / 1000;
    flow.panel.readout.textContent = 'Cones moving ' + (flow.drive.coneFlow >= 0 ? 'in' : 'out') + '. ' + (state.ports.length > 1 ? d.p.name + ' throat' : 'Throat') + ': ' + fmt(Math.abs(now)) + ' m/s ' + (now >= 0 ? 'out' : 'in') + ', steady peak ' + fmt(v);
  }
  /* The panel of a simulated view: legend, playback buttons and controls. It is built once, so that edits elsewhere never
     interrupt a slider or lose focus. apply runs after every control change. */
  function viewPanel(id, view, name, advance, reset, apply) {
    const legend = $(id), body = node('div'), warning = node('p', 'note'), title = node('strong', '', name), readout = node('p', 'note'), scale = node('div', 'scale'), bar = node('div', 'flow-bar'), picks = node('div', 'flow-picks'), buttons = node('div', 'flow-buttons'), more = node('details', 'more'), rows = node('div', 'more-body');
    more.open = !matchMedia('(max-width: 800px)').matches;
    const play = button(buttons, 'Pause', () => { view.paused = !view.paused; play.textContent = view.paused ? 'Play' : 'Pause'; play.className = view.paused ? 'active' : ''; step.disabled = !view.paused; });
    const step = button(buttons, 'Step', advance); step.disabled = true; button(buttons, 'Reset', reset);
    const control = (label, range, get, text, set) => {
      const row = node('label', 'range-field flow-row'), value = node('span', 'note'), input = node('input'); input.type = 'range'; input.step = 1;
      input.addEventListener('input', () => { set(Number(input.value)); apply(); });
      row.append(node('span', '', label), value, input); rows.append(row);
      return () => { [input.min, input.max] = range(); input.value = get(); value.textContent = text(); input.setAttribute('aria-valuetext', value.textContent); };
    };
    more.append(node('summary', '', 'Controls'), rows); body.append(title, bar, scale, readout, picks, buttons, more); legend.append(warning, body);
    return { body, warning, title, readout, scale, bar, picks, rows, control, controls: [] };
  }
  function playbackControl(panel, view) { return panel.control('Playback speed', () => [0, flowSlows.length - 1], () => flowSlows.indexOf(view.slow), () => view.slow + '× slower', v => view.slow = flowSlows[v]); }
  function buildFlowPanel() {
    const p = flow.panel = viewPanel('flowLegend', flow, 'Air speed', () => { for (let i = 0; i < 4; i++) stepFlow(); dirty = true; }, () => { Object.assign(flow, flowDefaults); restFlow(); moveCones(); applyFlow(); }, applyFlow);
    p.bar.style.background = 'linear-gradient(90deg,' + flowColors.join(',') + ')';
    const keep = (key, value) => { try { localStorage.setItem(key, value); } catch { } }; // private windows may refuse; the choice then lasts until the page closes
    const row = node('div', 'flow-pick'), levels = ['High', 'Low'], qualities = levels.map(v => button(row, v + ' quality', () => { flow.quality = v; keep('airflowQuality', v); restFlow(); refresh(); })); row.setAttribute('role', 'group'); row.setAttribute('aria-label', 'Simulation quality'); p.picks.append(row);
    const gpuRow = node('label', 'check flow-row'), box = node('input'), able = SPM.airflowGpu.supported(renderer); box.type = 'checkbox'; box.disabled = !able; box.onchange = () => { flow.accelerate = box.checked; keep('airflowAcceleration', box.checked ? 'on' : 'off'); refresh(); };
    gpuRow.append(box, node('span', '', able ? 'Hardware acceleration' : 'Hardware acceleration (not available here)'));
    p.controls.push(() => { qualities.forEach((b, i) => { const on = flow.quality === levels[i]; b.className = on ? 'active' : ''; b.setAttribute('aria-pressed', String(on)); }); box.checked = able && flow.accelerate; }, playbackControl(p, flow),
      p.control('Frequency', () => [Math.min(10, Math.floor(flow.tuning)), Math.max(120, Math.ceil(2 * flow.tuning))], () => flow.frequency ?? flow.tuning,
        () => flow.frequency === null ? fmt(flow.tuning) + ' Hz (tuning)' : flow.frequency + ' Hz', v => flow.frequency = Math.abs(v - flow.tuning) <= .5 ? null : v),
      p.control('Tracers', () => [500, flowCount], () => flow.count, () => String(flow.count), v => flow.count = v),
      p.control('Trail length', () => [2, flowTrail], () => flow.trail, () => fmt(flow.trail / flowDefaults.trail * 100, 0) + '%', v => flow.trail = v));
    p.rows.append(gpuRow);
  }
  /* True where a tracer may start: in open air, clear of the port bodies, recesses and walls. */
  function flowOpen(region, at) {
    if (region ? !flow.inside.containsPoint(at) || state.speakers.some(s => s.recess && speakerDistance(at, s) < 0)
      : at.z < state.box.d || (state.room.on && (Math.min(...Object.values(wallGaps(at))) < 0 || itemAt(toRoom(at))))) return false;
    return !flow.ducts.some(d => inPipe(d, at, 0));
  }
  /* True inside a port, its wall included, leaving out a number of sections at each end. */
  function inPipe(d, at, ends) {
    const { min, max } = d.box; if (at.x < min.x || at.x > max.x || at.y < min.y || at.y > max.y || at.z < min.z || at.z > max.z) return false;
    for (let j = ends; j < d.body.length - ends; j++) {
      const { p, t, normal: e, side: f, half } = d.body[j], x = at.x - p.x, y = at.y - p.y, z = at.z - p.z; if (Math.abs(x * t.x + y * t.y + z * t.z) > d.slab / 2 + .01) continue;
      const u = Math.abs(x * e.x + y * e.y + z * e.z) / half[0], v = Math.abs(x * f.x + y * f.y + z * f.z) / half[1]; if (isRect(d.p) ? u < 1 && v < 1 : u * u + v * v < 1) return true;
    }
    return false;
  }
  function placeTracer(t) {
    const pick = list => list[Math.floor(Math.random() * list.length)], place = Math.random();
    t.fresh = true; t.spent = 0; t.life = 1.5 + 3 * Math.random(); t.duct = null;
    if (place > .4) for (let i = 0; i < 6; i++) {
      t.region = place > .72 ? 1 : 0;
      if (t.region && !state.mesh && place > .86) for (const k of ['x', 'y', 'z']) t[k] = flow.inside.min[k] + (flow.inside.max[k] - flow.inside.min[k]) * Math.random();
      else {
        const q = pick(flow.sources[t.region]), r = q.radius * 3.5 * Math.random() ** .6, w = q.free ? 1.5 * Math.random() - .5 : Math.random(), a = 2 * Math.PI * Math.random(), across = Math.sqrt(1 - w * w);
        for (const k of ['x', 'y', 'z']) t[k] = q.center[k] + r * (w * q.axis[k] + across * (Math.cos(a) * q.normal[k] + Math.sin(a) * q.side[k]));
      }
      if (flowOpen(t.region, t)) return;
    }
    t.duct = pick(flow.ducts); t.s = t.duct.start + (t.duct.L - t.duct.start) * Math.random();
    if (isRect(t.duct.p)) { t.u = 2 * Math.random() - 1; t.v = 2 * Math.random() - 1; }
    else { const r = Math.sqrt(Math.random()), a = 2 * Math.PI * Math.random(); t.u = r * Math.cos(a); t.v = r * Math.sin(a); }
  }
  /* Moves one tracer by dt seconds (midpoint rule, eddies in one step) and returns its speed in mm/s. swing is the port flow as a share of its steady peak. */
  function stepTracer(t, dt, swing) {
    const d = t.duct;
    if (d) {
      const s0 = clamp(t.s, 0, d.L), m = radiusAt(s0, d.p) / d.p.r, peak = d.peak / (d.area * m * m), rect = isRect(d.p), [hx, hy] = sectionHalf(s0, d.p, false), wide = d.p.dir === 'Up' || d.p.dir === 'Down' ? [hx, hy] : [hy, hx];
      const y = flow.quality !== 'High' ? Infinity : rect ? Math.min((1 - Math.abs(t.u)) * wide[0], (1 - Math.abs(t.v)) * wide[1]) : (1 - Math.hypot(t.u, t.v)) * wide[0], layer = wallLayer(peak, flow.omega, airViscosity);
      // Next to the wall the flow is slower and ahead in time.
      const pace = y > 12 * layer.thickness ? swing : flow.drive.size * layerSpeed(layer, y, flow.drive.angle);
      const speed = s => -d.peak * pace / (d.area * (radiusAt(clamp(s, 0, d.L), d.p) / d.p.r) ** 2), v = speed(t.s + speed(t.s) * dt / 2);
      t.s += v * dt;
      const R = Math.sqrt(d.area / Math.PI), rough = Math.hypot(Math.sqrt(2 * d.eddies / 3), layer.friction * Math.exp(-((y / layer.thickness) ** 2))); let across = 0;
      if (rough > faint) {
        eddies(t.u * wide[0] / R, t.v * wide[1] / R, (t.s + d.travel) / R, d.clock, 0, eddyOut); const near = clamp(y / (.3 * R), 0, 1), k = rough * near * near * (3 - 2 * near) * dt;
        t.u = clamp(t.u + eddyOut[0] * k / wide[0], -1, 1); t.v = clamp(t.v + eddyOut[1] * k / wide[1], -1, 1); t.s += eddyOut[2] * k; across = k / dt * Math.hypot(eddyOut[0], eddyOut[1], eddyOut[2]);
        if (!rect) { const r = Math.hypot(t.u, t.v); if (r > 1) { t.u /= r; t.v /= r; } }
      }
      const s = clamp(t.s, 0, d.L), q = pathAt(s, d.p), { normal, side, half } = sectionFrame(q, s, d.p, false);
      q.p.addScaledVector(normal, t.u * half[0]).addScaledVector(side, t.v * half[1]).addScaledVector(q.t, t.s - s); t.x = q.p.x; t.y = q.p.y; t.z = q.p.z;
      if (t.s > d.L || t.s < d.start) { t.region = t.s > s ? 1 : 0; t.duct = null; }
      return Math.hypot(v, across);
    }
    const from = [t.x, t.y, t.z]; let [a, b, c] = flowAt(t.region, t.x, t.y, t.z), y = NaN;
    if (Math.hypot(a, b, c) * dt > .3) [a, b, c] = flowAt(t.region, t.x + a * dt / 2, t.y + b * dt / 2, t.z + c * dt / 2); // mm; shorter steps need no midpoint
    const fast = Math.hypot(a, b, c);
    if (fast > 50 && flow.quality === 'High') { // air on a surface stays at rest
      const layer = wallLayer(fast, flow.omega, airViscosity); y = wallDistance(t.region, ...from, wallOut); const slow = y < 5 * layer.thickness ? (layer.turbulent ? Math.min(1, y / layer.thickness) ** (1 / 7) : 1 - Math.exp(-y / layer.thickness)) : 1; a *= slow; b *= slow; c *= slow;
    }
    const rough = eddiesAt(t.region, ...from, y); a += rough[0]; b += rough[1]; c += rough[2];
    t.x += a * dt; t.y += b * dt; t.z += c * dt;
    for (const q of flow.sources[t.region]) if (q.duct) {
      const x = t.x - q.center.x, y = t.y - q.center.y, z = t.z - q.center.z, w = x * q.axis.x + y * q.axis.y + z * q.axis.z; if (w > 0 || w < -Math.min(q.radius, q.duct.L)) continue;
      // Only through the opening, not through the side of the pipe.
      if ((from[0] - q.center.x) * q.axis.x + (from[1] - q.center.y) * q.axis.y + (from[2] - q.center.z) * q.axis.z < -1e-6) continue;
      const u = (x * q.normal.x + y * q.normal.y + z * q.normal.z) / q.half[0], v = (x * q.side.x + y * q.side.y + z * q.side.z) / q.half[1];
      if (q.rect ? Math.max(Math.abs(u), Math.abs(v)) < 1 : Math.hypot(u, v) < 1) { t.duct = q.duct; t.u = u; t.v = v; t.s = t.region ? q.duct.L + w : q.duct.start - w; return Math.hypot(a, b, c); }
    }
    if (keepIn(t.region, t)) [t.x, t.y, t.z] = from;
    return Math.hypot(a, b, c);
  }
  /* Keeps a point on the open side of the walls. The flow already turns along them; this takes up what the grid leaves. True when it is inside an object. */
  function keepIn(region, t) {
    if (region) { for (const k of ['x', 'y', 'z']) t[k] = clamp(t[k], flow.inside.min[k], flow.inside.max[k]); if (state.speakers.some(s => s.recess && t.z < s.depth && Math.hypot(t.x - s.x, t.y - s.h) < speakerRadius(s, t.z))) return true; }
    for (const d of flow.ducts) if (inPipe(d, t, 1)) return true;
    if (region) return false;
    const { w, h } = state.box, r = state.room; if (Math.abs(t.x) < w / 2 && t.y > 0 && t.y < h) t.z = Math.max(t.z, state.box.d);
    if (!r.on) return false;
    const q = toRoom(t); Object.assign(t, fromRoom({ x: clamp(q.x, 0, r.w), y: clamp(q.y, 0, r.h), z: clamp(q.z, 0, r.l) })); return !!itemAt(toRoom(t));
  }
  /* Advances the view by one tick. A tick of 0 only fits the tracers to an edit made while paused. */
  function stepFlow(tick = flowTick) {
    const dt = tick / flow.slow, points = flowMesh.geometry.getAttribute('head').data, data = points.array;
    stepDrive(dt); moveCones(); const { portFlow, coneFlow } = flow.drive, swing = portFlow / flow.share;
    flow.sources.forEach((sources, region) => { for (const q of sources) { q.speed = q.full * (q.duct ? portFlow : coneFlow) / q.area; if (q.duct) stepRings(q, region, dt); } stepWalls(region); stepClouds(region, dt); });
    for (const d of flow.ducts) { const R = Math.sqrt(d.area / Math.PI); d.travel += d.full * portFlow / d.area * dt; d.clock += Math.sqrt(2 * d.eddies / 3) / R * dt; d.eddies = decay(d.eddies, R, dt); }
    if (flow.gpu) { stepOnGpu(tick, dt, swing); showThroat(); return; }
    data.copyWithin(4, 0, data.length - 4);
    flow.tracers.forEach((t, i) => {
      if (t.spent >= t.life) placeTracer(t);
      const speed = stepTracer(t, dt, swing), at = i * flowTrail * 4, fade = clamp(Math.min(t.spent, t.life - t.spent) / .35, 0, 1); t.spent += tick;
      // A new tracer, or one moved by an edit, starts a new trail.
      const jump = t.fresh || Math.hypot(t.x - data[at + 4], t.y - data[at + 5], -t.z - data[at + 6]) > 5 + 2 * speed * dt; t.fresh = false;
      for (let j = jump ? flowTrail - 1 : 0; j >= 0; j--) {
        const k = at + j * 4; data[k] = t.x; data[k + 1] = t.y; data[k + 2] = -t.z; data[k + 3] = Math.floor(fade * 100) + Math.min(speed / 1000, 199) / 200;
      }
    });
    points.updateRange.count = flow.count * flowTrail * 4; points.needsUpdate = true; showThroat();
  }
  /* Hardware acceleration: the graphics card moves the tracers, see airflow-gpu.js. Their ages and starting places are still decided here. */
  function setAcceleration() {
    const wanted = flow.accelerate && SPM.airflowGpu.supported(renderer); if (wanted === !!flow.gpu) return;
    if (!wanted) { flow.gpu.dispose(); flow.gpu = null; flowMesh.material = flowMaterials[0]; }
    else {
      const gpu = flow.gpu = SPM.airflowGpu.create(THREE, renderer, flowCount, flowTrail, SPM.airflow.modes), [plain] = flowMaterials, m = plain.clone(); m.defines = { ON_GPU: '' }; m.clippingPlanes = planes;
      m.uniforms = { ...plain.uniforms, points: gpu.trails, newest: gpu.newest, rows: { value: gpu.rows }, longest: { value: flowTick / flowSlows[flowSlows.length - 1] } }; flowMesh.material = flowMaterials[1] = m;
    }
    for (const t of flow.tracers) { t.life = t.spent = 0; t.fresh = true; t.duct = null; } // the two keep separate places, so all start anew
  }
  /* Sends everything that only an edit changes. */
  function sendShape() {
    const { gpu } = flow, u = gpu.uniforms, list = [], texels = () => list.length / 4, set = values => { for (const [k, v] of Object.entries(values)) u[k].value = v; }, at = v => [v.x, v.y, v.z], b = state.box, r = state.room;
    const sources = flow.sources.flat(); for (const q of sources) { const n = q.edge.length, edge = q.edge.flat(); while (edge.length < 24) edge.push(0); list.push(...at(q.center), +q.free, ...at(q.axis), q.duct ? flow.ducts.indexOf(q.duct) : -1, ...at(q.normal), q.half[0], ...at(q.side), q.half[1], q.radius, q.area, +q.rect, n, ...edge); }
    set({ sourceCount: sources.length, ductStart: texels(), ductCount: flow.ducts.length });
    for (const d of flow.ducts) {
      list.push(d.L, d.start, d.area, Math.sqrt(d.area / Math.PI), +isRect(d.p), d.p.thick, d.slab, 0);
      for (let i = 0, n = SPM.airflowGpu.samples; i <= n; i++) { const s = d.L * i / n, q = pathAt(s, d.p), { normal, side, half } = sectionFrame(q, s, d.p, false); list.push(...at(q.p), half[0], ...at(q.t), half[1], ...at(normal), radiusAt(s, d.p) / d.p.r, ...at(side), 0); }
    }
    const items = r.on ? state.furniture.map(itemBounds) : [];
    u.recessStart.value = texels(); for (const s of flow.recesses) list.push(s.x, s.h, s.depth, s.outer, ...s.radii);
    u.itemStart.value = texels(); for (const { lo, hi } of items) list.push(...lo, 0, ...hi, 0);
    set({ modeStart: texels(), modeCount: gpu.modes.length / 12, lastSection: SPM.airflowGpu.samples, recessSides: 4 }); list.push(...gpu.modes); gpu.fill('fixedData', list);
    set({
      recessCount: flow.recesses.length, itemCount: items.length, insideMin: flow.inside.min, insideMax: flow.inside.max, box: new THREE.Vector3(b.w, b.h, b.d), roomOn: r.on, roomSize: new THREE.Vector3(r.w, r.h, r.l), roomAt: new THREE.Vector3(r.x, r.y, r.z), turned: new THREE.Vector2(Math.cos(r.turn * Math.PI / 180), Math.sin(r.turn * Math.PI / 180)),
      detailed: flow.quality === 'High', gridOn: flow.walls.every(Boolean), viscosity: airViscosity, faint, wallReach, ringCore, integral: .3
    });
    if (!u.gridOn.value) { set({ gridMin: [0, 0].map(() => new THREE.Vector3()), gridStep: [0, 0].map(() => new THREE.Vector3(1, 1, 1)), gridCells: [0, 0].map(() => new THREE.Vector3(1, 1, 1)), gridStart: [0, 0] }); return; }
    // The faces of both grids in one list, each texel holding the three faces at the low side of a cell and which of them border air.
    let start = 0; const starts = flow.walls.map(({ grid }) => { const from = start; start += grid.cells.reduce((p, n) => p * (n + 1), 1); return from; });
    flow.packed = new Float32Array(4 * start); flow.walls.forEach((w, k) => {
      const [nx, ny] = w.grid.cells.map(n => n + 1); w.spots = w.now.map((values, a) => {
        const [fx, fy] = w.grid.cells.map((n, i) => n + (i === a)); return Int32Array.from(values, (_, i) => { const x = i % fx, y = Math.floor(i / fx) % fy, z = Math.floor(i / fx / fy), to = 4 * (starts[k] + x + nx * (y + ny * z)); if (w.grid.valid[a][i]) flow.packed[to + 3] += 1 << a; return to + a; });
      });
    });
    const vectors = pick => flow.walls.map(({ grid }) => new THREE.Vector3(...pick(grid))); set({ gridMin: vectors(g => g.min), gridStep: vectors(g => g.h), gridCells: vectors(g => g.cells), gridStart: starts });
  }
  function stepOnGpu(tick, dt, swing) {
    const { gpu } = flow, u = gpu.uniforms, list = [], rings = [], clouds = [], sources = flow.sources.flat(); let n = 0;
    flow.sources.forEach((all, region) => { for (const q of all) { list.push(q.speed, region, n, n + q.rings.length); n += q.rings.length; for (const ring of q.rings) rings.push(ring.u, ring.v, ring.w, ringScale(q, ring), ringStrength(q, ring), 0, 0, 0); } for (const c of flow.clouds[region]) if (c.speed > faint) clouds.push(c.x, c.y, c.z, c.size, c.speed, c.clock, c.seed, region); });
    u.ductMoving.value = sources.length; for (const d of flow.ducts) list.push(d.eddies, d.travel, d.clock, d.peak);
    u.ringStart.value = list.length / 4; list.push(...rings); u.cloudStart.value = list.length / 4; list.push(...clouds); gpu.fill('moving', list);
    if (u.gridOn.value) { for (const w of flow.walls) w.now.forEach((values, a) => { const to = w.spots[a]; for (let i = 0; i < to.length; i++) flow.packed[to[i]] = values[i]; }); gpu.fill('grid', flow.packed); }
    for (const [k, v] of Object.entries({ dt, omega: flow.omega, swing, layerSize: flow.drive.size, layerAngle: flow.drive.angle, count: flow.count, cloudCount: clouds.length / 8 })) u[k].value = v;
    flow.tracers.forEach((t, i) => {
      if (t.spent >= t.life) { placeTracer(t); if (t.duct) gpu.place(i, 2 + flow.ducts.indexOf(t.duct), t.s, t.u, t.v); else gpu.place(i, t.region, t.x, t.y, t.z); }
      gpu.fade(i, clamp(Math.min(t.spent, t.life - t.spent) / .35, 0, 1)); t.spent += tick;
    });
    gpu.step();
  }
  /* Fixed steps keep the motion the same at any display rate; after a stall the flow resumes instead of catching up. */
  function advanceFlow(now) {
    flow.lag = Math.min(flow.lag + (now - flow.last) / 1000, 3 * flowTick); flow.last = now; if (flow.paused) flow.lag = 0;
    for (; flow.lag >= flowTick; flow.lag -= flowTick) { stepFlow(); dirty = true; }
  }
  /* Sound view: the wave equation solved in time on the room grid, driven by the calculated cone and port displacement.
     The surfaces absorb by a real admittance, constant over frequency. Pressures are in Pa. */
  const soundDefaults = { slow: 100, frequency: null, signal: 'Tone', view: 'Pressure', height: 700, upright: false };
  const soundColors = { Pressure: ['#2f6fed', '#8fb4e8', '#e9edef', '#f0a27a', '#d9402b'], Loudness: flowColors }, soundRange = 30;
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
    const cones = state.speakers.filter(s => s.active && s.cone * s.exc > 0), problem = roomError() || (!Number.isFinite(m.fb) ? 'A valid tuning estimate is required.' : !cones.length ? 'Select a speaker with excursion under Air velocity.' : '');
    panel.body.hidden = !!problem; panel.warning.hidden = !problem; if (problem) { panel.warning.textContent = 'No sound. ' + problem; return; }
    const { min, max } = cabinetBox(), key = JSON.stringify([r, state.furniture, state.box.d, min, max]);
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
    const swept = cones.map(s => peakFlow([s], 1) / (2 * Math.PI)), total = swept.reduce((a, b) => a + b, 0);
    sound.sources = [...cones.map((s, i) => ({ part: 0, volume: swept[i], cell: cell({ x: s.x, y: s.h, z: -step }) })),
    ...state.ports.map((p, i) => ({ part: 1, volume: total * m.ports[i].conductance / m.conductance, cell: cell({ x: p.x, y: p.h, z: state.box.d + p.shift + Math.min(step, mouthGap(p) / 2) }) }))];
    if (sound.sources.some(s => s.cell < 0) || !g.stiffest) { panel.body.hidden = true; panel.warning.hidden = false; panel.warning.textContent = 'No sound. There is too little open air around the cabinet.'; return; }
    const drive = JSON.stringify([m.fb, sound.sources]); if (drive !== sound.drive) { sound.drive = drive; clearSound(); }
    sound.tuning = m.fb; sound.running = true;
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
  function clearSound() {
    const n = sound.grid.volume.length; sound.now = new Float32Array(n); sound.before = new Float32Array(n); sound.square = new Float32Array(n);
    Object.assign(sound, { time: 0, phase: 0, swell: 0, lag: 0, box: [0, 0], moved: [[0, 0], [0, 0]], count: 0, scale: 0, loudest: 0 });
  }
  function soundFrequency() { return Math.min(sound.frequency ?? sound.tuning, sound.highest); }
  function pulseGap() { const r = state.room; return 3 / soundFrequency() + 3 * Math.hypot(r.w, r.h, r.l) / 1000 / airSpeed; }
  function applySound() {
    const r = state.room, loud = sound.view === 'Loudness', height = Math.min(sound.height, r.h);
    for (const s of soundSlices) {
      const e = s.mesh.material.uniforms, flat = s.axis === 'y'; s.mesh.visible = flat || sound.upright; s.at = flat ? height / 1000 : r.x / 1000; s.mesh.position.set(flat ? r.w / 2 : r.x, flat ? height : r.h / 2, r.l / 2);
      e.loud.value = +loud; e.relief.value = flat && !loud ? 110 : 0; e.ramp.value = soundColors[sound.view].map(c => new THREE.Color(c));
    }
    sound.panel.bar.style.background = 'linear-gradient(90deg,' + soundColors[sound.view].join(',') + ')'; sound.panel.title.textContent = loud ? 'Sound level' : 'Sound pressure'; sound.panel.ticks = '';
    sound.panel.controls.forEach(show => show()); drawSound();
  }
  /* One time step. The cones follow the signal at their entered excursion. The port air is a mass on the spring of the box
     air: y″ + ω_b y′ + ω_b² y = −ω_b² x, the resonance used by the airflow view with its phase. Only volume displacement
     enters the room, so no steady pressure builds up. */
  function stepSound() {
    const g = sound.grid, dt = sound.dt, f = soundFrequency(), { now, before, square, damp, gain } = sound, [lx, ly, lz] = g.link, [, dy, dz] = g.stride;
    let cone;
    if (sound.signal === 'Tone') { sound.phase = (sound.phase + 2 * Math.PI * f * dt) % (2 * Math.PI); sound.swell += (1 - sound.swell) * Math.min(1, .7 * f * dt); cone = sound.swell * Math.sin(sound.phase); }
    else cone = Math.exp(-((Math.PI * f * (sound.time - 1.1 / f)) ** 2));
    sound.time += dt; if (sound.signal === 'Pulse' && sound.time > pulseGap()) sound.time = 0;
    const wb = 2 * Math.PI * sound.tuning, parts = Math.ceil(wb * dt / .2), h = dt / parts, box = sound.box;
    for (let i = 0; i < parts; i++) { box[1] = (box[1] - h * wb * wb * (box[0] + cone)) / (1 + h * wb); box[0] += h * box[1]; }
    const push = [cone, box[0]].map((x, i) => { const [one, two] = sound.moved[i]; sound.moved[i] = [x, one]; return x - 2 * one + two; });
    const window = 6 * Math.max(1 / f, sound.signal === 'Pulse' ? pulseGap() : 0) / dt, share = 1 / Math.min(++sound.count, window);
    for (let n = g.start; n < g.end; n++) {
      const p = now[n], flow = lx[n] * (now[n + 1] - p) + lx[n - 1] * (now[n - 1] - p) + ly[n] * (now[n + dy] - p) + ly[n - dy] * (now[n - dy] - p) + lz[n] * (now[n + dz] - p) + lz[n - dz] * (now[n - dz] - p);
      before[n] = (2 * p - (1 - damp[n]) * before[n] + gain[n] * flow) / (1 + damp[n]);
    }
    for (const s of sound.sources) before[s.cell] += airDensity * airSpeed ** 2 * s.volume * push[s.part] / g.volume[s.cell] / (1 + damp[s.cell]);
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
    dirty = true;
  }
  function advanceSound(now) {
    const passed = Math.min((now - sound.last) / 1000, .05) / sound.slow; sound.last = now;
    for (const s of soundSlices) s.mesh.material.uniforms.fade.value = roomFade;
    if (sound.paused) return;
    sound.lag += passed; sound.elapsed = passed; for (; sound.lag >= sound.dt; sound.lag -= sound.dt) stepSound();
    drawSound();
  }
  function buildSoundPanel() {
    const restart = () => { clearSound(); applySound(); };
    const p = sound.panel = viewPanel('soundLegend', sound, 'Sound pressure', () => { for (let i = 0; i < 4; i++) stepSound(); drawSound(); }, () => { Object.assign(sound, soundDefaults); restart(); }, applySound);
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
  /* Large button that shows or hides a simulated view. Only one view runs at a time. */
  function viewButton(parent, path, fn) {
    const b = button(parent, '', fn), icon = node('span'), label = node('span'); b.append(icon, label);
    icon.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="' + path + '"/></svg>';
    b.show = (on, text) => { label.textContent = text; b.className = on ? 'view-toggle' : 'view-toggle active'; }; return b;
  }
  let airButton = null;
  function showViewButtons() {
    airButton?.show(flow.on, flow.on ? 'Hide airflow' : 'Show airflow'); soundButton?.show(sound.on, sound.on ? 'Hide sound in the room' : 'Show sound in the room');
  }
  function buildViews() {
    const v = $('views');
    for (const [name, dir] of [['Iso', [1, .55, 1]], ['Front', [0, 0, 1]], ['Back', [0, 0, -1]], ['Left', [-1, 0, 0]], ['Right', [1, 0, 0]], ['Top', [0, 1, .0001]]])
      button(v, name, () => setView(dir, true));
    const room = button(v, 'Room', setRoomView); room.id = 'roomView'; room.hidden = true;
    airButton = viewButton(v, 'M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7a2 2 0 1 1-2 2', () => { flow.on = !flow.on; if (flow.on) sound.on = false; refresh(); });
    airButton.id = 'airflow'; showViewButtons();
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
    if (workspace !== 'Geometry') return;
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
    const r = canvas.getBoundingClientRect(); renderer.setSize(r.width, r.height, false);
    // The sound panel covers the left of a wide view, so the picture moves right to clear it.
    camera.aspect = r.width / Math.max(1, r.height); if (sound.on && r.width > 700) camera.setViewOffset(r.width, r.height, -130, 0, r.width, r.height); else camera.clearViewOffset(); flowMesh.material.uniforms.view.value.set(r.width, r.height); dirty = true;
  }
  new ResizeObserver(resize).observe(canvas);
  controls.addEventListener('change', () => dirty = true);
  function loop() {
    requestAnimationFrame(loop); if (workspace !== 'Geometry') return; if (flight) advance(performance.now()); controls.update(); if (flow.running) advanceFlow(performance.now()); if (sound.running) advanceSound(performance.now());
    if (state.room.on && roomFade < 1) {
      roomFade = calm.matches ? 1 : Math.min(1, roomFade + .05); dirty = true;
      for (const m of [plaster, floorMat, ceilingMat, hardMat, softMat]) m.opacity = roomFade;
      roomLineMat.opacity = roomFade * .22; gapMat.opacity = dotMat.opacity = roomFade;
    }
    if (dirty) {
      const stencil = renderer.state.buffers.stencil;
      stencil.setMask(0xff); renderer.clear();
      const meshes = []; model.traverse(o => { if (o.isMesh) meshes.push(o); });
      const groups = [['cabinet', 0xb8c3c6], ...state.ports.map((p, k) => ['port' + k, p.color]), ...state.speakers.flatMap((s, k) => [['speaker' + k, s.color], ['driver' + k, 0x66757b]]), ...state.areas.map((a, k) => ['area' + k, 0x5c666a])];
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
  /* Workspaces share one build. The hidden one does no drawing or solving. */
  let workspace = 'Geometry';
  const response = SPM.simulation.createView({ $, node, note, notes, table, pill, button, clear, fmt, download, message, conform, math: { mi, mn, mo, word, frac, sub, sup, mrow, paren } },
    () => ({ simulation: state.simulation, geometry: { outside: state.mesh ? null : { w: state.box.w / 1000, h: state.box.h / 1000, d: state.box.d / 1000 }, drivers: (state.speakers.some(s => s.active) ? state.speakers.filter(s => s.active) : state.speakers).map(s => [s.x / 1000, (s.h - state.box.h / 2) / 1000]), mouths: state.ports.map(p => { const at = rearOpening(p) || { x: p.x, y: p.h }; return [at.x / 1000, (at.y - state.box.h / 2) / 1000]; }), size: state.mesh ? null : { w: (state.box.w - 2 * state.box.t) / 1000, h: (state.box.h - 2 * state.box.t) / 1000, d: (state.box.d - 2 * state.box.t) / 1000 }, thickness: state.box.t / 1000, volume: calculate().volume / 1000, ducts: state.ports.map(duct), names: state.ports.map(p => p.name) } }), () => response.update());
  function buildWorkspaces() {
    const bar = $('workspaces'), names = ['Geometry', 'Response'];
    const buttons = names.map(name => button(bar, name, () => {
      workspace = name; show(); if (name === 'Response') response.update(); else { flow.last = sound.last = performance.now(); resize(); }
    }));
    const show = () => names.forEach((name, i) => { const on = name === workspace; $('work' + name).hidden = !on; buttons[i].className = on ? 'active' : ''; buttons[i].setAttribute('aria-pressed', String(on)); });
    show(); response.buildInputs();
  }
  buildWorkspaces(); buildFileButtons(); buildThemeButtons(); buildFlowPanel(); buildSoundPanel();
  rebuildInputs(); resize(); buildViews(); refresh(); loop();
})();