/* Hardware acceleration of the airflow view: moves the tracers on the graphics card. It repeats stepTracer and what that calls in app.js, step by step;
   change both together. Rings, eddy clouds and the grid along the walls stay on the processor and are sent over every step. Needs WebGL 2 with
   float render targets. A tracer is one texel (x, y, z, place): place is 0 outside, 1 in the cabinet, 2 + i in port i, where the texel holds (s, u, v)
   instead, plus its speed as a fraction of 200 m/s. −1 is a tracer that ended inside something. */
(function (root) {
  'use strict';
  const width = 64, wide = 256, sourceSize = 11, samples = 80, ductSize = 2 + 4 * (samples + 1);
  const head = `precision highp float; precision highp int; precision highp sampler2D;
    uniform sampler2D before, spawn, fixedData, moving, grid; uniform int rows; out vec4 result;
    vec4 fixedAt(int i) { return texelFetch(fixedData, ivec2(i % ${wide}, i / ${wide}), 0); }
    vec4 movingAt(int i) { return texelFetch(moving, ivec2(i % ${wide}, i / ${wide}), 0); }
    uniform int ductStart;
    int ductBase(int d) { return ductStart + d * ${ductSize}; }
    /* The port at s: center and half-sizes, axes, and its width as a multiple of the throat. */
    void ductAt(int d, float s, out vec3 p, out vec3 t, out vec3 e, out vec3 f, out vec2 size, out float m) {
      int base = ductBase(d); float place = clamp(s / fixedAt(base).x, 0., 1.) * ${samples}.; int i = min(int(place), ${samples - 1}); float part = place - float(i); i = base + 2 + 4 * i;
      vec4 a = mix(fixedAt(i), fixedAt(i + 4), part), b = mix(fixedAt(i + 1), fixedAt(i + 5), part), c = mix(fixedAt(i + 2), fixedAt(i + 6), part), g = mix(fixedAt(i + 3), fixedAt(i + 7), part);
      p = a.xyz; t = normalize(b.xyz); e = normalize(c.xyz); f = normalize(g.xyz); size = vec2(a.w, b.w); m = c.w;
    }`;
  // Loops run to a uniform and leave through their condition: Direct3D's compiler unrolls fixed loops and gives up on returns inside them.
  const step = head + `
    uniform float dt, omega, viscosity, swing, layerSize, layerAngle, faint, wallReach, ringCore, integral; uniform int count, sourceCount, ringStart, ringCount, cloudStart, cloudCount, ductCount, ductMoving, recessStart, recessCount, itemStart, itemCount, modeStart, modeCount, lastSection, recessSides;
    uniform bool detailed, gridOn, roomOn; uniform vec3 insideMin, insideMax, box, roomSize, roomAt; uniform vec2 turned; uniform vec3 gridMin[2], gridStep[2], gridCells[2]; uniform int gridStart[2];
    const float PI = 3.14159265358979;
    vec3 toRoom(vec3 v) { float forward = box.z / 2. - v.z; return vec3(roomAt.x + v.x * turned.x + forward * turned.y, roomAt.y + v.y, roomAt.z - v.x * turned.y + forward * turned.x); }
    vec3 fromRoom(vec3 q) { float x = q.x - roomAt.x, z = q.z - roomAt.z; return vec3(x * turned.x - z * turned.y, q.y - roomAt.y, box.z / 2. - x * turned.y - z * turned.x); }
    vec2 edgeAt(int base, int i) { vec4 e = fixedAt(base + 5 + i / 2); return i % 2 == 0 ? e.xy : e.zw; }
    vec3 piston(int base, vec3 at, float a, float area, bool open, int n) {
      float u = at.x, v = at.y, w = at.z, far = length(at), near = max(0., far - a) / a, k = open ? .5 + .5 / (1. + near * near) : 1.;
      if (far > 6. * a) return at * (k * area / (2. * PI * far * far * far));
      float re = 1., im = 0., depth = abs(w), x = 0., y = 0.; vec2 e1 = edgeAt(base, 0);
      for (int i = 0; i < n; i++) {
        vec2 e2 = edgeAt(base, (i + 1) % n), d = e2 - e1, p1 = e1 - at.xy, p2 = e2 - at.xy; float r1 = length(vec3(p1, w)), r2 = length(vec3(p2, w)), size = length(d);
        float pull = log((r1 + r2 + size) / (r1 + r2 - size + .002 * size)) / size; x += d.y * pull; y -= d.x * pull;
        float s = depth * (e1.x * e2.y - e1.y * e2.x) / (far * r1 * r2 + 1e-20), c = 1. + ((w * w - dot(at.xy, p1)) / r1 + (w * w - dot(at.xy, p2)) / r2) / max(far, 1e-9) + (dot(p1, p2) + w * w) / (r1 * r2), old = re;
        re = old * c - im * s; im = old * s + im * c; float scale = max(abs(re) + abs(im), 1e-20); re /= scale; im /= scale; e1 = e2;
      }
      float angle = atan(im, re); if (angle < -1.) angle += 2. * PI; return vec3(x, y, sign(w) * 2. * angle) * k / (2. * PI);
    }
    vec3 ringFlow(int base, vec3 at, float k, float strength, float a, float area, int n) {
      float far = length(at); strength /= 4. * PI;
      if (far > 6. * k * a) { float f = strength * area * k * k / (far * far * far); return at * (3. * f * at.z / (far * far)) - vec3(0., 0., f); }
      float core = ringCore * k * a; core *= core; vec3 total = vec3(0.), p1 = at - vec3(edgeAt(base, 0) * k, 0.);
      for (int i = 0; i < n; i++) { vec3 p2 = at - vec3(edgeAt(base, (i + 1) % n) * k, 0.), d = p1 - p2, c = cross(p1, p2); total += c * (dot(d, p1 / length(p1) - p2 / length(p2)) / (dot(c, c) + core * dot(d, d))); p1 = p2; }
      return total * strength;
    }
    vec3 gridFlow(int region, vec3 at) {
      vec3 cells = gridCells[region], p = (at - gridMin[region]) / gridStep[region], result = vec3(0.); if (any(lessThan(p, vec3(0.))) || any(greaterThan(p, cells))) return result;
      ivec3 n = ivec3(cells) + 1;
      for (int a = 0; a < 3; a++) {
        vec3 along = vec3(a == 0, a == 1, a == 2), top = cells - 1. + along, q = clamp(p - .5 * (1. - along), vec3(0.), top), low = min(floor(q), top - 1.), part = q - low; float sum = 0., weight = 0.; ivec3 b = ivec3(low);
        for (int c = 0; c < 8; c++) {
          ivec3 o = ivec3(c & 1, c >> 1 & 1, c >> 2); vec3 f = mix(1. - part, part, vec3(o)); ivec3 at = b + o; int i = gridStart[region] + at.x + n.x * (at.y + n.y * at.z); vec4 v = texelFetch(grid, ivec2(i % ${wide}, i / ${wide}), 0);
          float w = (int(v.w) >> a & 1) == 1 ? f.x * f.y * f.z : 0.; sum += w * v[a]; weight += w;
        }
        result[a] = weight > 1e-6 ? sum / weight : 0.;
      }
      return result;
    }
    vec3 flowAt(int region, vec3 at) {
      vec3 total = gridOn ? gridFlow(region, at) : vec3(0.);
      for (int i = 0; i < sourceCount; i++) {
        int base = i * ${sourceSize}; vec4 c = fixedAt(base), g = fixedAt(base + 1), now = movingAt(i); if (int(now.y) != region) continue;
        vec3 e = fixedAt(base + 2).xyz, f = fixedAt(base + 3).xyz, d = at - c.xyz; vec4 s = fixedAt(base + 4); d = vec3(dot(d, e), dot(d, f), dot(d, g.xyz)); int n = int(s.w);
        vec3 v = piston(base, d, s.x, s.y, c.w > .5, n) * now.x;
        for (int r = int(now.z); r < int(now.w); r++) { vec4 one = movingAt(ringStart + 2 * r), two = movingAt(ringStart + 2 * r + 1); v += ringFlow(base, d - one.xyz, one.w, two.x, s.x, s.y, n); }
        total += v.x * e + v.y * f + v.z * g.xyz;
      }
      return total;
    }
    /* Direction away from the nearest surface, and its distance. */
    vec4 best; void nearer(float d, vec3 way) { if (d < best.w) best = vec4(way, d); }
    void nearerRoom(float d, vec3 w) { nearer(d, vec3(w.x * turned.x - w.z * turned.y, w.y, -w.x * turned.y - w.z * turned.x)); }
    vec4 wallDistance(int region, vec3 at) {
      best = vec4(0., 0., 0., wallReach);
      if (region == 1) {
        for (int k = 0; k < 3; k++) { vec3 way = vec3(k == 0, k == 1, k == 2); nearer(at[k] - insideMin[k], way); nearer(insideMax[k] - at[k], -way); }
        for (int i = 0; i < recessCount; i++) {
          vec4 a = fixedAt(recessStart + 2 * i), b = fixedAt(recessStart + 2 * i + 1); vec2 d = at.xy - a.xy; float r = max(length(d), 1e-9); vec2 p = vec2(r, at.z); if (at.z > a.z + best.w || r > max(b.x, max(b.y, b.w)) + best.w) continue;
          for (int k = 0; k < recessSides; k++) {
            vec2 from = k == 0 ? vec2(b.x, 0.) : k == 1 ? vec2(b.y, a.w) : k == 2 ? vec2(b.z, a.w) : vec2(b.w, a.z), to = k == 0 ? vec2(b.y, a.w) : k == 1 ? vec2(b.z, a.w) : k == 2 ? vec2(b.w, a.z) : vec2(0., a.z), side = to - from;
            vec2 off = p - from - side * clamp(dot(p - from, side) / max(dot(side, side), 1e-9), 0., 1.); float gap = length(off); if (gap > 0.) nearer(gap, vec3(d / r * off.x, off.y) / gap);
          }
        }
      }
      else {
        bool inMouth = false;
        for (int i = 0; i < sourceCount; i++) { vec4 c = fixedAt(i * ${sourceSize}), e = fixedAt(i * ${sourceSize} + 2), f = fixedAt(i * ${sourceSize} + 3); if (movingAt(i).y > .5 || c.w > .5) continue; vec2 d = vec2(dot(at.xy - c.xy, e.xy), dot(at.xy - c.xy, f.xy)); if (fixedAt(i * ${sourceSize} + 4).z > .5 ? abs(d.x) < e.w && abs(d.y) < f.w : length(d) < e.w) inMouth = true; }
        if (!inMouth && at.z >= box.z) nearer(at.z - box.z, vec3(0., 0., 1.));
        if (roomOn) {
          vec3 q = toRoom(at); for (int k = 0; k < 3; k++) { vec3 way = vec3(k == 0, k == 1, k == 2); nearerRoom(q[k], way); nearerRoom(roomSize[k] - q[k], -way); }
          for (int i = 0; i < itemCount; i++) { vec3 d = q - clamp(q, fixedAt(itemStart + 2 * i).xyz, fixedAt(itemStart + 2 * i + 1).xyz); float far = length(d); if (far > 0.) nearerRoom(far, d / far); }
        }
      }
      for (int d = 0; d < ductCount; d++) {
        int base = ductBase(d); vec4 one = fixedAt(base), two = fixedAt(base + 1); float slab = two.z;
        for (int j = 0; j <= lastSection; j += 2) {
          vec4 p = fixedAt(base + 2 + 4 * j), t = fixedAt(base + 3 + 4 * j); vec3 r = at - p.xyz; float w = dot(r, t.xyz); if (abs(w) > slab / 2. + best.w) continue;
          vec3 e = fixedAt(base + 4 + 4 * j).xyz, f = fixedAt(base + 5 + 4 * j).xyz; vec2 half_ = vec2(p.w, t.w) + two.y, u = vec2(dot(r, e), dot(r, f)), o; float along = sign(w) * max(0., abs(w) - slab / 2.);
          if (two.x > .5) { o = sign(u) * max(vec2(0.), abs(u) - half_); if (o == vec2(0.)) { if (half_.x - abs(u.x) < half_.y - abs(u.y)) o.x = sign(u.x) * (abs(u.x) - half_.x); else o.y = sign(u.y) * (abs(u.y) - half_.y); } }
          else o = u * (1. - half_.x / max(length(u), 1e-9));
          float gap = length(vec3(o, along)); if (gap > 0.) nearer(gap, (o.x * e + o.y * f + along * t.xyz) / gap);
        }
      }
      best.w = max(best.w, 0.); return best;
    }
    /* thickness, friction velocity, 1 when turbulent */
    vec3 wallLayer(float speed) {
      float laminar = sqrt(2. * viscosity / omega), re = speed * laminar / viscosity; if (re < 550.) return vec3(laminar, 0., 0.);
      float stroke = speed / omega, big = speed * stroke / viscosity; return vec3(.086 * stroke * pow(big, -.11), speed * sqrt(.035 * pow(big, -.16) / 2.), 1.);
    }
    void eddies(vec3 at, float clock, float seed, out vec3 speed, out vec3 potential) {
      speed = potential = vec3(0.);
      for (int i = 0; i < modeCount; i++) { vec4 a = fixedAt(modeStart + 3 * i), b = fixedAt(modeStart + 3 * i + 1), c = fixedAt(modeStart + 3 * i + 2); float phase = dot(a.xyz, at) + mod(c.y * clock, 2. * PI) + mod(c.z * (1. + seed), 2. * PI); speed += vec3(a.w, b.xy) * sin(phase); potential += vec3(b.zw, c.x) * cos(phase); }
    }
    vec3 eddiesAt(int region, vec3 at, vec4 wall) {
      vec3 total = vec3(0.);
      for (int i = 0; i < cloudCount; i++) {
        vec4 c = movingAt(cloudStart + 2 * i), g = movingAt(cloudStart + 2 * i + 1); if (int(g.w) != region) continue; vec3 a = (at - c.xyz) / c.w, v, p; float far = dot(a, a); if (far > 5.) continue;
        float reach = min(integral * c.w, wallReach), near = clamp(wall.w / reach, 0., 1.), ramp = near * near * (3. - 2. * near), part = 1. - far / 5., s = part * part, rise = 6. * near * (1. - near) * c.w / reach;
        eddies(a, g.y, g.z, v, p); total += g.x * (s * ramp * v + cross(s * rise * wall.xyz - ramp * .8 * part * a, p));
      }
      return total;
    }
    bool inPipe(vec3 at) {
      bool inside = false;
      for (int d = 0; d < ductCount && !inside; d++) {
        int base = ductBase(d); vec4 two = fixedAt(base + 1);
        for (int j = 2; j < lastSection && !inside; j += 2) {
          vec4 p = fixedAt(base + 2 + 4 * j), t = fixedAt(base + 3 + 4 * j); vec3 r = at - p.xyz; vec2 u = vec2(dot(r, fixedAt(base + 4 + 4 * j).xyz), dot(r, fixedAt(base + 5 + 4 * j).xyz)) / (vec2(p.w, t.w) + two.y);
          inside = abs(dot(r, t.xyz)) <= two.z / 2. + .01 && (two.x > .5 ? max(abs(u.x), abs(u.y)) : dot(u, u)) < 1.;
        }
      }
      return inside;
    }
    /* A recess is two stretches, split at a.w, each going evenly from one radius to another. */
    bool inRecess(vec3 t, vec4 a, vec4 b) {
      float outer = mix(b.x, b.y, t.z / max(a.w, 1e-6)), inner = mix(b.z, b.w, (t.z - a.w) / max(a.z - a.w, 1e-6)), radius = mix(outer, inner, step(a.w, t.z)); vec2 d = t.xy - a.xy;
      return t.z < a.z && dot(d, d) < radius * radius;
    }
    bool keepIn(int region, inout vec3 t) {
      bool blocked = false;
      if (region == 1) { t = clamp(t, insideMin, insideMax); for (int i = 0; i < recessCount && !blocked; i++) { vec4 a = fixedAt(recessStart + 2 * i), b = fixedAt(recessStart + 2 * i + 1); blocked = inRecess(t, a, b); } }
      blocked = blocked || inPipe(t);
      if (region == 0 && !blocked) {
        if (abs(t.x) < box.x / 2. && t.y > 0. && t.y < box.y) t.z = max(t.z, box.z);
        if (roomOn) { vec3 q = clamp(toRoom(t), vec3(0.), roomSize); t = fromRoom(q); for (int i = 0; i < itemCount && !blocked; i++) blocked = all(greaterThan(q, fixedAt(itemStart + 2 * i).xyz)) && all(lessThan(q, fixedAt(itemStart + 2 * i + 1).xyz)); }
      }
      return blocked;
    }
    float ductPace(int d, float s, float area, float peak, float pace) { vec3 a, b, c, e; vec2 h; float m; ductAt(d, s, a, b, c, e, h, m); return -peak * pace / (area * m * m); }
    vec4 pack(vec3 at, int place, float speed) { return vec4(at, float(place) + min(speed / 1000., 199.) / 200.); }
    void main() {
      ivec2 cell = ivec2(gl_FragCoord.xy); vec4 t = texelFetch(spawn, cell, 0), old = texelFetch(before, cell, 0); if (cell.x + cell.y * ${width} >= count) { result = vec4(0., 0., 0., -1.); return; }
      bool fresh = t.w >= 0.; if (!fresh) t = old; if (t.w < 0.) { result = t; return; } int place = int(floor(t.w));
      if (place > 1) {
        int d = place - 2; if (d >= ductCount) { result = vec4(0., 0., 0., -1.); return; }
        vec4 one = fixedAt(ductBase(d)), two = fixedAt(ductBase(d) + 1), now = movingAt(ductMoving + d); float L = one.x, area = one.z, R = one.w, m; bool rect = two.x > .5; vec3 p, a, e, f; vec2 size; ductAt(d, t.x, p, a, e, f, size, m);
        float pace = swing, across = 0., y = 0.; vec3 layer = vec3(0.);
        if (detailed) {
          y = rect ? min((1. - abs(t.y)) * size.x, (1. - abs(t.z)) * size.y) : (1. - length(t.yz)) * size.x; layer = wallLayer(now.w / (area * m * m)); float eta = max(0., y) / layer.x;
          if (y <= 12. * layer.x) pace = layerSize * (layer.z > .5 ? sin(layerAngle) * pow(min(1., eta), 1. / 7.) : sin(layerAngle) - exp(-eta) * sin(layerAngle - eta));
        }
        float v = ductPace(d, t.x, area, now.w, pace); v = ductPace(d, t.x + v * dt / 2., area, now.w, pace); t.x += v * dt;
        if (detailed) {
          float rough = length(vec2(sqrt(2. * now.x / 3.), layer.y * exp(-(y / layer.x) * (y / layer.x))));
          if (rough > faint) {
            vec3 w, q; eddies(vec3(t.y * size.x, t.z * size.y, t.x + now.y) / R, now.z, 0., w, q); float near = clamp(y / (integral * R), 0., 1.), k = rough * near * near * (3. - 2. * near);
            t.yz = clamp(t.yz + w.xy * k * dt / size, -1., 1.); t.x += w.z * k * dt; across = k * length(w); if (!rect) t.yz /= max(1., length(t.yz));
          }
        }
        float s = clamp(t.x, 0., L);
        if (t.x > L || t.x < one.y) { float over = t.x - s; ductAt(d, s, p, a, e, f, size, m); result = pack(p + e * t.y * size.x + f * t.z * size.y + a * over, t.x > s ? 1 : 0, length(vec2(v, across))); }
        else result = pack(t.xyz, place, length(vec2(v, across)));
        return;
      }
      vec3 from = t.xyz, at = from, v = vec3(0.); float speed = 0.; vec4 entered = vec4(-1.); bool ended = false;
      // Loops of two instead of two calls keep one copy of the longer functions, which the compiler would otherwise repeat.
      for (int k = 0; k < 2; k++) if (k == 0 || length(v) * dt > .3) v = flowAt(place, k == 0 ? from : from + v * dt / 2.);
      if (detailed) {
        vec4 wall = wallDistance(place, from); float fast = length(v);
        if (fast > 50.) { vec3 layer = wallLayer(fast); if (wall.w < 5. * layer.x) v *= layer.z > .5 ? pow(clamp(wall.w / layer.x, 0., 1.), 1. / 7.) : 1. - exp(-wall.w / layer.x); }
        v += eddiesAt(place, from, wall);
      }
      speed = length(v); vec3 to = from + v * dt;
      for (int i = 0; i < sourceCount && entered.w < 0.; i++) {
        int base = i * ${sourceSize}; vec4 g = fixedAt(base + 1); if (int(movingAt(i).y) != place || g.w < 0.) continue; vec3 c = fixedAt(base).xyz, d = to - c; int k = int(g.w); vec4 one = fixedAt(ductBase(k)), s = fixedAt(base + 4); float w = dot(d, g.xyz);
        if (w > 0. || w < -min(s.x, one.x) || dot(from - c, g.xyz) < -1e-3) continue; vec4 e = fixedAt(base + 2), f = fixedAt(base + 3); vec2 u = vec2(dot(d, e.xyz) / e.w, dot(d, f.xyz) / f.w);
        if ((s.z > .5 ? max(abs(u.x), abs(u.y)) : length(u)) < 1.) entered = vec4(place == 1 ? one.x + w : one.y - w, u, float(2 + k));
      }
      for (int k = 0; k < 2 && !ended; k++) { at = k == 0 ? from : to; bool blocked = keepIn(place, at); if (k == 0) ended = blocked && !fresh; else if (blocked) at = from; }
      result = ended ? vec4(0., 0., 0., -1.) : entered.w > 0. ? pack(entered.xyz, int(entered.w), speed) : pack(at, place, speed);
    }`;
  /* Adds the current positions to the trails: (x, y, −z) and, packed as in the view's own buffer, fade and speed. */
  const trace = head + `uniform int offset;
    void main() {
      ivec2 cell = ivec2(gl_FragCoord.xy) - ivec2(0, offset); vec4 t = texelFetch(before, cell, 0); float fade = texelFetch(spawn, cell + ivec2(0, rows), 0).x; if (t.w < 0.) { result = vec4(0.); return; }
      int place = int(floor(t.w)); vec3 at = t.xyz; if (place > 1) { vec3 p, a, e, f; vec2 size; float m; ductAt(place - 2, t.x, p, a, e, f, size, m); at = p + e * t.y * size.x + f * t.z * size.y + a * (t.x - clamp(t.x, 0., fixedAt(ductBase(place - 2)).x)); }
      result = vec4(at.xy, -at.z, floor(fade * 100.) + fract(t.w));
    }`;
  function supported(renderer) { return !!(renderer.capabilities?.isWebGL2 && renderer.extensions?.get('EXT_color_buffer_float')); }
  /* capacity tracers with trails of `trail` points. */
  function create(THREE, renderer, capacity, trail, modes) {
    const rows = Math.ceil(capacity / width), options = { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false, stencilBuffer: false, generateMipmaps: false };
    const target = h => new THREE.WebGLRenderTarget(width, h, options); let now = target(rows), next = target(rows); const points = target(rows * trail); points.scissorTest = true;
    const texture = (w, h) => { const t = new THREE.DataTexture(new Float32Array(4 * w * h), w, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; return t; };
    const spawn = texture(width, 2 * rows), data = { fixedData: texture(wide, 1), moving: texture(wide, 1), grid: texture(wide, 1) }; spawn.image.data.fill(-1);
    const uniform = names => Object.fromEntries(names.map(n => [n, { value: 0 }])), shared = { before: { value: null }, spawn: { value: spawn }, rows: { value: rows }, ductStart: { value: 0 }, ...Object.fromEntries(Object.entries(data).map(([k, value]) => [k, { value }])) };
    const uniforms = { ...shared, ...uniform([...step.matchAll(/uniform (?!sampler)\w+ ([^;]*);/g)].flatMap(m => m[1].split(',').map(n => n.trim().replace(/\[.*/, ''))).filter(n => !shared[n])) };
    const material = (fragmentShader, uniforms) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position, 1.); }', fragmentShader, uniforms, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    const scene = new THREE.Scene(), camera = new THREE.Camera(), offset = { value: 0 }, passes = [material(step, uniforms), material(trace, { ...shared, offset })], quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), passes[0]); quad.frustumCulled = false; scene.add(quad);
    const newest = { value: 0 }, trails = { value: points.texture };
    /* Writes a list of numbers, four to a texel, making the texture taller when needed. */
    function fill(name, list) {
      const h = Math.ceil(list.length / 4 / wide) || 1; let t = data[name]; if (t.image.height < h) { t.dispose(); t = data[name] = shared[name].value = uniforms[name].value = texture(wide, h); }
      t.image.data.set(list); t.needsUpdate = true;
    }
    function pass(k, to) { quad.material = passes[k]; const auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(to); renderer.render(scene, camera); renderer.setRenderTarget(null); renderer.autoClear = auto; }
    return {
      trails, newest, width, rows, fill, uniforms, modes: Array.from({ length: modes.length / 11 }, (_, i) => [...modes.slice(11 * i, 11 * i + 11), 0]).flat(),
      place(i, place, a, b, c) { spawn.image.data.set([a, b, c, place], 4 * i); }, fade(i, value) { spawn.image.data[4 * (i + width * rows)] = value; },
      step() {
        spawn.needsUpdate = true; shared.before.value = now.texture; pass(0, next); [now, next] = [next, now];
        newest.value = (newest.value + trail - 1) % trail; offset.value = newest.value * rows; for (const area of [points.viewport, points.scissor]) area.set(0, offset.value, width, rows);
        shared.before.value = now.texture; pass(1, points); for (let i = 3; i < 4 * width * rows; i += 4) spawn.image.data[i] = -1;
      },
      read() { const out = new Float32Array(4 * width * rows); renderer.readRenderTargetPixels(now, 0, 0, width, rows, out); return out; },
      dispose() { for (const t of [now, next, points, spawn, ...Object.values(data), ...passes, quad.geometry]) t.dispose(); }
    };
  }
  (root.SPM ||= {}).airflowGpu = { supported, create, samples };
})(globalThis);
