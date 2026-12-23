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
        port: { x: 0, h: 321, shift: 46, r: 20.4, thick: 4, flare: 51, straight: 51, innerStraight: 0, angle: 0, radius: 51 * 2 / Math.PI, dir: 'Down', inside: 1.9, outside: 2.5, shape: 'S-curve', color: '#1d9ec7' },
        slice: { x: { on: false, v: 0, flip: false }, h: { on: false, v: 211, flip: false }, d: { on: false, v: 113, flip: false } },
        areas: [{ name: 'Amp plate', face: 'Back', u: 0, v: 204.5, w: 155, h: 155, depth: 0 }],
        target: 50, flareCount: 2, lengthMode: 'Current', mesh: null, meshName: '', meshScale: 1, meshRot: { x: 0, y: 0, z: 0 }, meshPos: { x: 0, y: 0, z: 0 }
      });
      let preparedMesh = null, originalMesh = null, rectDims = null, skippedHoles = [], lastLength = null;
      let state = initial(), selected = 'Port', picking = false, meshTriangles = [], dirty = true;
      const fmt = (v, n = 1) => Number.isFinite(v) ? v.toFixed(n) : '—';
      const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
      function node(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; }
      function note(parent, txt, cls = 'note') { parent.append(node('p', cls, txt)); }
      function field(parent, label, value, change, opts = {}) {
        const row = node(opts.range ? 'div' : 'label', opts.range ? 'field range-field' : 'field'); row.append(node('span', '', label));
        let input;
        if (opts.choices) { input = node('select'); opts.choices.forEach(v => { const o = node('option', '', v); o.value = v; input.append(o); }); }
        else { input = node('input'); input.type = opts.type || 'number'; if (input.type === 'number') { input.step = opts.step || 'any'; if (opts.min !== undefined) input.min = opts.min; if (opts.max !== undefined) input.max = opts.max; } }
        input.value = value; input.lastValue = value;
        let syncRange = () => { };
        if (opts.range) {
          const [lo, hi, step] = opts.range, range = node('input'); range.type = 'range';
          range.min = Math.min(lo, value); range.max = Math.max(hi, value); range.step = step; range.value = value;
          range.setAttribute('aria-label', label); input.setAttribute('aria-label', label + ' value');
          range.addEventListener('input', () => { input.value = input.lastValue = range.value; change(Number(range.value)); refreshLive(); });
          range.addEventListener('change', () => refresh());
          syncRange = v => { range.min = Math.min(lo, v); range.max = Math.max(hi, v); range.value = v; };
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
        const b = state.box, p = state.port;
        const portRanges = {
          r: [15, 30, .1], thick: [1, 8, .5], flare: [20, 80, 1], straight: [0, 150, 1],
          innerStraight: [0, 150, 1], angle: [-360, 360, 1], radius: [20, 90, .5], inside: [1, 3, .05], outside: [1, 3, .05]
        };
        let range = obj === p ? portRanges[key] : null;
        if (parent.id === 'position') range = ({ x: [-b.w / 2, b.w / 2, .5], h: [0, b.h, .5], shift: [-30, 40, .5] })[key];
        if (obj === b) range = ({ opacity: [.05, 1, .05], goal: [10, 80, 1] })[key];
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
        note(sp, 'Cone diameter sets the air-flow estimate. Rear recess diameter sets the recess shape: the back of the trapezoid, or the inner cylinder.');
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
        numeric(g, 'Throat radius (mm)', p, 'r', 0.1); numeric(g, 'Thickness (mm)', p, 'thick', 0.1);
        numeric(g, 'Flare length each (mm)', p, 'flare', 0); numeric(g, 'Outer straight (mm)', p, 'straight', 0);
        numeric(g, 'Inner straight (mm)', p, 'innerStraight', 0); numeric(g, 'Bend angle (°)', p, 'angle', -360, 360);
        numeric(g, 'Bend radius (mm)', p, 'radius', 0.1); choice(g, 'Bend direction', p, 'dir', ['Down', 'Up', 'Left', 'Right']);
        numeric(g, 'Inside mouth ×', p, 'inside', 1); numeric(g, 'Outside mouth ×', p, 'outside', 1);
        choice(g, 'Flare shape', p, 'shape', ['S-curve', 'Exponential', 'Linear']);
        field(g, 'Color', p.color, v => p.color = v, { type: 'color', live: true });
        note(g, 'Bend direction is viewed from outside the back panel. A negative angle reverses the chosen direction. Straights lie on either side of the bend.');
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
        note(b, 'Any holes in the mesh act as holes in clearance calculations, including holes that will be covered later.');
        if (state.mesh) {
          for (const k of ['x', 'y', 'z']) field(b, 'Rotate ' + k.toUpperCase() + ' (°)', state.meshRot[k], v => { state.meshRot[k] = v; updateMesh(); }, { min: -360, max: 360, live: true, range: [-180, 180, 1] });
          for (const k of ['x', 'y', 'z']) field(b, 'Offset ' + k.toUpperCase() + ' (mm)', state.meshPos[k], v => { state.meshPos[k] = v; updateMesh(); }, { live: true, range: [-100, 100, .5] });
          note(b, 'Rotation (XYZ order) and offset apply after scaling. The mesh is centered in X, set on the floor, and its front face placed at depth 0 before the offset. Offset Z is positive toward the front. Ports, speakers and areas do not move with the mesh.');
          meshInputs.vol = numeric(b, 'Mesh interior volume (L)', box, 'meshVolume', 0);
          note(b, 'Enter gross interior volume before subtracting modeled recesses, intrusions and the port. Wall thickness and the bounding box are used for approximate displacement.');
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
        note(a, 'Horizontal center is measured from the face center, positive to the right as seen from outside that face (top and bottom: as seen from the front). Vertical center is measured from the bottom; top and bottom use depth from the front instead. Depth adds an internal obstruction.');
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
        const targets = ['Port', ...state.speakers.map((s, i) => String(i))];
        const select = node('select'); targets.forEach(v => { const o = node('option', '', v === 'Port' ? v : state.speakers[+v].name); o.value = v; select.append(o); });
        select.value = selected; select.onchange = () => { selected = select.value; picking = false; buildPosition(); refresh(); };
        const row = node('label', 'field'); row.append(node('span', '', 'Position target'), select); p.append(row);
        const obj = selected === 'Port' ? state.port : state.speakers[+selected];
        numeric(p, 'Center X (mm)', obj, 'x'); numeric(p, 'Height (mm)', obj, 'h');
        if (selected === 'Port') numeric(p, 'Depth shift (mm)', obj, 'shift');
        for (const [key, label] of [['x', 'Nudge X'], ['h', 'Nudge height'], ...(selected === 'Port' ? [['shift', 'Nudge depth']] : [])]) {
          const row = node('div', 'nudge'); p.append(row); row.append(node('b', '', label));
          for (const d of [-5, -1, -.5, .5, 1, 5]) button(row, (d > 0 ? '+' : '') + d, () => { obj[key] += d; refreshMoved(); });
        }
        button(p, picking ? 'Cancel mesh selection' : '⌖ Select on model', () => {
          picking = !picking;
          $('hint').textContent = picking ? 'Click the ' + (selected === 'Port' ? 'back' : 'front') + ' face to place the selection.' : navigationHint;
          refresh();
        });
        const radius = selected === 'Port'
          ? radiusAt(Math.min(Math.max(0, state.port.shift), portLength())) + state.port.thick
          : speakerRadius(obj, 0);
        choice(p, 'Measure to', placement, 'mode', ['Center', 'Edge']);
        choice(p, 'Reference edge', placement, 'edge', ['Left', 'Right', 'Top', 'Bottom']);
        numeric(p, 'Distance (mm)', placement, 'dist', 0);
        button(p, 'Apply edge distance', () => {
          const r = placement.mode === 'Edge' ? radius : 0, d = placement.dist + r;
          const sign = selected === 'Port' ? -1 : 1;
          if (placement.edge === 'Left') obj.x = sign * (-b.w / 2 + d);
          if (placement.edge === 'Right') obj.x = sign * (b.w / 2 - d);
          if (placement.edge === 'Top') obj.h = b.h - d;
          if (placement.edge === 'Bottom') obj.h = d;
          picking = false; refreshMoved();
        });
        const err = node('p', 'note', 'Edge distances are viewed from outside the selected face. Center X increases to the right in the front view.'); p.append(err);
        if (obj.x - radius < -b.w / 2 || obj.x + radius > b.w / 2 || obj.h - radius < 0 || obj.h + radius > b.h) {
          err.textContent = 'The selected opening extends beyond the face.'; err.className = 'error';
        }
        const edges = node('div', 'card'); p.append(edges); note(edges, 'Check four edge gaps (mm). Leave an unknown gap blank.');
        const sign = selected === 'Port' ? -1 : 1;
        const gaps = { Left: sign * obj.x + b.w / 2 - radius, Right: b.w / 2 - sign * obj.x - radius, Top: b.h - obj.h - radius, Bottom: obj.h - radius };
        const inputs = {};
        for (const k of ['Left', 'Right', 'Top', 'Bottom']) {
          const line = node('label', 'field'); line.append(node('span', '', k)); const input = node('input'); input.type = 'number'; input.step = 'any'; input.value = fmt(gaps[k], 2); line.append(input); edges.append(line); inputs[k] = input;
        }
        const message = node('p', 'error'); edges.append(message);
        button(edges, 'Apply gaps', () => {
          const g = {}; for (const k of Object.keys(inputs)) { const v = inputs[k].value; g[k] = v === '' ? null : Number(v); }
          if (Object.values(g).some(v => v !== null && (!Number.isFinite(v) || v < 0))) { message.textContent = 'Gaps must be nonnegative.'; return; }
          const tol = .01;
          if ((g.Left !== null && g.Right !== null && Math.abs(g.Left + 2 * radius + g.Right - b.w) > tol) ||
            (g.Top !== null && g.Bottom !== null && Math.abs(g.Top + 2 * radius + g.Bottom - b.h) > tol)) {
            message.textContent = 'Opposite gaps plus the opening diameter must equal the face dimension (within 0.01 mm).'; return;
          }
          if (g.Left !== null) obj.x = sign * (-b.w / 2 + radius + g.Left); else if (g.Right !== null) obj.x = sign * (b.w / 2 - radius - g.Right);
          if (g.Bottom !== null) obj.h = radius + g.Bottom; else if (g.Top !== null) obj.h = b.h - radius - g.Top;
          refreshMoved();
        });
        const pr = node('div', 'presets'); p.append(pr);
        note(pr, 'Presets: example port placements for the default 225 × 423 × 227 mm cabinet. They replace the port position, flare ratios, bend and straight lengths, including an applied calculated length.');
        presets.forEach(([label, values]) => button(pr, label, () => {
          Object.assign(state.port, values); selected = 'Port'; picking = false; rebuildInputs(); refresh();
        }));
      }
      function buildLength() {
        const p = clear('length');
        numeric(p, 'Target tuning (Hz)', state, 'target', 0.1);
        field(p, 'Flares', String(state.flareCount), v => { state.flareCount = Number(v); buildLength(); }, { choices: ['0', '1', '2'] });
        note(p, 'One flare means the outside end. The estimate recalculates net volume as length changes. End corrections are 0.613 mouth radii at a free end and 0.849 at an outside mouth flush with or recessed into the back panel (depth shift from 0 down to minus the wall thickness).');
        const out = node('div'); out.id = 'lengthOut'; p.append(out);
        button(p, 'Apply calculated length', () => {
          const result = lengthResult(); if (!result || result.straight < 0) return;
          const q = state.port; q.inside = state.flareCount === 2 ? Math.max(1, q.inside) : 1;
          q.outside = state.flareCount > 0 ? Math.max(1, q.outside) : 1;
          if (!state.flareCount) q.flare = 0;
          q.straight = result.straight; rebuildInputs(); refresh();
        });
      }
      function profile(t, shape) { t = clamp(t, 0, 1); return shape === 'Linear' ? t : shape === 'Exponential' ? Math.expm1(3 * t) / Math.expm1(3) : t * t * t * (10 + t * (-15 + 6 * t)); }
      function radiusAt(s, port = state.port) {
        const f = port.flare, mid = port.straight + port.innerStraight + Math.abs(port.angle) * Math.PI / 180 * port.radius, L = 2 * f + mid;
        if (f > 0 && s < f) return port.r * (1 + (port.outside - 1) * profile(1 - s / f, port.shape));
        if (f > 0 && s > L - f) return port.r * (1 + (port.inside - 1) * profile((s - (L - f)) / f, port.shape));
        return port.r;
      }
      function portLength(p = state.port) { return 2 * p.flare + p.straight + p.innerStraight + Math.abs(p.angle) * Math.PI / 180 * p.radius; }
      /* Mouth radius multipliers [inside, outside]; ratios only apply when the port has flares. */
      function mouthScale(p) { return p.flare > 0 ? [p.inside, p.outside] : [1, 1]; }
      /* The outside mouth acts as flanged when it sits at the back panel's outer face or recessed within the panel;
         protruding, or beyond the panel into the cabinet, it is a free end. */
      function outsideEnd(p) { return p.shift <= 0 && p.shift >= -state.box.t ? FLANGED_END : FREE_END; }
      function effective(p = state.port) {
        const L = portLength(p), n = Math.max(1, Math.min(4000, Math.ceil(L / .5))), ds = L / n, [ki, ko] = mouthScale(p);
        let sum = 0; for (let i = 0; i < n; i++)sum += ds * (p.r / radiusAt((i + .5) * ds, p)) ** 2;
        // An end correction of k mouth radii at mouth area A_m equals k·r_m·(A_t/A_m) = k·r/scale at throat area.
        return sum + FREE_END * p.r / ki + outsideEnd(p) * p.r / ko;
      }
      /* First open-open pipe resonance: half a wavelength over the physical length plus both physical end corrections. */
      function pipeResonance(p = state.port) {
        const [ki, ko] = mouthScale(p);
        return 343000 / (2 * (portLength(p) + FREE_END * p.r * ki + outsideEnd(p) * p.r * ko));
      }
      function lengthResult() {
        const p = {
          ...state.port, straight: 0, flare: state.flareCount ? state.port.flare : 0,
          inside: state.flareCount === 2 ? state.port.inside : 1, outside: state.flareCount ? state.port.outside : 1
        };
        const result = solveLength(p);
        if (!result) return null;
        const plain = solveLength({ ...p, straight: 0, flare: 0, inside: 1, outside: 1 });
        const plainOk = plain && plain.straight >= 0;
        return { ...result, without: plainOk ? plain.total : NaN, withoutEffective: plainOk ? plain.effective : NaN };
      }
      function solveLength(p) {
        const required = volume => (343000 / (2 * Math.PI * state.target)) ** 2 * Math.PI * p.r * p.r / (volume * 1e6);
        const first = calculate(p); if (!(first.volume > 0)) return null;
        const residual = () => { const m = calculate(p); return m.volume > 0 ? m.le - required(m.volume) : NaN; };
        if (first.le > required(first.volume)) {
          const target = required(first.volume);
          return { straight: -1, effective: target, total: NaN };
        }
        let lo = 0, hi = Math.max(1, required(first.volume) - first.le);
        p.straight = hi; let value = residual();
        for (let i = 0; i < 20 && Number.isFinite(value) && value < 0; i++) { hi *= 2; p.straight = hi; value = residual(); }
        if (!Number.isFinite(value) || value < 0) return null;
        for (let i = 0; i < 32; i++) {
          const mid = (lo + hi) / 2; p.straight = mid; const v = residual();
          if (!Number.isFinite(v) || v > 0) hi = mid; else lo = mid;
        }
        p.straight = (lo + hi) / 2; const m = calculate(p);
        return { straight: p.straight, effective: m.le, total: m.L };
      }

      /* Coordinates are millimetres: X centered, height from bottom, depth from front. */
      const canvas = $('c'), renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true });
      renderer.localClippingEnabled = true; renderer.autoClear = false; renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100000);
      /* Layers: 0 shown and sectioned, 1 shown only, 2 sectioned only, 3 hatched cut faces. */
      camera.layers.mask = 11;
      const controls = new THREE.OrbitControls(camera, canvas); controls.enableDamping = true;
      scene.add(new THREE.HemisphereLight(0xffffff, 0x556066, .85));
      const light = new THREE.DirectionalLight(0xffffff, .7); light.position.set(300, 500, 400); scene.add(light);
      const fill = new THREE.DirectionalLight(0xffffff, .35); fill.position.set(-400, 200, -500); scene.add(fill);
      const grid = new THREE.GridHelper(700, 14, 0x7f9296, 0x7f9296);
      grid.material.opacity = .35; grid.material.transparent = true; grid.position.set(0, -.5, -113); grid.layers.set(1); scene.add(grid);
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
          map: hatch, side: THREE.DoubleSide,
          clippingPlanes: planes.filter(o => o !== p), stencilWrite: true, stencilWriteMask: 0, stencilFunc: THREE.EqualStencilFunc, stencilRef: 1 << i, stencilFuncMask: 1 << i
        }));
        m.layers.set(3); m.visible = false; scene.add(m); return m;
      });
      const sectionMats = planes.map((p, i) => new THREE.MeshBasicMaterial({
        side: THREE.DoubleSide, depthTest: false, depthWrite: false, colorWrite: false,
        clippingPlanes: [p], stencilWrite: true, stencilWriteMask: 1 << i, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.InvertStencilOp
      }));
      function material(color, opacity = 1, roughness = .8, metalness = 0, depthWrite = opacity === 1) {
        return new THREE.MeshStandardMaterial({ color, roughness, metalness, transparent: opacity < 1, opacity, side: THREE.DoubleSide, depthWrite, clippingPlanes: planes });
      }
      const wallMat = material(0xb8c3c6, .32), panelMat = material(0xaab7ba, .5);
      // Bias cabinet faces slightly away from coincident port surfaces to prevent depth fighting.
      for (const mat of [wallMat, panelMat]) {
        mat.polygonOffset = true; mat.polygonOffsetFactor = 1; mat.polygonOffsetUnits = 1;
      }
      const portMat = material(0x1d9ec7, 1, .45, .1);
      const speakerMatCache = new WeakMap();
      function speakerMat(s) { let m = speakerMatCache.get(s); if (!m) { m = material(s.color, 1, .6); speakerMatCache.set(s, m); } m.color.set(s.color); return m; }
      const model = new THREE.Group(); scene.add(model);
      const world = (x, h, d) => new THREE.Vector3(x, h, -d);
      const physical = v => new THREE.Vector3(v.x, v.y, -v.z);
      function wipe() { while (model.children.length) { const child = model.children[0]; model.remove(child); child.traverse(o => { if (o.geometry && !o.userData.shared) o.geometry.dispose(); }); } }
      function add(geometry, mat, pos, group) { const m = new THREE.Mesh(geometry, mat); if (pos) m.position.copy(pos); if (group) m.userData.group = group; model.add(m); return m; }
      function box(w, h, d, x, y, z, mat) { return add(new THREE.BoxGeometry(w, h, d), mat, new THREE.Vector3(x, y, z)); }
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
      function ringAt(s, n = 48, outer = true) {
        const q = pathAt(s), normal = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, -1), q.dir).normalize();
        const side = new THREE.Vector3().crossVectors(q.t, normal).normalize(), r = radiusAt(s) + (outer ? state.port.thick : 0), points = [];
        for (let k = 0; k < n; k++) { const a = 2 * Math.PI * k / n; points.push(q.p.clone().addScaledVector(normal, r * Math.cos(a)).addScaledVector(side, r * Math.sin(a))); }
        return points;
      }
      function rearOpening(p = state.port) {
        const b = state.box, L = portLength(p);
        if (p.shift < -b.t || !L) return null;
        if (p.shift <= 0) return { x: p.x, y: p.h, radius: radiusAt(0, p) + p.thick };
        let lo = 0;
        const n = Math.max(1, Math.min(4000, Math.ceil(L)));
        for (let i = 1; i <= n; i++) {
          let hi = L * i / n;
          if (pathAt(hi, p).p.z <= b.d) {
            for (let j = 0; j < 24; j++) {
              const mid = (lo + hi) / 2;
              if (pathAt(mid, p).p.z > b.d) lo = mid; else hi = mid;
            }
            const s = (lo + hi) / 2, q = pathAt(s, p);
            return { x: q.p.x, y: q.p.y, radius: (radiusAt(s, p) + p.thick) / Math.max(.01, Math.abs(q.t.z)) };
          }
          lo = hi;
        }
        return null;
      }
      function drawPort() {
        const L = portLength(), n = Math.max(12, Math.min(400, Math.ceil(L / 2))), k = 64, positions = [], indices = [];
        for (const outer of [true, false]) for (let i = 0; i <= n; i++)for (const p of ringAt(L * i / n, k, outer)) positions.push(p.x, p.y, -p.z);
        const at = (side, i, j) => side * (n + 1) * k + i * k + j % k;
        for (let side = 0; side < 2; side++)for (let i = 0; i < n; i++)for (let j = 0; j < k; j++) {
          const a = at(side, i, j), b = at(side, i + 1, j), c = at(side, i, j + 1), d = at(side, i + 1, j + 1);
          if (side === 0) indices.push(a, b, c, c, b, d); else indices.push(a, c, b, c, d, b);
        }
        for (const i of [0, n]) for (let j = 0; j < k; j++) {
          const a = at(0, i, j), b = at(0, i, j + 1), c = at(1, i, j), d = at(1, i, j + 1); indices.push(a, b, c, b, d, c);
        }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setIndex(indices); g.computeVertexNormals(); portMat.color.set(state.port.color); add(g, portMat, undefined, 'port');
      }
      function holePath(hole, p) {
        const { x, y, rx, ry } = hole;
        if (hole.circle) p.absarc(x, y, rx, 0, Math.PI * 2, true);
        else { p.moveTo(x - rx, y - ry); p.lineTo(x - rx, y + ry); p.lineTo(x + rx, y + ry); p.lineTo(x + rx, y - ry); p.closePath(); }
        return p;
      }
      /* One wall of the hollow cabinet: the full outer face, the inner face inset by the wall thickness, and the hole
         linings between them. Walls meet only at the outer and inner box edges, so no face is drawn inside the material.
         Area holes with a depth are filled by their obstruction instead: closed outer face, sleeve and end face. */
      function rectPanel(x0, x1, y0, y1, outerZ, holes, mat = wallMat) {
        const t = state.box.t, group = new THREE.Group(), accepted = [];
        for (const hole of holes) {
          const { x, y, rx, ry } = hole;
          // Holes reaching into an adjoining wall or overlapping an earlier hole are not drawn; results report them.
          if (x - rx <= x0 + t || x + rx >= x1 - t || y - ry <= y0 + t || y + ry >= y1 - t ||
            accepted.some(o => Math.abs(o.x - x) < o.rx + rx && Math.abs(o.y - y) < o.ry + ry)) { skippedHoles.push(hole.name); continue; }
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
        const innerZ = t - outerZ, inward = innerZ > outerZ ? 1 : -1;
        face(x0, x1, y0, y1, outerZ, accepted.filter(hole => !hole.depth)); face(x0 + t, x1 - t, y0 + t, y1 - t, innerZ, accepted);
        for (const hole of accepted) {
          if (!hole.depth) { lining(hole, 0, t, hole.lined ? 2 : 0); continue; }
          const z = outerZ + inward * hole.depth;
          lining(hole, Math.min(innerZ, z), Math.abs(z - innerZ), 0); face(hole.x - hole.rx, hole.x + hole.rx, hole.y - hole.ry, hole.y + hole.ry, z, []);
        }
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
        const mesh = add(new THREE.LatheGeometry(points, 64), speakerMat(s), undefined, 'speaker' + i);
        mesh.rotation.x = -Math.PI / 2; mesh.position.set(s.x, s.h, 0);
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
          const back = [];
          const opening = rearOpening();
          if (opening) back.push({ name: 'Port opening', x: opening.x, y: opening.y, rx: opening.radius, ry: opening.radius, circle: true });
          for (const a of state.areas) {
            const hole = { name: a.name, x: faceU(a), y: a.v, rx: a.w / 2, ry: a.h / 2, depth: a.depth };
            if (a.face === 'Front') front.push(hole); if (a.face === 'Back') back.push(hole);
          }
          rectPanel(-b.w / 2, b.w / 2, 0, b.h, b.t, front, panelMat).position.z = -b.t;
          rectPanel(-b.w / 2, b.w / 2, 0, b.h, 0, back, panelMat).position.z = -b.d;
          const holes = (face, top = false) => state.areas.filter(a => a.face === face).map(a => ({
            name: a.name, x: faceU(a), y: top ? a.v - b.t : a.v, rx: a.w / 2, ry: a.h / 2, depth: a.depth
          }));
          for (const [face, x, outerZ] of [['Left', -b.w / 2, 0], ['Right', b.w / 2 - b.t, b.t]]) {
            const panel = rectPanel(-b.d / 2, b.d / 2, 0, b.h, outerZ, holes(face));
            panel.rotation.y = Math.PI / 2; panel.position.set(x, 0, -b.d / 2);
          }
          for (const [face, y, outerZ] of [['Bottom', 0, 0], ['Top', b.h - b.t, b.t]]) {
            const panel = rectPanel(-b.w / 2, b.w / 2, -b.t, b.d - b.t, outerZ, holes(face, true));
            panel.rotation.x = -Math.PI / 2; panel.position.set(0, y, -b.t);
          }
        }
        state.speakers.forEach(drawSpeaker);
        if (state.mesh) for (const a of state.areas) if (a.depth > 0) {
          const { lo, hi } = areaBounds(a); box(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], (lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, -(lo[2] + hi[2]) / 2, panelMat);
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
      function portSliceArea(center, tangent, radius, dir, bounds) {
        const axes = ['x', 'y', 'z'];
        const extent = k => radius * Math.sqrt(Math.max(0, 1 - tangent[k] ** 2));
        if (axes.some(k => center[k] + extent(k) <= bounds.min[k] || center[k] - extent(k) >= bounds.max[k])) return 0;
        if (axes.every(k => center[k] - extent(k) >= bounds.min[k] && center[k] + extent(k) <= bounds.max[k])) return Math.PI * radius * radius;
        const normal = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, -1), dir).normalize();
        const side = new THREE.Vector3().crossVectors(tangent, normal).normalize();
        let points = Array.from({ length: 64 }, (_, i) => {
          const a = 2 * Math.PI * i / 64;
          return center.clone().addScaledVector(normal, radius * Math.cos(a)).addScaledVector(side, radius * Math.sin(a));
        });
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
        const boxes = state.areas.filter(a => a.depth > b.t).map(a => {
          const { lo, hi } = areaBounds(a);
          const box = new THREE.Box3(new THREE.Vector3(...lo), new THREE.Vector3(...hi));
          if (a.face === 'Front') box.min.z += b.t;
          if (a.face === 'Back') box.max.z -= b.t;
          if (a.face === 'Left') box.min.x += b.t;
          if (a.face === 'Right') box.max.x -= b.t;
          if (a.face === 'Bottom') box.min.y += b.t;
          if (a.face === 'Top') box.max.y -= b.t;
          return box;
        });
        for (let i = 0; i < boxes.length; i++) for (let j = 0; j < i; j++) {
          const a = boxes[i], c = boxes[j];
          if (['x', 'y', 'z'].every(k => Math.min(a.max[k], c.max[k]) > Math.max(a.min[k], c.min[k]))) return true;
        }
        const speakers = state.speakers.filter(s => s.recess && s.depth > b.t);
        for (const s of speakers) for (const box of boxes) {
          const lo = Math.max(b.t, box.min.z), hi = Math.min(s.depth, box.max.z);
          if (hi <= lo) continue;
          const dx = Math.max(box.min.x - s.x, 0, s.x - box.max.x);
          const dy = Math.max(box.min.y - s.h, 0, s.h - box.max.y);
          const depths = [lo + 1e-7, hi - 1e-7, (lo + hi) / 2];
          if (depths.some(d => Math.hypot(dx, dy) < speakerRadius(s, d))) return true;
        }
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
      /* An obstruction must stay inside the interior of its face (strictly, matching rectPanel's hole rule) and short
         of the opposite inner wall. */
      function areaFits(a, b = state.box) {
        const [faceW, faceH, span] = ({
          Back: [b.w, b.h, b.d], Front: [b.w, b.h, b.d], Left: [b.d, b.h, b.w], Right: [b.d, b.h, b.w], Top: [b.w, b.d, b.h], Bottom: [b.w, b.d, b.h]
        })[a.face];
        return Math.abs(a.u) + a.w / 2 < faceW / 2 - b.t && a.v - a.h / 2 > b.t && a.v + a.h / 2 < faceH - b.t && a.depth <= span - b.t;
      }
      /* Geometry that would make the net volume wrong; empty when the volume can be estimated. */
      function geometryError() {
        const b = state.box;
        for (const s of state.speakers) if (s.recess && s.depth > b.d - b.t)
          return s.name + ': recess depth exceeds the interior back face (' + fmt(b.d - b.t) + ' mm from the front).';
        for (const a of state.areas) if (a.depth > b.t && !areaFits(a))
          return a.name + ': obstruction extends past the inside of its face or reaches the opposite wall.';
        return obstructionOverlap() ? 'Speaker recesses or areas overlap. Separate them to avoid subtracting the same volume twice.' : '';
      }
      function calculate(p = state.port) {
        const b = state.box, L = portLength(p), le = effective(p);
        if (!validBox() || geometryError()) return { volume: NaN, L, le, fb: NaN };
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
        for (const a of state.areas) if (a.depth > 0) volume -= a.w * a.h * Math.max(0, a.depth - b.t) / 1e6;
        // Port outer envelope displaces cabinet air, including the air inside the duct.
        const bounds = state.mesh ? new THREE.Box3(
          physical(state.mesh.boundingBox.min.clone()), physical(state.mesh.boundingBox.max.clone())
        ) : new THREE.Box3(new THREE.Vector3(-b.w / 2, 0, 0), new THREE.Vector3(b.w / 2, b.h, b.d));
        if (state.mesh) {
          const z = bounds.min.z; bounds.min.z = bounds.max.z; bounds.max.z = z;
        }
        bounds.expandByScalar(-b.t);
        let displacement = 0; const n = Math.max(1, Math.min(4000, Math.ceil(L))), ds = L / n;
        for (let i = 0; i < n; i++) {
          const s = (i + .5) * ds, q = pathAt(s, p), r = radiusAt(s, p) + p.thick;
          displacement += portSliceArea(q.p, q.t, r, q.dir, bounds) * ds;
        }
        volume -= displacement / 1e6;
        const fb = volume > 0 ? 343000 / (2 * Math.PI) * Math.sqrt(Math.PI * p.r * p.r / (volume * 1e6 * le)) : NaN;
        return { volume, L, le, fb };
      }
      /* Live edits skip the mesh distance, which checks every triangle per sample; the final edit runs it. */
      function measure(live) {
        const b = state.box, p = state.port, L = portLength(), n = Math.max(8, Math.min(500, Math.ceil(L / 2))), r = {
          ceiling: Infinity, floor: Infinity, side: Infinity, front: Infinity, back: Infinity,
          speakers: state.speakers.map(() => Infinity), areas: state.areas.map(() => Infinity), mesh: live === true ? NaN : Infinity
        };
        let previous = null;
        for (let i = 0; i <= n; i++) {
          const s = L * i / n, pts = ringAt(s, 24);
          const inside = pathAt(s).p.z <= b.d - b.t;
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
      function velocityGauge(parent, label, radius, speed, max) {
        const g = node('div', 'gauge'), name = node('span', 'nm', label + ' ');
        name.append(node('span', 'note', '(' + fmt(2 * radius) + ' mm)'));
        const value = node('span', 'vv', fmt(speed) + ' m/s'), kind = speed >= 17 ? 'bad' : speed >= 10 ? 'warn' : 'ok';
        value.append(pill(kind === 'bad' ? 'high' : kind === 'warn' ? 'watch' : 'low', kind));
        const track = node('div', 'track'), bar = node('i');
        bar.style.width = Math.min(100, speed / max * 100) + '%'; bar.style.background = 'var(--' + kind + ')'; track.append(bar);
        for (const threshold of [10, 17]) { const mark = node('b'); mark.style.left = threshold / max * 100 + '%'; track.append(mark); }
        const scale = node('div', 'scale');
        for (const [n, pos] of [[0, 0], [10, 10 / max * 100], [17, 17 / max * 100], [max, 100]]) {
          const tick = node('span', '', n === max ? n + ' m/s' : String(n)); tick.style.left = pos + '%';
          if (pos === 0) tick.style.transform = 'none'; if (pos === 100) tick.style.transform = 'translateX(-100%)';
          scale.append(tick);
        }
        g.append(name, value, track, scale); parent.append(g);
      }
      function showResults(live) {
        const m = calculate(), b = state.box, p = state.port;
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
          if (!ok) note(l, 'The selected flares and bend already exceed the needed effective length of ' + fmt(result.effective) + ' mm.', 'error');
        } else note(l, 'No feasible length was found for the current geometry and volume.', 'error');
        if (live === true) note(l, 'The length estimate updates when the edit is finished.');
        const valid = validBox() && m.volume > 0;
        if (!valid) {
          note(t, (validBox() && geometryError()) ||
            'Net volume must be positive. For a rectangular cabinet, each dimension must exceed twice the wall thickness. For a mesh, enter its interior volume.', 'error');
        } else {
          const inner = pathAt(portLength()).p;
          table(t, [['Interior flare axis depth', fmt(inner.z) + ' mm'], ['Interior mouth height', fmt(inner.y) + ' mm'],
          ['Net enclosure volume (rough)', fmt(m.volume, 2) + ' L'], ['Port length (physical)', fmt(m.L) + ' mm'],
          ['Effective port length (rough)', fmt(m.le) + ' mm'], ['Tuning (rough)', fmt(m.fb) + ' Hz'],
          ['First port pipe resonance (rough)', fmt(pipeResonance()) + ' Hz']]);
          note(t, 'Helmholtz estimate at 343 m/s. Effective length integrates the inverse bore area and adds end corrections, expressed at throat area: 0.613 mouth radii at a free end and 0.849 at an outside mouth flush with or recessed into the back panel. Nearby walls at the inside mouth are not modeled. Net volume subtracts modeled recesses, intrusions and the port envelope. Other hardware, stuffing and overlaps are not included.');
          note(t, 'Pipe resonance is the first open-pipe mode, c / 2(L + end corrections), using physical mouth radii. It is approximate for flared ports.');
        note(t, 'Numerical integration uses midpoint samples up to 0.5 mm for effective length and 1 mm for port displacement, capped at 4,000 samples each. Partial disks are clipped to the cabinet bounds. For STL imports, displacement uses the inset bounding box and remains approximate.');
        }
        if (p.angle !== 0 && p.radius <= p.r + p.thick)
          note(t, 'Bend radius is smaller than the throat outer radius. The port may intersect itself.', 'error');
        for (const s of state.speakers) {
          if (s.cone > s.diam) note(t, s.name + ': cone diameter exceeds the frame diameter. Check the speaker inputs.', 'error');
          if (Math.abs(s.x) + s.diam / 2 > b.w / 2 || s.h - s.diam / 2 < 0 || s.h + s.diam / 2 > b.h)
            note(t, s.name + ': the frame extends beyond the front face.', 'error');
        }
        if (skippedHoles.length)
          note(t, 'Not drawn, because each reaches into an adjoining wall or overlaps another opening: ' + [...new Set(skippedHoles)].join(', ') + '. Move or resize it.', 'error');
        const r = measure(live), distance = (x, goal = b.goal, collision = 'overlaps') => statusValue(x, goal, collision);
        if ([...r.speakers, ...r.areas].some(x => x < 0))
          note(t, 'The port overlaps a recess or obstruction. Net volume and tuning may double-count the overlap.', 'error');
        let bend = 'Straight';
        if (p.angle) {
          const ratio = p.radius / (2 * p.r), kind = ratio >= 1 ? 'ok' : ratio >= .5 ? 'warn' : 'bad';
          bend = node('span', '', fmt(p.radius) + ' mm = ' + fmt(ratio, 2) + ' D');
          bend.append(pill(kind === 'ok' ? 'ok' : kind === 'warn' ? 'tight' : 'low', kind));
        }
        const rows = [['Bend radius (centerline)', bend]];
        if (state.mesh) rows.push(['Port to mesh', live === true ? 'Updates when the edit is finished' : distance(r.mesh)]);
        else rows.push(['Ceiling to port', distance(r.ceiling)], ['Floor to port', distance(r.floor)],
          ['Nearest side wall to port', distance(r.side)], ['Port to front panel', distance(r.front)],
          ['Port to back wall', distance(r.back)]);
        state.speakers.forEach((s, i) => rows.push(['Port to ' + s.name + ' recess', s.recess ? distance(r.speakers[i], b.goal, 'collides') : 'No recess']));
        state.areas.forEach((a, i) => { if (a.depth > 0) rows.push(['Port to ' + a.name, distance(r.areas[i])]); });
        const opening = rearOpening(), holeR = opening ? opening.radius : 0;
        // Measured to the inside faces of the side, top and bottom walls, which the hole must not cut into.
        const face = opening ? Math.min(b.w / 2 - b.t - Math.abs(opening.x) - holeR, opening.y - b.t - holeR, b.h - b.t - opening.y - holeR) : Infinity;
        const backAreas = state.areas.filter(a => a.face === 'Back');
        let web = Infinity;
        if (opening) for (const a of backAreas) web = Math.min(web, Math.hypot(
          Math.max(0, Math.abs(opening.x - faceU(a)) - a.w / 2), Math.max(0, Math.abs(opening.y - a.v) - a.h / 2)
        ) - holeR);
        if (opening && backAreas.length) rows.push(['Back-hole edge to back-face areas', distance(web, 10)]);
        if (opening) rows.push(['Back-hole edge to inside walls', distance(face, 5)]);
        table(c, rows);
        note(c, 'Clearances sample the port outer skin at 24 points per ring and up to 500 axial intervals. Wall checks exclude the rear-panel entry. Goal: ' + fmt(b.goal) + ' mm. Mesh holes remain open in distance checks.');
        note(c, 'Sampling can miss narrow collisions. There is no guaranteed clearance tolerance. Verify tight fits in CAD or on the physical parts.');
        if (p.shift < 0) note(c, 'The outside mouth is inside the back panel. Check the port connection.', 'error');
        if (face < 0 || web < 0) note(c, 'The back opening overlaps an area or cuts into the side, top or bottom walls.', 'error');
        note(v, 'Select speakers contributing to port flow. Frequency follows the calculated tuning.');
        state.speakers.forEach(s => check(v, s.name, s.active, x => s.active = x));
        const f = m.fb;
        if (!Number.isFinite(f)) { note(v, 'A valid tuning estimate is required.', 'error'); return; }
        const U = peakFlow(state.speakers, f), A = r => Math.PI * (r / 1000) ** 2, [ki, ko] = mouthScale(p);
        table(v, [['Frequency (calculated)', fmt(f) + ' Hz']]);
        const max = Math.max(30, Math.ceil(U / A(p.r) * 1.15 / 5) * 5);
        for (const [label, radius] of [['Inside flare mouth', p.r * ki], ['Throat (narrowest point)', p.r], ['Outside flare mouth', p.r * ko]])
          velocityGauge(v, label, radius, U / A(radius), max);
        table(v, [['Peak volume velocity (heuristic)', fmt(U * 1000, 2) + ' L/s'], ['Inside flare slows air by', fmt(ki ** 2, 2) + '×'],
        ['Outside flare slows air by', fmt(ko ** 2, 2) + '×']]);
        note(v, 'Heuristic: assumes the selected cones move in phase at their entered peak excursion at the tuning frequency. Cone diameter is treated as effective piston diameter. Near tuning, cone excursion is at a minimum and port flow is set by the box resonance, so actual port velocity can be higher or lower. Use a simulation with the driver\'s Thiele/Small parameters for design limits.');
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
        if (validBox()) { drawCabinet(); drawPort(); }
        showResults(live);
        const b = state.box, dimensions = [b.w, b.h, b.d].join(',');
        grid.position.z = -b.d / 2;
        if (live !== true && dimensions !== fittedDimensions) setView([viewDirection.x, viewDirection.y, viewDirection.z]);
        wallMat.opacity = state.box.opacity; wallMat.transparent = state.box.opacity < 1; wallMat.depthWrite = state.box.opacity >= 1;
        panelMat.opacity = Math.min(1, state.box.opacity + .2); panelMat.transparent = panelMat.opacity < 1; panelMat.depthWrite = panelMat.opacity >= 1;
        applyClip(); dirty = true;
      }
      const target = new THREE.Vector3(0, 211, -113); let viewDirection = new THREE.Vector3(1, .55, 1), fittedDimensions = '';
      function setView(direction) {
        const b = state.box; viewDirection.set(...direction);
        fittedDimensions = [b.w, b.h, b.d].join(',');
        target.set(0, b.h / 2, -b.d / 2); controls.target.copy(target);
        const vertical = 40 * Math.PI / 360, horizontal = Math.atan(Math.tan(vertical) * Math.max(.01, camera.aspect));
        const radius = Math.hypot(b.w, b.h, b.d) / 2 + Math.max(0, state.port.shift);
        const distance = radius * 1.12 / Math.sin(Math.min(vertical, horizontal));
        camera.position.copy(target).addScaledVector(viewDirection.normalize(), distance);
        controls.update(); dirty = true;
      }
      function buildViews() {
        const v = $('views');
        for (const [name, dir] of [['Iso', [1, .55, 1]], ['Front', [0, 0, 1]], ['Back', [0, 0, -1]], ['Left', [-1, 0, 0]], ['Right', [1, 0, 0]], ['Top', [0, 1, .0001]]])
          button(v, name, () => setView(dir));
        setView([1, .55, 1]);
      }
      const ray = new THREE.Raycaster(), pointer = new THREE.Vector2(); let down = null;
      canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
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
        picking = false; $('hint').textContent = navigationHint; refreshMoved();
      });
      addEventListener('keydown', e => {
        if (e.key === 'Escape' && picking) {
          picking = false; $('hint').textContent = navigationHint; refresh(); return;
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
        requestAnimationFrame(loop); controls.update(); if (dirty) {
          renderer.setClearColor(getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim());
          const stencil = renderer.state.buffers.stencil;
          stencil.setMask(0xff); renderer.clear();
          const meshes = []; model.traverse(o => { if (o.isMesh) meshes.push(o); });
          const groups = [['cabinet', 0xb8c3c6], ['port', state.port.color], ...state.speakers.map((s, k) => ['speaker' + k, s.color])];
          caps.forEach(c => c.userData.show = c.visible);
          caps.forEach((cap, i) => {
            if (!cap.userData.show) return;
            for (const [name, color] of groups) {
              meshes.forEach(m => m.visible = (m.userData.group || 'cabinet') === name);
              stencil.setMask(0xff); renderer.clearStencil();
              camera.layers.mask = 5; scene.overrideMaterial = sectionMats[i]; renderer.render(scene, camera);
              scene.overrideMaterial = null;
              caps.forEach((c, j) => c.visible = j === i);
              cap.material.color.set(color); camera.layers.mask = 8; renderer.render(scene, camera);
            }
          });
          meshes.forEach(m => m.visible = true); caps.forEach(c => c.visible = c.userData.show);
          camera.layers.mask = 3; renderer.render(scene, camera); dirty = false;
        }
      }
      rebuildInputs(); resize(); buildViews(); refresh(); loop();
    })();