// Many moving things, few draws. All parts made of one material lie in one mesh, and every vertex knows the number of the
// part it belongs to. Where each part stands is read from a small table on the graphics card, filled once a frame from
// ordinary Object3Ds: whatever turns, lifts or hides those does the same to the parts that hang on them.
import * as M from './main.js';
import { Bag, fuse, part, RIG } from './kit.js';
import { caster } from './light.js';
const { THREE, scene } = M;
export const RIGS = [];
export class Rig extends Bag {
  constructor() {
    super();
    this.nodes = [];
    this.no = new Map();
    this.table = { value: null };
    this.meshes = new Set();
    RIGS.push(this);
  }
  num(on) {
    let k = this.no.get(on);
    if (k === undefined) {
      this.no.set(on, (k = this.nodes.length));
      this.nodes.push(on);
    }
    return k;
  }
  /* the same as in a Bag, with `on`: the Object3D the part hangs on */
  add(mat, g, p, o = {}) {
    return super.add(mat, g, p, { ...o, pi: this.num(o.on || scene) });
  }
  /* everything in a Bag once more on each of these; low: too small for the mirror in the water; cast: it throws a shadow */
  copy(bag, nodes, { low = 0, cast = 1 } = {}) {
    for (const [mat, L] of bag.by) {
      if (!this.by.has(mat)) this.by.set(mat, []);
      for (const on of nodes) for (const e of L) this.by.get(mat).push({ ...e, pi: this.num(on), low, cast });
    }
  }
  done(parent = scene) {
    const n = this.nodes.length;
    this.data = new Float32Array(n * 16);
    this.table.value = new THREE.DataTexture(this.data, 4, n, THREE.RGBAFormat, THREE.FloatType);
    const put = (g, m, layer) => {
      const q = new THREE.Mesh(g, m);
      q.frustumCulled = false;
      q.layers.set(layer);
      parent.add(q);
      this.meshes.add(q);
      return q;
    };
    const solid = [],
      out = new Map();
    for (const [mat, L] of this.by) {
      const base = part(mat),
        // a shader written out in full asks for rig(pi) itself
        m = mat.isShaderMaterial ? mat : base.clone();
      if (m === mat) m.uniforms.rigT = this.table;
      else {
        m.defines = { ...base.defines, RIG: '' };
        m.customProgramCacheKey = base.customProgramCacheKey;
        m.onBeforeCompile = (s) => {
          base.onBeforeCompile(s);
          s.uniforms.rigT = this.table;
        };
      }
      out.set(
        mat,
        [0, 1].map((low) => L.filter((e) => !e.low === !low)).map((l, i) => l.length && put(fuse(l), m, i * 2)),
      );
      if (!mat.transparent) solid.push(...L.map((e) => ({ ...e, cell: undefined })));
    }
    // the shape alone, for the shadow and for the depth that is laid down first
    const hull = (L) => {
        const g = fuse(L);
        for (const a of ['normal', 'lp', 'ln', 'tint']) g.deleteAttribute(a);
        return g;
      },
      casting = solid.filter((e) => e.cast !== 0),
      all = hull(solid);
    put(casting.length === solid.length ? all : hull(casting), caster({ uniforms: { rigT: this.table }, vhead: RIG, vert: 'transformed=(rig(pi)*vec4(transformed,1.)).xyz;' }), 3);
    const first = new THREE.MeshBasicMaterial({ colorWrite: false, fog: false });
    first.allowOverride = false;
    first.onBeforeCompile = (s) => {
      s.uniforms.rigT = this.table;
      s.vertexShader = s.vertexShader
        .replace('#include <common>', `#include <common>\n${RIG}`)
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nmat4 rigM=rig(pi);transformed=(rigM*vec4(transformed,1.)).xyz;');
    };
    put(all, first, 5);
    this.by.clear();
    return out;
  }
  // after the frame's matrices are known
  sync() {
    const d = this.data;
    let any = 0;
    const set = (i, v) => {
      if (d[i] !== v) {
        d[i] = v;
        any = 1;
      }
    };
    this.nodes.forEach((q, k) => {
      const e = q.matrixWorld.elements,
        o = k * 16;
      let on = 1;
      for (let p = q; p; p = p.parent)
        if (!p.visible) {
          on = 0;
          break;
        }
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) set(o + r * 4 + c, on * Math.fround(e[c * 4 + r]));
      const t = q.tint;
      set(o + 12, t ? Math.fround(t.r) : 1);
      set(o + 13, t ? Math.fround(t.g) : 1);
      set(o + 14, t ? Math.fround(t.b) : 1);
      set(o + 15, Math.fround(q.sheen || 0));
    });
    if (any) this.table.value.needsUpdate = true;
    return any;
  }
  // whether any part stands more than `e` from where it stood in `was`, a copy of the table
  strayed(was, e) {
    const d = this.data;
    for (let o = 0; o < d.length; o += 16) for (let i = 0; i < 12; i++) if (Math.abs(d[o + i] - was[o + i]) > e) return true;
    return false;
  }
}
// everything that never moves, as one bare shape; it hides what stands behind it (seen.js)
export let wall = null;

// ---------------------------------------------------------------- what never moves
// The files that build the station each leave one mesh for every material. Once all of them have run, the same material is
// one mesh, and what the sun map and the first pass need of all of it - the bare shape - is one mesh too.
export const weld = () => {
  const by = new Map(),
    still = scene.children.filter((q) => q.isMesh && !q.isInstancedMesh && q.material.defines?.PART === '' && !q.material.defines.RIG);
  for (const q of still) {
    const k = [q.material.uuid, q.layers.mask, q.renderOrder].join();
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(q);
  }
  for (const L of by.values()) {
    if (L.length < 2) continue;
    const q = new THREE.Mesh(THREE.mergeGeometries(L.map((o) => o.geometry)), L[0].material);
    q.layers.mask = L[0].layers.mask;
    q.renderOrder = L[0].renderOrder;
    scene.add(q);
    for (const o of L) {
      scene.remove(o);
      o.geometry.dispose();
    }
  }
  for (const layer of [3, 5]) {
    const L = scene.children.filter((q) => q.isMesh && !q.isInstancedMesh && q.layers.mask & (1 << layer) && q.material.defines?.PART === '' && q.material.allowOverride !== false && q.material.defines.RIG === undefined);
    let nv = 0,
      ni = 0;
    for (const { geometry: g } of L) {
      nv += g.attributes.position.count;
      ni += g.index.count;
    }
    const P = new Float32Array(nv * 3),
      I = new Uint32Array(ni);
    let a = 0,
      b = 0;
    for (const q of L) {
      const g = q.geometry,
        x = g.index.array;
      P.set(g.attributes.position.array, a * 3);
      for (let i = 0; i < x.length; i++) I[b + i] = x[i] + a;
      a += g.attributes.position.count;
      b += x.length;
      q.layers.disable(layer);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    const q = new THREE.Mesh(g, new THREE.MeshBasicMaterial());
    q.layers.set(layer);
    scene.add(q);
    if (layer === 5) wall = q;
  }
};

// ---------------------------------------------------------------- one sheet for everything that is printed
// Each board has a place on it. A new print goes into that place only; a rim of its own edge colour around it keeps the
// neighbours out when the sheet is seen small.
const PAD = 12;
export class Sheet {
  constructor(renderer, max = 4096) {
    this.r = renderer;
    this.max = max;
    this.cells = [];
    this.todo = [];
    this.k = 1;
  }
  cell(w, h, res) {
    const c = { w, h, res, u: 0, v: 0, du: 1, dv: 1 };
    this.cells.push(c);
    return c;
  }
  // tallest first, side by side on shelves
  pack() {
    const L = [...this.cells].sort((a, b) => b.h * b.res - a.h * a.res),
      size = (c) => [Math.ceil(c.w * c.res * this.k), Math.ceil(c.h * c.res * this.k)];
    let W, H;
    for (;;) {
      const area = L.reduce((s, c) => s + (size(c)[0] + PAD * 2) * (size(c)[1] + PAD * 2), 0);
      W = Math.min(this.max, Math.ceil(Math.sqrt(area * 1.12) / 64) * 64);
      let x = 0,
        y = 0,
        row = 0;
      for (const c of L) {
        const [w, h] = size(c).map((v) => v + PAD * 2);
        if (x + w > W) {
          x = 0;
          y += row;
          row = 0;
        }
        Object.assign(c, { x: x + PAD, y: y + PAD, pw: w - PAD * 2, ph: h - PAD * 2 });
        x += w;
        row = Math.max(row, h);
      }
      H = Math.ceil((y + row) / 64) * 64;
      if (H <= this.max) break;
      this.k *= 0.93;
    }
    for (const c of L) Object.assign(c, { u: c.x / W, v: c.y / H, du: c.pw / W, dv: c.ph / H });
    const t = (this.t = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true }));
    t.texture.colorSpace = THREE.SRGBColorSpace;
    t.texture.minFilter = THREE.LinearMipmapLinearFilter;
    t.texture.anisotropy = 16;
    t.texture.flipY = true;
    const col = this.r.getClearColor(new THREE.Color()).clone(),
      al = this.r.getClearAlpha();
    this.r.setRenderTarget(t);
    this.r.setClearColor('#fdfdfb', 1);
    this.r.clear();
    this.r.setRenderTarget(null);
    this.r.setClearColor(col, al);
    return t.texture;
  }
  // draw what a board shall say, f(x, w, h), without showing it yet
  paint(c, f) {
    const a = document.createElement('canvas');
    a.width = c.pw + PAD * 2;
    a.height = c.ph + PAD * 2;
    const x = a.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.save();
    x.translate(PAD, PAD);
    x.scale(c.pw / c.w, c.ph / c.h);
    f(x, c.w, c.h);
    x.restore();
    // the edge, drawn on outwards
    for (const [sx, sy, sw, sh, dx, dy, dw, dh] of [
      [PAD, 0, 1, a.height, 0, 0, PAD, a.height],
      [a.width - PAD - 1, 0, 1, a.height, a.width - PAD, 0, PAD, a.height],
      [0, PAD, a.width, 1, 0, 0, a.width, PAD],
      [0, a.height - PAD - 1, a.width, 1, 0, a.height - PAD, a.width, PAD],
    ])
      x.drawImage(a, sx, sy, sw, sh, dx, dy, dw, dh);
    return a;
  }
  // and show it, from the next frame on
  print(c, a) {
    this.todo.push([c, a]);
  }
  // `most`: a print is carried over to the card in one piece, and many at once would hold up the frame
  flush(most) {
    this.todo.splice(0, most).forEach(([c, a], i, L) => {
      const t = new THREE.CanvasTexture(a);
      // small versions once, after the last print
      this.t.texture.generateMipmaps = i === L.length - 1 && !this.todo.length;
      this.r.copyTextureToTexture(t, this.t.texture, null, new THREE.Vector2(c.x - PAD, c.y - PAD));
      t.dispose();
    });
  }
}
