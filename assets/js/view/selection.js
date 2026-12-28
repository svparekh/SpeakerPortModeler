/* Shows and moves the chosen component on the model: a line of even width around it, and arrows to drag. */
(function (root) {
  'use strict';
  const MARKED = 4; // layer of the meshes of the chosen component, besides the layers of app.js
  /* started, moved, ended: called around a drag, moved with the new place [x, y, z] in the frame given to place(). planes: those that cut the model. */
  function create({ THREE, renderer, scene, camera, canvas, planes, color, started, moved, ended }) {
    // The component is drawn in white on its own, then every pixel just beside it is colored.
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, clippingPlanes: planes, toneMapped: false }), size = new THREE.Vector2(), target = new THREE.WebGLRenderTarget(1, 1), sheet = new THREE.Scene(), flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const edge = new THREE.ShaderMaterial({
      uniforms: { mask: { value: target.texture }, reach: { value: new THREE.Vector2() }, color: { value: new THREE.Color(color) } }, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: `uniform sampler2D mask; uniform vec2 reach; uniform vec3 color; varying vec2 at;
        void main() {
          float near = 0.; for (int i = 0; i < 16; i++) { vec2 way = vec2(cos(float(i) * .3926991), sin(float(i) * .3926991)) * reach; near = max(near, max(texture2D(mask, at + way).r, texture2D(mask, at + way * .5).r)); }
          gl_FragColor = vec4(color, near * (1. - texture2D(mask, at).r));
        }`
    });
    sheet.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), edge)); let marked = 0;
    const frame = new THREE.Group(), handle = new THREE.Object3D(), arrows = new THREE.TransformControls(camera, canvas); frame.add(handle); scene.add(frame, arrows); arrows.setSpace('local'); arrows.setSize(.7); // local: along the walls of the room for what stands in it
    arrows.addEventListener('dragging-changed', e => (e.value ? started : ended)()); arrows.addEventListener('objectChange', () => moved(handle.position.toArray()));
    return {
      arrows,
      /* Forgets the marked meshes; call before drawing the model again. */
      clear() { marked = 0; },
      mark(object) { object.traverse(o => { if (o.isMesh) { o.layers.enable(MARKED); marked++; } }); },
      get marked() { return marked; },
      /* spot: { at: [x, y, z], show: the axes to move along, such as 'XY', frame: { at, turn } in the scene, for places in the room } or null for no arrows. */
      place(spot) {
        if (arrows.dragging) return; if (!spot) { arrows.detach(); return; } frame.position.set(...spot.frame?.at ?? [0, 0, 0]); frame.rotation.y = spot.frame?.turn ?? 0; handle.position.set(...spot.at);
        for (const k of ['X', 'Y', 'Z']) arrows['show' + k] = spot.show.includes(k); arrows.attach(handle);
      },
      /* Where the arrows are in the scene, or null. */
      at() { return arrows.object ? handle.getWorldPosition(new THREE.Vector3()) : null; },
      /* The arrows are left out while cut faces are worked out. */
      hide() { arrows.visible = false; }, show() { arrows.visible = !!arrows.object; },
      /* Call after the picture is drawn. */
      outline() {
        if (!marked) return; renderer.getDrawingBufferSize(size); if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y); const width = 2 * renderer.getPixelRatio(); edge.uniforms.reach.value.set(width / size.x, width / size.y);
        const layers = camera.layers.mask; camera.layers.set(MARKED); scene.overrideMaterial = white; renderer.setRenderTarget(target); renderer.clear(); renderer.render(scene, camera); renderer.setRenderTarget(null); scene.overrideMaterial = null; camera.layers.mask = layers; renderer.render(sheet, flat);
      }
    };
  }
  const api = { create }; if (typeof module === 'object') module.exports = api; else (root.SPM ||= {}).selection = api;
})(globalThis);
