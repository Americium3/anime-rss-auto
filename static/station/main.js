// A seaside stop at midday. Everything on screen is geometry, light and wind; the sky and the far hills are baked strips.
import * as THREE from './vendor/three.js';
import { Reflector } from './vendor/three.js';
import { fonts } from './type.js';
const Q = new URLSearchParams(location.search);
const { file } = window.__load;
await fonts;
let seed = 20;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  rr = (a, b) => a + rnd() * (b - a),
  ss = (a, b, x) => {
    x = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };
const DPR = Math.min(devicePixelRatio, +(Q.get('dpr') || 2)),
  STILL = Q.has('t'),
  CALM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const HY = 330,
  EYE = 3.6,
  F = 450 / Math.tan((27.5 * Math.PI) / 180);

// The layout is 900 units tall and at least 1440 wide; whatever the window has beyond that becomes more sky and more
// water. `L` is the live measurement. The constants below it are the window the station was built for: a later resize
// moves the camera and whatever is pinned to an edge, it does not rebuild the quay.
export const L = {};
export const measure = () => {
  const W = innerWidth,
    H = innerHeight,
    S = Math.min(H / 900, W / 1440),
    LW = W / S,
    LH = H / S;
  return Object.assign(L, { W, H, S, LW, LH, OY: (LH - 900) * 0.42, VX: 896 + Math.max(0, LW - 1440) * 0.5 });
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
renderer.setPixelRatio(DPR);
renderer.setSize(W, H);
document.getElementById('stage').append(renderer.domElement);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#a8d8fb', 30, 330);
export const eye = new THREE.Vector3(0, EYE, 0);
const cam = new THREE.PerspectiveCamera((2 * Math.atan(LH / 2 / F) * 180) / Math.PI, W / H, 0.1, 2000);
cam.position.set(0, EYE, 0);
// k = 0 looks straight ahead, k = 1 puts the vanishing point where the layout wants it
const look = (k = 1) => {
  cam.fov = (2 * Math.atan(L.LH / 2 / F) * 180) / Math.PI;
  cam.aspect = L.W / L.H;
  cam.setViewOffset(L.W, L.H, (L.LW / 2 - L.VX) * L.S * k, (L.LH / 2 - HY - L.OY) * L.S * k, L.W, L.H);
};
look();
cam.updateMatrixWorld();
const at = (px, py, d) => new THREE.Vector3(((px - VX) / F) * d, EYE + ((HY - py) / F) * d, -d),
  col = (c) => new THREE.Color(c);
const time = { value: +(Q.get('t') || 0) },
  SUN = new THREE.Vector3(-0.6, 0.74, 0.36).normalize();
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
const load = async (u, srgb = 1) => {
  const src = await file(u);
  return new Promise((r, j) =>
    new THREE.TextureLoader().load(
      src,
      (t) => {
        if (srgb) t.colorSpace = THREE.SRGBColorSpace;
        t.anisotropy = 8;
        r(t);
      },
      0,
      j,
    ),
  );
};
const lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, ...o });
const mesh = (g, m, x = 0, y = 0, z = 0, p = scene, cast = 1) => {
  const q = new THREE.Mesh(g, m);
  q.position.set(x, y, z);
  q.castShadow = !!cast;
  q.receiveShadow = true;
  p.add(q);
  return q;
};
const box = (w, h, d, m, x, y, z, p, cast) => mesh(new THREE.BoxGeometry(w, h, d), m, x, y, z, p, cast);
const NOISE = `float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}`;

// ---- light: high sun over the left shoulder, blue sky filling the shade
scene.add(new THREE.HemisphereLight('#a9ccff', '#e9cfd6', 1.85));
const sun = new THREE.DirectionalLight('#fff2dc', 2.55);
sun.position
  .copy(SUN)
  .multiplyScalar(60)
  .add(new THREE.Vector3(1, 0, -16));
sun.target.position.set(1, 0, -16);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -26, right: 22, top: 22, bottom: -16, near: 10, far: 110 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.03;
sun.shadow.radius = 2.5;
scene.add(sun, sun.target);
{
  const f = new THREE.DirectionalLight('#fff0e0', 0.85);
  f.position.set(-0.1, 0.25, 1);
  scene.add(f);
}

// ---- sky
const [c0, c1, hills] = await Promise.all([load('cloud0.webp'), load('cloud1.webp'), load('hills.webp')]);
for (const t of [c0, c1, hills]) t.wrapS = THREE.RepeatWrapping;
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  depthWrite: false,
  depthTest: false,
  uniforms: { t: time, c0: { value: c0 }, c1: { value: c1 }, hl: { value: hills } },
  vertexShader:
    'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `precision highp float;varying vec3 d;uniform float t;uniform sampler2D c0,c1,hl;${NOISE}
 vec3 L(vec3 c){return pow(c,vec3(2.2));}
 float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
 vec4 tap(sampler2D s,vec2 u,float k,float ph){vec2 f=vec2(vn(u*vec2(38.,16.)+7.)-.5,vn(u*vec2(38.,16.)+31.)-.5)*k;float a=fract(ph),b=fract(ph+.5);vec2 g=vec2(.02);vec4 A=textureGrad(s,u+f*(a-.5),dFdx(u),dFdy(u)),B=textureGrad(s,u+f*(b-.5),dFdx(u),dFdy(u));float w=abs(1.-2.*a);A=mix(A,B,w);float l=dot(A.rgb,vec3(.3,.5,.2));A.rgb=mix(vec3(.36,.60,.92),mix(vec3(.66,.82,.99),vec3(1.05,1.03,1.02),smoothstep(.56,.98,l)),smoothstep(.10,.62,l));A.rgb*=A.a;return A;}
 void main(){vec3 n=normalize(d);float th=atan(n.x,-n.z),v=n.y/length(n.xz);float e=clamp(v,0.,2.);vec3 c=mix(L(vec3(.80,.95,1.)),L(vec3(.47,.80,1.)),smoothstep(0.,.17,e));c=mix(c,L(vec3(.20,.60,.98)),smoothstep(.10,.46,e));c=mix(c,L(vec3(.09,.42,.90)),smoothstep(.38,1.15,e));
  float x=th/6.2831853+.5;
  vec2 q=n.xz/max(n.y+.12,.05);float ci=fb(q*vec2(.55,1.5)+vec2(t*.006,0.));ci=smoothstep(.52,.86,ci)*smoothstep(.10,.34,e);c=mix(c,vec3(1.),ci*.42);
  vec2 u=vec2(x+.0,v/1.18);u.y=clamp(u.y,.0015,.9985);
  vec4 A=tap(c0,vec2(u.x-t*.00030,u.y),.0032,t*.018);c=c*(1.-A.a)+A.rgb;vec4 B=tap(c1,vec2(u.x-t*.0010,u.y),.0040,t*.03);c=c*(1.-B.a)+B.rgb;
  float hx=x,hy=(v+.012)/.312;vec2 hg=vec2(hx,hy),hX=dFdx(hg),hY=dFdy(hg);if(hy<.97){vec4 h=textureGrad(hl,vec2(hx,hy<.088?.176-max(hy,.0):hy),hX,hY);h.rgb*=1.-.26*smoothstep(.48,.70,vn(vec2(hx*16.-t*.045,hy*2.4+t*.004)));float l=dot(h.rgb,vec3(.3,.6,.1));vec3 k=mix(vec3(l),h.rgb,1.28);k=mix(k*vec3(.62,.80,.86),k*vec3(1.16,1.12,.92),smoothstep(.10,.55,l));k=mix(L(vec3(.62,.86,.98)),k,mix(.62,1.,smoothstep(.04,.30,hy)));c=mix(c,k,h.a);}
  gl_FragColor=vec4(c,1.);}`,
});
{
  const s = new THREE.Mesh(new THREE.SphereGeometry(900, 96, 64), skyMat);
  s.position.y = EYE;
  s.renderOrder = -10;
  s.frustumCulled = false;
  scene.add(s);
}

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
const wallT = tex(2048, 512, (x, w, h) => {
  x.fillStyle = '#eeecea';
  x.fillRect(0, 0, w, h);
  speck(x, w, h, 500, ['rgba(255,250,240,.16)', 'rgba(150,150,180,.055)'], 14, 90);
  for (let i = 0; i < 70; i++) {
    const a = rnd() * w,
      g = x.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(90,96,140,.13)');
    g.addColorStop(1, 'rgba(90,96,140,0)');
    x.fillStyle = g;
    x.fillRect(a, 0, 3 + rnd() * 16, h * rr(0.3, 1));
  }
  const g = x.createLinearGradient(0, h * 0.62, 0, h);
  g.addColorStop(0, 'rgba(96,150,130,0)');
  g.addColorStop(1, 'rgba(70,128,118,.75)');
  x.fillStyle = g;
  x.fillRect(0, 0, w, h);
  speck(x, w, h, 0, ['#000'], 1, 1);
  for (let i = 0; i < 420; i++) {
    x.fillStyle = `rgba(${(80 + rnd() * 60) | 0},${(150 + rnd() * 50) | 0},${(110 + rnd() * 30) | 0},.35)`;
    x.beginPath();
    x.ellipse(rnd() * w, h - Math.pow(rnd(), 2) * h * 0.4, 5 + rnd() * 20, 4 + rnd() * 9, 0, 0, 7);
    x.fill();
  }
  x.strokeStyle = 'rgba(86,86,130,.55)';
  x.lineWidth = 5;
  for (let i = 0; i <= 4; i++) {
    x.beginPath();
    x.moveTo((i * w) / 4, 0);
    x.lineTo((i * w) / 4, h);
    x.stroke();
  }
  x.fillStyle = 'rgba(255,255,255,.55)';
  x.fillRect(0, 0, w, 7);
});
const paving = (() => {
  const c = document.createElement('canvas'),
    b = concrete.image;
  c.width = c.height = 1024;
  const x = c.getContext('2d');
  x.drawImage(b, 0, 0);
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 4; i++) {
      const v = rnd();
      x.fillStyle = v < 0.4 ? `rgba(255,246,232,${0.12 + v * 0.5})` : `rgba(176,168,200,${v * 0.16})`;
      x.fillRect(i * 256, j * 256, 256, 256);
      x.fillStyle = 'rgba(255,255,255,.55)';
      x.fillRect(i * 256 + 4, j * 256 + 4, 248, 3);
      x.fillRect(i * 256 + 4, j * 256 + 4, 3, 248);
    }
  x.strokeStyle = 'rgba(112,104,150,.62)';
  x.lineWidth = 5;
  for (let i = 0; i <= 4; i++) {
    x.beginPath();
    x.moveTo(i * 256, 0);
    x.lineTo(i * 256, 1024);
    x.moveTo(0, i * 256);
    x.lineTo(1024, i * 256);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
})();
const rep = (t, a, b) => {
  const q = t.clone();
  q.repeat.set(a, b);
  q.needsUpdate = true;
  return q;
};

// caustics on anything under water
const wet = (m) => {
  m.onBeforeCompile = (s) => {
    s.uniforms.t = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 wp;')
      .replace(
        '#include <project_vertex>',
        '#include <project_vertex>\nvec4 wq=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwq=instanceMatrix*wq;\n#endif\nwp=(modelMatrix*wq).xyz;',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nvarying vec3 wp;uniform float t;vec2 h2(vec2 p){return fract(sin(vec2(dot(p,vec2(127.1,311.7)),dot(p,vec2(269.5,183.3))))*43758.5);}float net(vec2 p,float k){vec2 i=floor(p),f=fract(p);float a=9.,b=9.;for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),o=.5+.42*sin(k+6.283*h2(i+g));float d=length(g+o-f);if(d<a){b=a;a=d;}else b=min(b,d);}return b-a;}`,
      )
      .replace(
        '#include <opaque_fragment>',
        'if(wp.y<.0){float a=net(wp.xz*1.5+t*.05,t*.9),b=net(wp.xz*2.3-t*.04,t*1.1+2.);float k=pow(1.-smoothstep(0.,.34,a),2.)*.7+pow(1.-smoothstep(0.,.30,b),2.)*.5;outgoingLight*=mix(vec3(1.),vec3(.52,.86,.90),smoothstep(.0,-.9,wp.y));outgoingLight+=outgoingLight*k*1.1*smoothstep(0.,-.08,wp.y);}\n#include <opaque_fragment>',
      );
  };
  return m;
};

// ---- the quay: water step, middle step, platform
const LV = [0, 1.01, 2.59],
  PX1 = 5.6,
  RX = -7.3 - WIDE * 0.8,
  PX0 = RX + 1.64,
  ROW = 0.94 + WIDE * 0.2,
  Q2 = (-(370 * ROW + 60 * Math.min(1, ROW + 0.02)) / F) * 8.6 - 0.45,
  Q1 = (-(352 * ROW + 80) / F) * 5.8 - 0.55;
const slab = (x0, x1, z0, z1, y, yb) => {
  const w = x1 - x0,
    d = z0 - z1,
    top = lam('#fff', { map: rep(y > 0.5 ? paving : concrete, w / 4, d / 4) }),
    fr = lam('#fff', { map: rep(wallT, w / 9, 1) }),
    sd = lam('#fff', { map: rep(wallT, d / 9, 1) });
  const m = mesh(
    new THREE.BoxGeometry(w, y - yb, d),
    [sd, sd, top, top, fr, fr],
    (x0 + x1) / 2,
    (y + yb) / 2,
    (z0 + z1) / 2,
  );
  return m;
};
wet(slab(Q1, PX1 + 0.3, -4.9, -8, -0.1, -1.2).material[2]);
slab(Q2, PX1, -7.55, -11, LV[1], -1.2);
slab(PX0, 9.5, -10.95, -40, LV[2], -1.2);
{
  const edge = lam('#f7f7fa', { map: concrete });
  box(PX1 - Q2 + 0.12, 0.1, 0.34, edge, (Q2 + PX1) / 2, LV[1] + 0.02, -7.66);
  box(0.3, 0.1, 3.3, edge, Q2 + 0.1, LV[1] + 0.02, -9.4);
  box(9.5 - PX0 + 0.12, 0.12, 0.36, edge, (PX0 + 9.5) / 2, LV[2] + 0.02, -11.06);
  box(0.36, 0.12, 29, edge, PX0 + 0.12, LV[2] + 0.02, -25.5);
  const yel = tex(256, 256, (x, w) => {
    x.fillStyle = '#ffd23c';
    x.fillRect(0, 0, w, w);
    for (let i = 0; i < 6; i++)
      for (let j = 0; j < 6; j++) {
        x.fillStyle = '#e0a81e';
        x.beginPath();
        x.arc(24 + i * 42, 26 + j * 42, 12, 0, 7);
        x.fill();
        x.fillStyle = '#ffe684';
        x.beginPath();
        x.arc(22 + i * 42, 22 + j * 42, 10, 0, 7);
        x.fill();
      }
  });
  const ty = lam('#fff', { map: rep(yel, 1, 68) });
  box(0.42, 0.02, 28.4, ty, PX0 + 0.92, LV[2] + 0.012, -25.6, scene, 0);
  box(0.09, 0.022, 28.4, lam('#fff'), PX0 + 0.5, LV[2] + 0.012, -25.6, scene, 0);
  // stairs up the middle
  const st = lam('#f1f1f6', { map: concrete }),
    rs = lam('#c3bdd2', { map: concrete }),
    sm = [st, st, st, st, rs, st];
  for (let i = 0; i < 5; i++) box(1.24, 0.2, 0.3, sm, 0, 0.1 + i * 0.2 - 0.03, -6.45 - i * 0.27);
  for (let i = 0; i < 8; i++) box(1.24, 0.1975, 0.3, sm, 0, LV[1] + 0.098 + i * 0.1975, -8.86 - i * 0.27);
  for (const s of [-1, 1]) {
    box(0.12, 0.14, 2.62, st, s * 0.68, LV[1] + 0.86, -9.82).rotation.x = Math.atan2(1.58, 2.16);
  }
}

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
  const p = g.attributes.position,
    c = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      z = p.getZ(i),
      y = ground(x, z);
    p.setY(i, y);
    const n = 0.5 + 0.5 * Math.sin(x * 1.7 + Math.sin(z * 1.3) * 2) * Math.sin(z * 1.1 + x * 0.4),
      a = y < -0.02 ? col('#9fb3a4').lerp(col('#d9cfae'), n * 0.7) : col('#7cc24e').lerp(col('#b4dd62'), n);
    c.push(a.r, a.g, a.b);
  }
  g.computeVertexNormals();
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  mesh(g, lam('#fff', { vertexColors: true }), 0, 0, 0, scene, 0);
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
const sweep = (pts, mat, u = 1, cast = 1) => {
  const P = [],
    U = [],
    I = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const b = P.length / 3,
      len = Math.hypot(pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]);
    STEPS.forEach((s, i) => {
      for (const e of [0, 1]) {
        const q = beside(s, pts[k + e][0], pts[k + e][1]);
        P.push(q.x, q.y, q.z);
        U.push(s * u, e * (u === 1 / 9 ? 1 : len * u));
      }
      if (i) {
        const a = b + i * 2;
        I.push(a - 2, a - 1, a, a, a - 1, a + 1);
      }
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.setIndex(I);
  g.computeVertexNormals();
  return mesh(g, mat, 0, 0, 0, scene, cast);
};
{
  const pebbles = (cs, bg, r0, r1, n) =>
      tex(1024, 1024, (x, w, h) => {
        x.fillStyle = bg;
        x.fillRect(0, 0, w, h);
        for (let i = 0; i < n; i++) {
          const a = rnd() * w,
            b = rnd() * h,
            r = r0 + rnd() * r1,
            v = rnd();
          for (const dx of [0, a < 20 ? w : a > w - 20 ? -w : 0]) {
            x.fillStyle = 'rgba(50,54,86,.55)';
            x.beginPath();
            x.ellipse(a + dx + 2, b + 3, r, r * 0.72, v * 6, 0, 7);
            x.fill();
            x.fillStyle = cs[i % cs.length];
            x.beginPath();
            x.ellipse(a + dx, b, r, r * 0.72, v * 6, 0, 7);
            x.fill();
            x.fillStyle = 'rgba(255,255,255,.35)';
            x.beginPath();
            x.ellipse(a + dx - r * 0.25, b - r * 0.25, r * 0.45, r * 0.25, v * 6, 0, 7);
            x.fill();
          }
        }
      }),
    pebT = pebbles(['#c9c6c0', '#a9adb4', '#d8d2c4', '#8f98a8', '#bcb0ac'], '#9aa0a8', 5, 13, 5200),
    stoneT = pebbles(['#d9cfc6', '#bfb3ac', '#ece4da', '#a89a98', '#cbb9ae'], '#a3938f', 9, 15, 3000);
  const g = new THREE.PlaneGeometry(40, 90, 80, 160);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position,
    uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i) - 42,
      x = p.getX(i) - 8;
    uv.setXY(i, x / 3, z / 3);
    p.setXYZ(i, x, ground(x, z) < -0.2 ? -0.7 : -1.4, z);
  }
  g.computeVertexNormals();
  mesh(g, wet(lam('#fff', { map: pebT })), 0, 0, 0, scene, 0);
  // squared stone, one course over another, green where the tide reaches
  const ashlar = tex(2048, 512, (x, w, h) => {
    x.fillStyle = '#b3abb8';
    x.fillRect(0, 0, w, h);
    for (let j = 0; j < 5; j++)
      for (let i = -1; i < 12; i++) {
        const bw = w / 11,
          a = i * bw + ((j % 2) * bw) / 2,
          c = (226 + rnd() * 26) | 0;
        x.fillStyle = `rgb(${c},${c - 6},${c - 4})`;
        x.beginPath();
        x.roundRect(a + 3, (j * h) / 5 + 3, bw - 6, h / 5 - 6, 9);
        x.fill();
        x.fillStyle = 'rgba(255,255,255,.5)';
        x.fillRect(a + 8, (j * h) / 5 + 5, bw - 18, 4);
        x.fillStyle = 'rgba(80,72,110,.18)';
        x.fillRect(a + 6, ((j + 1) * h) / 5 - 13, bw - 14, 8);
      }
    speck(x, w, h, 260, ['rgba(255,250,240,.16)', 'rgba(130,120,150,.10)'], 6, 40);
    const q = x.createLinearGradient(0, h * 0.45, 0, h);
    q.addColorStop(0, 'rgba(96,150,130,0)');
    q.addColorStop(1, 'rgba(70,128,118,.8)');
    x.fillStyle = q;
    x.fillRect(0, 0, w, h);
  });
  ashlar.repeat.y = -1;
  ashlar.offset.y = 1;
  const wall = wet(
      lam('#fff', {
        map: ashlar,
        side: THREE.DoubleSide,
        emissive: '#9fb6d8',
        emissiveMap: ashlar,
        emissiveIntensity: 0.3,
      }),
    ),
    cap = lam('#f6f3ee', { map: concrete, side: THREE.DoubleSide });
  sweep(
    [
      [1.5, -1.1],
      [1.42, TOP],
    ],
    wall,
    1 / 9,
  );
  sweep(
    [
      [-4.35, TOP],
      [-4.6, -1.1],
    ],
    Object.assign(wet(lam('#fff', { map: Object.assign(ashlar.clone(), {}), side: THREE.DoubleSide }))),
    1 / 9,
  ).geometry.attributes.uv.array.forEach((v, i, a) => {
    if (i % 2) a[i] = 1 - v;
  });
  sweep(
    [
      [1.46, TOP - 0.02],
      [1.46, TOP + 0.09],
      [1.2, TOP + 0.09],
      [1.2, TOP - 0.02],
    ],
    cap,
    1 / 3,
  );
  sweep(
    [
      [-4.1, TOP - 0.02],
      [-4.1, TOP + 0.09],
      [-4.4, TOP + 0.09],
      [-4.4, TOP - 0.02],
    ],
    cap,
    1 / 3,
  );
  sweep(
    [
      [-1.55, TOP],
      [-4.12, TOP],
    ],
    lam('#8ccb55', { side: THREE.DoubleSide }),
  );
  sweep(
    [
      [1.24, TOP],
      [1.12, TOP + 0.14],
      [-1.2, TOP + 0.14],
      [-1.62, TOP - 0.02],
    ],
    lam('#fff', { map: stoneT, side: THREE.DoubleSide }),
    1 / 2.4,
  );
  const wood = tex(256, 64, (x, w, h) => {
      x.fillStyle = '#9b7a66';
      x.fillRect(0, 0, w, h);
      for (let i = 0; i < 60; i++) {
        x.fillStyle = i % 2 ? 'rgba(60,36,50,.24)' : 'rgba(240,206,170,.22)';
        x.fillRect(0, rnd() * h, w, 1 + rnd() * 3);
      }
    }),
    n = 330,
    sl = new THREE.InstancedMesh(new THREE.BoxGeometry(2.14, 0.13, 0.25), lam('#fff', { map: wood }), n),
    o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const p = rail(i * 0.62);
    o.position.set(p.x, TOP + 0.15, p.z);
    o.rotation.y = p.h;
    o.updateMatrix();
    sl.setMatrixAt(i, o.matrix);
  }
  sl.receiveShadow = sl.castShadow = true;
  sl.frustumCulled = false;
  scene.add(sl);
  const rust = lam('#9a6a55', { side: THREE.DoubleSide }),
    shine = lam('#eef4fb', { side: THREE.DoubleSide, emissive: '#cfe2f4', emissiveIntensity: 0.25 });
  for (const k of [-0.72, 0.72]) {
    sweep(
      [
        [k + 0.085, RAIL - 0.14],
        [k + 0.035, RAIL - 0.11],
        [k + 0.035, RAIL - 0.03],
        [k + 0.06, RAIL - 0.005],
      ],
      rust,
    );
    sweep(
      [
        [k - 0.06, RAIL - 0.005],
        [k - 0.035, RAIL - 0.03],
        [k - 0.035, RAIL - 0.11],
        [k - 0.085, RAIL - 0.14],
      ],
      rust,
    );
    sweep(
      [
        [k + 0.06, RAIL],
        [k - 0.06, RAIL],
      ],
      shine,
    );
  }
}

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

// ---- water
const rings = Array.from({ length: 14 }, () => new THREE.Vector4(0, 0, -99, 0));
let water;
{
  const g = new THREE.PlaneGeometry(2600, 2600);
  water = new Reflector(g, {
    textureWidth: Math.round(W * DPR * 0.75),
    textureHeight: Math.round(H * DPR * 0.75),
    clipBias: 0.001,
    multisample: 0,
    shader: {
      name: 'water',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        t: { value: 0 },
        rg: { value: rings },
        sun: { value: SUN },
      },
      vertexShader:
        'uniform mat4 textureMatrix;varying vec4 q;varying vec3 p;void main(){q=textureMatrix*vec4(position,1.);vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: `precision highp float;uniform sampler2D tDiffuse;uniform float t;uniform vec4 rg[14];uniform vec3 sun;varying vec4 q;varying vec3 p;${NOISE}
  vec3 L(vec3 c){return pow(c,vec3(2.2));}
  float hgt(vec2 v,float lod){vec2 w=vec2(vn(v*.35+t*.05),vn(v*.35-t*.04+9.))*1.6;float a=vn(v*vec2(.55,1.1)+w+vec2(t*.22,t*.12))*.55+vn(v*vec2(1.5,2.6)-w*.7+vec2(-t*.26,t*.20))*.26;if(lod>.02)a+=lod*(vn(v*vec2(4.1,6.3)+vec2(t*.5,-t*.35))*.10+vn(v*vec2(9.,13.)-vec2(t*.6,t*.5))*.045);return a;}
  void main(){float d=length(p-cameraPosition);vec3 v=(cameraPosition-p)/d;float lod=smoothstep(34.,5.,d);float e=mix(.35,.035,lod);vec2 x=p.xz;float a=hgt(x,lod);vec2 g=vec2(hgt(x+vec2(e,0.),lod)-a,hgt(x+vec2(0.,e),lod)-a)/e;
   for(int i=0;i<14;i++){float age=t-rg[i].z;if(age>0.&&age<4.){vec2 r=x-rg[i].xy;float l=length(r);float k=exp(-pow((l-age*.55)*7.,2.))*sin((l-age*.55)*34.)*exp(-age*1.1)*rg[i].w;g+=r/max(l,.01)*k*1.5;}}
   float am=mix(.30,1.,smoothstep(110.,8.,d));vec3 n=normalize(vec3(-g.x*.20*am,1.,-g.y*.20*am));
   vec2 uv=q.xy/q.w+vec2(g.x*.012,g.y*.022)*am;vec3 r=texture2D(tDiffuse,uv).rgb;float c=max(dot(n,v),0.);float fr=.05+.95*pow(1.-c,4.2);fr=mix(fr,1.,smoothstep(60.,240.,d)*.55);
   float path=.62/max(v.y,.02);float ab=1.-exp(-path*.20);vec3 body=mix(L(vec3(.42,.86,.86)),L(vec3(.16,.62,.86)),smoothstep(.1,.8,ab));body=mix(body,L(vec3(.20,.60,.92)),smoothstep(24.,120.,d));
   vec3 h=normalize(v+sun);float sp=pow(max(dot(n,h),0.),900.)*2.2;float gl=smoothstep(.80,.93,vn(vec2(x.x*1.1,x.y*3.2)+vec2(t*.5,0.)))*smoothstep(.55,.9,vn(x*vec2(.09,.05)+t*.05))*smoothstep(16.,60.,d)*.9;
   float ln=1.-smoothstep(.0,.045,abs(a-.42-.03*sin(t*.4+x.x*.3)));ln*=smoothstep(22.,6.,d)*.34;
   vec3 col=mix(body,r,fr);float al=1.-(1.-ab)*(1.-fr);col=mix(body*ab,r,fr)/max(al,.02)*1.;col=mix(col,r*fr+body*ab*(1.-fr),0.);col+=vec3(1.)*(sp+gl);col=mix(col,vec3(1.),ln*.6);al=clamp(al+ln*.35+sp+gl,0.,1.);vec3 hz=L(vec3(.66,.90,.97));col=mix(col,hz,smoothstep(140.,520.,d)*.8);if(!(col.r>=0.&&col.g>=0.&&col.b>=0.))col=hz;if(!(al>=0.))al=1.;gl_FragColor=vec4(min(col,vec3(1.6)),al);}`,
    },
  });
  water.material.transparent = true;
  water.material.depthWrite = false;
  water.material.uniforms.rg.value = rings;
  water.rotation.x = -Math.PI / 2;
  water.position.set(0, 0, 0);
  water.renderOrder = 2;
  scene.add(water);
}

export {
  THREE,
  scene,
  cam,
  renderer,
  at,
  col,
  tex,
  lam,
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
  wallT,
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
  water,
  sun,
  load,
};
