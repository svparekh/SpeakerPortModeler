/* The dialog that asks what a chosen mesh file is: its role, units and up direction, shown with the size that results and what the checks found. Nothing changes until Import is pressed. */
(function (root) {
  'use strict';
  /* tools: { $, node, button, THREE, fflate, roles(): [{ key, label }], scale(): the multiplier entered for the enclosure, wall(): its wall thickness in mm, use(choice) }.
     choice: { role, name, parts: in mm with Y up, volume: of the air in litres or 0 when unknown, wall: thickness entered for a single outside shell or null }. */
  function create({ $, node, button, THREE, fflate, roles, scale, wall, use }) {
    const { units, read, placed, merged, size, inspect, airSpace, insideWall } = root.SPM.meshFile, box = $('meshDialog'), number = (v, n) => v.toLocaleString('en', { maximumFractionDigits: n });
    let turn = 0; const close = () => { turn++; box.replaceChildren(); if (box.close && box.open) box.close(); };
    async function open(file, role) {
      const own = ++turn, say = (text, bad) => { const actions = node('div', 'buttons'); button(actions, bad ? 'Close' : 'Cancel', close); box.replaceChildren(node('h2', '', file.name), node('p', bad ? 'error' : 'note', text), actions); };
      say('Reading the file…'); if (box.showModal && !box.open) box.showModal(); await new Promise(next => root.requestAnimationFrame && box.showModal ? root.requestAnimationFrame(() => setTimeout(next)) : next());
      let found; try { found = await read({ THREE, fflate }, file.name, await file.arrayBuffer()); if (size(merged(found.parts)).some(x => !(x > 0))) throw Error('The mesh needs nonzero width, height and depth.'); }
      catch (e) { if (own === turn) say('Could not import ' + file.name + '. ' + e.message + ' The build is unchanged.', true); return; }
      if (own !== turn) return; const raw = merged(found.parts), check = inspect(raw), air = airSpace(check), ask = { role, unit: found.unit, up: found.up, shell: 'Outside', wall: wall() };
      const form = node('div'), report = node('div'), actions = node('div', 'buttons'); box.replaceChildren(node('h2', '', file.name), form, report, actions);
      button(actions, 'Import', () => {
        const parts = found.parts.map(p => ({ ...p, positions: placed(p.positions, ask.unit, ask.up) })), enclosure = ask.role === 'Enclosure';
        const v = enclosure ? volume() : 0; close(); use({ role: ask.role, name: file.name, parts, volume: v > 0 ? v : 0, wall: enclosure && air.kind === 'single' && ask.shell === 'Outside' ? ask.wall : null });
      }).className = 'active'; button(actions, 'Cancel', close);
      // Litres at the final size. An enclosure is multiplied by the scale entered in its panel.
      const factor = () => units[ask.unit] * (ask.role === 'Enclosure' ? scale() : 1);
      function volume() { const k = factor() ** 3 / 1e6; return air.kind === 'cavity' || (air.kind === 'single' && ask.shell === 'Air space') ? air.volume * k : air.kind === 'single' ? insideWall(raw, ask.wall / factor()) * k : NaN; }
      function show() {
        const enclosure = ask.role === 'Enclosure', [w, h, d] = size(placed(raw, ask.unit, ask.up)).map(x => x * factor() / units[ask.unit]), line = (text, bad) => report.append(node('p', bad ? 'error' : 'note', text)); report.replaceChildren(); shell.hidden = !(enclosure && air.kind === 'single'); wallRow.hidden = shell.hidden || ask.shell !== 'Outside';
        report.append(node('p', 'mesh-size', number(w, 1) + ' wide × ' + number(h, 1) + ' high × ' + number(d, 1) + ' deep, mm'));
        if (!found.known) line('This format names no unit. Check that the size is right.'); if (enclosure && scale() !== 1) line('Includes the scale multiplier of ' + scale() + '.');
        line(number(check.triangles) + ' triangles in ' + found.parts.length + (found.parts.length === 1 ? ' part. ' : ' parts. ') + (check.sealed ? 'The surface is closed.' : 'The surface is not closed: ' + number(check.open.length / 6) + ' edges are not shared by exactly two matching triangles. They are marked on the model.'), !check.sealed && enclosure);
        if (check.repeated || check.flat) line([[check.repeated, 'repeated'], [check.flat, 'without area']].filter(x => x[0]).map(([n, what]) => number(n) + ' ' + what).join(', ') + '.'); line('Surfaces that pass through each other are not looked for.');
        if (check.triangles * 48 > 20e6) line('Saved builds will hold about ' + number(check.triangles * 48 / 1e6) + ' MB of mesh.', true);
        if (!enclosure) return; const v = volume();
        line(air.kind === 'unknown' ? air.why + ' Enter the interior volume after importing.' : v > 0 ? 'Air space inside: ' + number(v, 2) + ' L' + (air.kind === 'cavity' ? ', from the inner shell' + (air.count > 1 ? ', the largest of ' + air.count : '') : '') + '. It can be changed after importing.' : 'No space is left inside walls this thick.', air.kind === 'unknown' || !(v > 0));
      }
      // Rows are made once and only shown or hidden, so the keyboard keeps its place.
      const row = (label, input) => { const e = node('label', 'field'); e.append(node('span', '', label), input); form.append(e); return e; };
      const pick = (label, choices, value, set) => { const input = node('select'); for (const x of choices) { const o = node('option', '', x); o.value = x; input.append(o); } input.value = value; input.onchange = () => { set(input.value); show(); }; return row(label, input); };
      const all = roles(); pick('Use as', all.map(r => r.label), all.find(r => r.key === role).label, v => ask.role = all.find(r => r.label === v).key);
      if (found.known) form.append(node('p', 'note', 'Units from the file: ' + found.unit.toLowerCase() + '.')); else pick('Units', Object.keys(units), ask.unit, v => ask.unit = v);
      pick('Up axis', ['Y', 'Z'], ask.up, v => ask.up = v); const shell = pick('This single shell is', ['Outside', 'Air space'], ask.shell, v => ask.shell = v), thick = node('input'); thick.type = 'number'; thick.min = .1; thick.step = 'any'; thick.value = ask.wall;
      thick.onchange = () => { if (thick.reportValidity() && thick.value !== '') ask.wall = Number(thick.value); else thick.value = ask.wall; show(); }; const wallRow = row('Wall thickness (mm)', thick);
      show();
    }
    box.addEventListener?.('cancel', () => { turn++; box.replaceChildren(); });
    /* A button that lets a file be chosen for a role. */
    function picker(parent, label, role) {
      const input = node('input'); input.type = 'file'; input.accept = root.SPM.meshFile.extensions.map(x => '.' + x).join(); input.hidden = true;
      input.onchange = async () => { const file = input.files[0]; if (file) await open(file, role); input.value = ''; }; button(parent, label, () => input.click()); parent.append(input);
    }
    return { open, picker };
  }
  const api = { create };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).meshImport = api;
})(globalThis);
