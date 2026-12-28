/* The drawn driver and its recess. For display only: nothing here enters a calculation, apart from the recess outline, whose radius sets volume and clearances. */
(function (root) {
  'use strict';
  /* tools: { THREE, add: puts a mesh in the model, addPieces: the same for a see-through part, see draw-order.js, colorMat: material of a speaker, clamp, coneOf, excursionOf and travelOf: cone diameter, entered excursion and one-way travel of a speaker in mm, meshOf: the imported mesh of a speaker, if any, fileMat: material by color, recessMat: the faint material of a speaker's recess, materials: { rubberMat, capMat, coneMat, frameMat, domeMat, zincMat, magnetMat, copperMat, clothMat } }. */
  function create({ THREE, add, addPieces, colorMat, clamp, coneOf, excursionOf, travelOf, meshOf, fileMat, recessMat, materials: { rubberMat, capMat, coneMat, frameMat, domeMat, zincMat, magnetMat, copperMat, clothMat } }) {
    const coneParts = []; // the moving parts of the drawn drivers
    function speakerProfile(s) {
      const a = s.diam / 2, c = s.shape === 'Cylinder' ? a : s.rear / 2;
      const side = s.shape !== 'Two cylinders' ? [[a, 0], [c, s.depth]] :
        s.outerDepth === 0 ? [[c, 0], [c, s.depth]] : s.outerDepth === s.depth ? [[a, 0], [a, s.depth]] :
          [[a, 0], [a, s.outerDepth], [c, s.outerDepth], [c, s.depth]];
      return [[0, 0], ...side, [0, s.depth]].filter((p, i, all) => !i || p[0] !== all[i - 1][0] || p[1] !== all[i - 1][1]);
    }
    const isDome = s => s.style === 'Dome' || (s.style === 'Automatic' && (/tweeter/i.test(s.name) || coneOf(s) < 40));
    /* The drawn driver as outlines [radius, depth], depth positive into the cabinet. Sizes follow from the opening, the cone and the recess; everything stays inside the recess, also at full travel.
       front: the moving skin from the middle to the frame, neck: radius and depth where the voice coil starts, frame: the ring on the baffle, plates: null when no motor fits. */
    function driverShape(s) {
      const a = s.diam / 2, c = s.shape === 'Cylinder' ? a : s.rear / 2, R = speakerRadius(s, 0), dome = isDome(s), cone = Math.min(coneOf(s) / 2, R * .95), travel = Math.max(excursionOf(s), s.active ? travelOf(s) || 0 : 0), { depth } = s;
      const curve = (n, at) => Array.from({ length: n + 1 }, (_, k) => at(k / n)), share = r => clamp((cone - r) / (cone * .14), 0, 1), skin = Math.min(1 + cone * .02, depth * .25);
      // How deep something of this radius can go, and the narrowest place between two depths.
      const reach = r => s.shape === 'Trapezoid' ? r <= Math.min(a, c) ? depth : r >= a ? 0 : depth * (a - r) / (a - c) : s.shape === 'Cylinder' ? depth : r <= c ? depth : s.outerDepth, narrow = (from, to) => s.shape === 'Two cylinders' && to > s.outerDepth ? Math.min(R, c) : Math.min(speakerRadius(s, from), speakerRadius(s, to));
      const roller = curve(16, t => [cone * (.93 - .07 * Math.cos(t * Math.PI)), -cone * (dome ? .05 : .08) * Math.sin(t * Math.PI)]), frame = [[cone, 0], [cone, -2.2], [R - .6, -2.2], [R, -1.6], [R, 0]];
      // How far inward the skin can move before a part of it meets the recess.
      const limitOf = moving => Math.min(...moving.filter(([r]) => share(r) > 0).map(([r, d]) => (reach(r) - d - skin - .2) / share(r)));
      let dish = dome ? 0 : Math.min(cone * .42, depth * .5), cap, body, limit;
      for (let k = 0; ; k++) {
        cap = dome ? curve(16, t => [cone * .86 * t, -cone * .34 * (1 - t * t)]) : curve(12, t => [cone * .3 * t, dish - cone * .1 * (1 - t * t)]); body = dome ? [] : curve(16, t => [cone * (.3 + .56 * t), dish * (1 - t ** 1.25)]);
        limit = limitOf([...cap, ...body, ...roller]); if (dome || limit >= travel || k === 12) break; dish *= .7;
      }
      limit = Math.max(0, limit);
      const front = [...cap, ...body.slice(1), ...roller.slice(1)], neck = [cone * (dome ? .84 : .3), dish], moved = Math.min(travel, limit), back = depth - 1;
      // The motor fills the back of the recess and stands clear of the cone at full travel. A shallow recess first shortens it, then leaves it out. With two cylinders it fills the rear one, unless that is too short.
      const least = dish + moved + 2, deepest = back - cone * (dome ? .7 : .62), plate = Math.max(least, s.shape === 'Two cylinders' && back - s.outerDepth >= 5 ? s.outerDepth : deepest), thick = back - plate, wide = thick >= 5 ? narrow(plate, back) - 1.5 : 0;
      const motor = wide > neck[0] + (dome ? 3 : 5) && neck[0] > 3 ? { plate, thick, wide } : null;
      // The body between the ring and the motor follows the recess 1 mm inside it: the slope of a trapezoid, or the wall of each cylinder with a step between them.
      const end = motor ? plate + Math.max(1.5, thick * .16) : depth - .3, two = s.shape === 'Two cylinders', at = d => [Math.max(0, speakerRadius(s, d) - 1), d], step = s.outerDepth + (a > c ? -1 : 1);
      const housing = !two ? [at(0), at(end)] : s.outerDepth > 1.5 && s.outerDepth < end - 1.5 ? [[a - 1, 0], [a - 1, step], [c - 1, step], [c - 1, end]] : [[narrow(0, end) - 1, 0], [narrow(0, end) - 1, end]];
      return { R, cone, dome, front, cap, body, roller, frame, skin, share, limit, neck, motor, housing, travel: moved, narrow, dish };
    }
    const TAU = 2 * Math.PI;
    /* Collects parts of one material into one geometry in scene directions: x, y across, −z into the cabinet. */
    function collect() {
      const at = [], normals = [], index = [];
      const face = (points, normal) => { const n = at.length / 3; for (const p of points) at.push(...p); for (const v of [].concat(normal[0].length ? normal : points.map(() => normal))) normals.push(...v); for (let k = 2; k < points.length; k++) index.push(n, n + k - 1, n + k); };
      return {
        /* Turns an outline about the axis; every stretch keeps its own crisp shading. The outline runs so that its outside is on the right. from and to in turns. */
        turn(profile, sides = 48, from = 0, to = 1) {
          for (let k = 1; k < profile.length; k++) {
            const [[r0, d0], [r1, d1]] = [profile[k - 1], profile[k]], l = Math.hypot(r1 - r0, d1 - d0); if (l < 1e-9) continue; const nr = (d1 - d0) / l, nz = (r1 - r0) / l, n = at.length / 3;
            for (let i = 0; i <= sides; i++) { const v = TAU * (from + (to - from) * i / sides), x = Math.cos(v), y = Math.sin(v); at.push(r0 * x, r0 * y, -d0, r1 * x, r1 * y, -d1); normals.push(nr * x, nr * y, nz, nr * x, nr * y, nz); }
            for (let i = 0; i < sides; i++) { const q = n + 2 * i; index.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
          }
        },
        /* A flat bar of the given width along an outline, at an angle in turns, with sides of the given thickness toward the axis. */
        bar(line, width, thick, turn) {
          const v = TAU * turn, [x, y] = [Math.cos(v), Math.sin(v)], w = width / 2, put = ([r, d], side, inward) => { const q = Math.max(0, r - (inward ? thick : 0)); return [q * x - side * w * y, q * y + side * w * x, -d]; };
          for (let k = 1; k < line.length; k++) {
            const [p, q] = [line[k - 1], line[k]], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1e-9) continue; const nr = (q[1] - p[1]) / l, nz = (q[0] - p[0]) / l;
            face([put(p, -1), put(p, 1), put(q, 1), put(q, -1)], [nr * x, nr * y, nz]); face([put(p, 1, 1), put(p, -1, 1), put(q, -1, 1), put(q, 1, 1)], [-nr * x, -nr * y, -nz]);
            for (const side of [-1, 1]) { const f = [put(p, side), put(p, side, 1), put(q, side, 1), put(q, side)]; face(side < 0 ? f.reverse() : f, [-side * y, side * x, 0]); }
          }
        },
        /* An upright cylinder off the axis, such as a screw head: center, radius, front and back depth. */
        stud([x, y], r, front, back, sides = 12) {
          const ring = d => Array.from({ length: sides }, (_, i) => [x + r * Math.cos(TAU * i / sides), y + r * Math.sin(TAU * i / sides), -d]), a = ring(front), b = ring(back); face(a, [0, 0, 1]);
          for (let i = 0; i < sides; i++) { const j = (i + 1) % sides, n = k => [Math.cos(TAU * k / sides), Math.sin(TAU * k / sides), 0]; face([a[i], b[i], b[j], a[j]], [n(i), n(i), n(j), n(j)]); }
        },
        get empty() { return !index.length; },
        geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3)); g.setIndex(index); return g; }
      };
    }
    function drawSpeaker(s, i) {
      if (!s.recess || s.depth === 0) return;
      const lathe = (profile, mat, layer, group = 'speaker' + i) => {
        const mesh = add(new THREE.LatheGeometry(profile.map(([r, d]) => new THREE.Vector2(r, d)), 96), mat, undefined, group);
        mesh.rotation.x = -Math.PI / 2; mesh.position.set(s.x, s.h, 0); mesh.layers.set(layer); return mesh;
      };
      const shape = driverShape(s), { cap, body, roller, front, frame, skin, share, limit, dome } = shape, moving = [], file = meshOf(s), shares = front.map(([r]) => share(r)), still = n => Array(n).fill(0);
      const bend = (mesh, share) => coneParts.push({ speaker: s, mesh, base: mesh.geometry.getAttribute('position').array.slice(), share, limit }), rigid = mesh => coneParts.push({ speaker: s, mesh, limit });
      if (file) drawFile(s, file);
      else {
        // The parts that move as a whole, those that bend, and the fixed ones.
        rigid(lathe(cap, dome ? domeMat : capMat, 1)); if (body.length) rigid(lathe(body, coneMat, 1)); bend(lathe(roller, rubberMat, 1), roller.map(([r]) => share(r))); drawDetails(s, shape, lathe, rigid, bend);
      }
      const rest = speakerProfile(s).slice(1);
      if (s.outline) { const g = new THREE.LatheGeometry(rest.map(([r, d]) => new THREE.Vector2(r, d)), 96), r = Math.max(...rest.map(p => p[0])), all = [0, g.index.count]; addPieces(g, recessMat(s), [[...all, 'back'], [...all, 'front']], { min: [s.x - r, s.h - r, -s.depth], max: [s.x + r, s.h + r, 0] }, { position: new THREE.Vector3(s.x, s.h, 0), rotation: new THREE.Euler(-Math.PI / 2, 0, 0) }); }
      // Closed solids, only sectioned: the driver as a thin skin, and the rest of the recess behind it.
      const back = front.map(([r, d]) => [r, d + skin]);
      // These bend instead of moving as a whole: the cone's share of the travel falls to zero across the surround and stays zero on the fixed parts.
      bend(lathe([...front, ...frame.slice(1), ...back.slice().reverse()], frameMat, 2, 'driver' + i), [...shares, ...still(frame.length - 1), ...shares.slice().reverse()]);
      bend(lathe([...back, ...rest], colorMat(s), 2), [...shares, ...still(rest.length)]);
    }
    /* What makes the driver look like one: basket, spider, coil, motor, screws and terminals. Fixed parts of one material are one mesh. */
    function drawDetails(s, { R, cone, dome, frame, neck, motor, housing, travel, narrow, dish }, lathe, rigid, bend) {
      const paint = collect(), zinc = collect(), dark = collect(), put = (part, mat) => { if (part.empty) return null; const mesh = add(part.geometry(), mat); mesh.position.set(s.x, s.h, 0); mesh.layers.set(1); return mesh; };
      paint.turn([...frame, frame[0]], 96); const flange = R - cone;
      if (!dome && flange > 5) dark.turn([[cone + .3, -2.2], [cone + .3, -3.4], [cone + .3 + Math.min(4, flange * .35), -3.4], [cone + .3 + Math.min(4, flange * .35), -2.2]], 96);
      if (flange > 7) { const n = R < 45 ? 4 : R < 110 ? 6 : 8, r = Math.min(3.5, flange * .2), at = R - 1.2 - r; for (let k = 0; k < n; k++) { const v = TAU * (k + .5) / n; zinc.stud([at * Math.cos(v), at * Math.sin(v)], r, -3.4, -2.2); dark.stud([at * Math.cos(v), at * Math.sin(v)], r * .45, -3.45, -3.4, 6); } }
      // A driver without a motor, a dome and a shallow one get a closed body; a cone with a motor stands in an open basket.
      const [, end] = housing[housing.length - 1]; if (housing.every(([r]) => r > 2) && (dome || !motor)) paint.turn(motor ? housing : [...housing, [0, end]], 96);
      if (motor) {
        const { plate, thick, wide } = motor, [rc] = neck, end = plate + thick, top = Math.max(1.5, thick * .16), low = end - Math.max(1.5, thick * .18), gap = rc + 1.8;
        zinc.turn([[gap, plate + top], [gap, plate], [wide * .94, plate], [wide * .94, plate + top]]); dark.turn([[wide * .94, plate + top], [wide, plate + top], [wide, low], [wide * .94, low]]); zinc.turn([[wide * .94, low], [wide * .94, end], [0, end]]); zinc.turn([[0, plate - .5], [rc - 1.2, plate - .5], [rc - 1.2, low]]);
        // Former and coil reach into the gap of the magnet, and not through the back plate at full travel.
        const deep = Math.min(plate + top + 3, low - travel - .5), copper = collect(), former = collect(), start = Math.max(dish + 1, plate - Math.max(3, travel)); if (deep > dish + 2) { former.turn([[rc, dish], [rc, deep]]); rigid(put(former, capMat)); if (deep > start + 1) { copper.turn([[rc + .2, start], [rc + 1.1, start], [rc + 1.1, deep], [rc + .2, deep]]); rigid(put(copper, copperMat)); } }
        if (!dome) {
          // Basket: spokes along the recess, a ring at the front, at the step between two cylinders and around the motor. Flat bars reach out furthest at their edges.
          const last = plate + top, broad = clamp(cone * .2, 3, 16), inset = r => Math.sqrt(Math.max(0, r * r - broad ** 2 / 4)), line = housing.map(([r, d]) => [inset(r), d]), n = cone < 45 ? 4 : 6, at = d => { const k = Math.max(1, line.findIndex(p => p[1] >= d)), [p, q] = [line[k - 1], line[k]]; return p[0] + (q[0] - p[0]) * (q[1] > p[1] ? (d - p[1]) / (q[1] - p[1]) : 1); };
          if (line.every(([r]) => r > 4)) {
            const edge = Math.min(last / 8, 3); paint.turn([line[0], [at(edge), edge]], 96); if (line.length > 2) paint.turn([housing[1], housing[2]], 96);
            const low = Math.max(wide * .94, Math.min(at(last), at(last - top))); paint.turn([[wide * .94, last - top], [low, last - top], [low, last]]); for (let k = 0; k < n; k++) paint.bar(line, broad, 1.6, (k + .5) / n);
            // Spider: wavy cloth from the coil to a shelf held by the spokes; its inner edge moves with the coil.
            const deep = Math.min(dish + 1.5, plate - travel - .4), rim = Math.min(cone * .62, at(deep) - 2, at(Math.min(last, deep + 1)) - 2), waves = 6;
            if (deep > dish && rim > rc + 6) {
              const cloth = Array.from({ length: 49 }, (_, k) => [rc + (rim - rc) * k / 48, deep + Math.min(.9, .3 * (deep - dish)) * Math.sin(TAU * waves * k / 48)]); bend(lathe(cloth, clothMat, 1), cloth.map((_, k) => 1 - k / 48)); paint.turn([[rim - 1.5, deep + 1], [rim + 1.5, deep + 1]]);
              for (let k = 0; k < n; k++) paint.bar([[rim, deep + 1], [at(deep + 1), deep + 1]], broad, 0, (k + .5) / n);
            }
            // Two terminals inside a spoke, behind the cone.
            const d = dish + travel + 1; if (d + 7 < plate && at(d) > rim + 8) for (const side of [-1, 1]) zinc.bar([[at(d) - 4, d], [at(d) - 4, d + 7]], 2.4, 1, (.5 + side * .12) / n);
          }
        }
      }
      put(paint, frameMat); put(zinc, zincMat); put(dark, magnetMat);
    }
    /* An imported driver in place of the drawn one: its chosen side turned to the front, centered on the speaker, foremost point at the baffle before the entered move. */
    const turns = { Front: [0, 0, 0], Back: [0, Math.PI, 0], Left: [0, Math.PI / 2, 0], Right: [0, -Math.PI / 2, 0], Up: [Math.PI / 2, 0, 0], Down: [-Math.PI / 2, 0, 0] };
    function drawFile(s, { parts }) {
      const turn = new THREE.Euler(...turns[s.modelFaces]), box = new THREE.Box3(), m = new THREE.Matrix4().makeRotationFromEuler(turn); for (const p of parts) box.union(p.geometry.boundingBox.clone().applyMatrix4(m));
      const at = box.getCenter(new THREE.Vector3());
      for (const p of parts) { const mesh = add(p.geometry, fileMat(p.color)), z = s.modelShift - box.max.z; mesh.rotation.copy(turn); mesh.position.set(s.x - at.x, s.h - at.y, z); mesh.layers.set(1); mesh.userData.shared = true; if (p.name === s.modelCone) coneParts.push({ speaker: s, mesh, z }); }
    }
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
    /* Moves the drawn cones, true to scale: position is the inward place as a share of the travel. A cone stops where it would leave its recess. The surround follows at its inner edge and stays put at the frame. */
    function moveCones(position) {
      for (const { speaker: s, mesh, base, share, z = 0, limit = Infinity } of coneParts) {
        const move = s.active ? Math.min(limit, travelOf(s) * position) : 0; if (!base) { mesh.position.z = z - move; continue; }
        const at = mesh.geometry.getAttribute('position');
        for (let i = 0; i < at.count; i++) at.setY(i, base[3 * i + 1] + move * share[i % share.length]); at.needsUpdate = true;
      }
    }
    return { coneParts, driverShape, speakerProfile, speakerRadius, drawSpeaker, moveCones };
  }
  const api = { create };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).speakerModel = api;
})(globalThis);
