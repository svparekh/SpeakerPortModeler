/* The label beside a result that says how far it may be off. Hover, focus or a tap shows what the figure is made of. */
(function (root) {
  'use strict';
  function create({ $, node }) {
    const { text, meaning, rounded, digits } = root.SPM.uncertainty; let shown = null, held = false;
    const tip = $('errorTip'), hide = () => { shown?.setAttribute('aria-expanded', 'false'); shown = null; held = false; tip.hidden = true; };
    function show(b, label) {
      shown?.setAttribute('aria-expanded', 'false'); shown = b; b.setAttribute('aria-expanded', 'true'); tip.replaceChildren(node('strong', '', label.word + (label.count ? ', ' + label.count + (label.count === 1 ? ' comparison' : ' comparisons') : '')), node('p', '', meaning[label.word] ?? ''), node('p', '', label.from));
      const list = node('table'), tail = label.unit === '%' ? '%' : ' ' + label.unit;
      for (const p of label.parts) { const row = node('tr'), a = digits(p.low), c = digits(p.high); row.append(node('td', '', p.name), node('td', '', (a === c ? '±' + a : '+' + c + ' / −' + a) + tail)); list.append(row); }
      if (label.parts.length) tip.append(list); if (label.atLeast) tip.append(node('p', '', 'Error of the model: unknown.'));
      tip.hidden = false; const r = b.getBoundingClientRect(), t = tip.getBoundingClientRect(); // beside the label, inside the window
      tip.style.left = Math.max(8, Math.min(innerWidth - t.width - 8, r.right - t.width)) + 'px'; tip.style.top = (r.bottom + t.height + 12 > innerHeight ? Math.max(8, r.top - t.height - 6) : r.bottom + 6) + 'px';
    }
    /* get: the label, or a function when it changes with the state of a chart. caption replaces the figure. */
    function element(label, caption) {
      const b = node('button', 'error-label' + (label.word === 'Measured' || label.word === 'Checked' ? '' : ' soft'), caption ?? text(label)); b.type = 'button'; b.setAttribute('aria-label', 'Error: ' + (caption ?? text(label)) + ', ' + label.word); b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-describedby', 'errorTip');
      b.onpointerenter = e => { if (e.pointerType === 'mouse' && !held) show(b, label); }; b.onpointerleave = () => { if (!held && shown === b) hide(); };
      b.onfocus = () => { if (!held) show(b, label); }; b.onblur = hide; b.onclick = e => { e.preventDefault(); e.stopPropagation(); if (held && shown === b) hide(); else { show(b, label); held = true; } };
      return b;
    }
    /* A value with its label. Digits the error does not support are left out. */
    function value(v, most, unit, label, { name, caption } = {}) {
      const e = node('span', name, Number.isFinite(v) ? rounded(v, label, most) + unit : '—'); if (Number.isFinite(v)) e.append(element(label, caption)); return e;
    }
    root.addEventListener?.('keydown', e => { if (e.key === 'Escape' && shown) hide(); }, true); root.addEventListener?.('scroll', hide, true);
    return { element, value, hide };
  }
  const api = { create }; if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).errorLabel = api;
})(globalThis);
