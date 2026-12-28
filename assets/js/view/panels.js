/* The playback panel shared by the simulated views. */
(function (root) {
  'use strict';
  /* How many times slower than real a view can play. */
  const slows = [1000, 500, 300, 200, 150, 100, 75, 50];
  function create({ $, node, button, changed }) {
    /* The panel of a simulated view: legend, playback buttons and controls. It is built once, so that edits elsewhere never
       interrupt a slider or lose focus. apply runs after every control change. error: the label for its colors. */
    function viewPanel(id, view, name, advance, reset, apply, error) {
      const legend = $(id), body = node('div'), warning = node('p', 'note'), title = node('strong', '', name), readout = node('p', 'note'), scale = node('div', 'scale'), bar = node('div', 'flow-bar'), picks = node('div', 'flow-picks'), buttons = node('div', 'flow-buttons'), more = node('details', 'more'), rows = node('div', 'more-body');
      more.open = !matchMedia('(max-width: 800px)').matches;
      const play = button(buttons, 'Pause', () => { view.paused = !view.paused; play.textContent = view.paused ? 'Play' : 'Pause'; play.className = view.paused ? 'active' : ''; step.disabled = !view.paused; changed(); });
      const step = button(buttons, 'Step', advance); step.disabled = true; button(buttons, 'Reset', () => { reset(); changed(); });
      const control = (label, range, get, text, set) => {
        const row = node('label', 'range-field flow-row'), value = node('span', 'note'), input = node('input'); input.type = 'range'; input.step = 1;
        input.addEventListener('input', () => { set(Number(input.value)); apply(); changed(); });
        row.append(node('span', '', label), value, input); rows.append(row);
        return () => { [input.min, input.max] = range(); input.value = get(); value.textContent = text(); input.setAttribute('aria-valuetext', value.textContent); };
      };
      more.append(node('summary', '', 'Controls'), rows); body.append(title); if (error) body.append(error); body.append(bar, scale, readout, picks, buttons, more); legend.append(warning, body);
      return { play: () => play.onclick(), step: advance, body, warning, title, readout, scale, bar, picks, buttons, more, rows, control, controls: [] };
    }
    function playbackControl(panel, view) { return panel.control('Playback speed', () => [0, slows.length - 1], () => slows.indexOf(view.slow), () => view.slow + '× slower', v => view.slow = slows[v]); }
    return { viewPanel, playbackControl };
  }
  const api = { create, slows };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).panels = api;
})(globalThis);
