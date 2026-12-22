// Sakura, grass, flowers and every petal in the air or on the water.
import * as M from './main.js';
import { caster } from './light.js';
import { GLN } from './kit.js';
const {
  THREE,
  scene,
  tex,
  lam,
  mesh,
  time,
  SUN,
  NOISE,
  rnd,
  rr,
  ss,
  LV,
  at,
  F,
  LW,
  VX,
  W,
  H,
  S,
  ground,
  IX,
  RX,
  PX0,
  WIDE,
  LH,
  OY,
  dry,
  beside,
  TOP,
} = M;
const V = (x, y, z) => new THREE.Vector3(x, y, z),
  tick = (window.__tick = window.__tick || []);
// The petals in the air run on their own clock. A gust is that clock hurrying for a second.
const breeze = { value: time.value };
let push = 0,
  seen = time.value;
export const gust = (k = 1) => (push = Math.min(3, push + k));
tick.push((t) => {
  const d = Math.max(0, t - seen);
  seen = t;
  breeze.value += d * (1 + push * 2.2);
  push *= Math.exp(-d * 1.1);
});
const bleed = (x, w, h) => {
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.globalAlpha = 1;
  x.filter = 'none';
  x.globalCompositeOperation = 'destination-over';
  x.fillStyle = 'rgba(255,206,224,.03)';
  x.fillRect(0, 0, w, h);
};
const petal = (x, r, w) => {
  x.beginPath();
  x.moveTo(0, 0);
  x.bezierCurveTo(-w * 0.75, -r * 0.3, -w * 1.15, -r * 0.78, -w * 0.3, -r * 0.99);
  x.quadraticCurveTo(-w * 0.1, -r * 0.985, 0, -r * 0.895);
  x.quadraticCurveTo(w * 0.1, -r * 0.985, w * 0.3, -r * 0.99);
  x.bezierCurveTo(w * 1.15, -r * 0.78, w * 0.75, -r * 0.3, 0, 0);
};
const flower = (x, r, c, o = {}) => {
  const { deep = 0.0, sq = 1, rot = 0, stamen = 1, line = 0 } = o;
  x.save();
  x.rotate(rot);
  x.scale(1, sq);
  for (let i = 0; i < 5; i++) {
    x.save();
    x.rotate(i * 1.2566 + (o.j ? o.j() * 0.12 : 0));
    petal(x, r, r * 0.56);
    const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, c[2]);
    g.addColorStop(0.3, c[1]);
    g.addColorStop(0.72, c[0]);
    g.addColorStop(1, c[3] || c[0]);
    x.fillStyle = g;
    x.fill();
    if (line) {
      x.strokeStyle = c[4];
      x.lineWidth = line;
      x.stroke();
      x.lineWidth = line * 0.6;
      x.globalAlpha = 0.28;
      for (const k of [-0.18, 0, 0.18]) {
        x.beginPath();
        x.moveTo(0, -r * 0.2);
        x.quadraticCurveTo(k * r * 0.6, -r * 0.5, k * r * 1.5, -r * 0.78);
        x.stroke();
      }
      x.globalAlpha = 1;
    }
    x.restore();
  }
  if (stamen) {
    x.strokeStyle = '#e2527f';
    x.lineWidth = Math.max(0.6, r * 0.025);
    for (let i = 0; i < 11; i++) {
      const a = i * 0.571 + 0.3,
        q = r * (0.26 + 0.12 * ((i * 7) % 3));
      x.beginPath();
      x.moveTo(0, 0);
      x.lineTo(Math.cos(a) * q, Math.sin(a) * q);
      x.stroke();
      x.fillStyle = '#ffd25e';
      x.beginPath();
      x.arc(Math.cos(a) * q, Math.sin(a) * q, Math.max(0.7, r * 0.045), 0, 7);
      x.fill();
    }
  }
  x.restore();
};
const WHITE = ['#ffeaf3', '#ffc4da', '#f0709f', '#ffffff', '#e79ab9'],
  ROSE = ['#ffcbdf', '#ff9fc3', '#e4588e', '#ffe2ec', '#d6719d'],
  DEEP = ['#e79cc4', '#d47fb2', '#b75896', '#f2b4d3', '#b75f94'];

// ---- far blossom clusters, 2x2 atlas
const atlas = tex(2048, 2048, (x, w) => {
  const q = w / 2;
  for (let k = 0; k < 4; k++) {
    x.save();
    x.beginPath();
    x.rect((k % 2) * q, (k >> 1) * q, q, q);
    x.clip();
    x.translate(((k % 2) + 0.5) * q, ((k >> 1) + 0.5) * q);
    const lob = Array.from({ length: 6 }, (_, i) => {
      const a = i * 1.05 + rnd(),
        d = q * rr(0.12, 0.25);
      return [Math.cos(a) * d, Math.sin(a) * d * 0.8, q * rr(0.12, 0.2)];
    });
    const spots = [];
    for (let i = 0; i < 150; i++) {
      const l = lob[i % 6],
        a = rnd() * 6.283,
        d = Math.sqrt(rnd()) * l[2];
      spots.push([l[0] + Math.cos(a) * d, l[1] + Math.sin(a) * d]);
    }
    spots.forEach(([a, b], i) => {
      const u = i / 150,
        c = u < 0.3 ? DEEP : u < 0.62 ? ROSE : WHITE;
      x.save();
      x.translate(a, b);
      flower(x, q * rr(0.048, 0.072), c, { rot: rnd() * 6, sq: rr(0.55, 1), stamen: u > 0.62 ? 1 : 0 });
      x.restore();
    });
    for (let i = 0; i < 16; i++) {
      const a = rnd() * 6.283,
        d = q * rr(0.34, 0.43);
      x.save();
      x.translate(Math.cos(a) * d, Math.sin(a) * d * 0.9);
      x.rotate(rnd() * 6);
      petal(x, q * 0.04, q * 0.024);
      x.fillStyle = '#ffd6e6';
      x.fill();
      x.restore();
    }
    x.restore();
  }
  bleed(x, w, w);
});
atlas.wrapS = atlas.wrapT = THREE.ClampToEdgeWrapping;
const WIND = `uniform float t;vec3 wind(vec3 p,float k){float g=.55+.45*sin(t*.37+p.x*.12);return vec3(sin(t*1.25+p.x*.55+p.y*.4)*.6+sin(t*2.9+p.z*.9+p.x)*.25,sin(t*1.7+p.x*.8)*.25,cos(t*1.1+p.z*.6)*.35)*k*g;}`;
const blossomMat = new THREE.ShaderMaterial({
  alphaToCoverage: true,
  uniforms: {
    t: time,
    m: { value: atlas },
    sun: { value: SUN },
    fc: { value: scene.fog.color },
    fr: { value: new THREE.Vector2(scene.fog.near, scene.fog.far) },
  },
  vertexShader: `attribute vec4 a;attribute vec4 b;attribute vec3 n;varying vec2 u;varying vec3 N;varying float ao,dz,sd;varying vec3 wp;${WIND}void main(){vec4 w=modelMatrix*vec4(a.xyz,1.);w.xyz+=wind(w.xyz,.055);vec4 v=viewMatrix*w;float s=sin(b.x+.10*sin(t*1.6+a.x*3.)),c=cos(b.x+.10*sin(t*1.6+a.x*3.));vec2 q=mat2(c,s,-s,c)*position.xy*a.w;v.xy+=q;v.z+=a.w*.3;u=(uv+vec2(mod(b.y,2.),floor(b.y/2.)))*.5;N=normalize(mat3(modelMatrix)*n+vec3(q.x,q.y,0.)*.75/a.w);ao=b.z;sd=b.w;dz=-v.z;wp=w.xyz;gl_Position=projectionMatrix*v;}`,
  fragmentShader: `varying vec2 u;varying vec3 N;varying float ao,dz,sd;varying vec3 wp;uniform sampler2D m;uniform vec3 sun,fc;uniform vec2 fr;void main(){vec4 c=texture2D(m,u);float al=clamp((c.a-.42)/max(fwidth(c.a),.001)+.5,0.,1.);if(al<.02)discard;float l=dot(normalize(N),sun)*.62+.42;l=l*mix(.45,1.,ao)+(sd-.5)*.22;float k=smoothstep(.28,.62,l);vec3 sh=vec3(.60,.42,.78)*1.02,md=vec3(1.,.66,.80),li=vec3(1.16,1.07,1.08);vec3 q=mix(mix(sh,md,smoothstep(.05,.40,l)),li,k);vec3 o=c.rgb*q;float f=smoothstep(fr.x,fr.y,dz);gl_FragColor=vec4(mix(o,fc,f),al);}`,
});
const quads = (list, mat) => {
  const g = new THREE.InstancedBufferGeometry(),
    p = new THREE.PlaneGeometry(1, 1);
  g.index = p.index;
  g.attributes.position = p.attributes.position;
  g.attributes.uv = p.attributes.uv;
  g.instanceCount = list.length;
  const A = new Float32Array(list.length * 4),
    B = new Float32Array(list.length * 4),
    N = new Float32Array(list.length * 3);
  list.forEach((l, i) => {
    A.set([l.p.x, l.p.y, l.p.z, l.s], i * 4);
    B.set([l.r, l.k, l.ao, rnd()], i * 4);
    N.set([l.n.x, l.n.y, l.n.z], i * 3);
  });
  g.setAttribute('a', new THREE.InstancedBufferAttribute(A, 4));
  g.setAttribute('b', new THREE.InstancedBufferAttribute(B, 4));
  g.setAttribute('n', new THREE.InstancedBufferAttribute(N, 3));
  const q = new THREE.Mesh(g, mat);
  q.frustumCulled = false;
  return q;
};
const bark = tex(256, 512, (x, w, h) => {
    x.fillStyle = '#6d5160';
    x.fillRect(0, 0, w, h);
    for (let i = 0; i < 520; i++) {
      x.fillStyle = ['rgba(42,26,48,.35)', 'rgba(176,136,140,.30)', 'rgba(110,76,92,.4)'][i % 3];
      x.fillRect(rnd() * w, rnd() * h, 6 + rnd() * 46, 1.5 + rnd() * 4);
    }
  }),
  barkM = lam('#fff', { map: bark });
const limb = (pts, r0, r1, seg = 7) => {
  const cu = new THREE.CatmullRomCurve3(pts),
    n = Math.max(4, pts.length * 3),
    g = new THREE.TubeGeometry(cu, n, 1, seg, false),
    p = g.attributes.position,
    c = V(0, 0, 0);
  for (let i = 0; i <= n; i++) {
    cu.getPointAt(i / n, c);
    const r = r0 + (r1 - r0) * Math.pow(i / n, 0.8);
    for (let j = 0; j <= seg; j++) {
      const k = i * (seg + 1) + j;
      p.setXYZ(k, c.x + (p.getX(k) - c.x) * r, c.y + (p.getY(k) - c.y) * r, c.z + (p.getZ(k) - c.z) * r);
    }
  }
  g.computeVertexNormals();
  return g;
};
const shadowT = tex(256, 256, (x, w) => {
  for (let i = 0; i < 44; i++) {
    x.fillStyle = '#fff';
    x.beginPath();
    x.ellipse(rr(40, 216), rr(40, 216), rr(8, 24), rr(6, 18), rnd() * 3, 0, 7);
    x.fill();
  }
});
function tree(h, spread, dens) {
  const wood = [],
    tips = [];
  const grow = (p, d, len, r, lv) => {
    const pts = [p.clone()];
    let q = p.clone(),
      e = d.clone();
    const n = lv ? 3 : 4;
    for (let i = 0; i < n; i++) {
      e.add(V(rr(-0.34, 0.34), lv > 1 ? rr(-0.2, 0.16) : rr(-0.05, 0.15), rr(-0.34, 0.34))).normalize();
      q = q.clone().addScaledVector(e, len / n);
      pts.push(q);
      if (lv > 1) tips.push([q, lv]);
    }
    wood.push(limb(pts, r, r * (lv > 3 ? 0.3 : 0.62), lv < 2 ? 9 : 5));
    if (lv >= 5) return;
    const k = lv === 0 ? 5 : lv < 3 ? 3 : 2 + (rnd() < 0.5 ? 1 : 0),
      ph = rnd() * 6;
    for (let i = 0; i < k; i++) {
      const a = ph + (i * 6.283) / k + rr(-0.35, 0.35),
        out = V(Math.cos(a) * spread, lv === 0 ? rr(0.45, 0.8) : rr(-0.02, 0.42), Math.sin(a) * spread * 0.85);
      const nd = e
        .clone()
        .multiplyScalar(lv === 0 ? 0.25 : 0.75)
        .add(out)
        .normalize();
      grow(lv === 0 || i ? q : pts[2], nd, len * (lv === 0 ? 0.86 : rr(0.66, 0.84)), r * 0.58, lv + 1);
    }
  };
  grow(V(0, -0.3, 0), V(rr(-0.16, 0.16), 1, rr(-0.1, 0.1)), h * 0.3, h * 0.052, 0);
  const c = V(0, 0, 0);
  let top = 0,
    bot = 99;
  tips.forEach(([p]) => {
    c.add(p);
    top = Math.max(top, p.y);
    bot = Math.min(bot, p.y);
  });
  c.divideScalar(tips.length);
  c.y = bot + (top - bot) * 0.3;
  let R = 0;
  tips.forEach(([p]) => (R = Math.max(R, Math.hypot(p.x - c.x, p.z - c.z))));
  const list = [];
  tips.forEach(([p, lv]) => {
    const m = Math.round(dens * (lv > 3 ? 1.25 : 0.5));
    const hub = p.clone().add(V(rr(-0.1, 0.1), rr(0, 0.15), rr(-0.1, 0.1)));
    for (let i = 0; i < m; i++) {
      const o = V(rr(-1, 1), rr(-0.75, 0.85), rr(-1, 1)).multiplyScalar(h * 0.062),
        q = p.clone().add(o);
      const n = q.clone().sub(c);
      n.y *= 1.35;
      const rad = n.length() / R;
      n.normalize().addScaledVector(q.clone().sub(hub).normalize(), 1.05).normalize();
      list.push({ p: q, s: h * rr(0.052, 0.098), r: rnd() * 6.28, k: (rnd() * 4) | 0, n, ao: ss(0.25, 0.95, rad) });
    }
  });
  for (let i = list.length - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    [list[i], list[j]] = [list[j], list[i]];
  }
  return { wood: THREE.mergeGeometries(wood), list };
}
const kinds = [tree(8.2, 1.15, 13), tree(7.2, 1.25, 12), tree(6.4, 1.0, 12)];
const shM = caster({
  uniforms: { m: { value: shadowT } },
  vhead: 'varying vec2 q;',
  vert: 'q=uv;',
  head: 'uniform sampler2D m;varying vec2 q;',
  frag: 'if(texture2D(m,q).a<.4)discard;',
});
const plant = (k, x, y, z, ry, s = 1) => {
  const T = kinds[k],
    g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  g.scale.setScalar(s);
  scene.add(g);
  const w = new THREE.Mesh(T.wood, barkM);
  w.layers.enable(3);
  g.add(w, quads(T.list, blossomMat));
  const few = T.list.filter((_, i) => i % 5 === 0),
    im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), shM, few.length),
    o = new THREE.Object3D();
  few.forEach((l, i) => {
    o.position.copy(l.p);
    o.scale.setScalar(l.s * 1.7);
    o.rotation.set(rr(-0.5, 0.5) - 1.1, rnd() * 6, 0);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  });
  im.layers.set(3);
  g.add(im);
};
const L2 = LV[2];
plant(0, 6.4, L2, -18.5, 0.4, 1.05);
plant(1, 2.6, L2, -25, 2.1, 1.1);
plant(2, 9.6, L2 - 0.2, -13.6, 1.2, 0.95);
plant(0, 9.5, L2, -29, 3.3, 1.2);
plant(1, 3.6, L2, -39, 4.0, 1.2);
plant(2, -0.6, L2, -47, 0.5, 1.25);
plant(0, 7.5, L2, -52, 5.2, 1.3);
plant(1, 1.5, L2, -64, 1.0, 1.3);
plant(0, 16, L2, -36, 2.4, 1.3);
plant(2, 14, L2 - 0.1, -20, 5, 1.2);
plant(1, IX - 1.6, 0.6, -17.4, 2.7, 0.95);
plant(2, IX + 1.2, 0.6, -20.6, 0.6, 0.8);

// ---- grass and wild flowers
const verge = (n) =>
  Array.from({ length: n }, () => {
    const s = 2 + Math.pow(rnd(), 1.7) * 74,
      l = -rr(1.75, 4.0),
      p = beside(s, l);
    return [p.x, TOP, p.z];
  }).filter(() => 1);
const spots = (n, x0, x1, z0, z1, lo) => {
  const r = [];
  let g = 0;
  while (r.length < n && g++ < n * 14) {
    const z = z0 - Math.pow(rnd(), 1.5) * (z0 - z1),
      x = rr(x0, x1),
      y = ground(x, z);
    if (y > lo && !(x < 9.6 && x > PX0 && z < -10.9)) r.push([x, y, z]);
  }
  return r;
};
{
  const g = new THREE.BufferGeometry(),
    P = [],
    U = [],
    w = [0.5, 0.46, 0.34, 0.19, 0];
  for (let i = 0; i < 4; i++) {
    const a = [-w[i], i / 4],
      b = [w[i], i / 4],
      c = [-w[i + 1], (i + 1) / 4],
      d = [w[i + 1], (i + 1) / 4];
    for (const q of [a, b, c, b, d, c]) {
      P.push(q[0] * 0.045, q[1], 0);
      U.push(q[0] + 0.5, q[1]);
    }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      P.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  const m = lam('#fff', { side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.t = time;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 gu;varying float gn;${WIND}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed=vec3(position);gu=vec2(uv.x,uv.y);vec3 ip=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz;gn=fract(sin(dot(ip.xz,vec2(12.9,78.2)))*43758.5);float bd=position.y*position.y;transformed.z+=bd*(.15+gn*.35);transformed.x+=bd*(gn-.5)*.35;`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition=instanceMatrix*vec4(transformed,1.);mvPosition.xyz+=wind(ip*vec3(1.6),.13)*bd*vec3(1.,0.,.6);mvPosition=modelViewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 gu;varying float gn;')
      .replace(
        '#include <color_fragment>',
        'vec3 ga=mix(vec3(.10,.34,.13),vec3(.30,.62,.13),gu.y),gb=mix(vec3(.52,.80,.20),vec3(.80,.90,.36),gn);diffuseColor.rgb=mix(ga,gb,smoothstep(.25,1.,gu.y)*(.55+.45*gn));',
      );
  };
  const s = [
      ...spots(12000, IX - 6.4, IX + 6.4, -7, -22, 0.02).filter(([x]) => x < RX - 4.4),
      ...verge(9000),
      ...spots(26000, 5.3, 20, -4.4, -34, 0.02),
    ],
    im = new THREE.InstancedMesh(g, m, s.length),
    o = new THREE.Object3D();
  s.forEach(([x, y, z], i) => {
    o.position.set(x, y - 0.03, z);
    const k = rr(0.7, 1.25) * (1 - 0.3 * ss(0.3, 0, y));
    o.scale.set(k * 1.1 * (1 + ss(-14, -30, z)), k * rr(0.32, 0.62), k);
    o.rotation.y = rr(-1, 1);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  });
  im.frustumCulled = false;
  scene.add(im);
}
{
  const ft = tex(1024, 256, (x) => {
    [
      ['#ffffff', '#fff6d8', '#ffd23c'],
      ['#ffd21e', '#ffb400', '#f08a00'],
      ['#ff8ab5', '#ff5c95', '#ffd34d'],
      ['#8f8dff', '#6a6cf0', '#ffe680'],
    ].forEach((c, k) => {
      x.save();
      x.translate(k * 256 + 128, 128);
      const n = k === 1 ? 6 : 9;
      for (let i = 0; i < n; i++) {
        x.save();
        x.rotate((i * 6.2832) / n);
        x.beginPath();
        x.ellipse(0, -66, k === 1 ? 34 : 24, 50, 0, 0, 7);
        x.fillStyle = i % 2 ? c[0] : c[1];
        x.fill();
        x.restore();
      }
      x.fillStyle = c[2];
      x.beginPath();
      x.arc(0, 0, 27, 0, 7);
      x.fill();
      x.restore();
    });
  });
  const s = [
      ...spots(360, IX - 6, IX + 6, -8, -21, 0.12).filter(([x]) => x < RX - 4.4),
      ...verge(330),
      ...spots(900, 5.6, 17, -5, -30, 0.12),
    ],
    m = new THREE.ShaderMaterial({
      alphaToCoverage: true,
      uniforms: { t: time, m: { value: ft } },
      vertexShader: `attribute vec4 a;attribute vec4 b;attribute vec3 n;varying vec2 u;varying float k;${WIND}void main(){vec4 w=modelMatrix*vec4(a.xyz,1.);w.xyz+=wind(a.xyz*1.6,.10)*vec3(1.,0.,.6);vec4 v=viewMatrix*w;float s=sin(b.x*.3),c=cos(b.x*.3);v.xy+=mat2(c,s,-s,c)*(position.xy*vec2(1.,.72))*a.w;u=vec2((uv.x+b.y)*.25,uv.y);k=b.w;gl_Position=projectionMatrix*v;}`,
      fragmentShader:
        'varying vec2 u;varying float k;uniform sampler2D m;void main(){vec4 c=texture2D(m,u);float al=clamp((c.a-.5)/max(fwidth(c.a),.001)+.5,0.,1.);if(al<.02)discard;gl_FragColor=vec4(c.rgb*(.86+.2*k),al);}',
    });
  scene.add(
    quads(
      s.map(([x, y, z]) => ({
        p: V(x, y + rr(0.3, 0.52), z),
        s: rr(0.1, 0.17),
        r: rr(-3, 3),
        k: (rnd() * 4) | 0,
        n: V(0, 1, 0),
        ao: 1,
      })),
      m,
    ),
  );
}

// ---- petals in the wind, on the water, and past the lens
// they keep off whatever is printed: signs.js has marked those pixels with a 1
const CLEAR = { stencilWrite: true, stencilRef: 1, stencilFunc: GLN.NOTEQUAL };
const pet = tex(256, 256, (x) => {
  x.translate(128, 236);
  petal(x, 216, 92);
  const g = x.createLinearGradient(0, 0, 0, -216);
  g.addColorStop(0, '#ff8fb8');
  g.addColorStop(0.4, '#ffc6dc');
  g.addColorStop(1, '#fff4f8');
  x.fillStyle = g;
  x.fill();
  x.strokeStyle = 'rgba(236,120,164,.35)';
  x.lineWidth = 3;
  for (const k of [-0.3, -0.12, 0.12, 0.3]) {
    x.beginPath();
    x.moveTo(0, -30);
    x.quadraticCurveTo(k * 120, -110, k * 190, -172);
    x.stroke();
  }
  bleed(x, 256, 256);
});
{
  const n = LW > 1700 ? 620 : 420,
    g = new THREE.InstancedBufferGeometry(),
    p = new THREE.PlaneGeometry(1, 1, 2, 2);
  {
    const q = p.attributes.position;
    for (let i = 0; i < q.count; i++) q.setZ(i, (Math.pow(q.getX(i) * 2, 2) + Math.pow(q.getY(i) * 2, 2)) * 0.13);
  }
  g.index = p.index;
  g.attributes.position = p.attributes.position;
  g.attributes.uv = p.attributes.uv;
  g.instanceCount = n;
  const A = new Float32Array(n * 4),
    B = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    A.set([rnd(), rnd(), rnd(), rnd()], i * 4);
    B.set([rnd(), rnd(), rnd(), rnd()], i * 4);
  }
  g.setAttribute('a', new THREE.InstancedBufferAttribute(A, 4));
  g.setAttribute('b', new THREE.InstancedBufferAttribute(B, 4));
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    alphaToCoverage: true,
    ...CLEAR,
    uniforms: { t: breeze, m: { value: pet }, sun: { value: SUN }, ax: { value: VX / LW }, hk: { value: LH / 900 } },
    vertexShader: `attribute vec4 a,b;varying vec2 u;varying float l;uniform float t,ax,hk;mat3 R(vec3 k,float r){float s=sin(r),c=cos(r),q=1.-c;return mat3(q*k.x*k.x+c,q*k.x*k.y+k.z*s,q*k.z*k.x-k.y*s,q*k.x*k.y-k.z*s,q*k.y*k.y+c,q*k.y*k.z+k.x*s,q*k.z*k.x+k.y*s,q*k.y*k.z-k.x*s,q*k.z*k.z+c);}
   uniform vec3 sun;void main(){float d=mix(4.4,36.,pow(a.z,1.2)),wide=d*(cameraPosition.y>0.?1.55:1.)*1.05;float life=mix(9.,17.,b.x),ph=fract(t/life+a.w);float y=mix(d*.52*hk+3.8,-.02,ph+.05*sin(ph*19.+a.x*6.));float gust=.6+.4*sin(t*.31+a.x*3.);float x=mix(-wide*ax*1.55,wide*(1.-ax)*1.9,fract(a.x+ph*.42+t*.004))+sin(t*mix(.7,1.5,b.y)+a.y*20.)*.55*gust;float z=-d+cos(t*.8+a.y*30.)*.5;
   vec3 k=normalize(vec3(b.y-.5,b.z-.3,b.w-.5)+.001);mat3 q=R(k,t*mix(1.4,3.6,b.z)+a.x*40.)*R(vec3(1.,0.,0.),sin(t*2.1+a.y*9.)*.9);vec3 v=q*(position*mix(.075,.13,b.w));vec3 N=q*vec3(0.,0.,1.);l=abs(dot(N,sun));u=uv;gl_Position=projectionMatrix*viewMatrix*vec4(vec3(x,y,z)+v,1.);}`,
    fragmentShader:
      'varying vec2 u;varying float l;uniform sampler2D m;void main(){vec4 c=texture2D(m,u);float al=clamp((c.a-.5)/max(fwidth(c.a),.001)+.5,0.,1.);if(al<.02)discard;gl_FragColor=vec4(c.rgb*mix(vec3(.93,.72,.90),vec3(1.16,1.10,1.10),smoothstep(.1,.7,l)),al);}',
  });
  const q = new THREE.Mesh(g, m);
  q.frustumCulled = false;
  q.renderOrder = 2;
  scene.add(q);
  M.fits.push((L) => {
    m.uniforms.ax.value = L.VX / L.LW;
    m.uniforms.hk.value = L.LH / 900;
  });
}
{
  const n = 5200,
    g = new THREE.InstancedBufferGeometry(),
    p = new THREE.PlaneGeometry(1, 1);
  g.index = p.index;
  g.attributes.position = p.attributes.position;
  g.attributes.uv = p.attributes.uv;
  const A = [];
  const nz = (x, z) =>
    0.5 +
    0.25 * Math.sin(x * 0.8 + Math.sin(z * 0.5) * 2) +
    0.25 * Math.sin(z * 0.9 - x * 0.45 + Math.sin(x * 0.6) * 1.7);
  let guard = 0;
  while (A.length < n * 4 && guard++ < 2e5) {
    const d = 3.2 + Math.pow(rnd(), 1.9) * 62,
      x = rr(-1, 0.75) * (d * 1.35 + 2) * (LW > 1700 ? 1 : 0.72),
      z = -d;
    if (dry(x, z)) continue;
    if (nz(x, z) + rr(-0.22, 0.22) < 0.66) continue;
    A.push(x, z, rnd(), rnd());
  }
  g.instanceCount = A.length / 4;
  g.setAttribute('a', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { t: time, m: { value: pet } },
    vertexShader: `attribute vec4 a;varying vec2 u;varying float k;uniform float t;void main(){float r=a.z*6.283+sin(t*.25+a.w*9.)*.5,s=sin(r),c=cos(r);vec2 q=mat2(c,s,-s,c)*position.xy*mix(.075,.125,a.w);vec2 o=vec2(sin(t*.21+a.y*.7)*.16+sin(t*.5+a.x*1.3+a.y)*.05,cos(t*.17+a.x*.6)*.14);u=uv;k=a.w;gl_Position=projectionMatrix*viewMatrix*vec4(a.x+o.x+q.x,.014+.008*sin(t*1.3+a.x*2.+a.y),a.y+o.y+q.y,1.);}`,
    fragmentShader:
      'varying vec2 u;varying float k;uniform sampler2D m;void main(){vec4 c=texture2D(m,u);if(c.a<.05)discard;gl_FragColor=vec4(c.rgb*mix(vec3(.96,.80,.92),vec3(1.10,1.04,1.05),k),c.a);}',
  });
  const q = new THREE.Mesh(g, m);
  q.renderOrder = 3;
  q.frustumCulled = false;
  scene.add(q);
}
{
  // petals that have already landed, drifted into corners and along the edges
  const s = [],
    im = (() => {
      for (let i = 0; i < 1900; i++) {
        const top = rnd() < 0.72,
          z = top ? -11.3 - Math.pow(rnd(), 1.4) * 22 : rr(-7.9, -10.8),
          x = top ? rr(PX0 + 0.3, 9) : rr(M.Q2 + 0.3, 5.4),
          near = top ? ss(-16, -11, z) * 0.3 + ss(1.5, 7, x) * 0.6 : 0.3 + 0.7 * ss(-9.4, -10.8, z);
        if (rnd() < 0.18 + near) s.push([x, LV[top ? 2 : 1] + 0.018, z]);
      }
      return new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshLambertMaterial({ map: pet, alphaTest: 0.5, side: THREE.DoubleSide }),
        s.length,
      );
    })(),
    o = new THREE.Object3D();
  s.forEach(([x, y, z], i) => {
    o.position.set(x, y, z);
    o.rotation.set(-Math.PI / 2 + rr(-0.25, 0.25), rr(-0.2, 0.2), rnd() * 6.28);
    o.scale.setScalar(rr(0.075, 0.125));
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  });
  scene.add(im);
}
{
  // out-of-focus petals close to the lens
  const soft = tex(256, 256, (x) => {
    x.filter = 'blur(13px)';
    x.translate(128, 214);
    petal(x, 172, 92);
    const g = x.createLinearGradient(0, 0, 0, -172);
    g.addColorStop(0, '#ff9dc2');
    g.addColorStop(1, '#fff0f6');
    x.fillStyle = g;
    x.fill();
  });
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: soft,
        transparent: true,
        opacity: rr(0.55, 0.85),
        depthTest: false,
        depthWrite: false,
        fog: false,
        ...CLEAR,
      }),
    );
    m.renderOrder = 60;
    m.layers.set(1);
    scene.add(m);
    const a = rnd(),
      sp = rr(0.03, 0.058),
      y0 = rr(-60, 820),
      sz = rr(34, 86),
      w = rr(0.3, 0.9),
      ph = rnd() * 6;
    tick.push((t) => {
      const k = (a + t * sp) % 1,
        px = -120 + k * (M.L.LW + 240) + (LW - M.L.LW) / 2,
        py = y0 + k * 330 + Math.sin(t * w + ph) * 50;
      const D = 1.4;
      m.position.copy(at(px, py - OY * 0.6, D));
      const f = 0.55 + 0.45 * Math.abs(Math.sin(t * w * 1.4 + ph));
      m.scale.set(((sz * D) / F) * f, (sz * D) / F, 1);
      m.material.rotation = t * w * 0.9 + ph;
    });
  }
}

// ---- the bough over the lens
{
  const D = 2.6,
    U = D / F,
    ft = tex(2048, 1024, (x) => {
      const put = (i, j, f) => {
        x.save();
        x.translate(i * 512 + 256, j * 512 + 256);
        f();
        x.restore();
      };
      put(0, 0, () => flower(x, 236, WHITE, { line: 4 }));
      put(1, 0, () => flower(x, 232, WHITE, { line: 4, sq: 0.74, rot: 0.5 }));
      put(2, 0, () => flower(x, 228, ROSE, { line: 4, rot: 0.9, sq: 0.9 }));
      put(3, 0, () => flower(x, 220, DEEP, { line: 4, rot: 0.2, sq: 0.8, stamen: 0 }));
      put(0, 1, () => {
        for (const [a, c] of [
          [-0.5, ROSE],
          [0.5, ROSE],
          [0, WHITE],
        ]) {
          x.save();
          x.translate(0, 120);
          x.rotate(a);
          petal(x, 250, 130);
          const g = x.createLinearGradient(0, 0, 0, -250);
          g.addColorStop(0, c[2]);
          g.addColorStop(0.5, c[1]);
          g.addColorStop(1, c[3]);
          x.fillStyle = g;
          x.fill();
          x.strokeStyle = c[4];
          x.lineWidth = 4;
          x.stroke();
          x.restore();
        }
        x.fillStyle = '#a63d5c';
        x.beginPath();
        x.ellipse(0, 128, 26, 52, 0, 0, 7);
        x.fill();
      });
      put(1, 1, () => {
        x.fillStyle = '#ff86b2';
        x.beginPath();
        x.ellipse(0, -30, 62, 96, 0, 0, 7);
        x.fill();
        x.fillStyle = '#ffc3d8';
        x.beginPath();
        x.ellipse(-18, -52, 26, 52, 0.2, 0, 7);
        x.fill();
        x.fillStyle = '#a63d5c';
        x.beginPath();
        x.ellipse(0, 70, 34, 44, 0, 0, 7);
        x.fill();
        x.strokeStyle = '#8a7a46';
        x.lineWidth = 12;
        x.beginPath();
        x.moveTo(0, 100);
        x.lineTo(0, 240);
        x.stroke();
      });
      put(2, 1, () => {
        x.beginPath();
        x.moveTo(0, 230);
        x.bezierCurveTo(-150, 90, -110, -110, 0, -236);
        x.bezierCurveTo(110, -110, 150, 90, 0, 230);
        const g = x.createLinearGradient(-100, 0, 100, 0);
        g.addColorStop(0, '#d98a5c');
        g.addColorStop(0.5, '#b9714e');
        g.addColorStop(0.5, '#a3c25a');
        g.addColorStop(1, '#7fae45');
        x.fillStyle = g;
        x.fill();
      });
      bleed(x, 2048, 1024);
    });
  const list = [],
    add = (px, py, s, k, z = 0) => list.push([px, py, s, k, rnd() * 6.28, z, rnd(), rnd()]),
    g = new THREE.Group();
  scene.add(g);
  const wood = [];
  const bough = (pts, r0, r1, lv) => {
    const P = pts.map(([x, y, z = 0]) => at(x, y - OY, D + z));
    wood.push(limb(P, r0 * U, r1 * U, 8));
    const cu = new THREE.CatmullRomCurve3(pts.map(([x, y, z = 0]) => V(x, y, z))),
      n = cu.getLength() / (lv ? 15 : 26);
    for (let i = 1; i <= n; i++) {
      const p = cu.getPointAt(i / n);
      if (i / n < 0.12) continue;
      const m = lv ? 4 : 2;
      for (let j = 0; j < m; j++) {
        const a = rnd() * 6.28,
          d = rr(4, lv ? 25 : 30);
        const u = rnd();
        add(
          p.x + Math.cos(a) * d,
          p.y + Math.sin(a) * d * 0.8 + 5,
          rr(17, 27) * (u > 0.86 ? 0.62 : 1),
          u < 0.34 ? 0 : u < 0.56 ? 1 : u < 0.72 ? 2 : u < 0.8 ? 3 : u < 0.88 ? 4 : u < 0.95 ? 5 : 6,
          p.z + (u < 0.56 ? -0.07 : 0.05) + rr(-0.03, 0.03),
        );
      }
    }
  };
  const X = 0;
  bough(
    [
      [-60, -8],
      [70, 14],
      [190, 2],
      [330, 18, 0.1],
      [470, 6, 0.2],
      [600, 26, 0.3],
    ],
    17,
    3,
    0,
  );
  for (const [x, y, a, l] of [
    [60, 14, 0.6, 84],
    [130, 8, 0.3, 120],
    [215, 4, 0.8, 62],
    [300, 16, 0.35, 110],
    [390, 12, 0.7, 66],
    [470, 6, 0.3, 130],
    [540, 16, 0.8, 70],
    [250, 8, -0.3, 90],
    [430, 10, -0.3, 90],
    [10, 4, 1.35, 120],
    [595, 25, 0.3, 66],
  ]) {
    const e = [x + Math.cos(a) * l, y + Math.sin(a) * l * 0.8 + l * 0.1];
    bough(
      [
        [x, y, 0.05],
        [x + (e[0] - x) * 0.5, y + (e[1] - y) * 0.38 - 3, 0.06],
        [...e, 0.08],
      ],
      5,
      1.6,
      1,
    );
  }
  bough(
    [
      [LW + 40, -30],
      [LW - 110, 12],
      [LW - 230, 6, 0.1],
      [LW - 330, 26, 0.15],
    ],
    10,
    2.5,
    0,
  );
  for (const [x, a, l] of [
    [LW - 150, 2.4, 70],
    [LW - 240, 2.7, 80],
    [LW - 290, 2.0, 60],
  ])
    bough(
      [
        [x, 12],
        [x + Math.cos(a) * l * 0.5, 20],
        [x + Math.cos(a) * l, 12 + Math.sin(a) * l * 0.7],
      ],
      4,
      1.5,
      1,
    );
  // the first twelve limbs hang from the left corner, the rest from the right
  const limbs = [wood.slice(0, 12), wood.slice(12)].map((w) => {
    const q = new THREE.Mesh(THREE.mergeGeometries(w), lam('#8d6b74', { map: bark, fog: false }));
    g.add(q);
    return q;
  });
  const geo = new THREE.InstancedBufferGeometry(),
    p = new THREE.PlaneGeometry(1, 1);
  geo.index = p.index;
  geo.attributes.position = p.attributes.position;
  geo.attributes.uv = p.attributes.uv;
  list.sort((a, b) => b[5] - a[5]);
  geo.instanceCount = list.length;
  const A = [],
    B = [];
  for (const [x, y, s, k, r, z, q, w] of list) {
    const v = at(x, y - OY, D + z);
    A.push(v.x, v.y, v.z, (s * 2 * (D + z)) / F);
    B.push(r, k, q, w);
  }
  geo.setAttribute('a', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
  geo.setAttribute('b', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
  const fm = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      uniforms: { t: time, m: { value: ft }, sh: { value: 0 } },
      vertexShader: `attribute vec4 a,b;varying vec2 u;varying float l;uniform float t,sh;void main(){float r=(b.y>3.5?(b.x-3.14)*.35+3.14*step(b.y,5.5)*0.:b.x)+.09*sin(t*1.5+a.x*4.),s=sin(r),c=cos(r);vec3 q=vec3(mat2(c,s,-s,c)*position.xy,0.);float ax=(b.z-.5)*1.3+.10*sin(t*1.9+a.x*5.),ay=(b.w-.5)*1.3;q=vec3(q.x*cos(ay),q.y*cos(ax),q.x*sin(ay)+q.y*sin(ax));vec3 w=a.xyz+q*a.w;w.x+=a.x<0.?-sh:sh;w.y+=sin(t*.9+a.x*1.7)*.010;w.x+=sin(t*1.25+a.y*2.)*.007;u=vec2((uv.x+mod(b.y,4.))*.25,(uv.y+1.-floor(b.y/4.))*.5);l=.5+.5*dot(normalize(vec3(-sin(ay),-sin(ax),1.)),vec3(-.6,.74,.3))+q.y*.35;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
      fragmentShader:
        'varying vec2 u;varying float l;uniform sampler2D m;void main(){vec4 c=texture2D(m,u);float al=clamp((c.a-.5)/max(fwidth(c.a),.001)+.5,0.,1.);if(al<.02)discard;gl_FragColor=vec4(c.rgb*mix(vec3(.82,.66,.90),vec3(1.10,1.05,1.05),smoothstep(.38,.86,l)),al);}',
    }),
  );
  fm.frustumCulled = false;
  g.add(fm);
  M.fits.push((L) => {
    const d = (((L.LW - LW) / 2) * D) / F;
    fm.material.uniforms.sh.value = d;
    limbs[0].position.x = -d;
    limbs[1].position.x = d;
    g.position.y = (((L.OY - OY) * 1) / F) * D;
  });
  g.traverse((o) => o.layers.set(1));
}
scene.traverse((o) => {
  if (o.isLight) o.layers.enable(1);
});
M.cam.layers.enable(1);
