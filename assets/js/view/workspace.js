/* The frame around the model: toolbar buttons, tabs, panels that open, close and resize, the place of the graphs, and the tree of components.
   Sizes and places are preferences of this browser and are not part of a build. */
(function (root) {
  'use strict';
  const icons = {
    open: 'M4 19V6h6l2 2h8v3M4 19l3-8h14l-3 8z', save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6', undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', redo: 'M15 14l5-5-5-5M20 9H10a6 6 0 0 0 0 12h3',
    play: 'M7 5l11 7-11 7z', pause: 'M8 5v14M16 5v14', step: 'M6 5l9 7-9 7zM18 5v14', stop: 'M6 6h12v12H6z', left: 'M4 5h16v14H4zM9 5v14', right: 'M4 5h16v14H4zM15 5v14', bottom: 'M4 5h16v14H4zM4 14h16', full: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
    more: 'M5 12h.01M12 12h.01M19 12h.01', add: 'M12 5v14M5 12h14', copy: 'M9 9h11v11H9zM5 15H4V4h11v1', remove: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13', shown: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6', hidden: 'M4 4l16 16M9.5 5.4A10 10 0 0 1 12 5c6 0 10 7 10 7a18 18 0 0 1-3 3.6M6 7a18 18 0 0 0-4 5s4 7 10 7a10 10 0 0 0 4-.9'
  };
  const places = ['bottom', 'side', 'full'], sizes = { left: [240, 560], right: [240, 560], graphs: [140, 900], beside: [220, 900] };
  /* A saved layout with anything unusable replaced by its default. */
  function readLayout(text) {
    let saved = {}; try { saved = JSON.parse(text) || {}; } catch { } const size = (k, normal) => Number.isFinite(saved[k]) ? Math.max(sizes[k][0], Math.min(sizes[k][1], saved[k])) : normal;
    return { left: size('left', 330), right: size('right', 370), graphs: size('graphs', 262), beside: size('beside', 340), place: places.includes(saved.place) ? saved.place : 'bottom', leftOpen: saved.leftOpen !== false, rightOpen: saved.rightOpen !== false, graphsOpen: saved.graphsOpen !== false, charts: Array.isArray(saved.charts) ? saved.charts.filter(x => typeof x === 'string') : [] };
  }
  /* tools: page helpers. changed: called after the layout changes, with the part that did. */
  function create({ $, node, button, clear }, changed) {
    const layout = readLayout(localStorage.getItem('layout')), keep = () => { try { localStorage.setItem('layout', JSON.stringify(layout)); } catch { } }; // private windows may refuse
    const drawIcon = (b, name) => { b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="' + icons[name] + '"/></svg>'; };
    function iconButton(parent, icon, label, fn) { const b = button(parent, '', fn); b.className = 'icon'; b.title = label; b.setAttribute('aria-label', label); drawIcon(b, icon); return b; }
    const press = (b, on) => { b.className = 'icon' + (on ? ' on' : ''); b.setAttribute('aria-pressed', String(on)); };
    let show = () => { };
    function buildLayout() {
      const app = $('app'), bar = $('panels'), graphBar = $('graphPlace');
      const flip = (icon, label, key) => { const b = iconButton(bar, icon, label, () => { layout[key] = !layout[key]; show(); }); return () => press(b, layout[key]); };
      const shows = [flip('left', 'Inputs panel', 'leftOpen'), flip('bottom', 'Graphs', 'graphsOpen'), flip('right', 'Results panel', 'rightOpen')];
      for (const [place, icon, label] of [['bottom', 'bottom', 'Graphs below the model'], ['side', 'right', 'Graphs beside the model'], ['full', 'full', 'Graphs fill the window']]) {
        const b = iconButton(graphBar, icon, label, () => { layout.place = layout.place === place && place === 'full' ? 'bottom' : place; layout.graphsOpen = true; show(); }); shows.push(() => press(b, layout.place === place));
      }
      iconButton(graphBar, 'hidden', 'Close the graphs', () => { layout.graphsOpen = false; show(); });
      show = () => {
        app.dataset.graphs = layout.graphsOpen ? layout.place : 'closed'; app.dataset.left = layout.leftOpen; app.dataset.right = layout.rightOpen;
        for (const k of ['left', 'right', 'graphs', 'beside']) app.style.setProperty('--' + k, layout[k] + 'px');
        shows.forEach(f => f()); keep(); changed();
      };
      // Each divider follows the pointer, or the arrow keys.
      for (const [id, which, sign] of [['divideLeft', () => 'left', 1], ['divideRight', () => 'right', -1], ['divideGraphs', () => layout.place === 'side' ? 'beside' : 'graphs', -1]]) {
        const bar = $(id), upright = () => which() !== 'graphs', set = v => { const [least, most] = sizes[which()]; layout[which()] = Math.round(Math.max(least, Math.min(most, v))); show(); };
        shows.push(() => { const key = which(); bar.setAttribute('aria-valuemin', sizes[key][0]); bar.setAttribute('aria-valuemax', sizes[key][1]); bar.setAttribute('aria-valuenow', layout[key]); bar.setAttribute('aria-orientation', upright() ? 'vertical' : 'horizontal'); });
        bar.addEventListener('pointerdown', e => {
          e.preventDefault(); bar.setPointerCapture(e.pointerId); const from = upright() ? e.clientX : e.clientY, size = layout[which()];
          bar.onpointermove = m => set(size + sign * ((upright() ? m.clientX : m.clientY) - from)); bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = null; };
        });
        bar.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); set(layout[which()] + sign * d * 20); } });
      }
      const more = $('moreTools'), tools = $('tools'); more.onclick = () => { const on = tools.dataset.open !== 'true'; tools.dataset.open = on; more.setAttribute('aria-expanded', String(on)); }; tools.dataset.open = false; more.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="' + icons.more + '"/></svg>';
      show();
    }
    /* A row of tabs, each showing one element. */
    function buildTabs(id, tabs) {
      const bar = $(id), pick = i => { tabs.forEach(([, body], k) => { $(body).hidden = k !== i; buttons[k].setAttribute('aria-selected', String(k === i)); buttons[k].tabIndex = k === i ? 0 : -1; }); };
      const buttons = tabs.map(([label, body], i) => { const b = button(bar, label, () => pick(i)); b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', body); b.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); const n = (i + d + tabs.length) % tabs.length; pick(n); buttons[n].focus(); } }); return b; });
      pick(0); return pick;
    }
    /* The tree. items: { label, key, color, shown, toggle, copy, remove, add: [label, fn], children }; without a key a row is only a heading. */
    function drawTree(items, chosen, choose) {
      const tree = clear('tree'), row = (item, level) => {
        const line = node('div', 'tree-row' + (item.key === chosen ? ' chosen' : '')); line.style.paddingLeft = 6 + level * 16 + 'px';
        const name = item.key ? button(line, '', () => choose(item.key)) : node('span', 'tree-name'); if (item.key) { name.className = 'tree-name'; name.setAttribute('aria-current', String(item.key === chosen)); }
        if (item.color) { const dot = node('i'); dot.style.background = item.color; name.append(dot); } name.append(node('span', '', item.label)); if (!item.key) line.append(name);
        if (item.toggle) iconButton(line, item.shown ? 'shown' : 'hidden', (item.shown ? 'Turn off ' : 'Turn on ') + item.label, item.toggle);
        if (item.copy) iconButton(line, 'copy', 'Copy ' + item.label, item.copy); if (item.remove) iconButton(line, 'remove', 'Remove ' + item.label, item.remove); if (item.add) iconButton(line, 'add', item.add[0], item.add[1]);
        tree.append(line); (item.children || []).forEach(c => row(c, level + 1));
      };
      items.forEach(item => row(item, 0));
    }
    return { layout, keep, iconButton, drawIcon, buildLayout, buildTabs, drawTree };
  }
  const api = { create, readLayout }; if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).workspace = api;
})(globalThis);
