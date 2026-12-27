/* Writes small meshes as STL, OBJ, GLB and 3MF, and loads the page's file loaders in Node with a small stand-in for the browser's XML parser. */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const three = require('../../assets/vendor/three/three.min.js'), fflate = require('../../assets/vendor/three/fflate.min.js');
class Xml {
  constructor(name, attributes) { this.nodeName = name; this.attributes = attributes; this.childNodes = []; this.textContent = ''; }
  get children() { return this.childNodes; }
  getAttribute(name) { return this.attributes.find(a => a.name === name)?.value ?? null; }
  all() { return this.childNodes.flatMap(c => [c, ...c.all()]); }
  querySelectorAll(path) { const names = path.split(' '); let from = [this]; for (const n of names) from = [...new Set(from.flatMap(e => e.all().filter(c => c.nodeName === n)))]; return from; }
  querySelector(path) { return this.querySelectorAll(path)[0] ?? null; }
}
class DOMParser {
  parseFromString(text) {
    const doc = new Xml('#document', []), stack = [doc];
    for (const [, close, name, rest, single] of text.matchAll(/<(\/?)([\w:]+)((?:\s+[\w:]+\s*=\s*"[^"]*")*)\s*(\/?)>/g)) {
      if (close) { stack.pop(); continue; } const e = new Xml(name, [...rest.matchAll(/([\w:]+)\s*=\s*"([^"]*)"/g)].map(m => ({ name: m[1], value: m[2] }))); stack.at(-1).childNodes.push(e); if (!single) stack.push(e);
    }
    doc.documentElement = doc.childNodes[0]; return doc;
  }
}
const THREE = { ...three }, context = vm.createContext({ THREE, fflate, DOMParser, console, TextDecoder, TextEncoder, URL, Blob, setTimeout, Float32Array, Uint8Array, Uint16Array, Uint32Array, Int8Array, Int16Array, ArrayBuffer, DataView, Promise });
context.self = context; for (const f of ['STLLoader', 'OBJLoader', 'GLTFLoader', '3MFLoader']) vm.runInContext(fs.readFileSync(path.join(__dirname, '../../assets/vendor/three', f + '.js'), 'utf8'), context, { filename: f });
/* A box as twelve outward triangles, or inward ones when it is a cavity. */
function box([x0, y0, z0], [x1, y1, z1], cavity) {
  const c = [0, 1, 2, 3, 4, 5, 6, 7].map(i => [i & 1 ? x1 : x0, i & 2 ? y1 : y0, i & 4 ? z1 : z0]), f = [[0, 2, 1], [1, 2, 3], [4, 5, 6], [5, 7, 6], [0, 1, 4], [1, 5, 4], [2, 6, 3], [3, 6, 7], [0, 4, 2], [2, 4, 6], [1, 3, 5], [3, 7, 5]];
  return f.map(t => (cavity ? [t[0], t[2], t[1]] : t).map(i => c[i]));
}
const buffer = b => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), bytes = text => new TextEncoder().encode(text);
const write = {
  stl(t) { const b = Buffer.alloc(84 + 50 * t.length); b.writeUInt32LE(t.length, 80); t.forEach((x, i) => x.flat().forEach((v, k) => b.writeFloatLE(v, 84 + 50 * i + 12 + 4 * k))); return buffer(b); },
  ascii(t) { return buffer(bytes('solid x\n' + t.map(x => 'facet normal 0 0 0\nouter loop\n' + x.map(p => 'vertex ' + p.join(' ')).join('\n') + '\nendloop\nendfacet').join('\n') + '\nendsolid x\n')); },
  obj(t) { return buffer(bytes('o thing\n' + t.flat().map(p => 'v ' + p.join(' ')).join('\n') + '\n' + t.map((_, i) => 'f ' + [1, 2, 3].map(k => 3 * i + k).join(' ')).join('\n') + '\n')); },
  /* parts: [{ name, triangles, matrix, color }] */
  glb(parts, extra = {}) {
    const bin = Buffer.concat(parts.map(p => Buffer.from(new Float32Array(p.triangles.flat(2)).buffer))); let at = 0;
    const json = { asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: parts.map((_, i) => i) }], nodes: parts.map((p, i) => ({ mesh: i, name: p.name, ...(p.matrix && { matrix: p.matrix }) })), meshes: parts.map((p, i) => ({ name: p.name, primitives: [{ attributes: { POSITION: i }, material: i }] })), materials: parts.map(p => ({ pbrMetallicRoughness: { baseColorFactor: p.color || [1, 1, 1, 1] } })),
      accessors: parts.map((p, i) => ({ bufferView: i, componentType: 5126, count: 3 * p.triangles.length, type: 'VEC3', min: [-1e9, -1e9, -1e9], max: [1e9, 1e9, 1e9] })), bufferViews: parts.map(p => { const v = { buffer: 0, byteOffset: at, byteLength: 36 * p.triangles.length }; at += v.byteLength; return v; }), buffers: [{ byteLength: bin.length }], ...extra };
    let text = Buffer.from(JSON.stringify(json)); text = Buffer.concat([text, Buffer.alloc((4 - text.length % 4) % 4, 32)]); const head = Buffer.alloc(12), a = Buffer.alloc(8), b = Buffer.alloc(8);
    head.write('glTF'); head.writeUInt32LE(2, 4); head.writeUInt32LE(28 + text.length + bin.length, 8); a.writeUInt32LE(text.length, 0); a.write('JSON', 4); b.writeUInt32LE(bin.length, 0); b.write('BIN\0', 4); return buffer(Buffer.concat([head, a, text, b, bin]));
  },
  '3mf'(parts, unit) {
    const object = (p, i) => '<object id="' + (i + 1) + '" type="model" name="' + p.name + '"><mesh><vertices>' + p.triangles.flat().map(v => '<vertex x="' + v[0] + '" y="' + v[1] + '" z="' + v[2] + '"/>').join('') + '</vertices><triangles>' + p.triangles.map((_, k) => '<triangle v1="' + 3 * k + '" v2="' + (3 * k + 1) + '" v3="' + (3 * k + 2) + '"/>').join('') + '</triangles></mesh></object>';
    const model = '<?xml version="1.0"?>\n<model' + (unit ? ' unit="' + unit + '"' : '') + ' xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>' + parts.map(object).join('') + '</resources><build>' + parts.map((p, i) => '<item objectid="' + (i + 1) + '"' + (p.transform ? ' transform="' + p.transform + '"' : '') + '/>').join('') + '</build></model>';
    return buffer(fflate.zipSync({ '_rels/.rels': bytes('<Relationships><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'), '3D/3dmodel.model': bytes(model) }));
  }
};
module.exports = { tools: { THREE, fflate }, box, write };
