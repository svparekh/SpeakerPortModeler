/* Shape of a port: radius, area and sections along its length, centerline, effective length and the duct handed to the acoustic model. Pure functions of a
   port as stored in a build. Lengths are mm; s runs along the centerline from the outside mouth inward. flanged tells whether the outside mouth sits in a
   baffle, room is the extra effective length from walls and objects near that mouth, at throat area. */
(function (root) {
  'use strict';
  const { flareInertia } = typeof module === 'object' ? require('../physics/port.js') : root.SPM.port, clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  /* Low-frequency end corrections in mouth radii: unflanged (free) end, Levine & Schwinger 1948, and flanged end,
     8/(3π) for a piston in an infinite baffle (Rayleigh). */
  const FREE_END = 0.6133, FLANGED_END = 8 / (3 * Math.PI);
  /* Added at a rounded free end, in mouth radii. Fitted to 17 axisymmetric potential-flow solutions (curves of 0.05 to 1 bore radii, walls of 0.05 to 0.4), which it
     meets within 0.045; it comes in over the first 0.05 bore radii of width. Rounded flush ends agreed within 0.02 without a term. */
  const ROUNDED_END = 0.05;
  function profile(t, shape) { t = clamp(t, 0, 1); return shape === 'Linear' ? t : shape === 'Exponential' ? Math.expm1(3 * t) / Math.expm1(3) : t * t * t * (10 + t * (-15 + 6 * t)); }
  function radiusAt(s, port) {
    const f = port.flare, mid = port.straight + port.innerStraight + Math.abs(port.angle) * Math.PI / 180 * port.radius, L = 2 * f + mid;
    if (f > 0 && s < f) return port.r * (1 + (port.outside - 1) * profile(1 - s / f, port.shape));
    if (f > 0 && s > L - f) return port.r * (1 + (port.inside - 1) * profile((s - (L - f)) / f, port.shape));
    return port.r;
  }
  /* Half the throat size within the bend plane: half the height for up and down bends, half the width for left and right. */
  function bendHalf(p) { return !isRect(p) ? p.r : (p.dir === 'Up' || p.dir === 'Down' ? p.rh : p.rw) / 2; }
  function portLength(p) { return 2 * p.flare + p.straight + p.innerStraight + Math.abs(p.angle) * Math.PI / 180 * p.radius; }
  /* Rounding of the air-side edge at the ends: [length along the port a, width outward b] of the inside and the outside end, zeros without one. */
  function edges(p) { return ['Inside', 'Outside'].map(end => { const kind = p['edge' + end] ?? 'None', a = p['edge' + end + 'Length']; return kind === 'None' ? [0, 0] : [a, kind === 'Radius' ? a : p['edge' + end + 'Width']]; }); }
  /* A quarter ellipse, tangent to the bore at its start and to the end face at the tip. Returns [outward shift of the bore, outward shift of the skin]:
     the skin keeps its place until the curve is wider than the wall is thick, and then forms a lip. */
  function rounding(s, p) {
    const L = portLength(p), [inner, outer] = edges(p), at = ([a, b], x) => { if (!(a > 0) || x <= 0) return [0, 0]; const q = 1 - Math.sqrt(Math.max(0, 1 - Math.min(1, x / a) ** 2)); return [b * q, Math.max(0, b - p.thick) * q]; };
    const i = at(inner, s - (L - inner[0])), o = at(outer, outer[0] - s); return [i[0] + o[0], i[1] + o[1]];
  }
  function isRect(p) { return p.section === 'Rectangular'; }
  function throatArea(p) { return isRect(p) ? p.rw * p.rh : Math.PI * p.r * p.r; }
  /* Places along the port for drawing and measuring: n even steps, and equal angles along a rounded end, which is steep at its tip. */
  function stations(p, n) {
    const L = portLength(p), [[ai], [ao]] = edges(p), list = Array.from({ length: n + 1 }, (_, i) => L * i / n); if (!(ai > 0 || ao > 0)) return list;
    for (let i = 0; i < 24; i++) { const x = 1 - Math.sin(Math.PI / 48 * i); list.push(ao * x, L - ai * x); }
    return [...new Set(list)].filter(s => s >= 0 && s <= L).sort((a, b) => a - b);
  }
  /* Why the rounded ends of a port do not fit it, or an empty string. */
  function edgeError(p) {
    const most = portLength(p) / 2, i = edges(p).findIndex(([a]) => a > most + 1e-9);
    return i < 0 ? '' : p.name + ': the rounded ' + ['inside', 'outside'][i] + ' end is ' + edges(p)[i][0].toFixed(1) + ' mm long. At most half the port length fits, ' + most.toFixed(1) + ' mm.';
  }
  /* Half-width and half-height of the cross-section at s; both equal the radius for a round port. */
  function sectionHalf(s, p, outer = true) {
    const k = radiusAt(s, p) / p.r, [bore, skin] = rounding(s, p), t = outer ? p.thick + skin : bore;
    return isRect(p) ? [p.rw / 2 * k + t, p.rh / 2 * k + t] : [p.r * k + t, p.r * k + t];
  }
  /* Area (mm²) and perimeter (mm) of the air at s. A flare scales the section; a rounded end adds the same width to every side. */
  function areaAt(s, p) { const k = radiusAt(s, p) / p.r, [e] = rounding(s, p); return throatArea(p) * k * k + e * perimeter(p) * k + (isRect(p) ? 4 : Math.PI) * e * e; }
  function perimeterAt(s, p) { const [e] = rounding(s, p); return perimeter(p) * radiusAt(s, p) / p.r + (isRect(p) ? 8 : 2 * Math.PI) * e; }
  function perimeter(p) { return isRect(p) ? 2 * (p.rw + p.rh) : 2 * Math.PI * p.r; }
  /* The openings [inside, outside] with flare and rounding: half sizes, area and perimeter. */
  function mouths(p) { return [portLength(p), 0].map(s => ({ half: sectionHalf(s, p, false), area: areaAt(s, p), perimeter: perimeterAt(s, p) })); }
  /* End correction in mm for an opening of the given half sizes, by default the throat.
     Rectangle: radiation mass of a w × h piston in an infinite baffle, 1/(2πS) ∬∬ dS dS'/|r − r'|, the same integral
     that gives 8r/(3π) for a circle. Its free-end value uses the round free-to-flanged ratio, an approximation. */
  function endLength(p, flanged, half = isRect(p) ? [p.rw / 2, p.rh / 2] : [p.r]) {
    if (!isRect(p)) return (flanged ? FLANGED_END : FREE_END) * half[0];
    const [w, h] = half.map(x => 2 * x);
    const baffled = (w * Math.asinh(h / w) + h * Math.asinh(w / h) + (w ** 3 + h ** 3 - Math.hypot(w, h) ** 3) / (3 * w * h)) / Math.PI;
    return flanged ? baffled : baffled * FREE_END / FLANGED_END;
  }
  /* End corrections in mm of the openings [inside, outside] as they are, flares and rounding included. */
  function ends(p, flanged) {
    const rounds = edges(p), R = Math.sqrt(throatArea(p) / Math.PI);
    return mouths(p).map(({ half }, i) => { const flush = i === 1 && flanged; return endLength(p, flush, half) * (flush ? 1 : 1 + ROUNDED_END / FREE_END * Math.min(1, rounds[i][1] / (.05 * R))); });
  }
  /* Extra air mass where a flare or rounded end widens. A rectangular one counts as a round one of equal area, an approximation. */
  function boreInertia(s, ds, p) { const R = x => Math.sqrt(areaAt(x, p) / Math.PI); return ds > 0 ? flareInertia((R(s + ds) - R(s)) / ds) : 1; }
  /* Effective length at throat area: the air mass of the duct below, so that the tuning and the response model cannot differ. */
  function effective(p, place) {
    const d = duct(p, place); return throatArea(p) / 1e3 * (d.segments.reduce((sum, s) => sum + s.length * s.inertia / s.area, 0) + d.outerEnd / d.outerArea + d.innerEnd / d.innerArea);
  }
  /* The port in metres for the response model, from the outside mouth inward: short uniform segments, which never straddle the end of a flare or of a
     rounded end, and the end correction and area of each mouth. The inertia of a segment holds the integral of its air mass in steps of 0.5 mm at most. */
  function duct(p, { flanged = false, room = 0 } = {}) {
    const L = portLength(p), A = throatArea(p), [inner, outer] = mouths(p), [innerEnd, outerEnd] = ends(p, flanged), [[ai], [ao]] = edges(p), segments = [];
    const add = (from, to) => {
      const ds = to - from, m = Math.max(1, Math.ceil(ds / .5)), h = ds / m, middle = areaAt((from + to) / 2, p); let mass = 0;
      for (let j = 0; j < m; j++) mass += h / ds * (middle / areaAt(from + (j + .5) * h, p)) * boreInertia(from + j * h, h, p);
      segments.push({ length: ds / 1000, area: middle / 1e6, perimeter: perimeterAt((from + to) / 2, p) / 1000, inertia: mass });
    };
    const cuts = [...new Set([0, ao, p.flare, L - p.flare, L - ai, L])].filter(s => s >= 0 && s <= L).sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const from = cuts[i - 1], to = cuts[i], mid = (from + to) / 2, length = to - from; if (length < 1e-9 * L) continue;
      // Equal angles on the ellipse: the segments shorten toward the tip, where the bore opens ever more steeply.
      const angle = mid < ao ? s => Math.acos(clamp(1 - s / ao, 0, 1)) : mid > L - ai ? s => Math.asin(clamp((s - L + ai) / ai, 0, 1)) : null;
      const n = angle ? 20 : mid < p.flare || mid > L - p.flare ? Math.ceil(40 * length / p.flare - 1e-9) : clamp(Math.ceil(length / 4), 1, 40);
      const at = k => { if (k === 0) return from; if (k === n) return to; if (!angle) return from + length * k / n; const v = angle(from) + (angle(to) - angle(from)) * k / n; return mid < ao ? ao * (1 - Math.cos(v)) : L - ai + ai * Math.sin(v); };
      for (let k = 0; k < n; k++) add(at(k), at(k + 1));
    }
    return {
      segments, outerArea: outer.area / 1e6, innerArea: inner.area / 1e6,
      outerEnd: (outerEnd + room * outer.area / A) / 1000, innerEnd: innerEnd / 1000, flanged
    };
  }
  /* First open-open pipe resonance: half a wavelength over the physical length plus both physical end corrections. */
  function pipeResonance(p, { flanged = false, room = 0, speed = 343 } = {}) {
    const outer = mouths(p)[1], [innerEnd, outerEnd] = ends(p, flanged);
    return 1000 * speed / (2 * (portLength(p) + innerEnd + outerEnd + room * outer.area / throatArea(p)));
  }
  /* Point, direction of travel and bend direction at s along the centerline, from the outside mouth inward: { p, t, dir } as [x, height, depth]. Depth 0 is
     the middle of the outside mouth; add the port's place in the cabinet. */
  function path(s, p) {
    const angle = Math.abs(p.angle) * Math.PI / 180, arc = angle * p.radius, dirs = { Down: [0, -1, 0], Up: [0, 1, 0], Left: [1, 0, 0], Right: [-1, 0, 0] };
    const dir = dirs[p.dir].map(x => x * (p.angle < 0 ? -1 : 1)), straight = p.flare + p.straight, t = [0, 0, -1];
    if (s <= straight || angle === 0) return { p: t.map(x => x * s), t, dir };
    const a = Math.min(angle, (s - straight) / p.radius), tangent = t.map((x, k) => x * Math.cos(a) + dir[k] * Math.sin(a)), rest = Math.max(0, s - straight - arc);
    return { p: t.map((x, k) => x * straight + x * p.radius * Math.sin(a) + dir[k] * p.radius * (1 - Math.cos(a)) + tangent[k] * rest), t: tangent, dir };
  }
  /* The parts of a port that it really has, from the inside end outward: { name, from, to along the port in mm, area: at the narrowest place in it, mm² }. Without a rounded edge an end is only its opening; a flare that does not widen counts as throat. */
  function sections(p) {
    const L = portLength(p), [[ai], [ao]] = edges(p), first = p.flare + p.straight, arc = Math.abs(p.angle) * Math.PI / 180 * p.radius, wide = x => p.flare > 0 && x !== 1, list = [];
    const add = (name, from, to) => list.push({ name, from, to, area: Math.min(...Array.from({ length: 21 }, (_, i) => areaAt(from + (to - from) * i / 20, p))) });
    add('Inside end', L - ai, L); if (wide(p.inside)) add('Inside flare', L - p.flare, L - Math.min(ai, p.flare)); add('Throat', wide(p.outside) ? p.flare : 0, wide(p.inside) ? L - p.flare : L); if (arc > 0) add('Bend', first, first + arc);
    if (wide(p.outside)) add('Outside flare', Math.min(ao, p.flare), p.flare); add('Outside end', 0, ao); return list;
  }
  /* Which section each of n even stretches from the outside end inward belongs to, by name. The outermost stretch counts as the end; a bend is not counted as throat. */
  function sectionOf(p, n) {
    const L = portLength(p), list = sections(p), order = ['Outside end', 'Inside end', 'Bend', 'Outside flare', 'Inside flare', 'Throat'].flatMap(name => list.filter(s => s.name === name));
    return Array.from({ length: n }, (_, i) => { const s = L * (i + .5) / n; return i === 0 ? 'Outside end' : i === n - 1 ? 'Inside end' : order.find(x => s >= x.from && s <= x.to).name; });
  }
  const api = { sectionOf, sections, profile, radiusAt, bendHalf, portLength, edges, edgeError, stations, areaAt, mouths, isRect, throatArea, sectionHalf, endLength, boreInertia, effective, duct, pipeResonance, path };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).portShape = api;
})(globalThis);
