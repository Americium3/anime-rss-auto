// A seaside stop at midday. Everything on screen is geometry, light and wind.
import * as THREE from './vendor/three.js';
import { fonts } from './type.js';
import { Q, quality, setup, surf, dress, shared, part } from './kit.js';
import { SUN, NOISE, sunSetup, skySetup } from './light.js';
import { hills, clouds } from './far.js';
await fonts;
let seed = 20;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  rr = (a, b) => a + rnd() * (b - a),
  ss = (a, b, x) => {
    x = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };
const STILL = Q.has('t'),
  CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const CROP = Q.get('crop')?.split(',').map(Number);
const HY = 330,
  EYE = 3.6,
  F = 450 / Math.tan((27.5 * Math.PI) / 180);

// The layout is 900 units tall and at least 1440 wide; whatever the window has beyond that becomes more sky and more
// water. `L` is the live measurement. The constants below it are the window the station was built for: a later resize
// moves the camera and whatever is pinned to an edge, it does not rebuild the quay.
// An upright window keeps the full height and shows a part of the width: `WALK` is set, `FW` is the whole layout in
// pixels and `PAN` the left edge of the part in view (walk.js moves it). `IL` and `IR` are what a phone's notch takes
// away at the sides.
export const L = {};
const inset = (k, i) => +(Q.get('in')?.split(',')[i] ?? (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--in-' + k)) || 0));
export const measure = () => {
  const W = innerWidth,
    H = innerHeight,
    WALK = H > W * 0.87,
    [t, r, b, l] = ['t', 'r', 'b', 'l'].map(inset),
    S = WALK ? Math.min((H - t - b) / 900, W / 420) : Math.min((H - b * 0.5) / 900, (W - l - r) / 1440),
    LW = WALK ? Math.max(1440, L.LW0 || 0) : W / S,
    LH = H / S,
    OY = WALK ? t / S + (LH - 900 - (t + b) / S) * 0.42 : (LH - 900) * 0.42;
  L.LW0 ||= LW;
  return Object.assign(L, { W, H, S, LW, LH, OY, WALK, FW: LW * S, IL: l / S, IR: r / S, PAN: L.PAN || 0, VX: 896 + Math.max(0, LW - 1440) * 0.5 });
};
// called with L after every resize, by whatever has to follow an edge of the window
export const fits = [];
const { W, H, S, LW, LH, OY, VX } = measure(),
  WIDE = Math.min(1, Math.max(0, (LW - 1440) / 640));
const renderer = new THREE.WebGLRenderer({
  antialias: false,
  preserveDrawingBuffer: STILL,
  powerPreference: 'high-performance',
});
const QL = quality(renderer),
  // a phone has far more pixels than it can shade sixty times a second
  DPR = +Q.get('dpr') || Math.min(devicePixelRatio, QL.dpr, QL.name === 'phone' ? Math.sqrt(1.5e6 / (W * H)) : 9);
document.body.dataset.quality = QL.name;
renderer.setPixelRatio(DPR);
renderer.setSize(W, H);
document.getElementById('stage').append(renderer.domElement);
setup(renderer, QL);
sunSetup(renderer, QL);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#a8d8fb', 30, 330);
export const eye = new THREE.Vector3(0, EYE, 0);
const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
cam.position.set(0, EYE, 0);
// k = 0 looks straight ahead, k = 1 puts the vanishing point where the layout wants it
const look = (k = 1) => {
  cam.fov = (2 * Math.atan(L.LH / 2 / F) * 180) / Math.PI;
  cam.aspect = L.FW / L.H;
  const x = (L.FW - L.W) * 0.5 * (1 - k) + ((L.LW / 2 - L.VX) * L.S + L.PAN) * k,
    y = (L.LH / 2 - HY - L.OY) * L.S * k;
  // ?crop=x,y,w,h draws one piece of the window over the whole of it, to look at a surface closely
  if (CROP) cam.setViewOffset(L.FW, L.H, x + CROP[0], y + CROP[1], CROP[2], CROP[3]);
  else cam.setViewOffset(L.FW, L.H, x, y, L.W, L.H);
};
look();
cam.updateMatrixWorld();
cam.layers.enable(2);
const at = (px, py, d) => new THREE.Vector3(((px - VX) / F) * d, EYE + ((HY - py) / F) * d, -d),
  col = (c) => new THREE.Color(c);
const time = shared.uTime;
time.value = +(Q.get('t') || 0);
const tex = (w, h, f, o = {}) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  f(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return Object.assign(t, o);
};
// a plain matt colour under the station's light
const lam = (c, o = {}) => dress(new THREE.MeshStandardMaterial({ color: c, roughness: 0.78, ...o }));
const mesh = (g, m, x = 0, y = 0, z = 0, p = scene, cast = 1) => {
  const q = new THREE.Mesh(g, m);
  q.position.set(x, y, z);
  if (cast) q.layers.enable(3);
  if (!m.transparent) q.layers.enable(5);
  p.add(q);
  return q;
};
const box = (w, h, d, m, x, y, z, p, cast) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z, p, cast);

const maps = { hills: hills(renderer, QL), clouds: clouds(renderer, QL) };
const { sky, sun } = skySetup(renderer, scene, maps, time, EYE);

// ---- painted surfaces
const speck = (x, w, h, n, cs, a, b) => {
  for (let i = 0; i < n; i++) {
    x.fillStyle = cs[i % cs.length];
    x.beginPath();
    x.ellipse(rnd() * w, rnd() * h, a + rnd() * b, (a + rnd() * b) * 0.6, rnd() * 3, 0, 7);
    x.fill();
  }
};
const concrete = tex(1024, 1024, (x, w, h) => {
  x.fillStyle = '#f4f1ea';
  x.fillRect(0, 0, w, h);
  speck(x, w, h, 900, ['rgba(255,250,240,.20)', 'rgba(150,156,190,.10)', 'rgba(190,176,190,.12)'], 10, 60);
  speck(x, w, h, 5000, ['rgba(120,120,160,.16)', 'rgba(255,255,255,.30)'], 0.8, 2);
  x.strokeStyle = 'rgba(110,108,150,.35)';
  x.lineWidth = 2;
  for (let i = 0; i < 9; i++) {
    x.beginPath();
    let a = rnd() * w,
      b = rnd() * h;
    x.moveTo(a, b);
    for (let k = 0; k < 9; k++) x.lineTo((a += rr(-46, 46)), (b += rr(-30, 46)));
    x.stroke();
  }
});
const rep = (t, a, b) => {
  const q = t.clone();
  q.repeat.set(a, b);
  q.needsUpdate = true;
  return q;
};

// ---- the quay: water step, middle step, platform
const LV = [0, 1.01, 2.59],
  PX1 = 5.6,
  RX = -7.3 - WIDE * 0.8,
  PX0 = RX + 1.64,
  ROW = 0.94 + WIDE * 0.2,
  Q2 = (-(370 * ROW + 60 * Math.min(1, ROW + 0.02)) / F) * 8.6 - 0.45,
  Q1 = (-(352 * ROW + 80) / F) * 5.8 - 0.55;
// ---- land: a spit for the poles on the left, a flower bank on the right
const IX = RX - 7.2,
  ground = (x, z) => {
    const n = Math.sin(x * 0.9 + z * 0.31) * 0.1 + Math.sin(x * 0.37 - z * 0.53) * 0.14,
      l = ss(1.15, 0.72, Math.hypot((x - IX) / 5.6, (z + 14.5) / 6.4) + Math.sin(x * 1.3 + z) * 0.05) * 1.0,
      r = ss(5.3, 7.4, x + Math.sin(z * 0.6) * 0.25) * ss(-3.6, -5.6, z);
    return -0.75 + l * (1.45 + n) + r * (1.05 + n + 1.95 * ss(-6, -13, z) * ss(5.6, 8.6, x));
  };
{
  const g = new THREE.PlaneGeometry(90, 110, 260, 300);
  g.rotateX(-Math.PI / 2);
  g.translate(8, 0, -57);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, ground(p.getX(i), p.getZ(i)));
  g.computeVertexNormals();
  // turf, turning to wet sand where the bay reaches it
  const m = surf('turf', { wet: 1, dirt: 0.2 }),
    q = mesh(g, m, 0, 0, 0, scene, 0);
  q.layers.enable(4);
}

// ---- the line: a stone causeway beside the platform, then a long bend out over the bay
const LS = 39,
  LR = 40,
  LA = 1.16,
  TOP = 0.98,
  RAIL = 1.23,
  rail = (s) => {
    if (s < LS) return { x: RX, z: 12 - s, h: 0 };
    const a = Math.min(LA, (s - LS) / LR),
      k = Math.max(0, s - LS - LA * LR);
    return { x: RX - LR * (1 - Math.cos(a)) - Math.sin(a) * k, z: 12 - LS - LR * Math.sin(a) - Math.cos(a) * k, h: a };
  };
const beside = (s, l, y = 0) => {
    const p = rail(s);
    return new THREE.Vector3(p.x + Math.cos(p.h) * l, y, p.z - Math.sin(p.h) * l);
  },
  STEPS = (() => {
    const r = [];
    for (let s = 0; s < 420; s += s < LS ? 1.5 : s < 90 ? 1 : 6) r.push(s);
    return r;
  })();
const dry = (x, z) =>
  (x > Q2 - 0.1 && x < PX1 + 0.1 && z < -7.45) ||
  (x > PX0 - 0.1 && z < -10.9) ||
  (z > -28
    ? x > RX - 4.7 && x < RX + 1.6
    : STEPS.some((s) => {
        const p = rail(s);
        return s > LS - 2 && s < 150 && Math.hypot(p.x - 1.5 * Math.cos(p.h) - x, p.z + 1.5 * Math.sin(p.h) - z) < 3.6;
      })) ||
  ground(x, z) > -0.05;

// whatever touches the water leaves its mark here: x, z, when, how hard; water.js drops it into the ripples
const rings = Array.from({ length: 14 }, () => new THREE.Vector4(0, 0, -99, 0));

export {
  THREE,
  scene,
  cam,
  renderer,
  at,
  col,
  tex,
  lam,
  dress,
  part,
  shared,
  mesh,
  box,
  rep,
  ground,
  time,
  SUN,
  NOISE,
  rnd,
  rr,
  ss,
  IX,
  LV,
  PX0,
  PX1,
  RX,
  Q1,
  Q2,
  ROW,
  WIDE,
  LH,
  OY,
  rail,
  beside,
  dry,
  TOP,
  RAIL,
  concrete,
  speck,
  F,
  VX,
  HY,
  EYE,
  LW,
  S,
  W,
  H,
  DPR,
  Q,
  STILL,
  CALM,
  look,
  rings,
  sun,
  sky,
  QL,
};
