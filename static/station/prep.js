// Getting the station ready behind the ride. One graphics card draws both, and it takes one thing at a time: while it is
// busy with a large piece of the station, the carriage beside it stands still. So nothing here is large. Shaders are
// translated side by side on spare processors, and nobody touches one before it is finished. Pictures are drawn strip by
// strip. Models are carried over to the card a few at a time. And after every piece the card is free for the ride until
// it says that it is through.
import * as THREE from './vendor/three.js';

let R = null,
  gl = null;
export const open = (renderer) => {
  R = renderer;
  gl = R.getContext();
};
// ---------------------------------------------------------------- waiting
const later = (f, ms = 0) => (window.scheduler?.postTask ? scheduler.postTask(f, { delay: ms }) : setTimeout(f, ms));
// let the browser do whatever it has to do
export const breath = (ms = 0) => new Promise((r) => later(r, ms));
// Wait until the card has done all it was given; resolves with how many milliseconds that took. A page that nobody looks
// at has no ride to protect, and its clocks run slow.
export const gate = () =>
  new Promise((r) => {
    const t = performance.now(),
      f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0),
      through = () => (gl.deleteSync(f), r(performance.now() - t)),
      look = () => (document.hidden || performance.now() - t > 1500 || gl.getSyncParameter(f, gl.SYNC_STATUS) !== gl.UNSIGNALED ? through() : later(look, 1));
    if (!f) return r(0);
    gl.flush();
    later(look);
  });
// The pieces are cut so that each of them keeps the card for about this long. On a busy machine an answer takes its time
// even when there was nothing to do; that much is not the piece's fault, and smaller pieces would only make it worse.
const WANT = 4;
let idle = 1,
  asked = 0;
/* how the next piece should compare in size with this one, once the card is through with it */
const more = async () => {
  const ms = await gate();
  if (asked++ % 12 === 0) idle += ((await gate()) - idle) * 0.5;
  return Math.min(3, Math.max(0.4, WANT / Math.max(0.5, ms - idle)));
};

// ---------------------------------------------------------------- shaders
const program = (m) => R.properties.get(m).currentProgram;
// ask for the shaders of a scene, or of one mesh, as they will be used for drawing into t
export const early = (scene, cam, t) => {
  const was = R.getRenderTarget();
  R.setRenderTarget(t);
  const m = [...R.compile(scene, cam)];
  R.setRenderTarget(was);
  return m;
};
export const ready = async (list) => {
  for (const m of list) while (program(m) && !program(m).isReady()) await breath(4);
};

// ---------------------------------------------------------------- pictures the size of a whole surface
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null),
  flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
quad.frustumCulled = false;
export const ask = (m, t) => {
  quad.material = m;
  return early(quad, flat, t)[0];
};
// Draw m over all of t in strips. How high they are follows from how long the one before took.
export const strips = async (t, m) => {
  await ready([m]);
  const x = t.texture,
    w = t.width,
    h = t.height;
  let y = 0,
    n = Math.max(8, Math.ceil(h / 16));
  t.scissorTest = true;
  while (y < h) {
    n = Math.min(n, h - y);
    t.scissor.set(0, y, w, n);
    y += n;
    // the smaller versions once, when all of it is there
    x.mipmapsAutoUpdate = y >= h;
    quad.material = m;
    const was = R.getRenderTarget();
    R.setRenderTarget(t);
    R.render(quad, flat);
    R.setRenderTarget(was);
    n = Math.max(4, Math.ceil(h / 40), Math.round(n * (await more())));
  }
  t.scissorTest = false;
};

// ---------------------------------------------------------------- one thing after the other
let line = Promise.resolve();
// what has to be done before the station can be shown, in the order in which it is asked for
export const job = (name, f) => {
  let t;
  return (line = line
    .then(() => (t = performance.now()))
    .then(f)
    .catch((e) => console.error(name, e))
    .then(() => log.push([name, Math.round(t), Math.round(performance.now() - t)])));
};
// what took how long, for the bench
export const log = (window.__prep = []);
export const jobs = async () => {
  let l;
  do await (l = line);
  while (l !== line);
};

// ---------------------------------------------------------------- the light all round a place
// A cube whose smaller pictures are blurred for rougher and rougher surfaces, made one face at a time. three has a maker for
// these that does it all in one go; here its single draws are written down first and then done one by one.
export class Round {
  // `cube` is the sharp picture, if the caller draws it into a cube of its own
  constructor(size, cube = null) {
    const pm = (this.pm = new THREE.PMREMGenerator(R)),
      G = (this.G = pm._cubeMapGenerator);
    pm._setSize(size);
    this.out = pm._allocateTarget();
    R.initRenderTarget(this.out);
    this.texture = this.out.texture;
    this.from = pm._sourceTarget = cube || pm._getSourceTarget(true);
    this.list = [];
    G.render = (target, lod, m) => this.list.push({ target, lod, m, u: Object.fromEntries(Object.entries(m.uniforms).map(([k, v]) => [k, v.value])) });
    pm._applyPMREM(this.out);
    this.cams = G._cubeCamera;
    this.look(this.cams);
    this.box = G._boxMesh;
    this.want = [...new Set(this.list.map((l) => l.m))].flatMap((m) => {
      this.box.material = m;
      return early(this.box, this.cams.children[0], this.out);
    });
  }
  look(c) {
    c.updateMatrixWorld();
    if (c.coordinateSystem === R.coordinateSystem) return;
    c.coordinateSystem = R.coordinateSystem;
    c.updateCoordinateSystem();
  }
  face(target, i, lod, scene, cam) {
    const x = target.texture,
      was = R.getRenderTarget(),
      auto = x.mipmapsAutoUpdate;
    x.mipmapsAutoUpdate = i === 5;
    R.setRenderTarget(target, i, lod);
    R.render(scene, cam);
    R.setRenderTarget(was);
    x.mipmapsAutoUpdate = auto;
  }
  // the sharp picture: what the six cameras of `eyes` see of this scene
  async see(scene, eyes, around = (f) => f()) {
    this.look(eyes);
    for (let i = 0; i < 6; i++) {
      around(() => this.face(this.from, i, 0, scene, eyes.children[i]));
      await gate();
    }
  }
  async blur() {
    await ready(this.want);
    for (const { target, lod, m, u } of this.list) {
      const n = target.width >> lod;
      for (let i = 0; i < 6; i++) {
        for (const k in u) m.uniforms[k].value = u[k];
        this.box.material = m;
        target.viewport.set(0, 0, n, n);
        this.face(target, i, lod, this.box, this.cams.children[i]);
        target.viewport.set(0, 0, target.width, target.height);
        if (n > 32 || i === 5) await gate();
      }
    }
  }
}

// ---------------------------------------------------------------- the first time without the first time
// The first draw of anything is a slow one: its shader is made, its points and pictures travel to the card. So the first
// frame is played through with nobody drawing, to see what it would draw and how; then the shaders are asked for all
// together; and then everything is drawn once, a few things at a time, into a single pixel.
const ALONE = 30; // a layer that nothing else uses
const known = new WeakMap();
const shy = (o) => !!o && ((o.userData.shy && !o.visible) || shy(o.parent));
/* what f() would draw */
const watch = (f) => {
  const out = [],
    real = R.render;
  R.render = (scene, cam) => {
    const over = scene.overrideMaterial || null,
      list = [];
    if (scene.isScene)
      scene.traverse((o) => {
        // signs that have not stood up yet will; what is hidden on purpose says so
        if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite) || !o.layers.test(cam.layers) || shy(o)) return;
        list.push([o, over && o.material.allowOverride !== false ? over : o.material]);
      });
    else list.push([scene, scene.material]);
    out.push({ scene, cam, list, over, fog: scene.fog, t: R.getRenderTarget(), face: R.getActiveCubeFace() });
  };
  try {
    f();
  } finally {
    R.render = real;
  }
  return out;
};
const inside = (v, f) => {
  const was = R.getRenderTarget(),
    { scene } = v,
    { overrideMaterial: over, fog } = scene;
  R.setRenderTarget(v.t, v.face);
  scene.overrideMaterial = v.over;
  scene.fog = v.fog;
  try {
    return f();
  } finally {
    scene.overrideMaterial = over;
    scene.fog = fog;
    R.setRenderTarget(was);
  }
};
// a piece that kept the card much too long is worth knowing about
const slow = (what, t) => performance.now() - t > 20 && log.push([what, Math.round(t), Math.round(performance.now() - t)]);
export const rehearse = async (f, tell = () => {}) => {
  const V = watch(f),
    mats = new Set();
  let few = 1,
    sent = 0,
    busy = performance.now();
  // ---- shaders, all of them on their way before the first is waited for
  for (const v of V) {
    const L = v.list.filter(([o, m]) => {
      const k = known.get(o) || known.set(o, new Set()).get(o),
        key = m.uuid + v.scene.uuid + v.cam.layers.mask + (v.fog ? 'f' : '') + (v.t ? v.t.samples : 'x');
      return !k.has(key) && k.add(key);
    });
    // One the browser has kept from last time is not translated but unpacked, on the card's own thread, and there the ride
    // waits for it. So the next few go off when these are through; new ones answer at once and pile up as they should.
    for (const [o, m] of L) {
      const g = o.material === m ? o : Object.create(o, { material: { value: m } }),
        n = R.info.programs.length;
      inside(v, () => R.compile({ traverse: (f) => f(g), traverseVisible() {} }, v.cam, v.scene.isScene ? v.scene : undefined)).forEach((q) => mats.add(q));
      sent += R.info.programs.length - n;
      if (sent >= few) {
        const ms = performance.now();
        few = Math.min(6, Math.max(1, Math.round(few * (await more()))));
        slow('shader ' + (m.name || m.type), ms);
        sent = 0;
      } else if (performance.now() - busy > 6) await breath(), (busy = performance.now());
    }
    v.new = L;
  }
  let n = 0;
  for (const m of mats) {
    await ready([m]);
    tell((n++ / mats.size) * 0.5);
  }
  // ---- and one pixel of everything
  const all = V.reduce((s, v) => s + v.new.length, 0);
  let some = 3,
    done = 0;
  for (const v of V) {
    const { scene, cam, t } = v,
      L = v.new.map((l) => l[0]);
    for (let i = 0; i < L.length; ) {
      const now = L.slice(i, i + some),
        hid = [],
        cut = now.map((o) => o.frustumCulled),
        see = cam.layers.mask,
        auto = R.autoClear,
        port = t?.viewport.clone();
      i += now.length;
      done += now.length;
      R.autoClear = false;
      t?.viewport.set(0, 0, 1, 1);
      if (scene.isScene) {
        for (const o of now) {
          o.layers.enable(ALONE);
          o.frustumCulled = false;
          for (let p = o; p; p = p.parent) if (!p.visible) hid.push(p), (p.visible = true);
        }
        cam.layers.set(ALONE);
      } else scene.material = v.new[0][1];
      inside(v, () => R.render(scene, cam));
      if (scene.isScene) {
        cam.layers.mask = see;
        now.forEach((o, j) => {
          o.layers.disable(ALONE);
          o.frustumCulled = cut[j];
        });
        for (const o of hid) o.visible = false;
      }
      if (port) t.viewport.copy(port);
      R.autoClear = auto;
      const ms = performance.now();
      some = Math.min(400, Math.max(1, Math.round(some * (await more()))));
      slow('first ' + now.map((o) => o.material.name || o.material.type).join(), ms);
      tell(0.5 + (done / all) * 0.5);
    }
  }
};
/* lamps have to shine on that layer as well */
export const lamps = (scene) => scene.traverse((o) => o.isLight && o.layers.enable(ALONE));

// ---------------------------------------------------------------- large pictures
// A picture that comes from the server in columns, so that it can be unpacked beside everything else and carried over to
// the card a piece at a time: `file`-0.webp and so on, n of them side by side, w by h pixels together.
export const picture = (file, n, w, h, o = {}) => {
  const big = R.capabilities.maxTextureSize,
    k = Math.min(1, (o.most || 1e9) / w, big / w),
    W = Math.round((w / n) * k) * n,
    H = Math.round(h * k),
    t = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8, ...o.as }),
    x = t.texture,
    size = k < 1 ? { resizeWidth: W / n, resizeHeight: H, resizeQuality: 'high' } : {},
    parts = Array.from({ length: n }, async (_, i) => {
      const r = await fetch(new URL(`${file}-${i}.webp`, import.meta.url));
      if (!r.ok) throw new Error(`${file}-${i}: ${r.status}`);
      return createImageBitmap(await r.blob(), { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none', ...size });
    });
  parts.forEach((p) => p.catch(() => {}));
  R.initRenderTarget(t);
  job(file, async () => {
    for (let i = 0; i < n; i++) {
      const b = await parts[i],
        p = new THREE.Texture(b);
      p.flipY = false;
      p.generateMipmaps = false;
      p.minFilter = THREE.LinearFilter;
      p.colorSpace = x.colorSpace;
      x.generateMipmaps = i === n - 1;
      R.copyTextureToTexture(p, x, null, new THREE.Vector2((i * W) / n, 0));
      p.dispose();
      b.close();
      await gate();
    }
  });
  return x;
};
