// What can be seen. The station stands still and so does whoever looks at it, so most of its ten million triangles are
// hidden behind others, turned away or beside the window, frame after frame. Which ones is worked out once, a few
// milliseconds at a time, for each of the three looks a frame takes: straight ahead, up from below for the mirror in the
// water, and down at the bed of the bay. What is left out changes no pixel: a thing goes only if it could not be seen from
// anywhere the viewer goes while the page is in use, with room to spare for the wind.
import * as M from './main.js';
import { RIGS, wall } from './rig.js';
import { pass, raw } from './kit.js';
import { early, ask, ready, gate } from './prep.js';
const { THREE, scene, cam, renderer, L, Q, STILL } = M;

const CHUNK = 64, // triangles that are judged together
  OFF = Q.has('all');
export const MAIN = 0,
  MIRROR = 1,
  BED = 2;
const LAYERS = [0b100111, 0b1, 0b10000]; // which layers each look takes in (the first pass goes with the main one)

// ---------------------------------------------------------------- what there is
const items = [];
const ball = new THREE.Vector3();
// the middle and the radius of every CHUNK triangles; own(i): a number that must be the same throughout a chunk
const chunks = (P, I, own) => {
  const S = [],
    at = [];
  for (let i = 0; i < I.length; ) {
    let e = Math.min(I.length, i + CHUNK * 3);
    if (own) {
      const k = own[I[i]];
      let j = i + 3;
      while (j < e && own[I[j]] === k) j += 3;
      e = j;
    }
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let j = i; j < e; j++) {
      const k = I[j] * 3,
        x = P[k], y = P[k + 1], z = P[k + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    S.push((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2);
    at.push(i);
    i = e;
  }
  at.push(I.length);
  return { S: new Float32Array(S), at: new Uint32Array(at) };
};
const both = (m) => m.side !== THREE.FrontSide;
export function* gather() {
  scene.updateMatrixWorld();
  const list = [];
  scene.traverse((q) => q.isMesh && list.push(q));
  for (const q of list) {
    const g = q.geometry,
      m = q.material,
      it = { q, full: g, sets: [], mask: q.layers.mask };
    if (!(it.mask & (LAYERS[0] | LAYERS[2]))) continue;
    g.boundingSphere || (g.attributes.position && g.computeBoundingSphere());
    if (q.isInstancedMesh) {
      if ((g.index || g.attributes.position).count * q.count > 9000) it.kind = 'many';
      it.im = q.instanceMatrix;
      it.ic = q.instanceColor;
      it.n = q.count;
    } else if (g.isInstancedBufferGeometry) {
      if (q.userData.reach) it.kind = 'sown';
      it.n = g.instanceCount;
    } else if (g.attributes.pi && g.index) {
      const r = RIGS.find((r) => r.meshes.has(q));
      if (r) Object.assign(it, { kind: 'rig', r }, chunks(g.attributes.position.array, g.index.array, g.attributes.pi.array));
    } else if (g.index && g.index.count > 900 && !m.isShaderMaterial && (q.parent === scene || q.userData.still)) {
      q.matrixWorld.elements.every((v, i) => v === (i % 5 ? 0 : 1)) && Object.assign(it, { kind: 'still' }, chunks(g.attributes.position.array, g.index.array));
    }
    if (it.kind) items.push(it);
    yield;
  }
}

// ---------------------------------------------------------------- a look at it
// How far away the nearest solid thing is that never moves, for every few pixels the farthest of them: what lies behind
// that all over its own outline is hidden.
const CELL = 8;
const FAR = `precision highp float;uniform highp sampler2D z;uniform vec2 k;out vec4 o;void main(){ivec2 a=ivec2(gl_FragCoord.xy)*${CELL},s=textureSize(z,0);float d=0.;for(int y=0;y<${CELL};y++)for(int x=0;x<${CELL};x++){ivec2 q=a+ivec2(x,y);d=max(d,q.x<s.x&&q.y<s.y?texelFetch(z,q,0).r:0.);}o=vec4(d>.999999?1e9:k.x/(k.y-d),0.,0.,1.);}`;
const farM = raw(FAR, { z: { value: null }, k: { value: new THREE.Vector2() } }),
  shape = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
const farthest = async (c, w, h) => {
  const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType),
    t = new THREE.WebGLRenderTarget(w, h, { depthTexture: depth, format: THREE.RedFormat, type: THREE.UnsignedByteType }),
    a = Math.ceil(w / CELL),
    b = Math.ceil(h / CELL),
    o = new THREE.WebGLRenderTarget(a, b, { depthBuffer: false, format: THREE.RGBAFormat, type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
    n = c.near,
    f = c.far,
    // depth back to metres: d = f/(f-n) - f n/(f-n)/z
    S = new THREE.Scene(),
    q = new THREE.Mesh(wall.geometry, shape);
  S.add(q);
  q.frustumCulled = false;
  await ready([...early(S, c, t), ask(farM, o)]);
  farM.uniforms.z.value = depth;
  farM.uniforms.k.value.set((f * n) / (f - n), f / (f - n));
  renderer.setRenderTarget(t);
  const auto = renderer.autoClear;
  renderer.autoClear = true;
  renderer.render(S, c);
  renderer.autoClear = auto;
  renderer.setRenderTarget(null);
  pass(o, farM);
  await gate();
  const D = new Float32Array(a * b * 4);
  if (STILL) renderer.readRenderTargetPixels(o, 0, 0, a, b, D);
  else await renderer.readRenderTargetPixelsAsync(o, 0, 0, a, b, D);
  let l = { w: a, h: b, d: new Float32Array(a * b) };
  for (let i = 0; i < a * b; i++) l.d[i] = D[i * 4];
  const out = [l];
  while (l.w > 1 || l.h > 1) {
    const w2 = (l.w + 1) >> 1,
      h2 = (l.h + 1) >> 1,
      e = new Float32Array(w2 * h2);
    for (let y = 0; y < l.h; y++)
      for (let x = 0; x < l.w; x++) {
        const i = (x >> 1) + (y >> 1) * w2,
          v = l.d[x + y * l.w];
        if (v > e[i]) e[i] = v;
      }
    out.push((l = { w: w2, h: h2, d: e }));
  }
  t.dispose();
  depth.dispose();
  o.dispose();
  return { px: w, py: h, l: out };
};
// one eye: what is inside its window, above or below the water, and not behind something
const eyeOf = (c, up, hz) => {
  c.updateMatrixWorld();
  const e = new THREE.Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse).elements,
    p = [
      [e[3] + e[0], e[7] + e[4], e[11] + e[8], e[15] + e[12]],
      [e[3] - e[0], e[7] - e[4], e[11] - e[8], e[15] - e[12]],
      [e[3] + e[1], e[7] + e[5], e[11] + e[9], e[15] + e[13]],
      [e[3] - e[1], e[7] - e[5], e[11] - e[9], e[15] - e[13]],
      [e[3], e[7], e[11], e[15]],
    ].map((v) => {
      const l = Math.hypot(v[0], v[1], v[2]);
      return v.map((x) => x / l);
    }),
    [a, b, d, f, n] = p,
    sx = Math.abs(c.projectionMatrix.elements[0]),
    sy = Math.abs(c.projectionMatrix.elements[5]);
  return {
    x: c.matrixWorld.elements[12],
    y: c.matrixWorld.elements[13] * (up > 0 ? -1 : 1),
    z: c.matrixWorld.elements[14],
    see(x, y, z, r) {
      if (up > 0 ? y + r < -0.02 : up < 0 && y - r > 0.05) return false;
      // seen in the mirror is what this eye would see if the station stood on its head
      if (up > 0) y = -y;
      if (a[0] * x + a[1] * y + a[2] * z + a[3] < -r || b[0] * x + b[1] * y + b[2] * z + b[3] < -r || d[0] * x + d[1] * y + d[2] * z + d[3] < -r || f[0] * x + f[1] * y + f[2] * z + f[3] < -r || n[0] * x + n[1] * y + n[2] * z + n[3] < -r) return false;
      if (!hz) return true;
      const w = e[3] * x + e[7] * y + e[11] * z + e[15];
      if (w < r * 3 + 0.3) return true;
      const cx = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w * 0.5 + 0.5) * hz.px,
        cy = ((e[1] * x + e[5] * y + e[9] * z + e[13]) / w * 0.5 + 0.5) * hz.py,
        rx = (r * sx * 0.56 * hz.px) / (w - r) + 1.5,
        ry = (r * sy * 0.56 * hz.py) / (w - r) + 1.5;
      let k = 0,
        s = CELL;
      while (k < hz.l.length - 1 && Math.max(rx, ry) * 2 > s * 4) {
        k++;
        s *= 2;
      }
      const l = hz.l[k],
        x0 = Math.max(0, Math.floor((cx - rx) / s)),
        x1 = Math.min(l.w - 1, Math.floor((cx + rx) / s)),
        y0 = Math.max(0, Math.floor((cy - ry) / s)),
        y1 = Math.min(l.h - 1, Math.floor((cy + ry) / s)),
        near = w - r - 0.03;
      for (let j = y0; j <= y1; j++) for (let i = x0; i <= x1; i++) if (l.d[i + j * l.w] > near) return true;
      return false;
    },
  };
};

// ---------------------------------------------------------------- what is left of a thing
const pick = (A, on, n) => {
  const k = A.itemSize,
    B = new A.array.constructor(n * k);
  let o = 0;
  for (let i = 0; i < on.length; i++) if (on[i]) for (let j = 0; j < k; j++) B[o++] = A.array[i * k + j];
  const r = new THREE.InstancedBufferAttribute(B, k, A.normalized);
  return r;
};
const share = (g, like) => {
  const v = like || (g.isInstancedBufferGeometry ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry());
  for (const k in g.attributes) if (!g.attributes[k].isInstancedBufferAttribute) v.attributes[k] = g.attributes[k];
  v.boundingSphere = g.boundingSphere;
  return v;
};
// grow: how much larger than it is a thing is taken to be, for whatever moves a little. slack: how far a face may be turned
// away and still count.
function* thin(it, eyes, grow, slack, old) {
  const { q, full: g, kind } = it,
    see = (x, y, z, r) => eyes.some((e) => e.see(x, y, z, r));
  if (kind === 'many' || kind === 'sown') {
    const on = new Uint8Array(it.n);
    let n = 0;
    if (kind === 'many') {
      const m = it.im.array,
        w = q.matrixWorld,
        { center: c, radius: r } = g.boundingSphere;
      for (let i = 0; i < it.n; i++) {
        const o = i * 16;
        ball.set(m[o] * c.x + m[o + 4] * c.y + m[o + 8] * c.z + m[o + 12], m[o + 1] * c.x + m[o + 5] * c.y + m[o + 9] * c.z + m[o + 13], m[o + 2] * c.x + m[o + 6] * c.y + m[o + 10] * c.z + m[o + 14]).applyMatrix4(w);
        const s = Math.sqrt(Math.max(m[o] ** 2 + m[o + 1] ** 2 + m[o + 2] ** 2, m[o + 4] ** 2 + m[o + 5] ** 2 + m[o + 6] ** 2, m[o + 8] ** 2 + m[o + 9] ** 2 + m[o + 10] ** 2));
        if (see(ball.x, ball.y, ball.z, r * s + grow + (q.material.isShaderMaterial ? 0.12 : 0))) n += on[i] = 1;
        if (i % 2000 === 1999) yield;
      }
    } else {
      const a = g.attributes.a.array,
        f = q.userData.reach;
      for (let i = 0; i < it.n; i++) {
        const [up, r] = f(i);
        if (see(a[i * 4], a[i * 4 + 1] + up, a[i * 4 + 2], r + grow)) n += on[i] = 1;
        if (i % 2000 === 1999) yield;
      }
    }
    if (n === it.n) return null;
    const v = share(g);
    v.index = g.index;
    for (const k in g.attributes) if (g.attributes[k].isInstancedBufferAttribute) v.attributes[k] = pick(g.attributes[k], on, Math.max(1, n));
    if (kind === 'sown') v.instanceCount = n;
    return { g: v, n, im: it.im && pick(it.im, on, Math.max(1, n)), ic: it.ic && pick(it.ic, on, Math.max(1, n)) };
  }
  // triangles, one by one, of the chunks that are in view
  const P = g.attributes.position.array,
    I = g.index.array,
    { S, at } = it,
    out = new Uint32Array(I.length),
    two = both(q.material);
  let o = 0;
  const R = kind === 'rig' && it.r.look,
    pi = R && g.attributes.pi.array,
    E = eyes.map((e) => [e.x, e.y, e.z]),
    v = new THREE.Vector3(),
    inv = new THREE.Matrix4();
  let node = -1,
    here = true,
    from = E,
    flip = 1,
    grown = 1;
  for (let c = 0; c < at.length - 1; c++) {
    if (c % 400 === 399) yield;
    let x = S[c * 4],
      y = S[c * 4 + 1],
      z = S[c * 4 + 2],
      r = S[c * 4 + 3];
    if (R) {
      const k = pi[I[at[c]]],
        d = k * 16;
      if (k !== node) {
        node = k;
        here = !!(R[d] || R[d + 1] || R[d + 2]);
        if (here) {
          inv.set(R[d], R[d + 1], R[d + 2], R[d + 3], R[d + 4], R[d + 5], R[d + 6], R[d + 7], R[d + 8], R[d + 9], R[d + 10], R[d + 11], 0, 0, 0, 1);
          flip = inv.determinant() < 0 ? -1 : 1;
          grown = Math.sqrt(Math.max(R[d] ** 2 + R[d + 4] ** 2 + R[d + 8] ** 2, R[d + 1] ** 2 + R[d + 5] ** 2 + R[d + 9] ** 2, R[d + 2] ** 2 + R[d + 6] ** 2 + R[d + 10] ** 2));
          inv.invert();
          from = E.map((e) => v.set(...e).applyMatrix4(inv).toArray());
        }
      }
      if (!here) continue;
      const X = R[d] * x + R[d + 1] * y + R[d + 2] * z + R[d + 3],
        Y = R[d + 4] * x + R[d + 5] * y + R[d + 6] * z + R[d + 7];
      z = R[d + 8] * x + R[d + 9] * y + R[d + 10] * z + R[d + 11];
      x = X;
      y = Y;
      r *= grown;
    }
    if (!see(x, y, z, r + grow)) continue;
    if (two) {
      for (let j = at[c]; j < at[c + 1]; j++) out[o++] = I[j];
      continue;
    }
    for (let j = at[c]; j < at[c + 1]; j += 3) {
      const a = I[j] * 3,
        b = I[j + 1] * 3,
        e = I[j + 2] * 3,
        ax = P[a], ay = P[a + 1], az = P[a + 2],
        ux = P[b] - ax, uy = P[b + 1] - ay, uz = P[b + 2] - az,
        wx = P[e] - ax, wy = P[e + 1] - ay, wz = P[e + 2] - az,
        nx = (uy * wz - uz * wy) * flip, ny = (uz * wx - ux * wz) * flip, nz = (ux * wy - uy * wx) * flip,
        l = Math.sqrt(nx * nx + ny * ny + nz * nz) * slack;
      for (const f of from) {
        const dx = f[0] - ax, dy = f[1] - ay, dz = f[2] - az;
        if (nx * dx + ny * dy + nz * dz > -l * Math.sqrt(dx * dx + dy * dy + dz * dz)) {
          out[o++] = I[j];
          out[o++] = I[j + 1];
          out[o++] = I[j + 2];
          break;
        }
      }
    }
  }
  // The same buffer is filled again when a rig has moved: throwing a geometry away would take the shared points with it.
  const w = share(g, old?.g);
  if (old && old.g.index.array.length >= o) {
    old.g.index.array.set(out.subarray(0, o));
    old.g.index.clearUpdateRanges();
    old.g.index.addUpdateRange(0, o);
    old.g.index.needsUpdate = true;
  } else {
    const room = new Uint32Array(kind === 'rig' ? Math.min(I.length, Math.ceil(o * 1.3) + 300) : o);
    room.set(out.subarray(0, o));
    w.setIndex(new THREE.BufferAttribute(room, 1));
    if (kind === 'rig') w.index.setUsage(THREE.DynamicDrawUsage);
  }
  w.setDrawRange(0, o);
  return { g: w, n: o };
}

// ---------------------------------------------------------------- putting it on
// `state`: nothing yet, the way in, or the place where one stands in the end
let state = 0;
export const use = (view) => {
  if (!state) return;
  for (const it of items) {
    const w = view === null || (it.r && it.r.loose) ? null : it.sets[state === 1 ? 3 + view : view],
      q = it.q;
    q.geometry = w ? w.g : it.full;
    if (it.kind === 'many') {
      q.instanceMatrix = w ? w.im : it.im;
      q.count = w ? w.n : it.n;
      if (it.ic) q.instanceColor = w ? w.ic : it.ic;
    }
  }
};
const nap = () => new Promise((r) => setTimeout(r)),
  // a few milliseconds of it at a time
  cook = async (g) => {
    let t = performance.now();
    for (;;) {
      const { done, value } = g.next();
      if (done) return value;
      if (!STILL && performance.now() - t > 3) {
        await nap();
        t = performance.now();
      }
    }
  };
let eyes = null,
  run = 0;
const LOOKS = [MAIN, MIRROR, BED];
/* k = 1: on the way in, seen from every one of these cameras; k = 2: from where one stands, and wherever one leans from there */
export const survey = async (k, cams) => {
  if (OFF) return;
  const me = ++run,
    walk = L.WALK;
  use(null);
  if (state >= k) state = 0;
  if (!items.length) await cook(gather());
  const hz = [];
  if (k === 2 && wall && !walk && !Q.has('crop')) for (const c of cams) hz.push(await farthest(c, Math.round(L.W), Math.round(L.H)));
  if (me !== run) return;
  const E = [cams.map((c, i) => eyeOf(c, 0, hz[i])), cams.map((c) => eyeOf(c, 1)), cams.map((c, i) => eyeOf(c, -1, hz[i]))];
  if (k === 2) eyes = E;
  for (const it of items) {
    if (it.r && k === 1) continue;
    if (it.r) settle(it.r);
    for (const v of LOOKS) {
      if (!(it.mask & LAYERS[v])) continue;
      const w = await cook(thin(it, E[v], v === BED ? 0.35 : 0.04, it.r ? 0.07 : 0.01));
      if (me !== run) return;
      it.sets[k === 1 ? 3 + v : v] = w;
    }
  }
  state = k;
};
// What hangs on a rig may move. As long as it stays within a finger's breadth of where it was looked at, that look holds;
// if not, all of it is drawn until it has come to rest somewhere, and then it is looked at again.
const NEAR = 0.012;
const settle = (r) => {
  r.held = r.look = r.data.slice();
  r.loose = r.stale = false;
};
let busy = false;
export const watch = (now) => {
  if (state !== 2) return;
  for (const r of RIGS) {
    if (!r.held) continue;
    if (!r.strayed(r.held, NEAR)) {
      r.loose = r.stale;
      continue;
    }
    r.loose = r.stale = true;
    if (!r.last || r.strayed(r.last, NEAR * 0.5)) {
      r.last = r.data.slice();
      r.since = now;
    } else if (!busy && now - r.since > 700) again(r);
  }
};
const again = async (r) => {
  busy = true;
  const me = run,
    at = (r.look = r.data.slice()),
    L = items.filter((it) => it.r === r);
  for (const it of L)
    for (const v of LOOKS) {
      if (!(it.mask & LAYERS[v])) continue;
      const w = await cook(thin(it, eyes[v], v === BED ? 0.35 : 0.04, 0.07, it.sets[v]));
      if (me !== run) return (busy = false);
      it.sets[v] = w;
    }
  r.held = at;
  r.stale = false;
  busy = false;
};
export const lost = () => {
  use(null);
  state = 0;
  run++;
};
export const told = () => ({ state, items: items.map((it) => ({ kind: it.kind, n: it.kind === 'many' || it.kind === 'sown' ? it.n : it.full.index.count / 3, sets: it.sets.map((s) => s && (it.kind === 'many' || it.kind === 'sown' ? s.n : s.n / 3)), loose: it.r?.loose })) });
