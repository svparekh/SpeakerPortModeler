(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const navigationHint = 'Drag to orbit · right-drag to pan · scroll to zoom · arrows nudge selection';
  /* A speaker drawn from an imported file: the number of the mesh, or empty for the drawn driver; the side of the file that shows its front; mm moved forward; the part that moves with the cone. */
  const noModel = { style: 'Automatic', outline: true, model: '', modelFaces: 'Front', modelShift: 0, modelCone: '' }, styles = ['Automatic', 'Cone', 'Dome'], faces = ['Front', 'Back', 'Left', 'Right', 'Up', 'Down'];
  /* Driver values are the makers', under Physics. Frame, cutout and depth: dealer listings, see docs/REFERENCES.md. The tweeter's excursion is a placeholder; none is published. */
  const { w5, rst28, nameOf } = SPM.simulation, coneFrom = area => 20 * Math.sqrt(area / Math.PI), blankDriver = () => SPM.simulation.defaults().driver; // cm² to mm across
  const initial = () => ({
    box: { w: 225, h: 423, d: 227, t: 13, opacity: .32, goal: 40, meshVolume: 0 },
    speakers: [
      { name: nameOf(w5), diam: 155.8, cone: coneFrom(w5.sd), rear: 109.4, exc: w5.xmax, depth: 81, outerDepth: 40, x: 0, h: 163.5, shape: 'Trapezoid', recess: true, active: true, sealed: false, driver: { ...blankDriver(), ...w5 }, color: '#d98b3a', ...noModel },
      { name: nameOf(rst28), diam: 104.7, cone: coneFrom(rst28.sd), rear: 73, exc: 1, depth: 44.4, outerDepth: 13, x: 0, h: 333, shape: 'Two cylinders', recess: true, active: false, sealed: true, driver: { ...blankDriver(), ...rst28 }, color: '#8e6fd0', ...noModel }
    ],
    ports: [{ name: 'Port', section: 'Round', x: 0, h: 321, shift: 46, r: 20.4, rw: 60, rh: 22, thick: 4, flare: 51, straight: 51, innerStraight: 0, angle: 0, radius: 51 * 2 / Math.PI, dir: 'Down', inside: 1.9, outside: 2.5, shape: 'S-curve', edgeInside: 'None', edgeInsideLength: 10, edgeInsideWidth: 10, edgeOutside: 'None', edgeOutsideLength: 10, edgeOutsideWidth: 10, color: '#1d9ec7' }],
    activePort: 0,
    /* The port being edited and positioned; calculations use every port. */
    get port() { return this.ports[this.activePort]; },
    /* Speaker location: cabinet center from the left wall and the wall behind it, base height above the floor. */
    room: { on: false, w: 4000, l: 5000, h: 2400, x: 1200, z: 600, y: 500, turn: 0, absorb: 10 },
    /* Obstructions in the room, described at newItem. */
    furniture: [],
    slice: { x: { on: false, v: 0, flip: false }, h: { on: false, v: 211, flip: false }, d: { on: false, v: 113, flip: false } },
    areas: [{ name: 'Amp plate', face: 'Back', u: 0, v: 204.5, w: 155, h: 155, depth: 0 }],
    target: 50, flareCount: 2, simulation: SPM.simulation.defaults(), damping: SPM.damping.defaults(), mesh: null, meshName: '', meshScale: 1, meshRot: { x: 0, y: 0, z: 0 }, meshPos: { x: 0, y: 0, z: 0 }
  });
  const speakerMeshes = new Map(); // number → { name, parts: [{ name, color, geometry }] }; kept for undo
  let originalMesh = null, meshCheck = null, openEdges = null, rectDims = null, skippedHoles = [], lastLength = null;
  let state = initial(), selected = 'Port', picking = false, dirty = true;
  /* Every speaker has its own driver. simulation.driver is that of the first one driving the box; without any, of the first that could. The number of drivers is that of the speakers that do. */
  const spareDriver = blankDriver(), mainSpeaker = () => inUse()[0] ?? state.speakers.find(s => !s.sealed) ?? state.speakers[0];
  function linkDriver() { Object.defineProperty(state.simulation, 'driver', { enumerable: true, configurable: true, get: () => mainSpeaker()?.driver ?? spareDriver, set: v => { Object.assign(mainSpeaker()?.driver ?? spareDriver, v); } }); Object.defineProperty(state.simulation, 'count', { enumerable: true, configurable: true, get: () => Math.max(1, inUse().length), set() { } }); }
  linkDriver();
  const un = SPM.uncertainty, labels = SPM.errorLabel.create({ $, node }), { value: labelled, element: errorOf } = labels;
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
      innerStraight: [0, 150, 1], angle: [-360, 360, 1], radius: [20, 90, .5], inside: [1, 3, .05], outside: [1, 3, .05],
      edgeInsideLength: [1, 40, .5], edgeInsideWidth: [1, 40, .5], edgeOutsideLength: [1, 40, .5], edgeOutsideWidth: [1, 40, .5]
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
  const frame = SPM.workspace.create({ $, node, button, clear }, () => response.showCharts());
  const meshInputs = { dims: [], vol: null };
  let meshAir = null; // bounds of the air space of a mesh that has an inner surface, as placed
  /* Rebuilds the mesh from the original: scale, rotate (XYZ), re-seat on the floor centered in X with the
     front face at depth 0, then add the offset. */
  function updateMesh(resetVolume) {
    const box = state.box, s = state.meshScale, r = state.meshRot, t = state.meshPos, rad = Math.PI / 180;
    if (meshCheck?.of !== originalMesh) meshCheck = { of: originalMesh, ...SPM.meshFile.inspect((originalMesh.index ? originalMesh.toNonIndexed() : originalMesh).getAttribute('position').array) };
    const g = originalMesh.clone(), lines = new THREE.BufferGeometry(); lines.setAttribute('position', new THREE.BufferAttribute(meshCheck.open.slice(), 3));
    for (const x of [g, lines]) x.scale(s, s, s).applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(r.x * rad, r.y * rad, r.z * rad)));
    g.computeBoundingBox(); const bb = g.boundingBox, size = bb.getSize(new THREE.Vector3());
    const move = [-(bb.min.x + bb.max.x) / 2 + t.x, -bb.min.y + t.y, -bb.max.z + t.z]; for (const x of [g, lines]) x.translate(...move); openEdges?.dispose(); openEdges = lines;
    const cavity = SPM.meshFile.airSpace(meshCheck).kind === 'cavity' && meshCheck.shells.find(s => s.depth === 1); meshAir = cavity ? new THREE.Box3() : null;
    if (cavity) { const at = g.getAttribute('position'), v = new THREE.Vector3(); for (const t of cavity.list) for (let k = 3 * t; k < 3 * t + 3; k++) meshAir.expandByPoint(physical(v.fromBufferAttribute(at, g.index ? g.index.getX(k) : k))); }
    if (state.mesh) state.mesh.dispose();
    state.mesh = g; box.w = size.x; box.h = size.y; box.d = size.z;
    if (resetVolume) box.meshVolume = 0;
    if (meshInputs.vol) meshInputs.vol.value = meshInputs.vol.lastValue = box.meshVolume;
    meshInputs.dims.forEach((input, i) => input.value = input.lastValue = [box.w, box.h, box.d][i]);
  }
  function addSpeaker() {
    state.speakers.push({ name: 'Speaker ' + (state.speakers.length + 1), diam: 100, cone: 80, rear: 80, exc: 5, depth: 40, outerDepth: 20, x: 0, h: state.box.h / 2, shape: 'Trapezoid', recess: true, active: false, sealed: false, driver: { ...blankDriver(), sd: Number((Math.PI * 16).toPrecision(6)), xmax: 5 }, color: ['#d98b3a', '#8e6fd0', '#3aa86b', '#d9534f'][state.speakers.length % 4], ...noModel });
    choose('Speaker ' + (state.speakers.length - 1));
  }
  function removeSpeaker(i) {
    state.speakers.splice(i, 1);
    if (selected !== 'Port') { const k = +selected; selected = k === i ? 'Port' : k > i ? String(k - 1) : selected; }
    follow(); pickDriver(driverShown > i ? driverShown - 1 : driverShown); rebuildInputs(); refresh();
  }
  function removePort(i) {
    state.ports.splice(i, 1); if (state.activePort > i || state.activePort === state.ports.length) state.activePort--;
    picking = false; follow(); rebuildInputs(); refresh();
  }
  /* The component whose fields are shown: 'Cabinet', 'Room', 'Slices', or 'Speaker', 'Port', 'Area' or 'Item' with its number. Speakers and ports are
     also what the position controls and the arrow keys move. */
  let component = 'Cabinet';
  /* The speaker whose driver is shown under Physics. */
  let driverShown = 0; const shownDriver = () => state.speakers[driverShown]?.driver ?? state.simulation.driver;
  function pickDriver(i) { driverShown = clamp(i, 0, Math.max(0, state.speakers.length - 1)); response.buildInputs(); }
  function choose(key) {
    const [kind, i] = key.split(' '); component = key; picking = false;
    if (kind === 'Port') { state.activePort = +i; selected = 'Port'; } if (kind === 'Speaker') { selected = i; pickDriver(+i); }
    rebuildInputs(); refresh();
  }
  /* Keeps the shown component in step after the position target changed, or a component went away. */
  function follow() {
    const [kind, i] = component.split(' ');
    if (kind === 'Speaker' || kind === 'Port') component = selected === 'Port' ? 'Port ' + state.activePort : 'Speaker ' + selected;
    if ((kind === 'Area' && !state.areas[i]) || (kind === 'Item' && !state.furniture[i])) component = kind === 'Item' ? 'Room' : 'Cabinet';
  }
  const drawnParts = { Cabinet: ['Cabinet'], Speaker: ['Speaker', 'Position'], Port: ['Port', 'Position', 'Length'], Area: ['Areas'], Damping: ['Damping'], Room: ['Room'], Item: ['Room'], Slices: ['Slices'] };
  function showComponent() {
    const [kind, i] = component.split(' '), only = (list, card) => list.forEach(c => c.hidden = !!card && c !== card);
    for (const part of new Set(Object.values(drawnParts).flat())) $('part' + part).hidden = !drawnParts[kind].includes(part);
    const cards = id => [...$(id).children].filter(c => c.className === 'card');
    only(cards('speakers'), kind === 'Speaker' && cards('speakers')[i]); only(cards('areas'), kind === 'Area' && cards('areas')[i]);
    only([...$('room').children], kind === 'Item' && cards('room')[i]);
    if (kind === 'Room') only(cards('room'), {}); // each obstruction has its own row in the tree
    const b = state;
    frame.drawTree([{ label: 'Cabinet', key: 'Cabinet' },
    { label: 'Speakers', add: ['Add speaker', addSpeaker], children: b.speakers.map((s, k) => ({ label: s.name, key: 'Speaker ' + k, color: s.color, shown: s.recess, toggle: () => { s.recess = !s.recess; rebuildInputs(); refresh(); }, remove: () => removeSpeaker(k) })) },
    { label: 'Ports', add: ['Add port', addPort], children: b.ports.map((p, k) => ({ label: p.name, key: 'Port ' + k, color: p.color, copy: () => { state.activePort = k; addPort(); }, remove: b.ports.length > 1 ? () => removePort(k) : null })) },
    { label: 'Additional areas', add: ['Add area', addArea], children: b.areas.map((a, k) => ({ label: a.name, key: 'Area ' + k, remove: () => { state.areas.splice(k, 1); follow(); rebuildInputs(); refresh(); } })) },
    { label: 'Damping material', key: 'Damping' },
    { label: 'Room', key: 'Room', shown: b.room.on, toggle: () => { b.room.on = !b.room.on; if (!b.room.on) { if (component !== 'Room') follow(); setView([viewDirection.x, viewDirection.y, viewDirection.z], true); } rebuildInputs(); refresh(); }, children: b.room.on ? b.furniture.map((f, k) => ({ label: f.name, key: 'Item ' + k, remove: () => { state.furniture.splice(k, 1); follow(); rebuildInputs(); refresh(); } })) : [] },
    { label: 'Slice planes', key: 'Slices' }], component, choose);
  }
  function rebuildInputs() {
    const sp = clear('speakers');
    state.speakers.forEach((s, i) => {
      const card = node('div', 'card'); sp.append(card);
      check(card, 'Enable', s.recess, v => { s.recess = v; rebuildInputs(); }); const role = roleOf(s); if (!s.recess || s.active) { if (role) note(card, role, s.recess ? 'error' : undefined); }
      textField(card, 'Name', s, 'name'); field(card, 'Color', s.color, v => s.color = v, { type: 'color', live: true }); numeric(card, 'Frame diameter (mm)', s, 'diam', 1);
      const driverChanged = () => { followDriver(); rebuildInputs(); response.buildInputs(); };
      choice(card, 'Type', s.driver, 'type', SPM.simulation.types, driverChanged); response.library(card, s.driver, () => { driverChanged(); refresh(); });
      const drives = check(card, 'Drives the box', s.active, v => { s.active = v; rebuildInputs(); response.buildInputs(); }); drives.disabled = s.sealed || !s.recess; drives.title = s.sealed ? 'A speaker with a sealed back cannot drive the box' : s.recess ? '' : 'The speaker is turned off'; check(card, 'Sealed back', s.sealed, v => { s.sealed = v; if (v) s.active = false; rebuildInputs(); response.buildInputs(); });
      if (s.recess && !s.active && !s.sealed) note(card, 'Calculated with a still cone. A real one would move with the pressure in the box. Turn on one of the two switches if that fits this speaker.');
      if (s.shape !== 'Cylinder') numeric(card, 'Rear recess diameter (mm)', s, 'rear', 1);
      field(card, 'Depth (mm)', s.depth, v => { s.depth = v; s.outerDepth = Math.min(s.outerDepth, v); rebuildInputs(); }, { min: 0 });
      numeric(card, 'Center X (mm)', s, 'x'); numeric(card, 'Height (mm)', s, 'h');
      choice(card, 'Recess shape', s, 'shape', ['Trapezoid', 'Two cylinders', 'Cylinder'], rebuildInputs);
      if (s.shape === 'Two cylinders') numeric(card, 'Outside cylinder depth (mm)', s, 'outerDepth', 0, s.depth);
      check(card, 'Show the recess', s.outline, v => s.outline = v);
      if (s.model) {
        const { name, parts } = speakerMeshes.get(s.model); note(card, 'Drawn from ' + name + '. The recess above still sets volume and clearances.');
        choice(card, 'Front of the file', s, 'modelFaces', faces); field(card, 'Move forward (mm)', s.modelShift, v => s.modelShift = v, { live: true, range: [-50, 50, .5] });
        if (parts.length > 1) field(card, 'Part that moves', s.modelCone || 'None', v => s.modelCone = v === 'None' ? '' : v, { choices: ['None', ...parts.map(p => p.name)] });
        button(card, 'Use the drawn driver', () => { Object.assign(s, { model: '', modelCone: '' }); rebuildInputs(); refresh(); });
      } else { choice(card, 'Drawn as', s, 'style', styles); meshes.picker(card, 'Use a model file…', 'Speaker ' + i); }
      button(card, 'Remove speaker', () => removeSpeaker(i));
    });
    notes(sp, 'speakers', ['Cone area Sd and excursion Xmax are entered for each speaker under Physics. The driver of a speaker that drives the box moves the air in the box and in the ports. With complete driver data its travel is calculated at the entered voltage.', 'A sealed back means the speaker has its own closed housing, as most tweeters do: its cone never moves air in the box. Its body still counts for net volume, clearances and the airflow solver.', 'A speaker that is turned off is not in the model: no hole, no body and no cone, in every calculation. A speaker that should drive the box but lacks driver values is left out of the graphs and the solver until they are entered.', 'Rear recess diameter sets the recess shape: the back of the trapezoid, or the inner cylinder.']);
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
      const chip = button(chips, q.name, () => { choose('Port ' + i); });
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
    for (const [end, name] of [['edgeOutside', 'Outside'], ['edgeInside', 'Inside']]) {
      choice(g, name + ' end edge', p, end, edgeShapes, rebuildInputs); if (p[end] === 'None') continue;
      numeric(g, name + (p[end] === 'Radius' ? ' edge radius (mm)' : ' edge length a (mm)'), p, end + 'Length', .1); if (p[end] !== 'Radius') numeric(g, name + ' edge width b (mm)', p, end + 'Width', .1);
    }
    field(g, 'Color', p.color, v => p.color = v, { type: 'color', live: true });
    if (state.ports.length > 1) remove = button(g, 'Remove ' + p.name, () => removePort(state.activePort));
    notes(g, 'geometry', ['Bend direction is viewed from outside the back panel. A negative angle reverses the chosen direction. Straights lie on either side of the bend.',
      'Mouth × multiplies the throat radius, or both the width and height of a rectangular throat. Width stays horizontal at the back panel.',
      'An edge setting rounds the inner edge at that end of the port. The bore opens by b over the last a millimetres, on top of a flare, and the length stays the same. A curve wider than the wall is thick forms a lip on the outside.',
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
    field(b, 'Mesh scale multiplier', state.meshScale, v => { const k = v / state.meshScale; state.meshScale = v; if (state.mesh) { box.meshVolume *= k ** 3; updateMesh(); } }, { min: 0.000001, live: true });
    meshes.picker(b, 'Import an enclosure…', 'Enclosure');
    note(b, state.mesh ? 'Imported ' + state.meshName + '. X is width, Y height and +Z the front.' : 'Import a 3MF, OBJ, GLB or STL file, or use the rectangular dimensions.');
    if (state.mesh && !meshCheck.sealed) note(b, 'The mesh is not closed. ' + meshCheck.open.length / 6 + ' edges without a matching neighbor are marked in red.', 'error');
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
    buildAreas(); buildDamping(); showComponent();
  }
  const meshes = SPM.meshImport.create({
    $, node, button, THREE, fflate: globalThis.fflate, scale: () => state.meshScale, wall: () => state.box.t, roles: () => [{ key: 'Enclosure', label: 'Enclosure' }, ...state.speakers.map((s, i) => ({ key: 'Speaker ' + i, label: (state.speakers.findIndex(o => o.name === s.name) < i ? i + 1 + ' ' : '') + s.name }))],
    use({ role, name, parts, volume, wall }) {
      if (role !== 'Enclosure') {
        const id = THREE.MathUtils.generateUUID(); speakerMeshes.set(id, { name, parts: parts.map(p => ({ name: p.name, color: p.color, geometry: meshGeometry(p.positions) })) }); Object.assign(state.speakers[role.slice(8)], { model: id, modelFaces: 'Front', modelShift: 0, modelCone: '' });
      } else {
        const { box } = state; if (!state.mesh) rectDims = { w: box.w, h: box.h, d: box.d }; originalMesh = meshGeometry(SPM.meshFile.merged(parts)); state.meshName = name; // undo may bring the former mesh back
        updateMesh(true); box.meshVolume = Number(volume.toFixed(4)); if (wall) box.t = wall;
      }
      rebuildInputs(); refresh(); message('Imported ' + name);
    }
  });
  function meshGeometry(positions) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(positions, 3)); g.computeVertexNormals(); g.computeBoundingBox(); return g; }
  function addArea() { state.areas.push({ name: 'Area', face: 'Back', u: 0, v: state.box.h / 2, w: 50, h: 50, depth: 0 }); choose('Area ' + (state.areas.length - 1)); }
  function buildAreas() {
    const a = clear('areas');
    state.areas.forEach((v, i) => {
      const c = node('div', 'card'); a.append(c); textField(c, 'Name', v, 'name');
      choice(c, 'Face', v, 'face', ['Back', 'Front', 'Left', 'Right', 'Top', 'Bottom']);
      numeric(c, 'Horizontal center (mm)', v, 'u'); numeric(c, 'Vertical center (mm)', v, 'v', 0);
      numeric(c, 'Width (mm)', v, 'w', 1); numeric(c, 'Height (mm)', v, 'h', 1); numeric(c, 'Inward depth (mm)', v, 'depth', 0);
      button(c, 'Remove area', () => { state.areas.splice(i, 1); follow(); rebuildInputs(); refresh(); });
    });
    note(a, 'Areas are visual. Volume and tuning treat them as plain enclosure wall; only the clearances that name an area use it.');
    notes(a, 'areas', ['Horizontal center is measured from the face center, positive to the right as seen from outside that face (top and bottom: as seen from the front). Vertical center is measured from the bottom; top and bottom use depth from the front instead. Depth is measured inward from the outside face.']);
  }
  function buildDamping() {
    const p = clear('damping'), d = state.damping, { materials, walls, places, options } = SPM.damping, m = materials[d.material];
    choice(p, 'Material', d, 'material', options.material, () => { if (materials[d.material]) d.density = materials[d.material].at[0]; buildDamping(); });
    if (d.material === 'None') { note(p, 'Wool, stuffing or foam makes the air in the box softer and takes some of its motion.'); return; }
    numeric(p, 'Density (kg/m³)', d, 'density', 1, 300);
    if (!m) for (const [label, key] of [['Flow resistivity (Pa·s/m²)', 'resistivity'], ['Fiber thickness (µm)', 'fiber']]) field(p, label, d[key] ?? '', v => { d[key] = v; }, { min: SPM.damping.limits[key][0], max: SPM.damping.limits[key][1] });
    choice(p, 'Placed as', d, 'place', places, buildDamping);
    if (d.place === places[0]) numeric(p, 'Share of the box (%)', d, 'share', 1, 100); else { numeric(p, 'Thickness (mm)', d, 'thickness', 1, 1000); for (const w of walls) check(p, w + ' wall', d['on' + w], v => d['on' + w] = v); }
    p.append(node('div', 'damping-out')); showDamping();
    notes(p, 'damping', ['The density is that of the material as it lies in the box, so stuffing pressed together counts higher. ' + (m ? 'Flow resistivity and fiber thickness come from published measurements at ' + m.range.join(' to ') + ' kg/m³.' : 'Both values of your own material are needed. The maker may state the flow resistivity in rayl/m, which is the same unit.'),
      'A share of the box lies against the back wall, over its whole width and height. On an imported enclosure, places are measured from the bounds of its inner surface, or, without one, from its outer bounds less the wall thickness. Ports, recesses and areas stay free of material.',
      'Softer air counts like a larger box. The absorption loss is that of heat passing to the fibers and of drag. Both are calculated at the box tuning and used at every frequency. A filling factor other than 1, or a loss QA, entered under Physics takes their place.',
      'The material is taken to stand still and to be even. Loose stuffing moves with the air at low frequencies and then holds it back less.']);
  }
  /* What the material does, beside its inputs. */
  function showDamping(m = calculate()) {
    const out = [...$('damping').children].find(c => c.className === 'damping-out'); if (!out) return; out.replaceChildren(); const properties = SPM.damping.propertiesOf(state.damping), range = SPM.damping.materials[state.damping.material]?.range;
    if (!properties) { note(out, 'Enter the flow resistivity and the fiber thickness. Until then the box counts as empty.', 'error'); return; } if (range && (state.damping.density < range[0] || state.damping.density > range[1])) note(out, 'Nothing was measured at this density, so the flow resistivity is extended from ' + range.join(' to ') + ' kg/m³.', 'error');
    table(out, [['Flow resistivity', fmt(properties.resistivity, 0) + ' Pa·s/m²'], ...(plugged() || !m.filling ? [] : [['Air softer by', fmt(100 * (m.filling.compliance - 1), 0) + ' %' + (state.simulation.compliance === 1 ? ' (estimated)' : ', entered')], ['Absorption loss QA', fmt(state.simulation.qa ?? m.filling.qa, 1) + (state.simulation.qa === null ? ' (estimated)' : ', entered')]])]);
    if (plugged()) note(out, state.simulation.kind === 'Infinite baffle' ? 'An infinite baffle has no box, so the material changes nothing.' : 'The enclosure has no open port. What the material does is listed with the results under Physics.');
    const buried = buriedPorts(); if (buried.length) note(out, buriedText(buried), 'error');
  }
  /* The damping material as the box model wants it, or null: { properties, layers, inner: the room inside the walls }. */
  function filling() {
    const properties = SPM.damping.propertiesOf(state.damping); if (!properties || !validBox()) return null; const { min, max } = (state.mesh && meshAir) || cabinetBox().expandByScalar(-state.box.t), inner = { lo: min.toArray(), hi: max.toArray() }, layers = SPM.damping.layersOf(state.damping, inner); return layers.length ? { properties, layers, inner } : null;
  }
  /* Ports whose inner mouth lies in the material, which then holds back their air as the box model does not know. */
  function buriedPorts() {
    const { layers } = (state.simulation.kind === 'Ported' && filling()) || { layers: [] }; if (!layers.length) return [];
    return state.ports.filter(p => { const L = portLength(p); return [pathAt(L, p).p, ...outline(L, p, 24)].some(q => layers.some(({ lo, hi }) => q.toArray().every((x, k) => x > lo[k] && x < hi[k]))); });
  }
  const buriedText = list => 'The inner mouth of ' + list.map(p => p.name).join(' and ') + ' lies in the damping material, which can nearly close it. Tuning and response do not include that and do not hold. Keep the material away from the mouth.';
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
    soundButton = viewButton(p, 'M4 10v4h4l5 4V6L8 10zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11', () => { sound.on = !sound.on; if (sound.on) flow.view.on = false; refresh(); if (sound.on) setRoomView(); });
    showViewButtons();
    p.append(node('h3', '', 'Room size'));
    numeric(p, 'Width (mm)', r, 'w', 500, 20000); numeric(p, 'Length (mm)', r, 'l', 500, 20000); numeric(p, 'Height (mm)', r, 'h', 500, 20000);
    numeric(p, 'Wall absorption (%)', r, 'absorb', 0, 95);
    p.append(node('h3', '', 'Speaker location'));
    roomInputs = { x: numeric(p, 'From left wall (mm)', r, 'x', 0), z: numeric(p, 'From wall behind (mm)', r, 'z', 0) };
    numeric(p, 'Base above floor (mm)', r, 'y', 0); numeric(p, 'Rotation (°)', r, 'turn', -180, 180);
    p.append(node('h3', '', 'Obstructions')); const kinds = node('div', 'buttons'); p.append(kinds);
    for (const kind of Object.keys(itemKinds)) button(kinds, '+ ' + kind, () => { addItem(kind); choose('Item ' + (state.furniture.length - 1)); });
    state.furniture.forEach((f, i) => {
      const card = node('div', 'card'); p.append(card); textField(card, 'Name', f, 'name');
      numeric(card, 'Width (mm)', f, 'w', 1); numeric(card, 'Length (mm)', f, 'l', 1); itemInputs.push(['h', numeric(card, 'Height (mm)', f, 'h', 1)],
        ['w', numeric(card, 'From left wall (mm)', f, 'x', 0)], ['l', numeric(card, 'From wall behind (mm)', f, 'z', 0)], ['h', numeric(card, 'Base above floor (mm)', f, 'y', 0)]); numeric(card, 'Absorption (%)', f, 'absorb', 0, 95);
      button(card, 'Remove obstruction', () => { state.furniture.splice(i, 1); follow(); rebuildInputs(); refresh(); });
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
    const b = state.box, [hx, hy] = [0, 1].map(k => Math.max(...[0, portLength(p) / 2, portLength(p)].map(s => sectionHalf(s, p)[k])));
    const { x, h } = p, sx = 2 * hx + 10, sy = 2 * hy + 10;
    const free = [[sx, 0], [-sx, 0], [0, -sy], [0, sy]].map(([dx, dh]) => ({ x: x + dx, h: h + dh })).filter(q =>
      Math.abs(q.x) + hx <= b.w / 2 - b.t && q.h - hy >= b.t && q.h + hy <= b.h - b.t && state.ports.every(o => portGap({ ...p, ...q }, o) >= 0));
    const clear = free.find(q => { const o = rearOpening({ ...p, ...q }); return !o || state.areas.every(a => a.face !== 'Back' || openingToArea(o, a) >= 0); });
    Object.assign(p, clear || free[0] || { h: clamp(h - sy, b.t + hy, Math.max(b.t + hy, b.h - b.t - hy)) });
    state.ports.push(p); choose('Port ' + (state.ports.length - 1));
  }

  /* Build files: the whole state as JSON, with an imported enclosure's original triangles embedded. */
  const stateKeys = ['box', 'speakers', 'ports', 'activePort', 'room', 'furniture', 'slice', 'areas', 'target', 'flareCount', 'simulation', 'damping', 'meshName', 'meshScale', 'meshRot', 'meshPos'];
  const limits = {
    box: { w: [0], h: [0], d: [0], t: [.1], opacity: [0, 1], goal: [0], meshVolume: [0] },
    speakers: { diam: [1], cone: [.1], rear: [1], exc: [0], depth: [0], outerDepth: [0] },
    ports: { r: [.1], rw: [1], rh: [1], thick: [.1], flare: [0], straight: [0], innerStraight: [0], angle: [-360, 360], radius: [.1], inside: [1], outside: [1], edgeInsideLength: [.1], edgeInsideWidth: [.1], edgeOutsideLength: [.1], edgeOutsideWidth: [.1] },
    room: { w: [500, 20000], l: [500, 20000], h: [500, 20000], x: [0], z: [0], y: [0], turn: [-180, 180], absorb: [0, 95] },
    furniture: { w: [1], l: [1], h: [1], x: [0], z: [0], y: [0], absorb: [0, 95] },
    areas: { v: [0], w: [1], h: [1], depth: [0] }, target: [.1], meshScale: [.000001], simulation: SPM.simulation.limits, damping: SPM.damping.limits
  };
  const edgeShapes = ['None', 'Radius', 'Elliptical curve'];
  const options = {
    speakers: { shape: ['Trapezoid', 'Two cylinders', 'Cylinder'], modelFaces: faces, style: styles, driver: SPM.simulation.options.driver },
    ports: { section: ['Round', 'Rectangular'], dir: ['Down', 'Up', 'Left', 'Right'], shape: ['S-curve', 'Exponential', 'Linear'], edgeInside: edgeShapes, edgeOutside: edgeShapes },
    areas: { face: ['Back', 'Front', 'Left', 'Right', 'Top', 'Bottom'] }, flareCount: [0, 1, 2], simulation: SPM.simulation.options, damping: SPM.damping.options,
    placement: { mode: ['Center', 'Edge'], edge: ['Left', 'Right', 'Top', 'Bottom'] }
  };
  function exportBuild() {
    const saved = {}; for (const k of stateKeys) saved[k] = state[k];
    const pack = geometry => {
      const g = geometry.index ? geometry.toNonIndexed() : geometry, bytes = new Uint8Array(new Float32Array(g.getAttribute('position').array).buffer);
      let text = ''; for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192)); return btoa(text);
    };
    const drawn = state.speakers.filter(s => s.model).map(s => { const { name, parts } = speakerMeshes.get(s.model); return [s.model, { role: 'Speaker', name, parts: parts.map(p => ({ name: p.name, color: p.color, mesh: pack(p.geometry) })) }]; });
    return JSON.stringify({ format: 'speaker-port-calculator', version: 1, state: saved, selected, placement, rectDims, mesh: originalMesh && pack(originalMesh), ...(drawn.length && { speakerMeshes: Object.fromEntries(drawn) }) }, null, 1);
  }
  /* The triangles of a saved mesh; what names it in the message. */
  function unpack(text, what) {
    let positions; try { positions = new Float32Array(Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer); } catch { throw Error('The ' + what + ' mesh is damaged.'); }
    if (!positions.length || positions.length % 9 || !positions.every(Number.isFinite)) throw Error('The ' + what + ' mesh is damaged.');
    const g = meshGeometry(positions), size = g.boundingBox.getSize(new THREE.Vector3()); if (!size.x || !size.y || !size.z) throw Error('The ' + what + ' mesh has no width, height or depth.'); return g;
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
    const defaults = { ...initial(), simulation: SPM.simulation.defaults() }, next = {}; defaults.speakers[0].driver = blankDriver(); // a file without a driver gets none
    // Files saved before obstructions and wall absorption existed get the defaults.
    const saved = { furniture: [], ...file.state }; if (saved.room) saved.room = { absorb: defaults.room.absorb, ...saved.room }; defaults.furniture = [newItem()];
    // Files saved before the response workspace, or an earlier version of it, get its defaults.
    const fill = (base, data) => data && typeof data === 'object' ? { ...base, ...data } : data, sim = defaults.simulation; saved.simulation = 'simulation' in saved ? fill(sim, saved.simulation) : sim;
    if (saved.simulation) for (const k of ['air', 'driver', 'radiator', 'panel', 'tolerance']) saved.simulation[k] = fill(sim[k], saved.simulation[k]);
    if (Array.isArray(saved.speakers)) {
      // From before speakers could be drawn from a file, and before each had its own driver: the one driver then goes to those that drive the box, or to the first.
      const some = saved.speakers.some(s => s?.active), one = s => s?.active || !some && s === saved.speakers[0]; saved.speakers = saved.speakers.map(s => { const x = fill({ ...noModel, sealed: false, driver: one(s) ? saved.simulation?.driver : {} }, s); return x && { ...x, driver: fill(blankDriver(), x.driver) }; });
    }
    saved.damping = 'damping' in saved ? fill(defaults.damping, saved.damping) : defaults.damping; // older files have none
    // Files saved before ends could be rounded get sharp ones.
    if (Array.isArray(saved.ports)) { const sharp = Object.fromEntries(Object.entries(defaults.ports[0]).filter(([k]) => k.startsWith('edge'))); saved.ports = saved.ports.map(p => fill(sharp, p)); }
    for (const k of stateKeys) next[k] = conform(defaults[k], saved[k], k, limits[k], options[k]);
    if (!next.ports[next.activePort]) throw Error('The file has no selected port.');
    if (next.speakers.some(s => s.outerDepth > s.depth)) throw Error('A speaker has an outside cylinder deeper than its recess.');
    if (next.speakers.some(s => s.active && s.sealed)) throw Error('A speaker cannot drive the box with a sealed back.');
    const place = conform(placement, file.placement, 'placement', { dist: [0] }, options.placement);
    const target = file.selected === 'Port' || (String(+file.selected) === file.selected && next.speakers[+file.selected]) ? file.selected : 'Port';
    let mesh = null, dims = null;
    if (file.mesh) {
      dims = conform({ w: 1, h: 1, d: 1 }, file.rectDims, 'rectDims', { w: [0], h: [0], d: [0] });
      mesh = unpack(file.mesh, 'enclosure');
    }
    const drawn = new Map();
    for (const s of next.speakers) if (s.model && !drawn.has(s.model)) {
      const { name, parts } = conform({ name: '', parts: [{ name: '', color: '', mesh: '' }] }, file.speakerMeshes?.[s.model], 'speaker mesh'); if (!parts.length) throw Error('The mesh of ' + s.name + ' is empty.');
      drawn.set(s.model, { name, parts: parts.map(p => ({ name: p.name, color: p.color, geometry: unpack(p.mesh, 'speaker') })) });
    }
    const { w, h, d } = next.box; if (!mesh && Math.min(w, h, d) < 1) throw Error('The cabinet dimensions are out of range.');
    for (const [id, x] of drawn) if (!speakerMeshes.has(id)) speakerMeshes.set(id, x); const { count } = next.simulation; applyBuild({ state: next, selected: target, placement: place, rectDims: dims, mesh });
    return count !== state.simulation.count && inUse().length && driverKinds().length < 2 ? 'It was saved with ' + count + ' as the number of drivers. Now the speakers that drive the box in the model count, ' + state.simulation.count : '';
  }
  function applyBuild({ state: next, selected: target, placement: place, rectDims: dims, mesh }, again = false) {
    if (originalMesh) { originalMesh.dispose(); state.mesh.dispose(); } // frees graphics memory only; undo may bring the mesh back
    originalMesh = mesh; rectDims = dims; state.mesh = null; Object.assign(state, next); if (!state.speakers.length) Object.assign(spareDriver, blankDriver(), next.simulation.driver); linkDriver(); driverShown = target !== 'Port' ? +target : again ? clamp(driverShown, 0, Math.max(0, state.speakers.length - 1)) : Math.max(0, state.speakers.indexOf(mainSpeaker())); selected = target; placement = place; picking = false;
    if (mesh) updateMesh();
    follow(); rebuildInputs(); response.buildInputs(); refresh();
  }
  /* Undo steps hold the whole build. The mesh is held by reference. What is selected is restored but is not a change by itself. */
  const history = SPM.history.create({
    take() {
      const saved = {}; for (const k of stateKeys) saved[k] = state[k]; const meshId = originalMesh?.uuid ?? null, mesh = originalMesh;
      return { key: JSON.stringify([{ ...saved, activePort: 0 }, rectDims, meshId]), data: { text: JSON.stringify({ state: saved, selected, placement, rectDims }), mesh } };
    },
    restore({ text, mesh }) { applyBuild({ ...JSON.parse(text), mesh }, true); }
  });
  function travel(way) { if (history[way]()) message(way === 'undo' ? 'Undone' : 'Redone'); showHistory(); }
  let undoButtons = null;
  function showHistory() { if (undoButtons) { undoButtons[0].disabled = !history.canUndo; undoButtons[1].disabled = !history.canRedo; } }
  let messageTimer = 0;
  function message(text, bad) {
    const m = $('message'); m.textContent = text; m.className = 'message show' + (bad ? ' bad' : '');
    clearTimeout(messageTimer); messageTimer = setTimeout(() => m.className = 'message', bad ? 8000 : 3000);
  }
  function buildFileButtons() {
    const bar = $('files'), picker = node('input'); picker.type = 'file'; picker.accept = '.json,application/json'; picker.hidden = true;
    picker.onchange = async () => {
      const file = picker.files[0]; if (!file) return;
      try { const changed = importBuild(await file.text()); message(['Loaded ' + file.name, ...[changed, ...coneNotes()].filter(Boolean).slice(0, 1)].join('. ')); } catch (e) { message('Could not load ' + file.name + '. ' + e.message, true); }
      picker.value = '';
    };
    frame.iconButton(bar, 'open', 'Open a build', () => picker.click());
    frame.iconButton(bar, 'save', 'Save the build as a file', () => download(exportBuild(), 'application/json', 'speaker-build', 'json'));
    undoButtons = [frame.iconButton(bar, 'undo', 'Undo (Ctrl+Z)', () => travel('undo')), frame.iconButton(bar, 'redo', 'Redo (Ctrl+Y)', () => travel('redo'))];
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
      if (port) state.activePort = +select.value.slice(1); component = port ? 'Port ' + state.activePort : 'Speaker ' + selected; rebuildInputs(); refresh();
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
  const { profile, bendHalf, isRect, throatArea, sectionHalf, endLength, mouths, areaAt, edges, edgeError, stations } = SPM.portShape;
  /* The shape functions for the port being edited, or another one, where it stands. */
  const radiusAt = (s, port = state.port) => SPM.portShape.radiusAt(s, port), portLength = (p = state.port) => SPM.portShape.portLength(p);
  const placed = p => ({ flanged: outsideFlanged(p), room: roomEnd(p) }), effective = (p = state.port) => SPM.portShape.effective(p, placed(p)), duct = p => SPM.portShape.duct(p, placed(p)), pipeResonance = (p = state.port) => SPM.portShape.pipeResonance(p, { ...placed(p), speed: air().speed });
  /* The entered air, used by every calculation, and its speed of sound in mm/s. */
  let airKept = null;
  function air() { const key = JSON.stringify(state.simulation.air); if (airKept?.key !== key) airKept = { key, value: SPM.simulation.airOf(state.simulation.air) }; return airKept.value; }
  const soundSpeed = () => 1000 * air().speed;
  /* Cone size and excursion are those of the speaker's driver. The last known ones stand in while it has none. */
  function coneOf(s) { return s.driver.sd > 0 ? coneFrom(s.driver.sd) : s.cone; }
  function excursionOf(s) { return s.driver.xmax > 0 ? s.driver.xmax : s.exc; }
  /* After an edit of a driver its speaker takes over what changed, so nothing stale is left when the driver is cleared. A speaker named after its driver is renamed with it. */
  let followed = new Map();
  function noteDriver() { followed = new Map(state.speakers.map(({ driver: d }) => [d, { sd: d.sd, xmax: d.xmax, name: nameOf(d) || followed.get(d)?.name }])); }
  function followDriver() {
    for (const s of state.speakers) { const d = s.driver, was = followed.get(d), name = nameOf(d); if (!was) continue; if (d.sd !== was.sd) s.cone = coneOf(s); if (d.xmax !== was.xmax) s.exc = excursionOf(s); if (name && s.name === was.name) s.name = name; }
  }
  /* The simulated response at one frequency, kept because the views ask for it on every frame. */
  let responseKept = null;
  function responseAt(f) { const { result } = response.last; if (responseKept?.result !== result || responseKept.f !== f) responseKept = { result, f, value: SPM.box.respond(result.system, f, result.voltage) }; return responseKept.value; }
  /* The speakers that should drive the box: turned on, and not only marked to drive it. */
  const driving = () => state.speakers.filter(s => s.recess && s.active);
  /* Why the driver of a speaker cannot be calculated, or ''. */
  const faultOf = s => SPM.simulation.faultOf(s.driver, air());
  /* Those that every calculation counts. One whose driver cannot be calculated is left out; when that is all of them, they count for the rough estimates. */
  function inUse() { const on = driving(), sound = on.filter(s => !faultOf(s)); return sound.length ? sound : on; }
  const leftOut = () => { const used = inUse(); return driving().filter(s => !used.includes(s)); };
  /* What a speaker does in the model, where that is not plain. */
  function roleOf(s) {
    if (!s.recess) return 'Turned off. It is not in the model and changes no result.'; if (s.sealed) return 'Its back is sealed, so it does not drive the box and its driver values are not needed.'; if (!s.active) return 'It does not drive the box, so its driver values are not used.';
    const fault = faultOf(s); return fault && 'Left out of the graphs and the solver. ' + fault;
  }
  /* One-way travel of a cone in mm: calculated at the entered voltage with complete driver data, otherwise as entered. */
  function travelOf(s, f = playing()?.frequency()) { if (!inUse().includes(s)) return 0; const i = kindOf(s); return response.last && f > 0 && i >= 0 ? responseAt(f).cones[i].excursionPeak * 1000 : excursionOf(s); }
  /* The speakers in use, by kind of driver: those with the same values are one kind. */
  function driverKinds() {
    const kinds = new Map(); for (const s of inUse()) { const { maker, model, type, source, conditions, ...values } = s.driver, key = JSON.stringify(values); if (!kinds.has(key)) kinds.set(key, []); kinds.get(key).push(s); } return [...kinds.values()];
  }
  /* The names of its speakers, numbered where another kind has the same. */
  function groupName(list, group) { const names = list.map(all => all.map(s => s.name).join(', ')), i = list.indexOf(group), name = names[i]; return names.filter(n => n === name).length > 1 ? name + ' (' + names.slice(0, i + 1).filter(n => n === name).length + ')' : name; }
  /* The speakers whose part of the response can be shown by itself: { key: place in the list, name, kind }. */
  function partsOf() { const list = inUse(), kinds = driverKinds(); return list.length < 2 ? [] : list.map((s, i) => ({ key: state.speakers.indexOf(s), name: s.name + (list.some(o => o !== s && o.name === s.name) ? ' (' + list.slice(0, i + 1).filter(o => o.name === s.name).length + ')' : ''), kind: kinds.findIndex(k => k.includes(s)) })); }
  /* Which kind of the calculated response a speaker is, −1 when it came later. */
  function kindOf(s) { const { groups } = response.last?.result.system ?? {}; return groups ? groups.findIndex(g => g.members.includes(s)) : 0; }
  /* Port flow over cone flow at the tuning: from the driver calculation, or 1, the assumption of the estimate. */
  function resonance(f) { if (!response.last) return 1; const { portFlow, coneFlow } = responseAt(f), size = z => Math.hypot(...z); return size(portFlow) / size(coneFlow) || 1; }
  const idle = 'No speaker drives the box. Turn on Drives the box for one under Components, and enter its driver under Physics.';
  const plugged = () => state.simulation.kind !== 'Ported';
  /* What the entries about the driving speakers leave unclear. */
  function coneNotes() {
    const notes = [], differ = (a, b) => Math.abs(a / b - 1) > .02;
    for (const s of driving()) if (s.driver.sd > 0 && differ(s.cone, coneOf(s))) notes.push(s.name + ': its saved cone diameter is ' + fmt(s.cone) + ' mm, but the driver\'s Sd means ' + fmt(coneOf(s)) + ' mm. The driver\'s value is used');
    for (const s of leftOut()) notes.push(s.name + ' is left out. ' + faultOf(s).slice(0, -1));
    return notes;
  }
  /* The outside mouth acts as flanged when it sits at the back panel's outer face or recessed within the panel;
     protruding, or beyond the panel into the cabinet, it is a free end. */
  function outsideFlanged(p) { return p.shift <= 0 && p.shift >= -state.box.t; }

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
    const k = 2 * Math.PI * f / soundSpeed();
    return 10 * Math.log10(1 + distances.reduce((sum, R) => sum + Math.sin(k * R) / (k * R), 0));
  }
  /* Rigid-wall mode of the room closest to f: { f, n: [width, height, length] }. */
  function nearestMode(f) {
    const r = state.room, size = [r.w, r.h, r.l], most = size.map(L => Math.min(60, Math.ceil(2 * f * L / soundSpeed()) + 1)); let best = null;
    for (let x = 0; x <= most[0]; x++) for (let y = 0; y <= most[1]; y++) for (let z = 0; z <= most[2]; z++) {
      if (!(x || y || z)) continue;
      const mode = soundSpeed() / 2 * Math.hypot(x / size[0], y / size[1], z / size[2]);
      if (!best || Math.abs(mode - f) < Math.abs(best.f - f)) best = { f: mode, n: [x, y, z] };
    }
    return best;
  }

  /* Finite-volume grid of the room's air, in metres. Cell boundaries follow the faces of the obstructions; one thinner
     than half a cell, such as a tabletop, becomes a closed layer between two cells. The arrays have a spare layer at each end:
     link[k] is face area over center distance toward the next cell along axis k (0 where closed), volume is the cell's
     air and loss its absorbing area, weighted by the surface admittance. */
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
    const airSpeed = air().speed, most = size.map(L => Math.ceil(2 * L * limit / airSpeed) + 2), list = [];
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
    const { w, h, l } = state.room, airSpeed = air().speed, key = JSON.stringify([w, h, l, airSpeed, state.furniture.map(({ name, absorb, ...box }) => box)]), need = 1.1 * Math.max(...[w, h, l].map(L => airSpeed * 500 / L), Number.isFinite(frequency) ? frequency : 0);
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
    const plain = solve(() => ({ flare: 0, inside: 1, outside: 1 })), plainOk = plain && plain.straight >= 0 && !plain.error;
    return { ...result, ...(result.error && { straight: -1 }), without: plainOk ? plain.total : NaN, withoutEffective: plainOk ? plain.effective : NaN };
  }
  function solveLength(ports) {
    const { compliance } = state.simulation, filled = compliance === 1 ? filling() : null, k2 = volume => (2 * Math.PI * state.target / soundSpeed()) ** 2 * (filled ? SPM.damping.effect(filled, volume / 1000, air(), state.target).compliance : compliance);
    const at = straight => { ports.forEach(p => p.straight = straight); return calculate(ports, geometryError()); };
    // Positive when the ports tune below the target, so they are too long.
    const residual = m => m.volume > 0 ? k2(m.volume) * m.volume * 1e6 - m.conductance : NaN;
    const first = at(0); if (!(first.volume > 0)) return null;
    if (residual(first) > 0)
      return { straight: -1, effective: ports.length === 1 ? throatArea(ports[0]) / (k2(first.volume) * first.volume * 1e6) : NaN, total: NaN };
    let lo = 0, hi = 1, value = residual(at(hi));
    for (let i = 0; i < 24 && value < 0; i++) { lo = hi; hi *= 2; value = residual(at(hi)); }
    if (!(value >= 0)) return null;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (residual(at(mid)) > 0) hi = mid; else lo = mid; }
    const m = at((lo + hi) / 2);
    return { straight: (lo + hi) / 2, effective: m.le, total: m.L, error: ports.map(edgeError).find(Boolean) };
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
  const order = SPM.drawOrder.create({ THREE, planes }); // of the see-through faces, for each view
  const wallMat = material(0x8d999d, .32, .42), panelMat = material(0x7f8b8f, .5, .42);
  const edgeMat = new THREE.LineBasicMaterial({ color: linear(0x8fa0a5), transparent: true, opacity: .55, clippingPlanes: planes });
  const openColor = '#e5534b', openMat = new THREE.LineBasicMaterial({ color: linear(openColor), toneMapped: false, depthTest: false, clippingPlanes: planes });
  // Bias cabinet faces slightly away from coincident port surfaces to prevent depth fighting.
  for (const mat of [wallMat, panelMat]) {
    mat.envMapIntensity = .6; mat.polygonOffset = true; mat.polygonOffsetFactor = 1; mat.polygonOffsetUnits = 1;
  }
  const coneMat = material(0x3b4449, 1, .42, .45), capMat = material(0x465157, 1, .26, .55), rubberMat = material(0x1b1f21, 1, .6), frameMat = material(0x3f474b, 1, .45, .7),
    domeMat = material(0x8f979b, 1, .35, .55), zincMat = material(0xa9b1b3, 1, .32, .85), magnetMat = material(0x26292b, 1, .7, .2), copperMat = material(0xc4703a, 1, .3, .85), clothMat = material(0xb08a4a, 1, .9);
  const shellMats = [THREE.BackSide, THREE.FrontSide].map(side => { const m = wallMat.clone(); m.side = side; m.clippingPlanes = planes; return m; }); // of an imported enclosure
  const plateMat = material(0x343b3f, 1, .5, .55), dampingColor = '#d8b56a', dampingMat = material(dampingColor, .2, .95);
  /* One material per colored item (port or speaker), kept across redraws. */
  const colorMats = new WeakMap();
  function colorMat(item) { let m = colorMats.get(item); if (!m) { m = material(item.color, 1, .42, .05); colorMats.set(item, m); } m.color.copy(linear(item.color)); return m; }
  const seeThroughMats = new WeakMap(); function seeThroughMat(item) { let m = seeThroughMats.get(item); if (!m) { m = material(item.color, .28, .42, .05); seeThroughMats.set(item, m); } m.color.copy(linear(item.color)); return m; }
  /* The recess of a speaker as a faint shell in its color. */
  const recessMats = new WeakMap(); function recessMat(item) { let m = recessMats.get(item); if (!m) { m = material(item.color, .16, .6); recessMats.set(item, m); } m.color.copy(linear(item.color)); return m; }
  /* The materials of parts from a file, by color. */
  const fileMats = new Map(); function fileMat(color) { if (!fileMats.has(color)) fileMats.set(color, material(color, 1, .5, .2)); return fileMats.get(color); }
  const model = new THREE.Group(); scene.add(model);
  /* Draws a component into a group, and marks what it added when it is the chosen one. */
  function drawPart(key, group, draw) { const n = group.children.length; draw(); if (key === component) group.children.slice(n).forEach(selection.mark); }
  const selection = SPM.selection.create({
    THREE, renderer, scene, camera, canvas, planes, color: 0x2aa3c4, started() { controls.enabled = false; flight = null; },
    moved(at) { const spot = spotOf(component); spot?.set(...at.map((v, k) => Math.abs(v - spot.at[k]) < 1e-6 ? null : Math.round(v * 10) / 10)); refreshLive(); }, // only what moved, so that the other values keep their digits
    ended() { controls.enabled = true; rebuildInputs(); refresh(); }
  });
  /* Where the arrows of a component stand, along which axes they move it, and what a new place changes, with null for what stayed. Places are scene coordinates, or those of the room for an obstruction. */
  function spotOf(key) {
    const [kind, i] = key.split(' '), b = state.box, up = v => Math.max(0, v), put = (o, k, v, from = x => x) => { if (v !== null) o[k] = from(v); };
    if (kind === 'Speaker') { const s = state.speakers[i]; return { at: [s.x, s.h, 0], show: 'XY', set(x, y) { put(s, 'x', x); put(s, 'h', y); } }; }
    if (kind === 'Port') { const p = state.ports[i]; return { at: [p.x, p.h, -b.d - p.shift], show: 'XYZ', set(x, y, z) { put(p, 'x', x); put(p, 'h', y); put(p, 'shift', z, v => Number((-v - b.d).toFixed(1))); } }; }
    if (kind === 'Area') {
      const a = state.areas[i], { lo, hi } = areaBounds(a), at = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2 * (k === 2 ? -1 : 1)), side = a.face === 'Left' || a.face === 'Right', flat = a.face === 'Top' || a.face === 'Bottom', turned = a.face === 'Back' || a.face === 'Left' ? -1 : 1;
      return { at, show: side ? 'YZ' : flat ? 'XZ' : 'XY', set(x, y, z) { put(a, 'u', side ? z : x, v => Number((turned * (side ? -v - b.d / 2 : v)).toFixed(1)) || 0); put(a, 'v', flat ? z : y, v => up(flat ? -v : v)); } };
    }
    if (kind === 'Item' && state.room.on) { const f = state.furniture[i], r = state.room; return { at: [f.x - r.x, f.y + f.h / 2, f.z - r.z], show: 'XYZ', frame: { at: [0, -r.y, -b.d / 2], turn: -r.turn * Math.PI / 180 }, set(x, y, z) { put(f, 'x', x, v => up(v + r.x)); put(f, 'y', y, v => up(v - f.h / 2)); put(f, 'z', z, v => up(v + r.z)); } }; }
    if (kind === 'Slices') { const { x, h, d } = state.slice, show = (x.on ? 'X' : '') + (h.on ? 'Y' : '') + (d.on ? 'Z' : ''); return show && { at: [x.v, h.v, -d.v], show, set(X, Y, Z) { if (x.on) put(x, 'v', X); if (h.on) put(h, 'v', Y); if (d.on) put(d, 'v', Z, v => -v || 0); } }; }
    return null;
  }
  const world = (x, h, d) => new THREE.Vector3(x, h, -d);
  const physical = v => new THREE.Vector3(v.x, v.y, -v.z);
  function wipe() { coneParts.length = 0; while (model.children.length) { const child = model.children[0]; model.remove(child); child.traverse(o => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); } }
  function add(geometry, mat, pos, group) { const m = new THREE.Mesh(geometry, mat); if (pos) m.position.copy(pos); if (group) m.userData.group = group; model.add(m); return m; }
  function pathAt(s, p = state.port) { const q = SPM.portShape.path(s, p), at = new THREE.Vector3(p.x, p.h, state.box.d + p.shift); return { p: at.add(new THREE.Vector3(...q.p)), t: new THREE.Vector3(...q.t), dir: new THREE.Vector3(...q.dir) }; }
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
    const L = portLength(port), along = stations(port, Math.max(12, Math.min(400, Math.ceil(L / 2)))), n = along.length - 1, rect = isRect(port), k = rect ? 8 : 64, positions = [], indices = [];
    // Rectangles repeat each corner, once per adjoining side, so their edges shade crisply.
    const ring = (s, outer) => rect ? outline(s, port, 4, outer).flatMap((c, i, all) => [c, all[(i + 1) % 4]]) : outline(s, port, k, outer);
    const push = points => { const start = positions.length / 3; for (const p of points) positions.push(p.x, p.y, -p.z); return start; };
    const skins = [true, false].map(outer => along.map(s => push(ring(s, outer))));
    skins.forEach((rows, side) => {
      for (let i = 0; i < n; i++) for (let j = 0; j < k; j++) {
        const j1 = (j + 1) % k, a = rows[i] + j, b = rows[i + 1] + j, c = rows[i] + j1, d = rows[i + 1] + j1;
        if (side === 0) indices.push(a, c, b, c, d, b); else indices.push(a, b, c, c, b, d); // z is turned round above, so this looks away from the wall of the tube
      }
    });
    const skin = indices.length / 2;
    for (const s of [0, L]) {
      const outer = push(ring(s, true)), inner = push(ring(s, false));
      for (let j = 0; j < k; j++) { const j1 = (j + 1) % k; indices.push(outer + j, outer + j1, inner + j, outer + j1, inner + j1, inner + j); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setIndex(indices); g.computeVertexNormals();
    const mesh = add(g, colorMat(port), undefined, 'port' + index); if (!flow.view.on) return;
    // See-through while the airflow is shown: the far side of the tube before the near one, the outer skin around the inner. The whole port is then only sectioned.
    mesh.layers.set(2); const ends = [2 * skin, indices.length - 2 * skin], { min, max } = (g.computeBoundingBox(), g.boundingBox);
    addPieces(g, seeThroughMat(port), [[0, skin, 'back'], [...ends, 'back'], [skin, skin, 'front'], [skin, skin, 'back'], [...ends, 'front'], [0, skin, 'front']], { min: min.toArray(), max: max.toArray() });
  }
  /* The pieces of a see-through part, placed like another object. Without one they share the geometry of a mesh that is in the model already. */
  function addPieces(geometry, mat, faces, bounds, like) { order.pieces(geometry, mat, faces, bounds).forEach((mesh, i) => { if (like) { mesh.position.copy(like.position); mesh.rotation.copy(like.rotation); } mesh.userData.shared = !like || i > 0; model.add(mesh); }); }
  function holePath(hole, p) {
    const { x, y, rx, ry } = hole;
    if (hole.circle) p.absarc(x, y, rx, 0, Math.PI * 2, true);
    else { p.moveTo(x - rx, y - ry); p.lineTo(x - rx, y + ry); p.lineTo(x + rx, y + ry); p.lineTo(x + rx, y - ry); p.closePath(); }
    return p;
  }
  /* One wall of the hollow cabinet: the full outer face, the inner face inset by the wall thickness, and the hole
     linings between them. Walls meet only at the outer and inner box edges, so no face is drawn inside the material.
     wall: { axis, sign, at } of the outer face, see draw-order.js. */
  function rectPanel(x0, x1, y0, y1, outerZ, holes, wall, mat = wallMat) {
    const t = state.box.t, group = new THREE.Group(), accepted = [];
    for (const hole of holes) {
      const { x, y, rx, ry } = hole;
      // Holes reaching into an adjoining wall or overlapping an earlier hole are not drawn; results report them.
      if (x - rx <= x0 + t || x + rx >= x1 - t || y - ry <= y0 + t || y + ry >= y1 - t ||
        accepted.some(o => o.circle && hole.circle ? Math.hypot(o.x - x, o.y - y) < o.rx + rx : Math.abs(o.x - x) < o.rx + rx && Math.abs(o.y - y) < o.ry + ry)) { skippedHoles.push(hole.name); continue; }
      accepted.push(hole);
    }
    const inside = { ...wall, at: wall.at - t }, part = (geometry, z, face, layer = 0) => { const m = new THREE.Mesh(geometry, mat); m.position.z = z; m.layers.set(layer); m.userData.face = face; group.add(m); };
    const face = (a, b, c, d, z, cut, which) => {
      const shape = new THREE.Shape(); shape.moveTo(a, c); shape.lineTo(b, c); shape.lineTo(b, d); shape.lineTo(a, d); shape.closePath();
      shape.holes = cut.map(hole => holePath(hole, new THREE.Path())); part(new THREE.ShapeGeometry(shape, 48), z, which);
    };
    const lining = (hole, z, length, layer) => {
      const g = new THREE.ExtrudeGeometry(holePath(hole, new THREE.Shape()), { depth: length, bevelEnabled: false, curveSegments: 48 });
      g.setDrawRange(g.groups[1].start, g.groups[1].count); part(g, z, { ...inside, lining: true }, layer);
    };
    face(x0, x1, y0, y1, outerZ, accepted, wall); face(x0 + t, x1 - t, y0 + t, y1 - t, t - outerZ, accepted, { ...inside, inner: true });
    for (const hole of accepted) lining(hole, 0, t, hole.lined ? 2 : 0);
    model.add(group); return group;
  }
  const { coneParts, driverShape, speakerProfile, speakerRadius, drawSpeaker, moveCones } = SPM.speakerModel.create({ THREE, add, addPieces, colorMat, clamp, coneOf, excursionOf, travelOf: s => travelOf(s), meshOf: s => speakerMeshes.get(s.model), fileMat, recessMat, materials: { rubberMat, capMat, coneMat, frameMat, domeMat, zincMat, magnetMat, copperMat, clothMat } });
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
    const b = state.box, walls = { left: { axis: 0, sign: -1, at: b.w / 2 }, right: { axis: 0, sign: 1, at: b.w / 2 }, bottom: { axis: 1, sign: -1, at: 0 }, top: { axis: 1, sign: 1, at: b.h }, back: { axis: 2, sign: -1, at: b.d }, front: { axis: 2, sign: 1, at: 0 } };
    order.setBox(state.mesh ? null : { d: b.d, t: b.t });
    drawPart('Cabinet', model, () => {
      if (state.mesh) {
        // Only sectioned; drawn as the faces turned away from the camera and those turned toward it.
        const m = add(state.mesh, wallMat); m.userData.shared = true; m.layers.set(2); for (const [i, shell] of ['back', 'front'].entries()) { const half = add(state.mesh, shellMats[i]); half.userData.shared = true; half.userData.shell = shell; half.layers.set(1); }
        if (meshCheck?.open.length) { const lines = new THREE.LineSegments(openEdges, openMat); lines.layers.set(1); lines.userData.shared = true; model.add(lines); }
      }
      else {
        const front = state.speakers.filter(s => s.recess).map(s => ({ name: s.name, x: s.x, y: s.h, rx: speakerRadius(s, 0), ry: speakerRadius(s, 0), circle: true, lined: s.depth > 0 }));
        const back = state.ports.flatMap(p => { const o = rearOpening(p); return o ? [{ ...o, name: p.name + ' opening', lined: true }] : []; });
        rectPanel(-b.w / 2, b.w / 2, 0, b.h, b.t, front, walls.front, panelMat).position.z = -b.t;
        rectPanel(-b.w / 2, b.w / 2, 0, b.h, 0, back, walls.back, panelMat).position.z = -b.d;
        for (const [x, outerZ, wall] of [[-b.w / 2, 0, walls.left], [b.w / 2 - b.t, b.t, walls.right]]) {
          const panel = rectPanel(-b.d / 2, b.d / 2, 0, b.h, outerZ, [], wall);
          panel.rotation.y = Math.PI / 2; panel.position.set(x, 0, -b.d / 2);
        }
        for (const [y, outerZ, wall] of [[0, 0, walls.bottom], [b.h - b.t, b.t, walls.top]]) {
          const panel = rectPanel(-b.w / 2, b.w / 2, -b.t, b.d - b.t, outerZ, [], wall);
          panel.rotation.x = -Math.PI / 2; panel.position.set(0, y, -b.t);
        }
      }
      if (!state.mesh) {
        // Each edge by itself, because its order depends on the two walls it joins.
        const sides = [[walls.left, walls.right], [walls.bottom, walls.top], [walls.back, walls.front]];
        for (let along = 0; along < 3; along++) for (const one of sides[(along + 1) % 3]) for (const two of sides[(along + 2) % 3]) {
          const ends = sides[along].map(end => { const p = [0, 0, 0]; for (const f of [one, two, end]) p[f.axis] = f.sign * f.at; return new THREE.Vector3(...p); });
          const edge = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(ends), edgeMat); edge.layers.set(1); edge.userData.edge = [one, two]; model.add(edge);
        }
      }
    });
    state.speakers.forEach((s, i) => drawPart('Speaker ' + i, model, () => drawSpeaker(s, i)));
    state.areas.forEach((a, i) => drawPart('Area ' + i, model, () => drawArea(a, i)));
    drawPart('Damping', model, drawDamping);
  }
  /* Each layer of damping material as a faint block. */
  function drawDamping() {
    for (const { lo, hi } of filling()?.layers ?? []) {
      const at = [0, 1, 2].map(k => (lo[k] + hi[k]) / 2), g = new THREE.BoxGeometry(...[0, 1, 2].map(k => hi[k] - lo[k])); addPieces(g, dampingMat, [[0, 36, 'back'], [0, 36, 'front']], { min: [lo[0], lo[1], -hi[2]], max: [hi[0], hi[1], -lo[2]] }, { position: world(...at), rotation: new THREE.Euler() });
    }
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
    state.furniture.forEach((f, k) => drawPart('Item ' + k, inner, () => {
      const box = new THREE.BoxGeometry(f.w, f.h, f.l), mat = f.absorb >= 25 ? softMat : hardMat; part(new THREE.Mesh(box, mat), f.x, f.y + f.h / 2, f.z, inner);
      part(new THREE.LineSegments(new THREE.EdgesGeometry(box), roomLineMat), f.x, f.y + f.h / 2, f.z, inner);
      const leg = Math.min(50, f.w / 4, f.l / 4); // legs are display only
      if (f.y > 0) for (const i of [-1, 1]) for (const j of [-1, 1]) part(new THREE.Mesh(new THREE.BoxGeometry(leg, f.y, leg), mat), f.x + i * (f.w / 2 - leg), f.y / 2, f.z + j * (f.l / 2 - leg), inner);
    }));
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
    for (const { label, at } of [...gapLabels, ...sectionLabels]) {
      const p = at.clone().project(camera); label.hidden = sound.on || p.z > 1 || Math.abs(p.x) > 1 || Math.abs(p.y) > 1; if (label.hidden) continue;
      // Keep labels inside the view and off one another.
      const x = clamp((p.x + 1) / 2 * r.width, 80, r.width - 80); let y = (1 - p.y) / 2 * r.height, hit;
      while ((hit = placed.find(q => Math.abs(q.x - x) < 160 && Math.abs(q.y - y) < 26))) y = hit.y + 26.5; // half a pixel more, or rounding could repeat this for ever
      placed.push({ x, y }); label.style.transform = 'translate(-50%, -50%) translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)';
    }
  }
  /* What the colors on the model mean, for what is visible at the moment. Rebuilt only when that changes. */
  let legendKey = '';
  function showLegend() {
    const recesses = state.speakers.filter(s => s.recess && s.outline && s.depth > 0).map(s => s.color), items = []; // name, swatch colors, kind of swatch
    if (noiseView.group.visible && noiseView.group.children.length) items.push(['Noise of the port. A stronger color means louder', [SPM.noiseView.color], 'fade']);
    if (sectionLabels.length && !sound.on) items.push(['Air speed in the port', ['ok', 'warn', 'bad'], 'speed']);
    if (filling()) items.push(['Damping material', [dampingColor], 'shell']);
    if (recesses.length) items.push(['Speaker recess', [...new Set(recesses)], 'shell']); if (state.mesh && meshCheck?.open.length) items.push(['Open edge of the enclosure mesh', [openColor], 'line']);
    const key = JSON.stringify(items); if (key === legendKey) return; legendKey = key; const list = clear('modelLegend'); list.hidden = !items.length;
    for (const [name, colors, kind] of items) { const row = node('li'), swatches = node('span', 'swatches ' + kind); for (const c of colors) { const i = node('i'); if (kind === 'speed') { i.className = c; i.textContent = { ok: 'low', warn: 'moderate', bad: 'high' }[c]; } else i.style.color = c; swatches.append(i); } row.append(swatches, node('span', '', name)); list.append(row); }
  }
  function validBox() { const b = state.box; return !!state.mesh || Math.min(b.w, b.h, b.d) > 2 * b.t; }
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
  const { meshPrepare, meshDistance, meshCrosses } = SPM.mesh.create({ THREE, world });
  function frustumVolume(r0, r1, len, from = 0) {
    if (len <= from) return 0;
    const a = r0 + (r1 - r0) * from / len; return Math.PI * (len - from) * (a * a + a * r1 + r1 * r1) / 3;
  }
  /* Volume a speaker moves to each side of its middle, m³. Different drivers move out of step:
     then it is the part in step with the flow of all cones together, negative for a cone that works against it. The parts add up to that flow. */
  function swept(s, frequency) {
    const { groups } = response.last?.result.system ?? {}, i = kindOf(s);
    if (groups && i >= 0 && frequency > 0) { const r = responseAt(frequency), [a, b] = r.cones[i].flow, [x, y] = r.coneFlow; return (a * x + b * y) / Math.hypot(x, y) * Math.SQRT2 / r.w / groups[i].count; }
    return Math.PI * (coneOf(s) / 2000) ** 2 * travelOf(s, frequency) / 1000;
  }
  function peakFlow(speakers, frequency) {
    const displacement = speakers.reduce((sum, s) => sum + swept(s, frequency), 0);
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
  function calculate(ports = state.ports, fault = geometryError() || ports.map(edgeError).find(Boolean)) {
    const b = state.box, each = ports.map(p => { const le = effective(p); return { L: portLength(p), le, conductance: throatArea(p) / le }; });
    const conductance = each.reduce((sum, q) => sum + q.conductance, 0), { L, le } = each[state.activePort];
    if (!validBox() || fault) return { volume: NaN, L, le, fb: NaN, ports: each, conductance };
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
    const { compliance } = state.simulation, tune = c => soundSpeed() / (2 * Math.PI) * Math.sqrt(conductance / (volume * c * 1e6)), filled = volume > 0 ? filling() : null, soft = filled && SPM.damping.settle(filled, volume / 1000, air(), tune, compliance === 1 ? null : compliance);
    return { volume, L, le, fb: volume > 0 ? tune(soft?.compliance ?? compliance) : NaN, ports: each, conductance, filling: soft };
  }
  /* What the tolerance of the entries does to volume, tuning and lengths. Each size is moved up once: the effect of half a millimetre is in proportion. */
  let sizesKept = null;
  function sizeErrors() {
    const { simulation: s, box: b, speakers, ports, room } = state, key = JSON.stringify([b, speakers, ports, room, state.furniture, state.meshName, s.tolerance, s.compliance, state.damping, s.air, s.driver.source]); if (sizesKept?.key === key) return sizesKept.value;
    const tol = un.tolerances(s.tolerance, s.driver.source), d = tol.dimension, all = () => { const m = calculate(); return { volume: m.volume, fb: m.fb, le: m.ports.map(p => p.le), pipe: ports.map(p => pipeResonance(p)) }; }, base = all(), moves = [];
    const move = (name, object, key, by = d) => { const was = object[key]; object[key] = was + by; moves.push([name, all()]); object[key] = was; };
    if (d > 0) {
      for (const k of state.mesh ? ['t'] : ['w', 'h', 'd', 't']) move('Cabinet size', b, k);
      for (const sp of speakers) if (sp.recess) for (const k of ['diam', 'depth', ...(sp.shape === 'Cylinder' ? [] : ['rear'])]) move('Speaker recesses', sp, k);
      for (const p of ports) {
        const half = isRect(p) ? Math.min(p.rw, p.rh) / 2 : p.r; for (const k of isRect(p) ? ['rw', 'rh'] : ['r']) move('Port size', p, k); move('Port size', p, 'thick');
        for (const k of ['flare', 'straight']) if (p[k]) move('Port length', p, k); if (p.flare) for (const k of ['inside', 'outside']) move('Port mouths', p, k, d / half);
        for (const end of ['edgeInside', 'edgeOutside']) if (p[end] !== 'None') for (const k of p[end] === 'Radius' ? ['Length'] : ['Length', 'Width']) move('Rounded ends', p, end + k, -d);
      }
    }
    const inputs = (get, relative) => un.inputs(get(base), moves.map(([name, x]) => ({ name, pair: [2 * get(base) - get(x), get(x)] })), relative), left = by => tol.volume > 0 ? [{ name: 'Volume not modelled', low: by, high: by }] : [];
    // The fitted end correction of a rounded end, in mm of effective length: at throat area, and as physical length for the pipe resonance.
    const rounded = (p, share) => un.rss(mouths(p).map((x, i) => edges(p)[i][0] > 0 ? un.models.roundedEnd.low * Math.sqrt(x.area / Math.PI) * share(x) : 0)), ofEnds = off => off > 0 ? [{ name: 'Rounded ends', low: off, high: off }] : [];
    const leEnds = ports.map((p, i) => 100 * rounded(p, x => throatArea(p) / x.area) / base.le[i]), shares = ports.map((p, i) => throatArea(p) / base.le[i]), fbEnds = un.rss(leEnds.map((x, i) => x * shares[i] / 2)) / shares.reduce((a, b) => a + b, 0);
    const volume = un.combine(state.mesh ? un.models.meshVolume : un.models.volume, [...inputs(x => x.volume), ...left(tol.volume)]), fb = un.combine(filling() ? un.models.filledTuning : un.models.tuning, [...inputs(x => x.fb), ...left(tol.volume / 2), ...ofEnds(fbEnds)]);
    const ducts = change => ports.map(p => duct({ ...p, ...change(p) })), pair = make => [-d, d].map(by => ducts(p => make(p, by)));
    const portMoves = d > 0 ? [{ name: 'Port size', pair: pair((p, by) => isRect(p) ? { rw: p.rw + by, rh: p.rh + by } : { r: Math.max(.1, p.r + by) }) }, { name: 'Port length', pair: pair((p, by) => ({ straight: Math.max(0, p.straight + by) })) }] : [];
    const value = { volume, fb, le: ports.map((_, i) => un.combine(un.models.effectiveLength, [...inputs(x => x.le[i]), ...ofEnds(leEnds[i])])), pipe: ports.map((p, i) => un.combine(un.models.pipe, [...inputs(x => x.pipe[i]), ...ofEnds(100 * rounded(p, () => 1) * 2 * base.pipe[i] / soundSpeed())])), forResponse: { volumeError: Math.max(volume.low, volume.high), portMoves, tuningLabel: fb } };
    sizesKept = { key, value }; return value;
  }
  /* Label of a distance measured from the skin of a port at points; measures: what measure returned for the ports involved. */
  function clearanceLabel(v, ...measures) {
    const d = un.tolerances(state.simulation.tolerance).dimension * Math.SQRT2, spacing = Math.max(...measures.map(m => m.spacing)), radius = Math.min(...measures.map(m => m.radius));
    return un.combine({ ...un.models.clearance, low: un.sampling(v, spacing, radius) }, d > 0 ? [{ name: 'Dimensions', low: d, high: d }] : []);
  }
  /* Live edits skip the mesh distance, which checks every triangle per sample; the final edit runs it. */
  function measure(live, p = state.port) {
    // Rectangular skins are sampled at the corners and every 8 mm or so of the throat's longer side.
    const around = isRect(p) ? 4 * clamp(Math.ceil(Math.max(p.rw, p.rh) / 8), 6, 12) : 24;
    const b = state.box, L = portLength(p), along = stations(p, Math.max(8, Math.min(500, Math.ceil(L / 2)))), n = along.length - 1, r = {
      ceiling: Infinity, floor: Infinity, side: Infinity, front: Infinity, back: Infinity,
      speakers: state.speakers.map(() => Infinity), areas: state.areas.map(() => Infinity), mesh: live === true ? NaN : Infinity, spacing: 0, radius: 0
    };
    let previous = null;
    for (let i = 0; i <= n; i++) {
      const s = along[i], pts = outline(s, p, around);
      const inside = pathAt(s, p).p.z <= b.d - b.t;
      for (let j = 0; j < pts.length; j++) {
        const pt = pts[j]; if (!i || i === n || !(j & 3)) r.spacing = Math.max(r.spacing, pt.distanceTo(pts[(j + 1) % pts.length]));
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
    r.spacing = Math.hypot(r.spacing, edges(p).some(([a]) => a) ? Math.max(...along.slice(1).map((s, i) => Math.hypot(s - along[i], sectionHalf(s, p)[0] - sectionHalf(along[i], p)[0]))) : L / n); r.radius = isRect(p) ? Infinity : Math.max(...[0, L].map(s => sectionHalf(s, p)[0])); return r;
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
  function statusValue(value, goal, collision = 'overlaps', error = null) {
    if (!Number.isFinite(value)) return '—';
    const kind = value < 0 ? 'bad' : value >= goal ? 'ok' : value >= goal / 2 ? 'warn' : 'bad';
    const label = value < 0 ? 'hit' : kind === 'ok' ? 'ok' : kind === 'warn' ? 'tight' : 'low';
    const result = value < 0 || !error ? node('span', '', value < 0 ? collision : fmt(value) + ' mm') : labelled(value, 1, ' mm', error);
    result.append(pill(label, kind)); return result;
  }
  const lastBars = new Map();
  const kinds = ['ok', 'warn', 'bad'], signs = ['✓', '!', '‼'], speedKind = speed => kinds[SPM.portSpeed.rate({ speed }).level], speedPill = r => pill(signs[r.level] + ' ' + r.name, kinds[r.level]);
  function speedValue(speed, error, caption) {
    const value = labelled(speed, 1, ' m/s', error, { name: 'vv', caption }); value.append(speedPill(SPM.portSpeed.rate({ speed }))); return value;
  }
  /* rating: from port-speed.js; note: what a solution adds. */
  function velocityGauge(parent, label, size, speed, max, error, caption, rating, extra) {
    const g = node('div', 'gauge'), name = node('span', 'nm', label + ' ');
    name.append(node('span', 'note', '(' + size + ')'));
    const value = labelled(speed, 1, ' m/s', error, { name: 'vv', caption }), kind = kinds[rating.level]; value.append(speedPill(rating));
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
    g.append(name, value, track, scale); const more = [rating.may && rating.name + ', may be ' + rating.may, rating.why && 'Raised: ' + rating.why, extra].filter(Boolean); if (more.length) g.append(node('span', 'note', more.join('. ') + '.')); parent.append(g);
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
      'Helmholtz tuning. c is the speed of sound in the entered air. The sum runs over all ports: their acoustic masses act in parallel. Throat area is round or rectangular.'],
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
      'Net volume. For a mesh, the entered interior volume is the gross volume. Additional areas are not subtracted.'],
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
    const ticks = [], band = v => [v + un.models.gain.high, v - un.models.gain.low]; for (let v = 9; v >= min; v -= max - min > 18 ? 6 : 3) ticks.push(v);
    const gainError = un.combine(un.models.gain), box = node('div', 'chart'), read = node('p', 'note'), plot = node('div', 'plot'), line = node('i');
    plot.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Boundary gain from 20 to 500 hertz">' +
      ticks.map(v => '<path class="' + (v === 0 ? 'zero' : 'rule') + '" d="M' + left + ' ' + y(v) + 'H' + (W - 6) + '"/><text x="' + (left - 5) + '" y="' + (y(v) + 3) + '" text-anchor="end">' + (v > 0 ? '+' : '') + v + '</text>').join('') +
      [20, 50, 100, 200, 500].map(f => { const t = Math.log(f / lo) / Math.log(hi / lo); return '<text x="' + x(t) + '" y="' + (H - 4) + '" text-anchor="' + (t === 1 ? 'end' : 'middle') + '">' + f + (t === 1 ? ' Hz' : '') + '</text>'; }).join('') +
      '<path class="band" d="M' + [...data.map((v, i) => [i, band(v)[0]]), ...data.map((v, i) => [i, band(v)[1]]).reverse()].map(([i, v]) => x(i / 199).toFixed(1) + ' ' + clamp(y(v), 0, H - bottom).toFixed(1)).join('L') + 'Z"/><path class="line" d="M' + data.map((v, i) => x(i / 199).toFixed(1) + ' ' + y(v).toFixed(1)).join('L') + '"/></svg>';
    const show = i => { read.textContent = fmt(at(i / 199), 0) + ' Hz: ' + signed(data[i]) + ' dB'; read.append(errorOf(gainError)); line.style.left = x(i / 199) / W * 100 + '%'; };
    const rest = () => { line.style.opacity = 0; show(low); read.textContent = 'Deepest dip, ' + fmt(at(low / 199), 0) + ' Hz: ' + signed(data[low]) + ' dB'; read.append(errorOf(gainError)); };
    plot.onpointermove = e => { const r = plot.getBoundingClientRect(); line.style.opacity = 1; show(Math.round(clamp(((e.clientX - r.left) / r.width * W - left) / (W - left - 6), 0, 1) * 199)); };
    plot.onpointerleave = rest; rest();
    plot.append(line); box.append(plot, read); parent.append(box);
  }
  function showRoom(m, flows, live, speedLabel) {
    $('roomResults').hidden = !state.room.on; const c = clear('roomOut'); if (!state.room.on) return;
    const error = roomError(); if (error) { note(c, error, 'error'); return; }
    const r = state.room, many = state.ports.length > 1, gaps = cabinetGaps(), { models } = un, L = (value, most, unit, model) => labelled(value, most, unit, un.combine(model)), mm = v => fmt(Math.max(0, v), 0) + ' mm';
    c.append(node('h3', '', 'Cabinet to walls'));
    table(c, Object.keys(wallNames).map(wall => [wallNames[wall][0].toUpperCase() + wallNames[wall].slice(1), mm(gaps[wall].gap)]));
    if (state.furniture.length) { c.append(node('h3', '', 'Cabinet to obstructions')); table(c, state.furniture.map(f => [f.name, mm(itemGap(f))])); }
    c.append(node('h3', '', 'Port airflow'));
    state.ports.forEach((p, i) => {
      const { gap, name: surface } = mouthHit(p), { area, perimeter: edge } = mouths(p)[1];
      const ratio = edge * gap / area, kind = ratio >= 4 ? 'ok' : ratio >= 1 ? 'warn' : 'bad', value = node('span', '', mm(gap)), name = many ? p.name + ': ' : '';
      value.append(pill(kind === 'ok' ? 'clear' : kind === 'warn' ? 'tight' : 'blocked', kind));
      const rows = [[name + 'Mouth to ' + surface, value], [name + 'Exit area ÷ mouth area', fmt(ratio, 1) + '×']];
      if (flows) rows.push([name + 'Air speed at the exit', labelled(flows[i] / (edge * gap / 1e6), 2, ' m/s', ...speedLabel(i))]);
      table(c, rows);
      if (kind === 'bad') note(c, p.name + ': the space to the ' + surface + ' is smaller than the mouth, which chokes the port. Move the speaker away.', 'error');
    });
    const modes = state.furniture.length ? roomModes(m.fb, live) : null, later = state.furniture.length > 0 && !modes, wait = 'Updates when the edit is finished';
    if (Number.isFinite(m.fb)) {
      const open = state.ports.reduce((sum, p, i) => sum + throatArea(p) / (m.ports[i].le - roomEnd(p)), 0), shift = m.fb * (1 - Math.sqrt(open / m.conductance));
      const mouth = toRoom(mouthPoint(state.port)), covered = modes && m.fb <= modes.top && modes.modes.length, mode = covered ? modes.modes.reduce((a, b) => Math.abs(b.f - m.fb) < Math.abs(a.f - m.fb) ? b : a) : nearestMode(m.fb), [nw, nh, nl] = mode.n;
      const strength = covered ? Math.abs(sampleRoom(modes.grid, mode.field, mouth.x / 1000, mouth.y / 1000, mouth.z / 1000)) / mode.peak : Math.abs(Math.cos(Math.PI * nw * mouth.x / r.w) * Math.cos(Math.PI * nh * mouth.y / r.h) * Math.cos(Math.PI * nl * mouth.z / r.l));
      c.append(node('h3', '', 'Around the tuning frequency'));
      table(c, [['Tuning shift from the room', (e => { e.append(errorOf(un.combine(models.roomShift))); return e; })(node('span', '', (Math.abs(shift) < .005 ? '0.00' : signed(shift, 2)) + ' Hz'))],
      ['Wall gain at ' + (many ? state.port.name + ' mouth' : 'port mouth'), (e => { e.append(errorOf(un.combine(models.gain))); return e; })(node('span', '', signed(boundaryGain(imageDistances(mouthPoint(state.port)), m.fb)) + ' dB'))],
      ['Nearest room mode (length, width, height)', later ? wait : L(mode.f, 1, ' Hz (' + [nl, nw, nh].join(',') + ')', models.roomMode)], ['Mode strength at the mouth', later ? wait : L(strength * 100, 0, '%', models.modeStrength)]]);
      if (modes && !covered) note(c, 'The nearest mode is for the empty room. This room has too many modes below the tuning to follow each one around the obstructions.');
    }
    c.append(node('h3', '', 'First room modes'));
    table(c, [['Length', r.l, 2], ['Width', r.w, 0], ['Height', r.h, 1]].map(([label, size, axis]) => {
      const empty = soundSpeed() / 2 / size, moved = modes?.axial[axis]; return [label, later ? wait : Number.isFinite(moved) ? L(moved, 1, ' Hz (' + fmt(empty, un.decimals(empty, models.roomMode, 1)) + ' empty)', models.roomMode) : L(empty, 1, ' Hz' + (modes ? ' (empty room)' : ''), models.roomMode)];
    }));
    const air = (r.w * r.l * r.h - itemVolume()) / 1e9, decay = decayTime();
    c.append(node('h3', '', 'Air and decay')); table(c, [['Air volume', fmt(air) + ' m³'], ['Decay time, 60 dB', L(decay, 2, ' s', models.decay)], ['Separate modes matter below', L(2000 * Math.sqrt(decay / air), 0, ' Hz', models.schroeder)]]);
    const cones = inUse(), driver = (cones.length ? cones : state.speakers.filter(s => s.recess)).reduce((best, s) => !best || coneOf(s) > coneOf(best) ? s : best, null);
    if (driver) {
      const point = { x: driver.x, y: driver.h, z: 0 };
      c.append(node('h3', '', 'Wall gain at ' + driver.name));
      const distances = imageDistances(point); if (distances.length) boundaryChart(c, distances);
      table(c, [['First cancellation, wall behind', L(soundSpeed() / 4 / wallGaps(point).behind, 0, ' Hz', models.cancellation)]]);
    }
    notes(c, 'roomOut', ['Clear means the exit area is at least four times the mouth area, which for a round mouth is a gap of one mouth diameter. Blocked means it is smaller than the mouth itself. The gap is measured from the mouth center along its axis.',
      'The tuning shift treats the port mouth as a small source with mirror images in the three closest walls. It is usually very small. It understates the shift when the mouth is closer to the wall than about its own radius, when the cabinet back is close to the wall, or when several ports sit close together, because each port counts only its own images.',
      'Obstructions change the mouth and cabinet distances, the tuning shift, the modes, the air volume and the decay time. Their effect on the tuning is a single reflection from each face toward the mouth, which overstates small, distant objects; that effect is tiny either way. Wall gain and the cancellation leave them out.',
      'With obstructions, the modes come from a numerical solution of the wave equation on a grid of about 6,000 cells that follows their faces, for rigid surfaces. Gaps narrower than about half a cell, 100 mm in a typical room, count as closed. The numbers in parentheses name the empty-room mode it most resembles. Expect errors of a percent or two in how far a mode moves relative to the room size.',
      'Decay time is Sabine\'s formula with the entered absorption. It assumes a diffuse field, which small rooms do not have at bass frequencies.',
      'The Sound view solves the wave equation in the room with the same obstructions, driven by the selected cones and by the ports as a damped resonance at the calculated tuning. With the driver entered, cone travel and that resonance come from its calculation; otherwise the cones use their entered excursion and levels are rough upper estimates. The cones and ports are small sources, and absorption is the same at every frequency.',
      'Wall gain covers radiated power only, for rigid walls and a source small against the wavelength. It is not the response at a listening position, and it leaves out cabinet diffraction, furniture and absorption.',
      'The wall-behind cancellation applies to a distant listener on the far side of the speaker from that wall.',
      'Sources: Waterhouse, JASA 30, 4 (1958) and Allison, JAES 22 (1974) for power near boundaries; Kuttruff, Room Acoustics, for rectangular room modes.'], roomEquations);
  }
  /* Present only while the solution belongs to the design as it is. */
  const freshSolution = () => flow.view.result && !flow.view.stale ? flow.view.result : null, soundAngle = () => (state.simulation.space === 'Free-standing' ? 4 : 2) * Math.PI;
  /* Loss of each port at high air speed as the solution has it, beyond what the still-air model already counts. */
  function solvedLosses() {
    const r = freshSolution(); if (!r || buriedPorts().length) return null; const { air, ports, box } = r.spec, w = 2 * Math.PI * r.frequency;
    return { frequency: r.frequency, losses: flow.facts(r).map((q, i) => { const p = ports[i], z = SPM.port.portResponse(SPM.portShape.duct(p, { flanged: p.shift <= 0 && p.shift >= -box.t }), w, air), area = throatArea(p) / 1e6, factor = SPM.port.lossFactor(q.resistance - (z.impedance[0] - z.radiation), area, q.amplitude, air); return { factor: Math.max(0, factor), found: factor > 0, area }; }) };
  }
  /* What the entries add to the error of a solution, whose cones move as they say: as for the air speed without one. */
  const solvedInputs = i => ((!plugged() && response.last?.errors.labels.port[i]?.peak) || lastErrors.fb).parts.filter(p => p.name !== 'Model');
  function noiseError() { const { low, high } = un.combine(un.models.solvedFlow, solvedInputs(0)), e = un.noiseOfSpeed(Math.max(low, high)); return un.combine(un.models.noise, [{ name: 'Air speed', low: e, high: e }]); }
  /* Per section of a port: fastest air with the average at that moment and place, and noise. */
  function solvedSections(i) {
    const r = freshSolution(); if (!r?.peaks[i]?.length) return null; const p = r.spec.ports[i], rows = SPM.noise.filled(r.peaks[i]), names = SPM.portShape.sectionOf(p, rows[0].length), L = portLength(p), s = noiseView.of(r, soundAngle()), out = {};
    names.forEach((name, b) => { const at = out[name] ||= { local: 0, mean: 0, noise: s.section(i, name) }; rows.forEach((row, k) => { if (row[b] > at.local) { at.local = row[b]; at.mean = Math.abs(r.flows[i][k]) / (areaAt(L * (b + .5) / names.length, p) / 1e6); } }); }); return out;
  }
  let sectionMarks = false, sectionLabels = []; try { sectionMarks = localStorage.getItem('sectionMarks') === 'on'; } catch { }
  /* Air speed written at each section of the active port, while the airflow view is on. */
  function markSections(list, error, caption) {
    clear('sectionLabels'); sectionLabels = []; if (!sectionMarks || !flow.view.on) return; const p = state.port;
    for (const { s, speed, rating } of list) { const label = node('span', 'gap-label speed-label ' + kinds[rating.level], s.name + ' ' + un.rounded(speed, error, 0) + ' m/s ' + (caption ? 'rough ' : un.text(error).replace('at least ', '≥ ') + ' ') + signs[rating.level]); $('sectionLabels').append(label); const { x, y, z } = pathAt((s.from + s.to) / 2, p).p; sectionLabels.push({ label, at: world(x, y, z) }); }
  }
  /* What the airflow solution says, each value with its error. */
  function showSolution() {
    const L = (most, unit, model) => (value, i = 0) => labelled(value, most, unit, un.combine(model, solvedInputs(i))); flow.drawResults(clear('flowOut'), { speed: L(1, ' m/s', un.models.solvedFlow), local: L(1, ' m/s', un.models.solvedLocal), pressure: L(0, ' Pa', un.models.solvedFlow), reynolds: L(0, '', un.models.solvedFlow), text: i => un.text(un.combine(un.models.solvedFlow, solvedInputs(i))) });
    const r = flow.view.result, found = solvedLosses(), driver = !plugged() && response.last, volts = state.simulation.voltage; response.withLosses(found); if (found) table($('flowOut'), found.losses.map((l, i) => [(found.losses.length > 1 ? state.ports[i].name + ': l' : 'L') + 'oss factor of the port', l.found ? labelled(l.factor, 2, '', un.combine(un.models.solvedLoss, lastErrors.fb.parts.filter(p => p.name !== 'Model'))) : 'too small to tell']));
    if (r && !flow.view.stale && buriedPorts().length) note($('flowOut'), 'A port mouth lies in the damping material. What the material holds back there is not a loss of the port, so no loss factor is given.');
    const flowAt = v => { const x = SPM.box.respond({ ...driver.result.system, losses: found?.losses }, r.frequency, v); return Math.hypot(...x.portFlow); }, base = r && driver ? flowAt(volts) : 1;
    if (r && !flow.view.stale && !driver) note($('flowOut'), 'Without a calculated response the cones are moved by their full travel at this frequency. Near the tuning a real driver moves far less, so real speeds are usually lower.');
    noiseView.draw(clear('noiseOut'), { result: r, shown: flow.view.on, stale: flow.view.stale, angle: soundAngle(), error: noiseError(), flowError: un.combine(un.models.solvedFlow, solvedInputs(0)), drive: driver ? { unit: 'V', now: volts, title: 'the voltage, with the calculated losses', factor: v => flowAt(v) / base } : { unit: '% of the entered travel', now: 100, title: 'the cone travel', factor: v => v / 100 } });
  }
  let lastErrors = null; // kept while a slider moves
  function showResults(live) {
    labels.hide(); const m = calculate(); showDamping(m); const errors = live === true && lastErrors ? lastErrors : lastErrors = sizeErrors(), b = state.box, many = state.ports.length > 1;
    const t = clear('tuning'), c = clear('clearances'), v = clear('velocity'), l = clear('lengthOut');
    // The length solve runs the full volume calculation many times, so live edits reuse the last result.
    if (live !== true) lastLength = lengthResult();
    const result = lastLength;
    if (result) {
      const ok = result.straight >= 0, plainOk = result.without >= 0;
      // f ∝ 1/√L: a tuning that is off by a factor k needs an effective length k² times this one, and the straight part takes up the whole difference.
      const { low, high } = errors.fb, model = filling() ? un.models.filledTuning : un.models.tuning, need = effective => un.combine({ ...model, unit: 'mm', low: effective * (1 - Math.max(0, 1 - low / 100) ** 2), high: effective * ((1 + high / 100) ** 2 - 1), from: 'The range of lengths that follows from the error of the tuning. ' + model.from }), length = (v, effective) => labelled(v, 1, ' mm', need(effective));
      table(l, [['Without flares, physical', plainOk ? length(result.without, result.withoutEffective) : 'Infeasible'],
      ['Without flares, effective', plainOk ? length(result.withoutEffective, result.withoutEffective) : 'Infeasible'],
      ['With selected flares, physical', ok ? length(result.total, result.effective) : 'Infeasible'],
      ['With selected flares, effective', ok ? length(result.effective, result.effective) : 'Infeasible']]);
      if (many) note(l, 'Lengths shown for ' + state.port.name + '. ' + (ok ? 'Every port gets an outer straight of ' + fmt(result.straight) + ' mm.' : ''));
      if (!ok) note(l, result.error || many ? result.error || 'The ports already tune below the target without any outer straight length.' : 'The selected flares and bend already exceed the needed effective length of ' + fmt(result.effective) + ' mm.', 'error');
    } else note(l, 'No feasible length was found for the current geometry and volume.', 'error');
    if (live === true) note(l, 'The length estimate updates when the edit is finished.');
    const valid = validBox() && m.volume > 0;
    if (!valid) {
      note(t, (validBox() && (geometryError() || state.ports.map(edgeError).find(Boolean))) ||
        'Net volume must be positive. For a rectangular cabinet, each dimension must exceed twice the wall thickness. For a mesh, enter its interior volume.', 'error');
    } else {
      table(t, [['Tuning', labelled(m.fb, 1, ' Hz', errors.fb)], ['Net enclosure volume', labelled(m.volume, 2, ' L', errors.volume)]]);
      const buried = buriedPorts(); if (buried.length) note(t, buriedText(buried), 'error');
      state.ports.forEach((p, i) => {
        const inner = pathAt(portLength(p), p).p;
        if (many) t.append(node('h3', '', p.name));
        table(t, [['Port length (physical)', fmt(m.ports[i].L) + ' mm'], ['Effective port length', labelled(m.ports[i].le, 1, ' mm', errors.le[i])],
        ['Interior flare axis depth', fmt(inner.z) + ' mm'], ['Interior mouth height', fmt(inner.y) + ' mm'],
        ['First port pipe resonance', labelled(pipeResonance(p), 1, ' Hz', errors.pipe[i])]]);
      });
    }
    for (const p of state.ports) if (p.angle !== 0 && p.radius <= bendHalf(p) + p.thick)
      note(t, p.name + ': bend radius is smaller than the throat outer half-width. The port may intersect itself.', 'error');
    for (const s of state.speakers) {
      if (coneOf(s) > s.diam) note(t, s.name + ': cone diameter exceeds the frame diameter. Check the speaker inputs.', 'error');
      if (Math.abs(s.x) + s.diam / 2 > b.w / 2 || s.h - s.diam / 2 < 0 || s.h + s.diam / 2 > b.h)
        note(t, s.name + ': the frame extends beyond the front face.', 'error');
    }
    const misplaced = state.room.on && roomError(); if (misplaced) note(t, misplaced, 'error');
    if (skippedHoles.length)
      note(t, 'Not drawn, because each reaches into an adjoining wall or overlaps another opening: ' + [...new Set(skippedHoles)].join(', ') + '. Move or resize it.', 'error');
    const measures = state.ports.map(p => measure(live, p)), distance = (x, error, goal = b.goal, collision = 'overlaps') => statusValue(x, goal, collision, Number.isFinite(x) ? error : null);
    if (measures.some(r => r.speakers.some(x => x < 0)))
      note(t, 'A port overlaps a speaker recess. Net volume and tuning may double-count the overlap.', 'error');
    if (valid) notes(t, 'tuning', [
      'Helmholtz estimate, with the speed of sound of the entered air. Effective length integrates the inverse bore area, counts the extra air mass in the flares and adds end corrections, expressed at throat area. Round ports use 0.613 mouth radii at a free end and 0.849 at an outside mouth flush with or recessed into the back panel. Nearby walls at the inside mouth and coupling between neighboring ports are not modeled; both lower the real tuning slightly. Net volume subtracts speaker recesses and port envelopes. Additional areas, other hardware, stuffing and overlaps are not included.',
      'Pipe resonance is the first open-pipe mode, c / 2(L + end corrections), using physical mouth sizes. It is approximate for flared ports.',
      'Numerical integration uses midpoint samples up to 0.5 mm for effective length and 1 mm for port displacement, capped at 4,000 samples each. Partial cross-sections are clipped to the cabinet bounds. For mesh imports, displacement uses the inset bounding box and remains approximate.',
      'Sources: Small, Vented-Box Loudspeaker Systems, JAES 21 (1973) for the tuning model; Levine and Schwinger, Phys. Rev. 73, 383 (1948) for the free end; Rayleigh, Theory of Sound, for the baffled piston.'], tuningEquations);
    const rows = []; let tightest = { value: Infinity, error: null };
    // Each row shows the port with the least clearance.
    const least = (label, get, ...args) => {
      const values = measures.map(get), i = values.reduce((best, x, j) => x < values[best] ? j : best, 0), error = clearanceLabel(values[i], measures[i]); if (values[i] < tightest.value) tightest = { value: values[i], error };
      rows.push([label + (many ? ' · ' + state.ports[i].name : ''), distance(values[i], error, ...args)]);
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
    const unknown = state.mesh && live === true;
    if (state.mesh) { if (unknown) rows.push(['Port to mesh', 'Updates when the edit is finished']); else least('Port to mesh', r => r.mesh); }
    else for (const [label, key] of [['Ceiling to port', 'ceiling'], ['Floor to port', 'floor'], ['Nearest side wall to port', 'side'], ['Port to front panel', 'front'], ['Port to back wall', 'back']]) least(label, r => r[key]);
    state.speakers.forEach((s, i) => { if (s.recess) least('Port to ' + s.name + ' recess', r => r.speakers[i], b.goal, 'collides'); });
    let portsOverlap = false;
    for (let i = 0; i < state.ports.length; i++) for (let j = 0; j < i; j++) {
      const gap = portGap(state.ports[i], state.ports[j]); const error = clearanceLabel(gap, measures[i], measures[j]); portsOverlap ||= gap < 0; if (gap < tightest.value) tightest = { value: gap, error };
      rows.push([state.ports[j].name + ' to ' + state.ports[i].name, distance(gap, error)]);
    }
    state.areas.forEach((a, i) => { if (a.depth > 0) least('Port to ' + a.name, r => r.areas[i]); });
    if (unknown) tightest.value = NaN;
    // Measured to the inside faces of the side, top and bottom walls, which the hole must not cut into.
    const openings = state.ports.map(p => rearOpening(p)).filter(Boolean), backAreas = state.areas.filter(a => a.face === 'Back');
    const face = Math.min(...openings.map(o => Math.min(b.w / 2 - b.t - Math.abs(o.x) - o.rx, o.y - b.t - o.ry, b.h - b.t - o.y - o.ry)));
    const web = Math.min(...openings.flatMap(o => backAreas.map(a => openingToArea(o, a))));
    const d = un.tolerances(state.simulation.tolerance).dimension * Math.SQRT2, hole = un.combine(un.models.hole, d > 0 ? [{ name: 'Dimensions', low: d, high: d }] : []);
    if (openings.length && backAreas.length) rows.push(['Back-hole edge to back-face areas', distance(web, hole, 10)]);
    if (openings.length) rows.push(['Back-hole edge to inside walls', distance(face, hole, 5)]);
    table(c, rows);
    for (const p of state.ports) if (p.shift < 0) note(c, p.name + ': the outside mouth is inside the back panel. Check the port connection.', 'error');
    if (portsOverlap) note(c, 'Two ports overlap. Move them apart; their shared volume is subtracted twice.', 'error');
    if (face < 0) note(c, 'A back opening cuts into the side, top or bottom walls.', 'error');
    if (web < 0) note(c, 'A back opening overlaps an additional area. Tuning is unaffected, because areas are treated as wall.', 'error');
    notes(c, 'clearances', ['Clearances sample the port outer skin at 24 points or more per ring and up to 500 axial intervals. Wall checks exclude the rear-panel entry. Goal: ' + fmt(b.goal) + ' mm. Mesh holes remain open in distance checks.',
      'Sampling can miss narrow collisions with corners and edges. The label beside each distance is how much nearer the skin can come between two points. Verify tight fits in CAD or on the physical parts.'], clearanceEquations);
    const names = inUse().map(s => s.name); note(v, names.length ? 'Driven by ' + names.join(', ') + '. To change this, use Drives the box on a speaker under Components.' : idle);
    for (const text of coneNotes()) note(v, text + '.', 'error');
    /* With the driver entered: the highest speed of the sweep, for each port where it occurs. Otherwise full cone travel at the tuning. */
    const f = m.fb, sim = response.last, fromSweep = !!sim && !plugged(), why = plugged() ? 'The enclosure is set to ' + state.simulation.kind.toLowerCase() + ', so the ports are closed.' : names.length ? 'A valid tuning estimate is required.' : ''; // without a speaker it is said above
    const drivenAt = fromSweep ? sim.sum.port : null, valid2 = Number.isFinite(f) && !plugged() && names.length > 0, rough = un.combine(un.models.airSpeedRough, errors.fb.parts.filter(p => p.name !== 'Model'));
    const U = valid2 ? peakFlow(state.speakers, f) : NaN, driven = drivenAt?.length === state.ports.length, unit = m.ports.map(q => U * q.conductance / m.conductance);
    const flows = driven ? drivenAt.map((x, i) => x.peak * Math.min(...sim.result.system.ducts[i].segments.map(s => s.area))) : unit, speedLabel = i => driven ? [sim.errors.labels.port[i].peak] : [rough, { caption: 'rough estimate' }], caption = driven ? undefined : 'rough estimate';
    const throats = state.ports.map((p, i) => flows[i] / (throatArea(p) / 1e6)), fastest = Math.max(...throats), first = throats.indexOf(fastest);
    const max = Math.max(30, Math.ceil(fastest * 1.15 / 5) * 5) || 30;
    showRoom(m, valid2 ? flows : null, live, speedLabel); setSound(m); flow.view.tuning = m.fb; flow.update(live); if (live !== true) showSolution();
    headline([['Tuning', m.fb, 1, 'Hz', '', errors.fb], ['Net volume', m.volume > 0 ? m.volume : NaN, 2, 'L', '', errors.volume], [driven ? 'Highest port air speed' : 'Port air speed', valid2 ? fastest : NaN, 1, 'm/s', valid2 ? speedKind(fastest) : '', speedLabel(Math.max(0, first))[0], caption],
    ['Tightest port clearance', tightest.value < 0 ? 'Overlap' : tightest.value, 1, 'mm', !Number.isFinite(tightest.value) ? '' : tightest.value >= b.goal ? 'ok' : tightest.value >= b.goal / 2 ? 'warn' : 'bad', tightest.error]]);
    if (!valid2) { markSections([]); if (why) note(v, why, 'error'); return; }
    const p = state.port, own = state.activePort, [inner, outer] = mouths(p), ratio = x => x.area / throatArea(p), nu = air().viscosity / air().density, size = ([w, h]) => isRect(p) ? fmt(2 * w) + ' × ' + fmt(2 * h) + ' mm' : fmt(2 * w) + ' mm', label = speedLabel(own)[0];
    if (driven) note(v, 'From the driver at ' + state.simulation.voltage + ' V, at the frequency where the air is fastest.' + (live === true ? ' Updates when the edit is finished.' : ''));
    else { if (response.lacking && names.length) note(v, 'Driver simulation: ' + response.lacking, 'error'); note(v, 'Rough estimate: takes the ports to move as much air as the cones at full travel. Near the tuning at high level they can move several times more. Enter the driver under Physics for a calculated speed.'); }
    table(v, [['Frequency' + (driven ? ' of the highest speed' : ' (tuning)'), driven ? fmt(drivenAt[own].f, 0) + ' Hz' : labelled(f, 1, ' Hz', errors.fb)]]);
    if (many) {
      table(v, state.ports.map((q, i) => [q.name + ' throat, ' + fmt(m.ports[i].conductance / m.conductance * 100, 0) + '% of flow', speedValue(throats[i], ...speedLabel(i).map((x, k) => k ? x.caption : x))]));
      v.append(node('h3', '', p.name));
    }
    const half = s => sectionHalf(s.from + (s.to - s.from) * (s.name.startsWith('Outside') ? 1 : s.name.startsWith('Inside') ? 0 : .5), p, false), solved = solvedSections(own), marks = [];
    for (const s of SPM.portShape.sections(p)) {
      const speed = throats[own] * throatArea(p) / s.area, local = solved?.[s.name], localError = un.combine(un.models.solvedLocal, solvedInputs(own)), rating = SPM.portSpeed.rate({ speed, high: label.high, ...local, off: un.text(noiseError()), offLocal: un.text(localError) });
      velocityGauge(v, s.name, size(half(s)), speed, max, label, caption, rating, local && 'Fastest air in the solution: ' + un.rounded(local.local, localError, 1) + ' m/s, ' + un.text(localError)); marks.push({ s, speed, rating });
    }
    markSections(marks, label, caption); check(v, 'Show air speed on the model', sectionMarks, x => { sectionMarks = x; try { localStorage.setItem('sectionMarks', x ? 'on' : 'off'); } catch { } });
    table(v, [['Peak volume velocity', labelled(flows.reduce((a, b) => a + b, 0) * 1000, 2, ' L/s', label, { caption })], ['Boundary-layer Reynolds number', labelled(throats[own] * Math.sqrt(2 * nu / (2 * Math.PI * (driven ? drivenAt[own].f : f))) / nu, 0, '', label, { caption })], ['Inside flare mouth/throat', fmt(ratio(inner), 2) + '×'],
    ['Outside flare mouth/throat', fmt(ratio(outer), 2) + '×']]);
    notes(v, 'velocity', ['With the driver entered under Physics, the speed comes from its calculation at the entered voltage. Without it, the selected cones are assumed to move in phase at their entered peak excursion at the tuning, where a real cone moves least.',
      'The 17 m/s mark is about 5% of the speed of sound, the vent limit in Small, Vented-Box Loudspeaker Systems, JAES 21 (1973). 10 m/s is a more cautious mark for quiet ports.',
      'Each section shows the average speed at its narrowest place. A flow solution can raise a section where the air leaves the wall, or where it makes 25 dB(A) (moderate) or 35 dB(A) (high) at 1 m. Those two limits are ours.', 'The air along the wall turns turbulent above a boundary-layer Reynolds number of about 500 to 550. This is information only.'], velocityEquations);
  }
  /* Persistent summary: [label, value or word, decimals, unit, status, error, caption]. */
  function headline(items) {
    const h = clear('headline');
    for (const [label, value, most, unit, kind, error, caption] of items) {
      const known = Number.isFinite(value), item = node('div', 'stat'), text = node('strong', '', known ? error ? un.rounded(value, error, most) : fmt(value, most) : typeof value === 'string' ? value : '—'); if (known) text.append(node('small', '', ' ' + unit));
      item.append(node('span', '', label), text); if (known && error) item.append(errorOf(error, caption)); if (kind) item.setAttribute('data-kind', kind); h.append(item);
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
    meshPrepare(state.mesh);
    if (live !== true) buildPosition();
    // Draw first: drawing records holes it could not place, which the results report.
    wipe(); selection.clear(); skippedHoles = [];
    if (validBox()) { drawCabinet(); state.ports.forEach((p, i) => drawPart('Port ' + i, model, () => drawPort(p, i))); }
    if (roomInputs.x) { roomInputs.x.setRangeMax(state.room.w); roomInputs.z.setRangeMax(state.room.l); }
    for (const [size, input] of itemInputs) input.setRangeMax(state.room[size]);
    if (live !== true) response.update(); drawRoom(); showResults(live); if (live !== true) { showComponent(); history.record(); showHistory(); } $('roomView').hidden = !state.room.on;
    const b = state.box, dimensions = [b.w, b.h, b.d].join(',');
    if (live !== true && dimensions !== fittedDimensions) setView([viewDirection.x, viewDirection.y, viewDirection.z]);
    wallMat.opacity = state.box.opacity; wallMat.transparent = state.box.opacity < 1; wallMat.depthWrite = state.box.opacity >= 1;
    panelMat.opacity = Math.min(1, state.box.opacity + .2); panelMat.transparent = panelMat.opacity < 1; panelMat.depthWrite = panelMat.opacity >= 1;
    for (const m of shellMats) { m.opacity = wallMat.opacity; m.transparent = wallMat.transparent; m.depthWrite = wallMat.depthWrite; }
    applyClip(); selection.place(picking ? null : spotOf(component)); showPlayback(); noteDriver(); dirty = true;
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
  /* Airflow view: the solver's case for the present design, and the view that runs it and replays the result. */
  const { viewPanel, playbackControl } = SPM.panels.create({ $, node, button, changed: () => showPlayback() }), flowColors = ['#3f6fe0', '#1fb2d8', '#3cc47c', '#f0bd2c', '#e5382d'];
  /* Port flow over cone flow of all ports together: from the driver calculation, or for the plain resonance as the estimate assumes. */
  function portShare(f, tuning) { if (response.last) return resonance(f); const r = f / tuning; return r / Math.hypot(1 - r * r, r); }
  /* The enclosure mesh as the solver wants it, z back from the front, with a stamp that tells one mesh from another. Kept until the mesh changes. */
  const MOST_SOLVED = 300000, solverMeshes = new WeakMap();
  function solverMesh(g) {
    if (solverMeshes.has(g)) return solverMeshes.get(g); const positions = (g.index ? g.toNonIndexed() : g).getAttribute('position').array.slice(), { min, max } = g.boundingBox; for (let i = 2; i < positions.length; i += 3) positions[i] = -positions[i];
    let stamp = 0; for (const x of new Int32Array(positions.buffer)) stamp = Math.imul(stamp ^ x, 16777619) + 1 | 0; const mesh = { positions, stamp, min: [min.x, min.y, -max.z], max: [max.x, max.y, -min.z] }; solverMeshes.set(g, mesh); return mesh;
  }
  function flowProblem(cells) {
    const b = state.box, m = calculate(), f = flow.view.frequency ?? m.fb, fail = error => ({ error }), active = inUse();
    if (plugged()) return fail('The enclosure is set to ' + state.simulation.kind.toLowerCase() + ', so the ports are closed.'); if (!(m.volume > 0) || !Number.isFinite(m.fb)) return fail('A valid tuning estimate is required.');
    if (!active.length) return fail(idle); const bad = active.filter(faultOf); if (bad.length) return fail(bad.map(s => s.name + ': ' + faultOf(s)).join(' ') + ' No other speaker drives the box.'); if (!(active.reduce((sum, s) => sum + swept(s, f), 0) > 0)) return fail(idle); if (state.mesh && !meshCheck.sealed) return fail('The enclosure mesh is not closed, so the solver cannot tell inside from outside.'); if (state.mesh && meshCheck.triangles > MOST_SOLVED) return fail('The solver takes enclosure meshes of up to ' + MOST_SOLVED.toLocaleString('en') + ' triangles.');
    const shut = state.room.on && roomError(); if (shut) return fail(shut); if (state.ports.some(p => p.angle && p.radius <= bendHalf(p) + p.thick)) return fail('A bend is too tight: the port runs into itself.');
    // A recess is two stretches, split at depth outer, each going evenly from one radius to another.
    const cut = s => s.recess && s.depth > 0, recesses = state.speakers.filter(cut).map(s => { const two = s.shape === 'Two cylinders', a = s.diam / 2, c = s.shape === 'Cylinder' ? a : s.rear / 2; return { x: s.x, h: s.h, depth: s.depth, outer: two ? s.outerDepth : s.depth, radii: [a, two ? a : c, c, c] }; });
    const cones = active.map(s => ({ x: s.x, h: s.h, front: coneOf(s) / 2, rear: Math.max(b.t, cut(s) ? s.depth : 0), back: cut(s) ? speakerRadius(s, s.depth) : coneOf(s) / 2, flow: 2 * Math.PI * f * swept(s, f) })), pushed = cones.reduce((sum, c) => sum + c.flow, 0) * portShare(f, m.fb), speed = Math.max(.5, ...state.ports.map((p, i) => pushed * m.ports[i].conductance / m.conductance / (throatArea(p) / 1e6)));
    const { w, l, h, x, y, z, turn } = state.room, filled = filling(), port = ({ color, ...p }) => p; // a color does not make a solution old
    return { spec: { box: { w: b.w, h: b.h, d: b.d, t: b.t }, ports: state.ports.map(port), recesses, solids: state.areas.filter(a => a.depth > 0).map(a => { const { lo, hi } = areaBounds(a); return { lo, hi }; }), cones, room: state.room.on ? { w, l, h, x, y, z, turn, items: state.furniture.map(itemBounds) } : null, mesh: state.mesh && solverMesh(state.mesh), volume: m.volume / 1000, compliance: m.filling?.compliance ?? state.simulation.compliance, ...(filled && { damping: { resistivity: filled.properties.resistivity, layers: filled.layers.map(({ lo, hi }) => ({ lo, hi })), qa: m.filling.qa } }), ql: response.last ? response.last.result.system.ql : null, tuning: m.fb, frequency: f, speed, cells, air: air() } };
  }
  /* Asks before a run that leaves a speaker out, with the reason; start runs it. */
  function confirmRun(start) {
    const out = leftOut(); if (!out.length) { start(); return; } const box = $('askDialog'), close = () => { box.replaceChildren(); if (box.close && box.open) box.close(); }, one = out.length === 1, list = node('ul'), actions = node('div', 'buttons');
    for (const s of out) { const row = node('li'); row.append(node('strong', '', s.name), node('p', 'error', faultOf(s))); list.append(row); }
    button(actions, one ? 'Run without it' : 'Run without them', () => { close(); start(); }).className = 'active'; button(actions, 'Enter the missing values', () => { close(); choose('Speaker ' + state.speakers.indexOf(out[0])); showTab(1); }); button(actions, 'Cancel', close);
    box.replaceChildren(node('h2', '', one ? 'Run the solver without this speaker?' : 'Run the solver without these speakers?'), list, node('p', '', (one ? 'It will be skipped: its cone stands still and moves' : 'They will be skipped: their cones stand still and move') + ' no air. ' + (one ? 'Its body' : 'Their bodies') + ' still take' + (one ? 's' : '') + ' up room in the box.'), node('p', '', 'The solver will use ' + inUse().map(s => s.name).join(', ') + '.'), actions); if (box.showModal && !box.open) box.showModal();
  }
  const flow = SPM.flowReplay.create({ THREE, $, node, button, note, table, fmt, clamp, scene, planes, order, colors: flowColors, viewPanel, playbackControl, problem: flowProblem, confirm: confirmRun, throat: () => state.activePort, error: errorOf(un.combine(un.models.solvedFlow)), cone: moveCones, changed: () => { showResults(); showPlayback(); }, redraw: () => { dirty = true; }, showPlayback: () => showPlayback() });
  const noiseView = SPM.noiseView.create({ $, node, note, notes, table, fmt, THREE, scene, planes, errorOf, labelled, pathAt, redraw: () => { dirty = true; } });
  const { sound, soundSlices, setSound, applySound, soundFrequency, stepSound, clearSound, advanceSound, buildSoundPanel } = SPM.soundView.create({
    THREE, $, node, button, fmt, clamp, scene, camera, state, colors: flowColors, viewPanel, playbackControl, roomGrid, between, roomError, cabinetBox, swept, resonance: () => plugged() ? 1 : resonance(sound.tuning), portShare: (i, m) => plugged() ? 0 : m.ports[i].conductance / m.conductance, air, error: errorOf(un.combine(un.models.sound)), toRoom, mouthGap, showViewButtons, resize, idle,
    fade: () => roomFade, redraw: () => { dirty = true; }
  });
  /* Large button that shows or hides a simulated view. Only one view runs at a time. */
  function viewButton(parent, path, fn) {
    const b = button(parent, '', fn), icon = node('span'), label = node('span'); b.append(icon, label);
    icon.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="' + path + '"/></svg>';
    b.show = (on, text) => { label.textContent = text; b.className = on ? 'view-toggle' : 'view-toggle active'; }; return b;
  }
  let airButton = null;
  function showViewButtons() {
    airButton?.show(flow.view.on, flow.view.on ? 'Hide airflow' : 'Show airflow'); soundButton?.show(sound.on, sound.on ? 'Hide sound in the room' : 'Show sound in the room');
  }
  function buildViews() {
    const v = $('views');
    for (const [name, dir] of [['Iso', [1, .55, 1]], ['Front', [0, 0, 1]], ['Back', [0, 0, -1]], ['Left', [-1, 0, 0]], ['Right', [1, 0, 0]], ['Top', [0, 1, .0001]]])
      button(v, name, () => setView(dir, true));
    const room = button(v, 'Room', setRoomView); room.id = 'roomView'; room.hidden = true;
    airButton = viewButton(v, 'M3 9h11a3 3 0 1 0-3-3M3 13h15a3 3 0 1 1-3 3M3 17h7a2 2 0 1 1-2 2', () => { flow.view.on = !flow.view.on; if (flow.view.on) sound.on = false; refresh(); });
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
      ray.layers.enable(2); const hits = ray.intersectObjects(model.children, false).filter(h => h.object.geometry === state.mesh);
      if (!hits.length) { $('hint').textContent = 'Click the enclosure mesh to place the selection.'; return; }
      const faceZ = selected === 'Port' ? -state.box.d : 0;
      hits.sort((a, b) => Math.abs(a.point.z - faceZ) - Math.abs(b.point.z - faceZ)); hit.copy(hits[0].point);
    } else if (!ray.ray.intersectPlane(plane, hit)) return;
    const b = state.box; if (Math.abs(hit.x) > b.w / 2 || hit.y < 0 || hit.y > b.h) return;
    const obj = selected === 'Port' ? state.port : state.speakers[+selected]; obj.x = hit.x; obj.h = hit.y;
    picking = false; refreshMoved();
  });
  addEventListener('keydown', e => {
    if ($('meshDialog').open || $('askDialog').open) return;
    const typing = /SELECT|TEXTAREA/.test(e.target.tagName || '') || (e.target.tagName === 'INPUT' && !/range|checkbox|color|file/.test(e.target.type));
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !typing && /^[zy]$/i.test(e.key)) { e.preventDefault(); travel(/y/i.test(e.key) || e.shiftKey ? 'redo' : 'undo'); return; }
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
    camera.aspect = r.width / Math.max(1, r.height); if (sound.on && r.width > 700) camera.setViewOffset(r.width, r.height, -130, 0, r.width, r.height); else camera.clearViewOffset(); flow.material.uniforms.view.value.set(r.width, r.height); dirty = true;
  }
  new ResizeObserver(resize).observe(canvas);
  for (const c of [controls, selection.arrows]) c.addEventListener('change', () => dirty = true);
  const ordered = () => { const list = []; model.traverse(o => { if (o.userData.piece || o.userData.face || o.userData.edge || o.userData.shell) list.push(o); }); return list; };
  /* Near and far limit of the camera around what there is to see: a narrow range keeps nearby surfaces apart. */
  function fitDepth() {
    const b = state.box, { x, y, z } = camera.position, boxes = [cabinetBox().expandByScalar(Math.max(60, ...state.ports.map(p => p.shift + 2 * bendHalf(p))))].map(q => [q.min.x, q.min.y, -q.max.z, q.max.x, q.max.y, -q.min.z]), across = Math.tan(20 * Math.PI / 180) * Math.hypot(1, camera.aspect);
    if (flow.view.running) { const e = flow.view.result.edges.map(a => [a[0] * 1000, a[a.length - 1] * 1000]); boxes.push([e[0][0], e[1][0], -e[2][1], e[0][1], e[1][1], -e[2][0]]); }
    if (!state.room.on) { const half = ground.scale.x / 2; boxes.push([-half, -1, -b.d / 2 - half, half, 1, -b.d / 2 + half]); }
    const spot = selection.at(); if (spot) { const r = .2 * spot.distanceTo(camera.position); boxes.push([spot.x - r, spot.y - r, spot.z - r, spot.x + r, spot.y + r, spot.z + r]); }
    let near = Infinity, far = 0; const at = [x, y, z]; for (const q of boxes) { near = Math.min(near, Math.hypot(...at.map((v, k) => Math.max(q[k] - v, 0, v - q[k + 3])))); far = Math.max(far, Math.hypot(...at.map((v, k) => Math.max(v - q[k], q[k + 3] - v)))); }
    if (state.room.on) { const { w, l, h } = state.room, gaps = Object.values(wallGaps({ x, y, z: -z })), out = Math.min(...gaps); near = Math.min(near, Math.abs(out)); const q = toRoom({ x, y, z: -z }), eye = [q.x, q.y, q.z]; for (const f of state.furniture) { const { lo, hi } = itemBounds(f); near = Math.min(near, Math.hypot(...eye.map((v, k) => Math.max(lo[k] - v, 0, v - hi[k])))); } far = Math.max(far, Math.hypot(...toRoomOffset(x, y, z)) + Math.hypot(w, l, h) / 2); }
    camera.near = Math.max(1, .9 * near / Math.hypot(1, across)); camera.far = 1.05 * far + 10; camera.updateProjectionMatrix();
  }
  /* From the middle of the room to a place in the scene. */
  function toRoomOffset(x, y, z) { const q = toRoom({ x, y, z: -z }), { w, l, h } = state.room; return [q.x - w / 2, q.y - h / 2, q.z - l / 2]; }
  function loop() {
    requestAnimationFrame(loop); if (flight) advance(performance.now()); controls.update(); flow.advance(performance.now()); if (sound.running) advanceSound(performance.now());
    if (state.room.on && roomFade < 1) {
      roomFade = calm.matches ? 1 : Math.min(1, roomFade + .05); dirty = true;
      for (const m of [plaster, floorMat, ceilingMat, hardMat, softMat]) m.opacity = roomFade;
      roomLineMat.opacity = roomFade * .22; gapMat.opacity = dotMat.opacity = roomFade;
    }
    if (dirty) {
      fitDepth(); const stencil = renderer.state.buffers.stencil;
      stencil.setMask(0xff); renderer.clear(); selection.hide();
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
      camera.layers.mask = 3; selection.show(); order.arrange(ordered(), flow.sheets, camera.position.toArray()); renderer.render(scene, camera); selection.outline(); placeGapLabels(); showLegend(); dirty = false;
    }
  }
  const response = SPM.simulation.createView({ $, node, note, notes, table, pill, button, clear, fmt, download, message, conform, errorLabel: labels, math: { mi, mn, mo, word, frac, sub, sup, mrow, paren } },
    () => ({ simulation: state.simulation, driver: shownDriver(), speakers: { names: state.speakers.map(s => s.name), shown: driverShown, pick: pickDriver, role: state.speakers[driverShown] ? roleOf(state.speakers[driverShown]) : '', idle: inUse().length ? '' : idle, out: leftOut().map(s => s.name + ' is left out. ' + faultOf(s)), parts: partsOf() }, geometry: { outside: state.mesh ? null : { w: state.box.w / 1000, h: state.box.h / 1000, d: state.box.d / 1000 }, drivers: inUse().map(s => [s.x / 1000, (s.h - state.box.h / 2) / 1000]), ...(list => list.length > 1 && { groups: list.map(all => ({ name: groupName(list, all), driver: all[0].driver, members: all, count: all.length, at: all.map(s => [s.x / 1000, (s.h - state.box.h / 2) / 1000]) })) })(driverKinds()), mouths: state.ports.map(p => { const at = rearOpening(p) || { x: p.x, y: p.h }; return [at.x / 1000, (at.y - state.box.h / 2) / 1000]; }), size: state.mesh ? null : { w: (state.box.w - 2 * state.box.t) / 1000, h: (state.box.h - 2 * state.box.t) / 1000, d: (state.box.d - 2 * state.box.t) / 1000 }, thickness: state.box.t / 1000, volume: calculate().volume / 1000, damping: filling(), ducts: state.ports.map(duct), names: state.ports.map(p => p.name), ...sizeErrors().forResponse } }), () => { followDriver(); rebuildInputs(); refresh(); }, frame);
  /* The toolbar's playback buttons act on whichever simulated view is on. */
  let playbackControls = null;
  const playing = () => flow?.view.on ? { view: flow.view, highest: () => Math.max(120, Math.ceil(2 * flow.view.tuning)), frequency: () => flow.view.frequency ?? flow.view.tuning, retune: () => refresh() } : sound.on ? { view: sound, highest: () => sound.highest, frequency: soundFrequency, retune: () => { clearSound(); applySound(); } } : null;
  function buildPlayback() {
    const bar = $('playback'), solve = button(bar, 'Run solver', () => { if (flow.view.busy) { flow.pause(); return; } if (!flow.view.on) { flow.view.on = true; sound.on = false; refresh(); } flow.run(); }), play = frame.iconButton(bar, 'play', 'Play', () => playing()?.view.panel.play()), step = frame.iconButton(bar, 'step', 'Step', () => playing()?.view.panel.step());
    const speed = node('select'), frequency = node('input'), retune = node('label', 'bar-field'), pace = node('label', 'bar-field'); speed.setAttribute('aria-label', 'Playback speed');
    for (const s of SPM.panels.slows) { const o = node('option', '', s + '× slower'); o.value = s; speed.append(o); } frequency.type = 'number'; frequency.step = 'any'; frequency.min = 1;
    speed.onchange = () => { const p = playing(); p.view.slow = +speed.value; p.view.panel.controls.forEach(show => show()); };
    frequency.onchange = () => { const p = playing(), f = Number(frequency.value); if (f > 0) { p.view.frequency = Math.abs(f - p.view.tuning) <= .05 ? null : Math.min(f, p.highest()); p.retune(); } showPlayback(); };
    pace.append(node('span', '', 'Speed'), speed); retune.append(node('span', '', 'Freq. (Hz)'), frequency); bar.append(pace, retune); playbackControls = { solve, play, step, speed, frequency };
  }
  function showPlayback() {
    if (!playbackControls) return; const busy = flow.view.busy, run = playbackControls.solve; run.textContent = busy === 'paused' ? 'Resume solver' : busy ? 'Pause solver' : 'Run solver'; run.className = busy || flow.view.result && !flow.view.stale ? '' : 'active'; run.disabled = busy === 'measuring' || !busy && !!flow.trouble(); run.title = busy ? '' : flow.trouble(); const p = playing(), on = !!p?.view.running, able = on || p?.view === flow.view, { play, step, speed, frequency } = playbackControls;
    for (const x of [play, speed]) x.disabled = !on; frequency.disabled = !able; if (able && document.activeElement !== frequency) frequency.value = fmt(p.frequency(), 1); step.disabled = !on || !p.view.paused; if (!on) return;
    const label = p.view.paused ? 'Play' : 'Pause'; play.title = label; play.setAttribute('aria-label', label); frame.drawIcon(play, p.view.paused ? 'play' : 'pause');
    speed.value = p.view.slow;
  }
  const showTab = frame.buildTabs('tabs', [['Components', 'tabComponents'], ['Physics', 'tabPhysics']]); frame.buildLayout(); response.buildInputs(); buildPlayback(); buildFileButtons(); buildThemeButtons(); flow.build(); buildSoundPanel();
  rebuildInputs(); resize(); buildViews(); refresh(); loop();
})();