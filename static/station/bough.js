// The flowering bough over the lens. It hangs closest of all, so nothing on it is a picture: every petal, stamen, stalk
// and bud is a small shape of its own, lit through by the sun.
import * as M from './main.js';
import { surf } from './kit.js';
import { WIND, blowing } from './wind.js';
import { flower, limb } from './trees.js';
const { THREE, scene, rnd, rr, ss, at, F, LW, OY, SUN, QL } = M;
const V = (x, y, z) => new THREE.Vector3(x, y, z),
  phone = QL.name === 'phone',
  D = 2.6,
  U = D / F; // one pixel of the design, in metres, at that distance

// ---- shapes: four stages of opening, the bud, the cup behind a flower with its stalk, and the first bronze leaves
const N = phone ? [4, 5, 9] : [8, 9, 20],
  stages = [0.22, 0.42, 0.66, 0.95].map((open, i) => flower({ open, nu: N[0], nv: N[1], stamens: N[2], seed: i * 1.7 + 0.4 })),
  paint = (g, f) => {
    const p = g.attributes.position,
      c = [];
    for (let i = 0; i < p.count; i++) c.push(...f(p.getX(i), p.getY(i), p.getZ(i)));
    g.setAttribute('col', new THREE.Float32BufferAttribute(c, 3));
    g.setAttribute('pv', new THREE.Float32BufferAttribute(new Float32Array(p.count * 2).fill(9), 2));
    return g;
  },
  mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k),
  bud = (() => {
    const g = new THREE.SphereGeometry(0.42, 14, 12);
    g.rotateX(Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      // petals rolled round each other
      const x = p.getX(i),
        y = p.getY(i),
        z = p.getZ(i),
        k = 1 + 0.07 * Math.sin(Math.atan2(y, x) * 3 + z * 6);
      p.setXYZ(i, x * 0.72 * k, y * 0.72 * k, z * 1.15 + 0.3);
    }
    g.computeVertexNormals();
    return paint(g, (x, y, z) => mix([0.93, 0.34, 0.52], [1, 0.62, 0.75], ss(0.1, 0.7, z)));
  })(),
  cup = (() => {
    const g = new THREE.LatheGeometry(
      [
        [0.02, -0.52],
        [0.07, -0.47],
        [0.10, -0.32],
        [0.085, -0.12],
        [0.15, 0.02],
        [0.05, 0.06],
      ].map(([x, y]) => new THREE.Vector2(x, y)),
      10,
    );
    g.rotateX(Math.PI / 2);
    return paint(g, (x, y, z) => mix([0.30, 0.33, 0.10], [0.42, 0.08, 0.12], ss(-0.5, -0.2, z)));
  })(),
  leaf = (() => {
    const g = new THREE.PlaneGeometry(1, 1, 4, 12),
      p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const e = p.getX(i) * 2,
        v = p.getY(i) + 0.5,
        w = 0.27 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.8)), 0.9) * (1 - 0.35 * v) + 0.004;
      p.setXYZ(i, e * w, v, Math.abs(e) * w * 0.55 - v * v * 0.28);
    }
    g.computeVertexNormals();
    return paint(g, (x, y) => mix([0.40, 0.16, 0.06], [0.42, 0.40, 0.09], ss(0.1, 0.9, y + x * 0.6)));
  })(),
  stalk = paint(new THREE.CylinderGeometry(1, 1, 1, phone ? 5 : 8, 1, true), () => [0.38, 0.36, 0.12]);

// ---- where everything hangs
const put = { bud: [], cup: [], leaf: [], stalk: [] },
  open = stages.map(() => []),
  heads = [],
  wood = [],
  o = new THREE.Object3D(),
  Z = V(0, 0, 1),
  Y = V(0, 1, 0);
// an umbel: three to five flowers on stalks from one knot of the twig
const umbel = (c, side, big) => {
  const n = 3 + ((rnd() * 3) | 0),
    turn = rnd() * 6.28;
  for (let i = 0; i < n; i++) {
    const a = turn + (i / n) * 6.28318531 + rr(-0.3, 0.3),
      // they hang, and most of them look at whoever stands below
      d = V(Math.cos(a) * rr(0.7, 1), Math.sin(a) * rr(0.5, 0.85) - 0.35, rr(-0.35, 0.65)).normalize(),
      l = rr(19, 32) * U * big,
      e = c.clone().addScaledVector(d, l),
      face = d.clone().multiplyScalar(0.62).add(V(rr(-0.35, 0.35), rr(-0.45, 0.2), 0.75)).normalize(),
      young = rnd() < 0.13,
      s = (young ? rr(9, 12) : rr(15, 20)) * U * big;
    o.position.copy(e);
    o.quaternion.setFromUnitVectors(Z, face);
    o.rotateZ(rnd() * 6.28);
    o.scale.setScalar(s);
    o.updateMatrix();
    const it = { m: o.matrix.clone(), p: e, side, c };
    heads.push(it);
    (young ? put.bud : open[Math.min(3, (rnd() * 4) | 0)]).push(it);
    put.cup.push({ ...it, of: it });
    const base = e.clone().addScaledVector(face, -0.5 * s);
    const g = base.clone().sub(c);
    o.position.copy(c).add(base).multiplyScalar(0.5);
    o.quaternion.setFromUnitVectors(Y, g.clone().normalize());
    o.scale.set(0.9 * U, g.length(), 0.9 * U);
    o.updateMatrix();
    put.stalk.push({ m: o.matrix.clone(), p: base, side, c, of: it });
  }
  if (rnd() < 0.3) {
    const d = V(rr(-1, 1), rr(-0.2, 1), rr(-0.1, 0.6)).normalize();
    o.position.copy(c);
    o.quaternion.setFromUnitVectors(Y, d);
    o.rotateY(rnd() * 6);
    o.scale.setScalar(rr(24, 40) * U * big);
    o.updateMatrix();
    put.leaf.push({ m: o.matrix.clone(), p: c.clone().addScaledVector(d, 20 * U), side, c });
  }
};
const bough = (side, pts, r0, r1, every) => {
  const P = pts.map(([x, y, z = 0]) => at(x, y - OY, D + z)),
    cu = new THREE.CatmullRomCurve3(P, false, 'centripetal'),
    n = Math.max(P.length * 2, Math.round(cu.getLength() / (every * U)));
  // knots where the flowers sit
  const Q = [],
    R = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    Q.push(cu.getPointAt(u).add(V(rr(-1, 1), rr(-1, 1), rr(-1, 1)).multiplyScalar(i && i < n ? 1.3 * U : 0)));
    R.push((r0 + (r1 - r0) * Math.pow(u, 0.8)) * U * (i % 2 ? 1.0 : 1.12));
    if (u > 0.1) umbel(Q[i].clone().add(V(0, -R[i] * 0.5, rr(-0.5, 1) * R[i])), side, rr(0.9, 1.08) * (i === n ? 1.1 : 1));
  }
  wood.push([side, limb(Q, R, phone ? 8 : 16, 0, true)]);
};
bough(
  0,
  [
    [-60, -8],
    [70, 14],
    [190, 2],
    [330, 18, 0.1],
    [470, 6, 0.2],
    [600, 26, 0.3],
  ],
  15,
  3,
  34,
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
  bough(0, [[x, y, 0.05], [x + (e[0] - x) * 0.5, y + (e[1] - y) * 0.38 - 3, 0.06], [...e, 0.08]], 4.4, 1.6, 27);
}
bough(
  1,
  [
    [LW + 40, -52],
    [LW - 110, -14],
    [LW - 230, 2, 0.1],
    [LW - 330, 24, 0.15],
  ],
  10,
  2.5,
  34,
);
for (const [x, a, l] of [
  [LW - 176, 2.5, 66],
  [LW - 240, 2.7, 80],
  [LW - 290, 2.0, 60],
])
  bough(1, [[x, 12], [x + Math.cos(a) * l * 0.5, 20], [x + Math.cos(a) * l, 12 + Math.sin(a) * l * 0.7]], 4, 1.5, 27);

// ---- how much sun and sky each flower gets past the others
for (const h of heads) {
  let sun = 0,
    sky = 0;
  for (const q of heads) {
    if (q === h) continue;
    const d = q.p.clone().sub(h.p),
      l = d.length();
    if (l > 0.42) continue;
    const s = d.dot(SUN),
      off = Math.sqrt(Math.max(0, l * l - s * s));
    if (s > 0) sun += Math.exp(-Math.pow(off / 0.042, 2)) * 0.26;
    if (l < 0.13 && d.y > -0.02) sky += 0.11 * (1 - l / 0.13);
  }
  h.sun = 0.3 + 0.7 * Math.exp(-sun);
  h.sky = Math.max(0.6, 1 - sky * 0.6);
}

// ---- drawing it
const g = new THREE.Group(),
  apart = { value: 0 };
scene.add(g);
const mat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: { ...blowing, apart },
  vertexShader: `attribute vec3 col;attribute vec2 pv;attribute vec4 l;varying vec3 N,C,P;varying vec2 q;varying vec3 L;uniform float apart;${WIND}
    void main(){vec4 p=instanceMatrix*vec4(position,1.);
      // the flowers of one umbel swing together, each trembles a little by itself
      p.xyz+=wind(vec3(l.w*3.,0.,l.w),.012)+wind(p.xyz*3.+l.z*9.,.0035);p.x+=apart*l.w;
      P=p.xyz;N=mat3(instanceMatrix)*normal;C=col;q=pv;L=l.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`,
  fragmentShader: `varying vec3 N,C,P;varying vec2 q;varying vec3 L;
    const vec3 S=vec3(${SUN.toArray()
      .map((v) => v.toFixed(4))
      .join()});
    void main(){vec3 n=normalize(N)*(gl_FrontFacing?1.:-1.),c=C;float petal=step(q.y,2.);
      // veins fan out from the claw of the petal; the blush gathers along them
      float e=q.x*(1.-.25*q.y),w=max(fwidth(e*9.),.02),v=abs(fract(e*4.5+.5*sin(q.y*2.+e*3.)*.3)-.5)*2.;
      float vein=petal*smoothstep(.16+w,.02,v)*smoothstep(.02,.3,q.y)*smoothstep(1.,.55,q.y);
      c=mix(c,c*vec3(.97,.70,.80),vein*.42);
      float l=dot(n,S),deep=petal>.5?mix(.62,1.,smoothstep(.0,.5,q.y)):.85;
      vec3 o=c*vec3(1.42,1.27,1.16)*smoothstep(-.35,.80,l)*L.x
        +c*vec3(.62,.56,.74)*(.72+.28*n.y)*L.y*deep
        +c*vec3(.30,.27,.26)*max(0.,-n.y)*L.y
        // sun from behind comes through the petal, pinker for it
        +mix(c*c,c,.45)*vec3(1.05,.70,.82)*petal*smoothstep(.25,-.7,l)*L.x*(1.-.3*vein);
      vec3 h=normalize(S+normalize(cameraPosition-P));o+=vec3(1.,.96,.92)*pow(max(dot(n,h),0.),26.)*.10*L.x;
      gl_FragColor=vec4(o,1.);}`,
});
const show = (geo, list) => {
  if (!list.length) return;
  const q = new THREE.InstancedMesh(geo.index ? geo.clone() : geo, mat, list.length),
    A = new Float32Array(list.length * 4);
  list.forEach((it, i) => {
    q.setMatrixAt(i, it.m);
    const h = it.of || it;
    A.set([h.sun ?? 0.8, h.sky ?? 0.85, rnd(), it.side ? 1 : -1], i * 4);
  });
  q.geometry.setAttribute('l', new THREE.InstancedBufferAttribute(A, 4));
  q.frustumCulled = false;
  g.add(q);
};
stages.forEach((s, i) => show(s, open[i]));
show(bud, put.bud);
show(cup, put.cup);
show(leaf, put.leaf);
show(stalk, put.stalk);
const bark = surf('bark', { bump: 1.2, rough: 1, scale: 0.35, tint: '#a39396', fog: false }),
  limbs = [0, 1].map((side) => {
    const q = new THREE.Mesh(THREE.mergeGeometries(wood.filter((w) => w[0] === side).map((w) => w[1])), bark);
    q.frustumCulled = false;
    g.add(q);
    return q;
  });
M.fits.push((L) => {
  const d = (((L.LW - LW) / 2) * D) / F;
  apart.value = d;
  limbs[0].position.x = -d;
  limbs[1].position.x = d;
  g.position.y = ((L.OY - OY) / F) * D;
});
g.traverse((x) => x.layers.set(1));
export { g as overhead, limbs };
