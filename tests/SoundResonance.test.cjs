const test = require('node:test');
const assert = require('node:assert/strict');
const { makeApp, findButton, near, airflowButton, soundRoom } = require('./helpers/app.cjs');

test('the box resonance drives the port as in the airflow view, a quarter cycle behind at the tuning', () => {
  const a = soundRoom(), s = a.sound; for (const f of [s.tuning, 25, 100]) {
    s.frequency = f; a.clearSound(); while (s.time < 1.5) a.stepSound(); let cone = 0, port = 0, both = 0; const n = Math.round(20 / f / s.dt);
    for (let i = 0; i < n; i++) { a.stepSound(); const x = s.moved[0][0], y = s.moved[1][0]; cone += x * x; port += y * y; both += x * y; }
    const r = f / s.tuning, gain = 1 / Math.hypot(1 - r * r, r); near(Math.sqrt(port / cone), gain, .03 * gain); near(both / cone, -(1 - r * r) * gain ** 2, .04);
  }
});
