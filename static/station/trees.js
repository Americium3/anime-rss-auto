// Cherry trees in flower. The branches are grown, not drawn: points of light are scattered through the shape the crown
// should fill, and every twig creeps towards the ones nearest to it. The blossom is modelled petal by petal, gathered
// into clusters, and photographed once into an atlas that the thousands of clusters on the trees then share.
import * as M from './main.js';
import { surf, geo, Bag, shared, glsl } from './kit.js';
import { AIR } from './air.js';
import { caster, VEIL } from './light.js';
import { WIND, blowing } from './wind.js';
import { early, ready, job, gate } from './prep.js';
const { THREE, scene, renderer, rnd, rr, ss, SUN, QL } = M;
const V = (x, y, z) => new THREE.Vector3(x, y, z),
  fine = QL.name !== 'phone';

// ---------------------------------------------------------------- a flower
// Five petals, each a curved patch with a notch in its tip, blushing towards the heart; stamens with yellow heads.
// `col` is linear.
export const merge = (L) => {
  let n = 0,
    m = 0;
  for (const g of L) {
    n += g.p.length / 3;
    m += g.i.length;
  }
  const P = new Float32Array(n * 3),
    N = new Float32Array(n * 3),
    C = new Float32Array(n * 3),
    E = new Float32Array(n * 2).fill(9),
    I = new Uint32Array(m);
  let a = 0,
    b = 0;
  for (const g of L) {
    P.set(g.p, a * 3);
    N.set(g.n, a * 3);
    C.set(g.c, a * 3);
    if (g.e) E.set(g.e, a * 2);
    for (const i of g.i) I[b++] = i + a;
    a += g.p.length / 3;
  }
  const q = new THREE.BufferGeometry();
  q.setAttribute('position', new THREE.BufferAttribute(P, 3));
  q.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  q.setAttribute('col', new THREE.BufferAttribute(C, 3));
  // across and along the petal; 9 on everything that is no petal
  q.setAttribute('pv', new THREE.BufferAttribute(E, 2));
  q.setIndex(new THREE.BufferAttribute(I, 1));
  return q;
};
const lerp3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
export const petal = (turn, open, nu, nv, j) => {
  const p = [],
    c = [],
    e2 = [],
    i = [],
    cs = Math.cos(turn),
    sn = Math.sin(turn);
  for (let y = 0; y <= nv; y++)
    for (let x = 0; x <= nu; x++) {
      const v = y / nv,
        e = (x / nu) * 2 - 1,
        w = 0.40 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 0.80 + 0.06)), 0.8) * (v > 0.9 ? 1 - (v - 0.9) * 2.2 : 1),
        px = e * w,
        notch = 0.13 * Math.exp(-Math.pow(e / 0.28, 2)) * ss(0.75, 1, v),
        r = 0.05 + v * 0.95 - notch - 0.05 * e * e * v,
        // a shallow spoon: the sides rise, the tip bends back a little
        z = open * r * 0.55 + 0.30 * e * e * w + 0.05 * Math.sin(v * 5 + j * 3) - 0.16 * v * v * v,
        k = Math.pow(v, 0.65);
      p.push(px * cs - r * sn, px * sn + r * cs, z);
      e2.push(e, v);
      const vein = 1 - 0.10 * Math.pow(Math.abs(Math.sin(e * 7)), 6) * v;
      c.push(...lerp3(lerp3([0.90, 0.26, 0.45], [0.99, 0.66, 0.79], Math.min(1, k * 2.1)), [1, 0.85, 0.91], ss(0.35, 0.95, v)).map((q) => q * vein));
      if (x && y) {
        const a = y * (nu + 1) + x,
          b = a - nu - 1;
        i.push(b - 1, b, a, b - 1, a, a - 1);
      }
    }
  return { p, c, e: e2, i };
};
export const withNormals = (g) => {
  const q = new THREE.BufferGeometry();
  q.setAttribute('position', new THREE.Float32BufferAttribute(g.p, 3));
  q.setIndex(g.i);
  q.computeVertexNormals();
  return { ...g, n: q.attributes.normal.array };
};
export const flower = ({ open = 0.35, nu = 4, nv = 5, stamens = 12, seed = 0 } = {}) => {
  const L = [];
  for (let k = 0; k < 5; k++) L.push(withNormals(petal(k * 1.2566 + Math.sin(seed + k * 4) * 0.1, open + 0.12 * Math.sin(seed * 3 + k * 2), nu, nv, k + seed)));
  for (let k = 0; k < stamens; k++) {
    const a = k * 2.39996 + seed,
      l = 0.24 + 0.16 * ((k * 7) % 5) / 5,
      t = [Math.cos(a) * l, Math.sin(a) * l, 0.30 + 0.10 * ((k * 3) % 4) / 4 - l * 0.25],
      s = [-Math.sin(a) * 0.011, Math.cos(a) * 0.011, 0],
      R = [1, 0.62, 0.70],
      Y = [0.98, 0.62, 0.12],
      d = 0.034;
    L.push(
      withNormals({ p: [-s[0], -s[1], 0.04, s[0], s[1], 0.04, t[0] + s[0], t[1] + s[1], t[2], t[0] - s[0], t[1] - s[1], t[2]], c: [...R, ...R, ...R, ...R], i: [0, 1, 2, 0, 2, 3] }),
      withNormals({ p: [t[0] - d, t[1], t[2], t[0], t[1] - d, t[2], t[0] + d, t[1], t[2], t[0], t[1] + d, t[2], t[0], t[1], t[2] + d], c: [...Y, ...Y, ...Y, ...Y, ...Y], i: [0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4] }),
    );
  }
  return merge(L);
};
// a bud is a flower that has not opened: a drop of darker pink on its stalk
const bud = () => {
  const s = new THREE.SphereGeometry(0.36, 10, 8);
  s.scale(0.72, 0.72, 1.1);
  const n = s.attributes.position.count,
    c = [];
  for (let i = 0; i < n; i++) c.push(...lerp3([0.30, 0.10, 0.12], [0.93, 0.36, 0.53], ss(-0.3, 0.0, s.attributes.position.getZ(i))));
  s.setAttribute('col', new THREE.Float32BufferAttribute(c, 3));
  return s;
};

// ---------------------------------------------------------------- the atlas
// Four by two clusters. The first picture keeps colour and outline, the second which way each petal faces and how deep
// in the cluster it lies.
const COLS = 4,
  ROWS = 2,
  CELL = QL.name === 'phone' ? 256 : 512;
export const atlas = (() => {
  const T = [0, 1].map((i) => {
      const t = new THREE.WebGLRenderTarget(COLS * CELL, ROWS * CELL, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 });
      t.texture.colorSpace = i ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      return t;
    }),
    m = ['c*mix(vec3(.80,.66,.76),vec3(1.),d)', '(normalize(n)*(gl_FrontFacing?1.:-1.)).xy*.5+.5,d'].map(
      (what) =>
        new THREE.RawShaderMaterial({
          glslVersion: '300 es',
          side: THREE.DoubleSide,
          vertexShader: `in vec3 position,normal,col;in mat4 instanceMatrix;uniform mat4 viewMatrix,projectionMatrix;out vec3 n,c,w;void main(){vec4 p=instanceMatrix*vec4(position,1.);n=mat3(instanceMatrix)*normal;c=col;w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`,
          fragmentShader: `precision highp float;in vec3 n,c,w;out vec4 o;void main(){float d=smoothstep(-.34,.36,w.z);o=vec4(${what},1.);}`,
        }),
    ),
    S = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(-COLS / 2, COLS / 2, ROWS / 2, -ROWS / 2, 0, 4),
    kinds = [flower({ seed: 1, open: 0.2 }), flower({ seed: 2, open: 0.45 }), flower({ seed: 3, open: 0.75, stamens: 8 }), bud()],
    put = kinds.map(() => []),
    stalks = [],
    o = new THREE.Object3D(),
    up = V(0, 0, 1);
  cam.position.z = 2;
  for (let k = 0; k < COLS * ROWS; k++) {
    const cx = (k % COLS) - COLS / 2 + 0.5,
      cy = Math.floor(k / COLS) - ROWS / 2 + 0.5,
      // full balls, then looser sprays with gaps in them
      sparse = k > 4,
      n = sparse ? 17 : 46,
      R = sparse ? 0.33 : 0.30,
      // two or three umbels side by side on the same twig, never a round ball
      sub = Array.from({ length: 3 }, (_, i) => [Math.cos(k * 1.7 + i * 2.3) * 0.13, Math.sin(k * 1.7 + i * 2.3) * 0.13, rr(0.62, 0.95)]);
    for (let i = 0; i < n; i++) {
      const u = rnd() * 2 - 1,
        a = rnd() * 6.28318531,
        q = Math.sqrt(1 - u * u),
        d = V(Math.cos(a) * q, Math.sin(a) * q, u * 0.8 + 0.25).normalize(),
        m = sub[i % 3],
        r = R * m[2] * (sparse ? rr(0.35, 1.05) : rr(0.72, 1.06)),
        s = rr(0.095, 0.125) * (sparse ? 1.05 : 1),
        w = rnd();
      o.position.set(cx + m[0] + d.x * r, cy + m[1] + d.y * r, d.z * r);
      d.add(V(rr(-0.4, 0.4), rr(-0.4, 0.4), 0.35)).normalize();
      o.quaternion.setFromUnitVectors(up, d);
      o.rotateZ(rnd() * 6);
      o.scale.setScalar(w > 0.93 ? s * 0.6 : s);
      o.updateMatrix();
      put[w > 0.93 ? 3 : w > 0.62 ? 2 : w > 0.3 ? 1 : 0].push(o.matrix.clone());
      stalks.push([V(cx, cy - 0.02, -0.05), o.position.clone()]);
    }
  }
  kinds.forEach((g, i) => {
    const q = new THREE.InstancedMesh(g, m[0], put[i].length);
    put[i].forEach((x, j) => q.setMatrixAt(j, x));
    q.frustumCulled = false;
    S.add(q);
  });
  {
    // stalks from the twig to every flower
    const g = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
    g.setAttribute('col', new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, () => [0.52, 0.34, 0.24]).flat(), 3));
    const q = new THREE.InstancedMesh(g, m[0], stalks.length);
    stalks.forEach(([a, b], j) => {
      const d = b.clone().sub(a);
      o.position.copy(a).add(b).multiplyScalar(0.5);
      o.quaternion.setFromUnitVectors(V(0, 1, 0), d.clone().normalize());
      o.scale.set(0.0045, d.length(), 0.0045);
      o.updateMatrix();
      q.setMatrixAt(j, o.matrix);
    });
    q.frustumCulled = false;
    S.add(q);
  }
  const wear = (i) => S.children.forEach((q) => (q.material = m[i])),
    want = m.map((_, i) => (wear(i), early(S, cam, T[i]))).flat();
  job('blossom', async () => {
    await ready(want);
    const col = renderer.getClearColor(new THREE.Color()).clone(),
      al = renderer.getClearAlpha();
    for (let i = 0; i < 2; i++) {
      wear(i);
      // what the edge pixels bleed into when the picture is made smaller is blossom as well
      renderer.setClearColor(new THREE.Color(0.95, 0.62, 0.74), 0);
      renderer.setRenderTarget(T[i]);
      renderer.clear();
      renderer.render(S, cam);
      renderer.setRenderTarget(null);
      renderer.setClearColor(col, al);
      m[i].dispose();
      await gate();
    }
  });
  return { a: T[0].texture, b: T[1].texture };
})();

// ---------------------------------------------------------------- blossom on the tree
const CUT = `float cut(float a){return clamp((a-.40)/max(fwidth(a),.001)+.5,0.,1.);}`;
export const blossom = new THREE.ShaderMaterial({
  alphaToCoverage: true,
  uniforms: {
    ...blowing,
    A: { value: atlas.a },
    B: { value: atlas.b },
    uGI: shared.uGI,
    uVeil: shared.uVeil,
  },
  vertexShader: `attribute vec4 a,b;attribute vec3 n;varying vec2 u,cs;varying vec3 N;varying float ao,dz,sd,vs;varying vec3 gU,gD;${WIND}${glsl.bounce}${VEIL}
    void main(){vec4 w=modelMatrix*vec4(a.xyz,1.);vs=b.w*veil(w.xz);around(w.xyz);gU=falls(vec3(0.,1.,0.));gD=falls(vec3(0.,-1.,0.));
      w.xyz+=wind(w.xyz,.055);vec4 v=viewMatrix*w;float r=b.x+.10*sin(t*1.6+a.x*3.),s=sin(r),c=cos(r),k=a.w*length(modelMatrix[0].xyz);cs=vec2(c,s);
      vec2 q=mat2(c,s,-s,c)*position.xy;v.xy+=q*k;v.z+=k*.62*(1.-dot(q,q)*1.6);
      u=(uv+vec2(mod(b.y,${COLS}.),floor(b.y/${COLS}.)))/vec2(${COLS}.,${ROWS}.);N=normalize(mat3(modelMatrix)*n+vec3(q,0.)*.9);ao=b.z;sd=fract(a.x*7.13+a.z*3.71);dz=-v.z;gl_Position=projectionMatrix*v;}`,
  fragmentShader: `varying vec2 u,cs;varying vec3 N;varying float ao,dz,sd,vs;varying vec3 gU,gD;uniform sampler2D A,B;${AIR}${CUT}
    const vec3 S=vec3(${SUN.toArray()
      .map((v) => v.toFixed(4))
      .join()});
    void main(){vec4 c=texture2D(A,u);float al=cut(c.a);if(al<.02)discard;vec4 b=texture2D(B,u);
      vec2 q=b.xy*2.-1.;q=mat2(cs.x,cs.y,-cs.y,cs.x)*q;vec3 n=normalize(N*1.15+vec3(q,sqrt(max(0.,1.-dot(q,q))))*.85);
      float l=dot(n,S),in_=mix(.66,1.,b.z)*mix(.50,1.,ao);vec3 k=c.rgb*(.95+.10*sd);
      vec3 o=k*vec3(1.30,1.16,1.05)*smoothstep(-.25,.95,l)*vs*mix(.82,1.,b.z)
        // the sky fills the shade from above, the sunny ground from below
        +k*mix(gD,gU,.5+.5*n.y)*vec3(1.02,.86,.94)*in_
        // petals let light through, and it comes out pinker
        +k*vec3(.50,.22,.33)*(.25+.75*vs)*(1.-smoothstep(-.7,.6,l))*in_;
      gl_FragColor=vec4(air(o,dz),al);}`,
});
export const quads = (list, mat) => {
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
    B.set([l.r, l.k, l.ao, l.sun ?? rnd()], i * 4);
    N.set([l.n.x, l.n.y, l.n.z], i * 3);
  });
  g.setAttribute('a', new THREE.InstancedBufferAttribute(A, 4));
  g.setAttribute('b', new THREE.InstancedBufferAttribute(B, 4));
  g.setAttribute('n', new THREE.InstancedBufferAttribute(N, 3));
  const q = new THREE.Mesh(g, mat);
  q.frustumCulled = false;
  q.userData.reach = (i) => [0, A[i * 4 + 3] * 0.72 + 0.2];
  return q;
};

// ---------------------------------------------------------------- wood
const barkM = surf('bark', { bump: 1.6, dirt: 0.35, rough: 1.05, tint: '#dccbc6' });
const MTR = 0.9; // one tile of bark, in metres
// a limb through points with a radius at each; the foot of a trunk spreads into roots
export const limb = (pts, rad, seg, foot = 0, near = false) => {
  const cu = new THREE.CatmullRomCurve3(pts, false, 'centripetal'),
    n = Math.max(2, (pts.length - 1) * (seg > 8 ? 3 : 2)),
    L = cu.getLength(),
    // whole tiles round the limb, or the bark has a seam
    // (right before the lens the seam goes to the back instead, and the bark keeps its size)
    around = near ? 6.28 * rad[0] : Math.max(1, Math.round((6.28 * rad[0]) / MTR)) * MTR,
    P = [],
    A = [],
    I = [],
    T = V(0, 0, 0),
    X = near ? V(0, 0, -1) : V(1, 0, 0),
    Y = V(0, 0, 0),
    c = V(0, 0, 0),
    ph = rnd() * 6;
  for (let i = 0; i <= n; i++) {
    const u = i / n,
      f = u * (rad.length - 1),
      j = Math.min(rad.length - 2, Math.floor(f)),
      r0 = rad[j] + (rad[j + 1] - rad[j]) * (f - j);
    cu.getPoint(u, c);
    cu.getTangent(u, T);
    X.addScaledVector(T, -X.dot(T)).normalize();
    Y.crossVectors(T, X);
    for (let k = 0; k <= seg; k++) {
      const a = (k / seg) * 6.28318531,
        q = ((k % seg) / seg) * 6.28318531;
      let r = r0;
      if (foot) {
        const h = u * L,
          root = Math.exp(-h / 0.34);
        r *= 1 + 0.07 * Math.sin(q * 3 + ph + h * 1.1) + 0.045 * Math.sin(q * 5 - ph * 2 + h * 0.7) + root * (0.55 + 0.42 * Math.pow(0.5 + 0.5 * Math.sin(q * 5 + ph), 2));
      } else r *= 1 + 0.05 * Math.sin(q * 2 + ph + u * 7);
      P.push(c.x + (X.x * Math.cos(a) + Y.x * Math.sin(a)) * r, c.y + (X.y * Math.cos(a) + Y.y * Math.sin(a)) * r, c.z + (X.z * Math.cos(a) + Y.z * Math.sin(a)) * r);
      A.push((k / seg) * around, u * L, 0);
      if (i && k) {
        const e = i * (seg + 1) + k,
          d = e - seg - 1;
        I.push(d - 1, d, e, d - 1, e, e - 1);
      }
    }
  }
  const g = geo(P, P, I);
  g.computeVertexNormals();
  // the two edges of the wrap share their normals
  const N = g.attributes.normal;
  for (let i = 0; i <= n; i++) {
    const a = i * (seg + 1),
      b = a + seg,
      v = V(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize();
    N.setXYZ(a, v.x, v.y, v.z);
    N.setXYZ(b, v.x, v.y, v.z);
  }
  g.setAttribute('lp', new THREE.Float32BufferAttribute(A, 3));
  return g;
};
/* tree({ fork, spread, top, lean, girth, clouds, twigs })
   fork: height where the trunk divides. spread, top: how wide and how high the crown is. clouds: into how many masses the
   blossom gathers; the sky shows between them. */
const tree = ({ fork, spread, top, lean, girth, clouds, twigs }) => {
  const LOW = fork + 0.9,
    H = top - LOW,
    // ---- the masses: a ring low down, a smaller one above it, one or two on top
    mass = [];
  for (let i = 0; i < clouds; i++) {
    const tier = i < clouds * 0.55 ? 0 : i < clouds * 0.88 ? 1 : 2,
      a = i * 2.39996 + rr(-0.3, 0.3),
      r = spread * [0.70, 0.40, 0.10][tier] * rr(0.86, 1.12);
    mass.push({
      c: V(Math.cos(a) * r, LOW + H * [0.22, 0.56, 0.80][tier] + rr(-0.25, 0.25), Math.sin(a) * r * 0.9),
      r: V(1, 0.62, 1).multiplyScalar(spread * [0.36, 0.34, 0.32][tier] * rr(0.85, 1.12)),
    });
  }
  const goal = [];
  for (const m of mass)
    for (let i = 0; i < twigs; i++) {
      const d = V(rr(-1, 1), rr(-1, 1), rr(-1, 1));
      if (d.length() > 1) d.normalize();
      // most of them near the outside, where the light is
      d.multiplyScalar(0.55 + 0.45 * rnd());
      goal.push({ p: V(m.c.x + d.x * m.r.x, m.c.y + d.y * m.r.y, m.c.z + d.z * m.r.z), n: 0, d: 1e9 });
    }
  // ---- trunk and the first limbs, laid by hand
  const node = [],
    put = (p, from) => {
      node.push({ p, from, kids: [], r: 0 });
      if (from >= 0) node[from].kids.push(node.length - 1);
      return node.length - 1;
    };
  let at = put(V(0, -0.35, 0), -1);
  const bend = rnd() * 6,
    trunk = 6;
  for (let i = 1; i <= trunk; i++) {
    const u = i / trunk;
    at = put(V(lean[0] * u * u + 0.09 * Math.sin(u * 4 + bend), -0.35 + (fork + 0.35) * u, lean[1] * u + 0.07 * Math.cos(u * 3.4 + bend)), at);
  }
  const low = mass.filter((_, i) => i < clouds * 0.55),
    MAIN = 4;
  low.forEach((m, i) => {
    let k = [at, at - 1, at, at - 2][i] ?? 0;
    // the first four leave the trunk, one above the other; the rest branch off those, halfway out
    if (i >= MAIN) {
      let best = 1e9;
      for (let j = at + 1; j <= at + MAIN * 7; j++) {
        const u = (j - at - 1) % 7,
          d = node[j].p.distanceTo(m.c) + Math.abs(u - 2) * 0.35;
        if (d < best) {
          best = d;
          k = j;
        }
      }
    }
    const a = node[k].p.clone(),
      e = m.c.clone().lerp(a, 0.28);
    for (let j = 1; j <= 7; j++) {
      const u = j / 7,
        p = a.clone().lerp(e, u);
      // a limb leaves the trunk steeply, then levels out
      p.y += Math.sin(u * Math.PI) * 0.28 * a.distanceTo(e) * 0.5;
      p.x += Math.sin(u * 6 + i * 2) * 0.10;
      p.z += Math.cos(u * 5 + i * 3) * 0.10;
      k = put(p, k);
    }
  });
  // ---- growth
  const near = (g, from) => {
    for (let i = from; i < node.length; i++) {
      const d = g.p.distanceToSquared(node[i].p);
      if (d < g.d) {
        g.d = d;
        g.n = i;
      }
    }
  };
  let live = goal.slice(),
    seen = 1;
  for (const g of live) near(g, 1);
  const STEP = 0.2;
  for (let round = 0; round < 70 && live.length; round++) {
    const pull = new Map();
    for (const g of live) {
      const v = pull.get(g.n) || pull.set(g.n, Object.assign(V(0, 0, 0), { n: 0 })).get(g.n),
        d = g.p.clone().sub(node[g.n].p).normalize();
      v.add(d);
      v.n++;
      v.any = d;
    }
    // pulled to all sides at once a twig would stay where it is and knot itself into a ball: it makes for one of them
    if (!fine) for (const v of pull.values()) if (v.length() < v.n * 0.4) v.copy(v.any);
    seen = node.length;
    for (const [i, v] of pull) {
      const a = node[i],
        b = a.from >= 0 ? a.p.clone().sub(node[a.from].p).normalize() : V(0, 1, 0);
      v.normalize().addScaledVector(b, 0.55).add(V(rr(-0.22, 0.22), rr(-0.20, 0.16), rr(-0.22, 0.22))).normalize();
      put(a.p.clone().addScaledVector(v, STEP * rr(0.85, 1.15)), i);
    }
    for (const g of live) near(g, seen);
    live = live.filter((g) => g.d > 0.068);
  }
  // ---- thickness: a limb is as thick as all it carries
  for (let i = node.length - 1; i >= 0; i--) {
    const q = node[i];
    q.n = q.kids.length ? q.kids.reduce((s, k) => s + node[k].n, 0) : 1;
  }
  const e = Math.log(node[0].n) / Math.log(girth / 0.0075);
  for (const q of node) q.r = 0.0075 * Math.pow(q.n, 1 / e);
  // ---- limbs from the thickest child down
  const wood = [],
    todo = [[-1, 0]];
  while (todo.length) {
    const [from, first] = todo.pop(),
      pts = [],
      rad = [];
    if (from >= 0) {
      pts.push(node[from].p);
      rad.push(node[first].r * 1.25);
    }
    let i = first;
    for (;;) {
      pts.push(node[i].p);
      rad.push(node[i].r);
      const K = node[i].kids.slice().sort((a, b) => node[b].r - node[a].r);
      if (!K.length) break;
      for (const k of K.slice(1)) todo.push([i, k]);
      i = K[0];
    }
    if (pts.length < 2) continue;
    rad[rad.length - 1] *= 0.35;
    const r = rad[0];
    if (r < 0.011 && !fine) continue;
    // three points in a row are enough of a thin twig
    const thin = r < 0.02 && pts.length > 3 ? [pts.filter((_, j) => j % 2 === 0 || j === pts.length - 1), rad.filter((_, j) => j % 2 === 0 || j === pts.length - 1)] : [pts, rad];
    wood.push(limb(thin[0], thin[1], from < 0 ? (fine ? 30 : 14) : r > 0.07 ? 14 : r > 0.025 ? 8 : 4, from < 0));
    wood[wood.length - 1].r = r;
  }
  // ---- blossom on everything thin
  const list = [],
    mid = V(0, LOW + H * 0.3, 0);
  node.forEach((q, i) => {
    // the limbs inside the crown carry some too, so that the wood shows only in glimpses
    if (q.r > 0.062 || i < trunk + 2 || (q.r > 0.034 && rnd() < 0.35)) return;
    let m = null,
      best = 9;
    for (const c of mass) {
      const d = Math.hypot((q.p.x - c.c.x) / c.r.x, (q.p.y - c.c.y) / c.r.y, (q.p.z - c.c.z) / c.r.z);
      if (d < best) {
        best = d;
        m = c;
      }
    }
    if (best > 1.45) return;
    const tip = !q.kids.length,
      n = tip ? 2 : q.r > 0.034 ? 2 : rnd() < 0.72 ? 1 : 0;
    for (let j = 0; j < n; j++) {
      const p = q.p.clone().add(V(rr(-1, 1), rr(-0.8, 0.9), rr(-1, 1)).multiplyScalar(0.115 + q.r * 2.2)),
        d = V((p.x - m.c.x) / m.r.x, (p.y - m.c.y) / m.r.y, (p.z - m.c.z) / m.r.z),
        w = p.clone().sub(mid).normalize();
      d.normalize().addScaledVector(w, 0.45).normalize();
      list.push({
        p,
        s: rr(0.34, 0.56) * (tip ? 1 : 0.9),
        r: rnd() * 6.28,
        k: tip && rnd() < 0.42 ? 5 + ((rnd() * 3) | 0) : (rnd() * 5) | 0,
        n: d,
      });
    }
  });
  for (let i = list.length - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    [list[i], list[j]] = [list[j], list[i]];
  }
  // ---- how much light comes through: the blossom as a fog of varying thickness, walked through cell by cell
  const S = 0.32,
    NX = Math.ceil((spread * 3) / S),
    NY = Math.ceil((top + 2) / S),
    fog = new Float32Array(NX * NY * NX),
    cell = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NX ? 0 : fog[x + NX * (y + NY * z)]);
  for (const l of list) {
    const x = l.p.x / S + NX / 2 - 0.5,
      y = l.p.y / S - 0.5,
      z = l.p.z / S + NX / 2 - 0.5,
      i = Math.floor(x),
      j = Math.floor(y),
      k = Math.floor(z);
    for (let q = 0; q < 8; q++) {
      const a = i + (q & 1),
        b = j + ((q >> 1) & 1),
        c = k + (q >> 2);
      if (a < 0 || b < 0 || c < 0 || a >= NX || b >= NY || c >= NX) continue;
      fog[a + NX * (b + NY * c)] += l.s * l.s * (1 - Math.abs(x - a)) * (1 - Math.abs(y - b)) * (1 - Math.abs(z - c));
    }
  }
  const thick = (p, d) => {
    let s = 0;
    for (let i = 1; i <= 9; i++) {
      const h = i * 0.36,
        x = (p.x + d.x * h) / S + NX / 2 - 0.5,
        y = (p.y + d.y * h) / S - 0.5,
        z = (p.z + d.z * h) / S + NX / 2 - 0.5,
        a = Math.floor(x),
        b = Math.floor(y),
        c = Math.floor(z),
        u = x - a,
        v = y - b,
        w = z - c;
      for (let q = 0; q < 8; q++) s += cell(a + (q & 1), b + ((q >> 1) & 1), c + (q >> 2)) * (q & 1 ? u : 1 - u) * (q & 2 ? v : 1 - v) * (q & 4 ? w : 1 - w);
    }
    return s;
  };
  const sky = [V(0, 1, 0), V(0.8, 0.5, 0.2), V(-0.3, 0.5, 0.8), V(-0.8, 0.5, -0.3), V(0.3, 0.45, -0.8), V(0.1, -0.5, 0.86), V(0.86, -0.4, -0.1), V(-0.86, -0.4, 0.1)].map((d) => d.normalize());
  for (const l of list) l.ao = sky.reduce((s, d) => s + Math.exp(-thick(l.p, d) * 1.1), 0) / sky.length;
  // the sun stands still, but every tree is turned another way
  const sunned = (ry, L) => {
    const d = SUN.clone().applyAxisAngle(V(0, 1, 0), -ry);
    return L.map((l) => ({ ...l, sun: Math.exp(-thick(l.p, d) * 1.35) }));
  };
  const g = THREE.mergeGeometries(wood),
    nv = g.attributes.position.count;
  g.setAttribute('ln', new THREE.BufferAttribute(new Int8Array(nv * 4).map((_, i) => (i % 4 === 2 ? 127 : 0)), 4, true));
  // old bark is dark; young twigs are a light silvery brown
  const tint = new Uint8Array(nv * 4).fill(255);
  let o = 0;
  for (const w of wood) {
    const c = w.attributes.position.count,
      v = Math.round(255 * (1 - 0.3 * ss(0.012, 0.09, w.r)));
    for (let i = o; i < o + c; i++) tint[i * 4] = tint[i * 4 + 1] = tint[i * 4 + 2] = v;
    o += c;
  }
  g.setAttribute('tint', new THREE.BufferAttribute(tint, 4, true));
  return { wood: g, sunned, list, lite: list.filter((_, i) => i % 3 === 0).map((l) => ({ ...l, s: l.s * 1.6 })) };
};
const kinds = [
  tree({ fork: 2.0, spread: 4.7, top: 7.9, lean: [0.35, 0.1], girth: 0.33, clouds: 15, twigs: fine ? 62 : 30 }),
  tree({ fork: 1.8, spread: 4.3, top: 7.0, lean: [-0.45, 0.2], girth: 0.30, clouds: 13, twigs: fine ? 62 : 30 }),
  tree({ fork: 1.7, spread: 3.7, top: 6.3, lean: [0.25, -0.2], girth: 0.26, clouds: 11, twigs: fine ? 62 : 30 }),
];
// their shade: every third cluster as a leaf of the same outline, lying across the light
const shM = caster({
  uniforms: { m: { value: atlas.a } },
  vhead: 'attribute float cell;varying vec2 q;',
  vert: `q=(uv+vec2(mod(cell,${COLS}.),floor(cell/${COLS}.)))/vec2(${COLS}.,${ROWS}.);`,
  head: 'uniform sampler2D m;varying vec2 q;',
  frag: 'if(texture2D(m,q).a<.4)discard;',
});
// Trees are planted one by one and drawn all together: one mesh of wood, one of blossom, one of shade.
const grove = { wood: new Bag(), bloom: [], shade: [] };
export const plant = (k, x, y, z, ry, s = 1) => {
  const T = kinds[k],
    m = new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(s, s, s)),
    put = (l) => ({ ...l, p: l.p.clone().applyMatrix4(m), s: l.s * s });
  grove.wood.base = m;
  grove.wood.add(barkM, T.wood, undefined, { still: 1 });
  for (const l of T.sunned(ry, z < -33 || !fine ? T.lite : T.list)) grove.bloom.push({ ...put(l), n: l.n.clone().transformDirection(m) });
  grove.shade.push(...T.list.filter((_, i) => i % 3 === 0).map(put));
};
export const planted = () => {
  grove.wood.done(scene);
  scene.add(quads(grove.bloom, blossom));
  const g = new THREE.PlaneGeometry(1, 1),
    o = new THREE.Object3D(),
    im = new THREE.InstancedMesh(g, shM, grove.shade.length),
    toSun = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), SUN);
  g.setAttribute('cell', new THREE.InstancedBufferAttribute(new Float32Array(grove.shade.map((l) => l.k)), 1));
  grove.shade.forEach((l, i) => {
    o.position.copy(l.p);
    o.scale.setScalar(l.s * 1.35);
    o.quaternion.copy(toSun);
    o.rotateZ(l.r);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  });
  im.frustumCulled = false;
  im.layers.set(3);
  scene.add(im);
};
