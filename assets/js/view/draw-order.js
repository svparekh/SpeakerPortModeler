/* The order in which see-through faces are drawn, for each view. The flat walls of the cabinet split space: what lies behind a wall face as seen from the camera is drawn first, then the face, then what
   lies in front of it. The camera's side of each plane decides, which is exact for flat walls. For display only.
   Places are scene coordinates: x across, y up, z = −depth, with the front of the cabinet at z = 0. */
(function (root) {
  'use strict';
  /* Stretches along the depth, from front to back. A part reaching through several is drawn once for each, cut at the planes between them. */
  const zones = ['front', 'frontwall', 'inside', 'backwall', 'back'];
  /* Ranks: 0 outside behind the far walls, 1 far outer faces, 2 in the far walls, 3 far inner faces, 4 inside, 5 near inner faces, 6 in the near walls, 7 near outer faces, 8 outside in front of them. */
  const FAR = { front: 0, frontwall: 2, back: 0, backwall: 2 }, NEAR = { front: 8, frontwall: 6, back: 8, backwall: 6 };
  /* camera: [x, y, z]. box: { d, t } in mm, or null for an imported enclosure, whose contents are one zone. */
  function zoneRank(zone, camera, box) {
    if (!box || zone === 'inside') return 4; const z = camera[2], near = { front: z > 0, frontwall: z > -box.t, backwall: -z > box.d - box.t, back: -z > box.d }[zone]; return (near ? NEAR : FAR)[zone];
  }
  /* A face looks along sign on an axis from its plane at sign × at. inner: of the inside of the wall. */
  function faceRank({ axis, sign, at, inner }, camera) { const near = sign * camera[axis] > at; return inner ? near ? 5 : 3 : near ? 7 : 1; }
  /* Whether part a must be drawn before part b: a plane between their bounds decides, or else the distance of their middles. Bounds are { min, max } as [x, y, z]. */
  function behind(a, b, camera) {
    for (let k = 0; k < 3; k++) { if (a.max[k] <= b.min[k] + 1e-6) return camera[k] > b.min[k]; if (b.max[k] <= a.min[k] + 1e-6) return camera[k] < a.min[k]; }
    const far = x => Math.hypot(...[0, 1, 2].map(k => (x.min[k] + x.max[k]) / 2 - camera[k])); return far(a) > far(b);
  }
  /* Parts from the back to the front: the next is one that no other left lies behind. */
  function sort(parts, camera) {
    const left = [...parts], out = []; while (left.length) { const i = Math.max(0, left.findIndex(p => left.every(q => q === p || !behind(q, p, camera)))); out.push(...left.splice(i, 1)); } return out;
  }
  function create({ THREE, planes }) {
    const everywhere = () => new THREE.Plane(new THREE.Vector3(0, 0, 1), 1e8), cuts = Object.fromEntries(zones.map(z => [z, [everywhere(), everywhere()]])), halves = { plus: everywhere(), minus: everywhere() }; let box = null, sheet = null; // sheet: { axis, at } of the slice through the airflow
    /* The cabinet of the present build, or null for an imported enclosure. */
    function setBox(next) {
      box = next; for (const z of zones) { const [front, back] = !box ? [1e8, -1e8] : { front: [1e8, 0], frontwall: [0, -box.t], inside: [-box.t, box.t - box.d], backwall: [box.t - box.d, -box.d], back: [-box.d, -1e8] }[z]; cuts[z][0].normal.set(0, 0, -1); cuts[z][0].constant = front; cuts[z][1].normal.set(0, 0, 1); cuts[z][1].constant = -back; }
    }
    /* Halves of every part, on either side of the slice through the airflow. Without a slice, 'plus' is the whole part. */
    function setSheet(next) { sheet = next; const n = halves.plus.normal; n.set(0, 0, 0); if (sheet) n.setComponent(sheet.axis, 1); halves.plus.constant = sheet ? -sheet.at : 1e8; halves.minus.copy(halves.plus).negate(); }
    const kept = new WeakMap();
    /* A material like base for one side of the faces of one piece, kept across redraws. */
    function pieceMaterial(base, zone, half, side) {
      let all = kept.get(base); if (!all) kept.set(base, all = new Map()); const key = zone + half + side; let m = all.get(key); if (!m) { m = base.clone(); m.side = side; m.clippingPlanes = [...planes, ...cuts[zone], halves[half]]; all.set(key, m); }
      m.color.copy(base.color); m.opacity = base.opacity; m.transparent = true; m.depthWrite = false; return m;
    }
    /* The pieces of a see-through part. order: groups of its faces from far to near as [start, count, 'back' or 'front'], where 'back' are faces turned away from the camera.
       bounds: of the whole part. Returns meshes for layer 1. */
    function pieces(geometry, base, order, { min, max }) {
      geometry.clearGroups(); for (const [start, count, side] of order) geometry.addGroup(start, count, side === 'back' ? 0 : 1); const out = [];
      for (const zone of zones) {
        const [front, back] = [cuts[zone][0].constant, -cuts[zone][1].constant]; if (box ? max[2] <= back + 1e-6 || min[2] >= front - 1e-6 : zone !== 'inside') continue;
        for (const half of ['plus', 'minus']) { const mesh = new THREE.Mesh(geometry, [THREE.BackSide, THREE.FrontSide].map(side => pieceMaterial(base, zone, half, side))); mesh.layers.set(1); mesh.userData.piece = { zone, half, min: [min[0], min[1], Math.max(min[2], back)], max: [max[0], max[1], Math.min(max[2], front)] }; out.push(mesh); }
      }
      return out;
    }
    /* Sets renderOrder of everything see-through, all below 1. objects carry userData.piece, .face, .edge (the two outer faces it joins) or .shell ('back' or 'front' faces of an imported enclosure); sheets are the pieces of the slice, by zone. */
    function arrange(objects, sheets, camera) {
      const set = (o, rank) => { o.renderOrder = rank / 10; }, inZones = new Map(zones.map(z => [z, { plus: [], minus: [] }])), own = sheet && camera[sheet.axis] < sheet.at ? 'minus' : 'plus'; // the half with the camera
      for (const o of objects) {
        const { piece, face, edge, shell } = o.userData; if (face) set(o, face.lining ? face.sign * camera[face.axis] > face.at ? 6 : 2 : faceRank(face, camera)); else if (edge) set(o, edge.some(f => faceRank(f, camera) === 7) ? 7.5 : 1.5); else if (shell) set(o, shell === 'back' ? 3 : 7);
        else if (piece) { o.visible = piece.half === 'plus' || !!sheet; if (!o.visible) continue; const { min, max } = piece, cut = { o, min: [...min], max: [...max] }; if (sheet) { const { axis: k, at } = sheet; if (piece.half === 'plus') cut.min[k] = Math.max(min[k], at); else cut.max[k] = Math.min(max[k], at); if (cut.min[k] >= cut.max[k]) { o.visible = false; continue; } } inZones.get(piece.zone)[piece.half].push(cut); }
      }
      for (const [zone, parts] of inZones) {
        const rank = zoneRank(zone, camera, box), [first, last] = own === 'plus' ? [parts.minus, parts.plus] : [parts.plus, parts.minus], list = [...sort(first, camera).map(p => p.o), ...sheets.filter(s => s.userData.zone === zone), ...sort(last, camera).map(p => p.o)]; list.forEach((o, i) => set(o, rank + (i + 1) / (list.length + 2)));
      }
    }
    setBox(null); setSheet(null);
    return { cuts, setBox, setSheet, pieces, arrange };
  }
  const api = { create, zones, zoneRank, faceRank, behind, sort };
  if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).drawOrder = api;
})(globalThis);
