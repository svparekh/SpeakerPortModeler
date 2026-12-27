/* Undo and redo over whole snapshots of the build. A snapshot is { key, data }: two with the same key count as the same build. */
(function (root) {
  'use strict';
  /* take: returns the present snapshot. restore: puts one back. */
  function create({ take, restore, limit = 50 }) {
    let past = [], future = [], now = null, busy = false;
    const move = (from, to) => { if (!from.length) return false; to.push(now); now = from.pop(); busy = true; try { restore(now.data); } finally { busy = false; } return true; };
    return {
      /* Call after an edit has finished. Does nothing when the build is as it was. */
      record() {
        if (busy) return; const next = take(); if (now && next.key === now.key) { now = next; return; }
        if (now) { past.push(now); if (past.length > limit) past.shift(); future = []; } now = next;
      },
      undo: () => move(past, future), redo: () => move(future, past), get canUndo() { return past.length > 0; }, get canRedo() { return future.length > 0; }
    };
  }
  const api = { create }; if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).history = api;
})(globalThis);
