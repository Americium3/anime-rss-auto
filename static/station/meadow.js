// What grows on the ground of land.js, and what the sea has rolled up beside it: grass in several kinds, clover, daisies,
// dandelions and flax, and the stones of the shore. A plant is made of ribbons that bend along their length. One plant of
// each kind is modelled and set down some thousand times; all of its movement happens on the graphics card.
import * as M from './main.js';
import { surf, glsl } from './kit.js';
import { WIND, blowing } from './wind.js';
import { AIR } from './air.js';
const { THREE, scene, SUN, rnd, rr, ss, QL, L, RX, PX0, PX1, TOP, F, DPR, ground, turf, bankR, beside, shared } = M;
const phone = QL.name === 'phone',
  V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- ribbons
// kinds: 0 leaf of grass, 1 dead leaf, 2 stalk, 3 seed, 4 petal, 5 broad leaf
// `lo` below: the model for a plant that stands farther off, or for a phone
class Plant {
  P = [];
  W = [];
  N = [];
  K = [];
  C = [];
  I = [];
  /* a ribbon along the points Q; w(t) is half its width at t = 0..1; side: which way its width lies; col: for petals */
  strip(Q, w, side, kind, col = [1, 1, 1], round = 0.5, id = rnd()) {
    const at = this.P.length / 3,
      n = Q.length,
      T = V(0, 0, 0),
      S = V(0, 0, 0),
      X = V(0, 0, 0);
    let ref = 0;
    for (let i = 0; i < n; i++) ref = Math.max(ref, w(i / (n - 1)));
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1),
        h = w(t);
      T.subVectors(Q[Math.min(n - 1, i + 1)], Q[Math.max(0, i - 1)]).normalize();
      S.copy(typeof side === 'function' ? side(t) : side);
      S.addScaledVector(T, -S.dot(T)).normalize();
      X.crossVectors(S, T).normalize();
      for (const e of [-1, 1]) {
        this.P.push(Q[i].x, Q[i].y, Q[i].z);
        this.W.push(S.x * h * e, S.y * h * e, S.z * h * e);
        this.N.push(X.x + S.x * round * e, X.y + S.y * round * e, X.z + S.z * round * e);
        this.K.push(t, id, kind, ref);
        this.C.push(...col);
      }
      if (i) {
        const a = at + i * 2;
        this.I.push(a - 2, a - 1, a, a, a - 1, a + 1);
      }
    }
  }
  geo() {
    const g = new THREE.InstancedBufferGeometry(),
      f = (n, A, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(A, k));
    f('position', this.P, 3);
    f('w', this.W, 3);
    f('n', this.N, 3);
    f('k', this.K, 4);
    f('c', this.C, 3);
    g.setIndex(this.I);
    return g;
  }
}
// the way a stem takes: out of (x, z), leaning `lean` from upright towards `az`, bending on by `bend` over its length
const way = (x, z, az, len, lean, bend, n, y0 = 0) => {
  const Q = [V(x, y0, z)],
    p = Q[0].clone();
  for (let i = 1; i <= n; i++) {
    const t = (i - 0.5) / n,
      a = lean + bend * Math.pow(t, 1.5);
    p.x += (Math.cos(az) * Math.sin(a) * len) / n;
    p.z += (Math.sin(az) * Math.sin(a) * len) / n;
    p.y += (Math.cos(a) * len) / n;
    Q.push(p.clone());
  }
  return Q;
};
const across = (az, twist = 0) => {
  const a = V(-Math.sin(az), 0, Math.cos(az)),
    b = V(Math.cos(az), 0.2, Math.sin(az));
  return twist ? (t) => a.clone().multiplyScalar(Math.cos(twist * t)).addScaledVector(b, Math.sin(twist * t)) : a;
};
const leaf = (g, o) => {
  const az = o.az ?? rr(0, 6.283),
    Q = way(o.x, o.z, az, o.len, o.lean, o.bend, o.n);
  g.strip(Q, (t) => o.w * Math.min(1, 0.6 + t * 1.8) * Math.pow(Math.max(0, 1 - t), 0.62), across(az, o.twist || 0), o.kind || 0);
};
// a disc of points round a tuft's middle
const spot = (r) => {
  const a = rr(0, 6.283),
    d = r * Math.sqrt(rnd());
  return [Math.cos(a) * d, Math.sin(a) * d, a];
};
const tuft = (n, r, len, o = {}) => {
  const g = new Plant();
  for (let i = 0; i < n; i++) {
    const [x, z, a] = spot(r),
      dead = rnd() < (o.dead ?? 0.07);
    leaf(g, {
      x,
      z,
      az: a + rr(-1, 1),
      len: rr(...len) * (dead ? 0.8 : 1),
      lean: rr(0.03, 0.34),
      bend: rr(...(o.bend || [0.25, 1.15])) * (dead ? 1.5 : 1),
      w: rr(...(o.w || [0.0016, 0.0034])),
      n: o.n || 4,
      twist: rr(-1.3, 1.3),
      kind: +dead,
    });
  }
  return g;
};
// Grass in flower. `spike`: a dense head like timothy. Otherwise a loose one, thin branches with the grains at their ends.
const headed = (lo, spike) => {
  const g = tuft(lo ? 4 : 8, 0.05, [0.14, 0.36], { dead: 0.25, n: lo ? 2 : 4 });
  for (let i = 0; i < 3; i++) {
    const [x, z, a] = spot(0.05),
      az = a + rr(-0.6, 0.6),
      len = rr(0.44, 0.72),
      Q = way(x, z, az, len, rr(0.02, 0.16), rr(0.15, 0.75), 7);
    g.strip(Q, () => 0.0011, across(az), 2);
    const top = Q[7].clone().sub(Q[6]).normalize(),
      side = across(az),
      up = V(0, 0, 0).crossVectors(side, top).normalize();
    if (spike) {
      const l = rr(0.055, 0.095);
      for (let k = 0; k < 3; k++) {
        const s = side.clone().applyAxisAngle(top, (k * Math.PI) / 3);
        g.strip([0, 0.12, 0.35, 0.7, 0.92, 1].map((t) => Q[7].clone().addScaledVector(top, t * l)), (t) => 0.0052 * Math.pow(Math.sin(Math.min(1, t * 0.86 + 0.1) * Math.PI), 0.55), s, 3, undefined, 0.9);
      }
      if (!lo)
        for (let k = 0; k < 14; k++) {
          const p = Q[7].clone().addScaledVector(top, l * rr(0.05, 0.98)),
            d = side.clone().applyAxisAngle(top, rr(0, 6.283)).addScaledVector(top, 0.9).normalize();
          g.strip([p, p.clone().addScaledVector(d, rr(0.007, 0.013))], (t) => 0.0009 * (1 - t), up, 3);
        }
      continue;
    }
    for (let k = 0; k < (lo ? 5 : 10); k++) {
      const t = k / (lo ? 5 : 10),
        p = Q[5].clone().lerp(Q[7], t * 0.98 + 0.02),
        d = side.clone().applyAxisAngle(top, k * 2.4).multiplyScalar(0.75).add(top).normalize(),
        l = rr(0.032, 0.052) * (1 - 0.62 * t),
        e = p.clone().addScaledVector(d, l).add(V(0, -l * 0.18, 0));
      g.strip([p, e], () => 0.0005, up, 2);
      for (const f of lo ? [0.75] : [0.55, 0.8, 1]) {
        const c = p.clone().lerp(e, f),
          q = d.clone().add(V(rr(-0.4, 0.4), rr(-0.5, 0.1), rr(-0.4, 0.4))).normalize();
        g.strip([c, c.clone().addScaledVector(q, 0.0042), c.clone().addScaledVector(q, 0.0092)], (t) => 0.0019 * Math.sin(Math.PI * Math.min(1, t + 0.02)), up, 3, undefined, 0.8);
      }
    }
  }
  return g;
};

// ---------------------------------------------------------------- flowers
// a petal from the heart outwards: a is where it points, tilt how far it stands up, cup how much it curves back
const petal = (g, o) => {
  const { c, X, Y, Z, a, r0, r1, w, tilt, cup, col, n = 2, tip = 0.5, round = 0.6 } = o,
    d = X.clone().multiplyScalar(Math.cos(a)).addScaledVector(Y, Math.sin(a)),
    s = X.clone().multiplyScalar(-Math.sin(a)).addScaledVector(Y, Math.cos(a)),
    Q = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      r = r0 + (r1 - r0) * t;
    Q.push(c.clone().addScaledVector(d, r * Math.cos(tilt)).addScaledVector(Z, r * Math.sin(tilt) + cup * t * t * r1));
  }
  g.strip(Q, (t) => w * Math.min(1, 0.35 + t * 1.5) * Math.pow(Math.max(0, 1 - Math.pow(t, 5) * (1 - tip * 0.3)), 0.5), s, 4, col, round);
};
const frame = (top, tilt) => {
  const Z = top.clone().add(tilt).normalize(),
    X = V(1, 0, 0).addScaledVector(Z, -Z.x).normalize();
  return { Z, X, Y: V(0, 0, 0).crossVectors(Z, X) };
};
// heads look up and a little towards the sun
const nod = () => V(rr(-0.6, 0.15), rr(0.1, 0.6), rr(0, 0.75));
const stem = (g, x, z, len, w = 0.0013) => {
  const az = rr(0, 6.283),
    Q = way(x, z, az, len, rr(0.02, 0.18), rr(0.05, 0.4), 4);
  g.strip(Q, () => w, across(az), 2);
  return { c: Q[4], ...frame(Q[4].clone().sub(Q[3]).normalize(), nod()) };
};
const dome = (g, f, r, h, col, n = 14) => {
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996,
      q = Math.sqrt((i + 0.5) / n),
      p = f.c.clone().addScaledVector(f.X, Math.cos(a) * q * r).addScaledVector(f.Y, Math.sin(a) * q * r).addScaledVector(f.Z, h * (1 - q * q)),
      d = f.Z.clone().addScaledVector(f.X, Math.cos(a) * q).addScaledVector(f.Y, Math.sin(a) * q).normalize(),
      s = V(0, 0, 0).crossVectors(d, f.X).normalize(),
      e = (r * 1.5) / Math.sqrt(n);
    g.strip([p.clone().addScaledVector(d, -e * 0.3), p.clone().addScaledVector(d, e), p.clone().addScaledVector(d, e * 1.5)], (t) => e * (t < 0.9 ? 0.62 : 0.25), s, 4, col.map((v) => v * rr(0.8, 1.1)), 1);
  }
};
const broad = (g, x, z, az, len, w, lean, bend, k = 5) => {
  const Q = way(x, z, az, len, lean, bend, 3, 0.004);
  g.strip(Q, (t) => w * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + t * 0.95)), 0.75) * (0.35 + 0.65 * ss(0, 0.45, t)), across(az), k, undefined, 0.35);
};
const daisy = (lo) => {
  const g = new Plant();
  for (let i = 0; i < 3; i++) {
    const [x, z] = spot(0.07),
      f = stem(g, x, z, rr(0.17, 0.34)),
      n = lo ? 8 : 15,
      R = rr(0.021, 0.029),
      up = rr(0.05, 0.3);
    for (let k = 0; k < n; k++)
      petal(g, { ...f, a: ((k + rr(-0.2, 0.2)) / n) * 6.283, r0: 0.004, r1: R * rr(0.92, 1.05), w: 0.0030, tilt: up + rr(-0.08, 0.1), cup: rr(-0.25, -0.05), col: [0.93, 0.93, 0.95] });
    dome(g, f, 0.0072, 0.0042, [0.95, 0.62, 0.03], lo ? 8 : 20);
  }
  for (let i = 0; i < 6; i++) broad(g, 0, 0, i * 1.05 + rr(-0.3, 0.3), rr(0.05, 0.085), 0.009, rr(0.7, 1.1), 0.5);
  return g;
};
const dandelion = (lo) => {
  const g = new Plant();
  for (let i = 0; i < 2; i++) {
    const [x, z] = spot(0.05),
      f = stem(g, x, z, rr(0.12, 0.26), 0.0017);
    // two hundred strap petals in life; here three rings of them, the inner ones shorter and more upright
    for (const [n, R, up] of lo ? [[9, 0.019, 0.25], [6, 0.011, 0.9]] : [[18, 0.021, 0.12], [13, 0.017, 0.48], [8, 0.0105, 0.95]])
      for (let k = 0; k < n; k++)
        petal(g, { ...f, a: ((k + rr(-0.3, 0.3)) / n) * 6.283, r0: 0.001, r1: R * rr(0.88, 1.08), w: 0.0019, tilt: up + rr(-0.1, 0.1), cup: -0.12, tip: 2.6, n: 2, col: [0.98, rr(0.60, 0.70), 0.015] });
  }
  {
    // one that has gone to seed
    const [x, z] = spot(0.05),
      f = stem(g, x, z, rr(0.2, 0.3), 0.0016),
      n = lo ? 14 : 48;
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n,
        a = i * 2.39996,
        r = Math.sqrt(1 - y * y),
        d = V(Math.cos(a) * r, y, Math.sin(a) * r),
        e = f.c.clone().addScaledVector(d, 0.0165),
        s = V(0, 0, 0).crossVectors(d, V(0.3, 0.5, 0.8)).normalize(),
        q = V(0, 0, 0).crossVectors(d, s);
      if (y > -0.85) g.strip([f.c.clone().addScaledVector(d, 0.003), e], () => 0.00035, s, 4, [0.62, 0.60, 0.55]);
      for (let k = 0; k < 3; k++) {
        const v = s.clone().multiplyScalar(Math.cos(k * 1.05)).addScaledVector(q, Math.sin(k * 1.05));
        g.strip([e.clone().addScaledVector(v, -0.0062).addScaledVector(d, 0.0022), e, e.clone().addScaledVector(v, 0.0062).addScaledVector(d, 0.0022)], () => 0.0006, d, 4, [0.80, 0.80, 0.80]);
      }
    }
    dome(g, f, 0.003, 0.002, [0.22, 0.17, 0.09], 6);
  }
  // its toothed leaves lie flat in a ring
  for (let i = 0; i < 8; i++) {
    const az = i * 0.79 + rr(-0.25, 0.25),
      Q = way(0, 0, az, rr(0.09, 0.17), rr(0.75, 1.15), rr(0.25, 0.6), lo ? 3 : 9, 0.004);
    g.strip(Q, (t) => 0.0125 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.05 + t * 0.94)), 0.8) * (0.3 + 0.7 * t) * (lo || Math.round(t * 9) % 2 === 0 ? 1.05 : 0.52), across(az), 5, undefined, 0.3);
  }
  return g;
};
const clover = (lo) => {
  const g = new Plant();
  for (let i = 0; i < 2; i++) {
    const [x, z] = spot(0.06),
      f = stem(g, x, z, rr(0.09, 0.19)),
      n = lo ? 10 : 40,
      pink = rnd();
    for (let k = 0; k < n; k++) {
      const y = 1 - (1.75 * (k + 0.5)) / n,
        a = k * 2.39996,
        r = Math.sqrt(1 - y * y),
        d = f.X.clone().multiplyScalar(Math.cos(a) * r).addScaledVector(f.Y, Math.sin(a) * r).addScaledVector(f.Z, y),
        b = f.Z.clone().addScaledVector(d, 0.8).normalize(),
        s = V(0, 0, 0).crossVectors(d, V(0.2, 0.9, 0.4)).normalize(),
        e = f.c.clone().addScaledVector(d, 0.0085),
        c = y > 0.1 ? [0.72 - 0.08 * pink, 0.64 - 0.36 * pink, 0.66 - 0.24 * pink] : [0.5, 0.36 - 0.14 * pink, 0.34];
      g.strip([e, e.clone().addScaledVector(b, 0.0045), e.clone().addScaledVector(b, 0.0088)], (t) => 0.0021 * (t < 0.9 ? 1 : 0.3), s, 4, c, 0.9);
    }
  }
  // three leaflets on a stalk, each with a pale mark
  for (let i = 0; i < (lo ? 5 : 14); i++) {
    const [x, z] = spot(0.12),
      az = rr(0, 6.283),
      Q = way(x, z, az, rr(0.035, 0.115), rr(0.05, 0.3), 0.3, 3),
      a0 = rr(0, 6.283),
      s = rr(0.85, 1.35);
    g.strip(Q, () => 0.0009, across(az), 2);
    for (let k = 0; k < 3; k++) {
      const a = a0 + k * 2.094,
        c = Q[3],
        d = V(Math.cos(a), rr(0.05, 0.28), Math.sin(a)),
        R = [0, 0.004, 0.0095, 0.0145, 0.0175].map((r) => c.clone().addScaledVector(d, r * s));
      g.strip(R, (t) => s * 0.0083 * [0.10, 0.62, 1, 0.92, 0.42][Math.round(t * 4)], V(-Math.sin(a), 0, Math.cos(a)), 5, undefined, 0.35);
    }
  }
  return g;
};
const flax = (lo) => {
  const g = new Plant();
  for (let i = 0; i < 4; i++) {
    const [x, z] = spot(0.09),
      f = stem(g, x, z, rr(0.24, 0.44), 0.0010),
      v = rr(0.85, 1.05);
    for (let k = 0; k < 5; k++)
      petal(g, { ...f, a: k * 1.2566 + rr(-0.06, 0.06), r0: 0.001, r1: rr(0.0165, 0.0195), w: 0.0093, tilt: 0.42, cup: -0.18, n: lo ? 2 : 4, col: [0.12 * v, 0.19 * v, 0.68 * v], round: 0.35 });
    dome(g, f, 0.0026, 0.003, [0.92, 0.88, 0.55], 6);
  }
  for (let i = 0; i < 10; i++) {
    const [x, z, a] = spot(0.08);
    leaf(g, { x, z, az: a, len: rr(0.12, 0.26), lean: 0.1, bend: 0.5, w: 0.0018, n: 3 });
  }
  return g;
};

// ---------------------------------------------------------------- the light on them
const SHADE = Object.fromEntries(['shA', 'shB', 'shMA', 'shMB', 'shK', 'uNoise', 'uVeil'].map((k) => [k, shared[k]])),
  px = { value: 1 },
  fitPx = () => (px.value = 1 / (F * L.S * DPR));
fitPx();
M.fits.push(fitPx);
const mat = new THREE.ShaderMaterial({
  side: THREE.DoubleSide,
  uniforms: {
    ...blowing,
    ...SHADE,
    px,
    uGI: shared.uGI,
  },
  // A leaf is narrower than a pixel, and a value read beside it instead of on it can be anything: hence centroid.
  // a: where it stands and how it is turned. b: size, height, how yellow, how much it stands in the shade of others
  vertexShader: `#define TAPS 1
    precision highp sampler2DShadow;attribute vec3 w,n,c;attribute vec4 k,a,b;uniform float px;uniform sampler2D uNoise;
    varying vec3 vN,vP;centroid varying vec3 vC;centroid varying vec4 vK;varying float vZ;varying vec3 gU,gD;${WIND}${glsl.look}${glsl.bounce}
    void main(){
      float s=sin(a.w),q=cos(a.w);mat3 R=mat3(q,0.,-s,0.,1.,0.,s,0.,q);vec3 r=a.xyz;
      float D=length(r-cameraPosition),ref=k.w*b.x;
      // nothing gets thinner than a pixel, or it would flicker
      vec3 g=w*b.x*clamp(.55*px*D/max(ref,1e-5),1.,k.z>3.5&&k.z<4.5?2.2:9.),v=R*(position*vec3(b.x,b.x*b.y,b.x)+g);
      float H=max(0.,v.y),e=H*H/(H+.12);
      // the wind crosses the meadow in long waves, and each blade trembles a little for itself
      float wave=front(r.xz,t);
      vec3 o=wind(r*1.6,.42)*e+vec3(.62,0.,.16)*wave*e*.55+vec3(sin(t*5.3+k.y*40.+r.x*9.),0.,cos(t*4.7+k.y*31.))*.028*e;
      v+=vec3(o.x,-dot(o.xz,o.xz)/(2.*H+.05),o.z);
      vP=r+v;vN=R*n;vN.xz+=o.xz*1.2;
      float n1=textureLod(uNoise,r.xz*.047,0.).r,n2=textureLod(uNoise,r.xz*.23+.4,0.).g,y=clamp(b.z+(n1-.5)*1.5+(n2-.5)*.8,0.,1.),h=k.x,j=fract(k.y*7.31);
      vec3 deep=vec3(.020,.050,.011),mid=mix(vec3(.052,.150,.036),vec3(.128,.215,.034),y),tip=mix(vec3(.130,.285,.066),vec3(.290,.375,.074),y);
      mid*=.72+.56*j;tip*=.72+.56*j;
      vec3 C=mix(mix(deep,mid,smoothstep(.0,.42,h)),tip,smoothstep(.38,1.,h));
      // some tips have dried
      C=mix(C,vec3(.38,.31,.14),smoothstep(.84,1.,h)*step(.82,fract(k.y*13.7)));
      float K=k.z;
      if(K>4.5){C=mix(vec3(.030,.082,.022),vec3(.070,.150,.034),y)*(.8+.4*j);C=mix(C,vec3(.20,.30,.16),(1.-smoothstep(.0,.12,abs(h-.52)))*.5);}
      else if(K>3.5)C=c*mix(.62,1.06,smoothstep(.05,.8,h))*(.9+.2*j);
      else if(K>2.5)C=mix(vec3(.30,.225,.120),vec3(.29,.20,.17),fract(k.y*5.))*(.75+.5*h);
      else if(K>1.5)C=mix(vec3(.040,.080,.020),vec3(.170,.185,.065),h);
      else if(K>.5)C=mix(vec3(.11,.080,.042),vec3(.40,.31,.165),h)*(.8+.4*j);
      vC=C*mix(1.,1.16,wave*h);around(r+vec3(0.,.5,0.));gU=falls(vec3(0.,1.,0.))*1.5;gD=falls(vec3(0.,-1.,0.))*1.5;
      float in_=smoothstep(.0,1.,H/(.26*b.y+.02));
      vK=vec4(h,K,sunlit(vP+vec3(0.,.03,0.),SUND)*mix(1.,mix(.24,1.,in_),b.w),mix(1.,mix(.30,1.,in_),b.w));
      vec4 m=viewMatrix*vec4(vP,1.);vZ=-m.z;gl_Position=projectionMatrix*m;}`,
  fragmentShader: `varying vec3 vN,vP;centroid varying vec3 vC;centroid varying vec4 vK;varying float vZ;varying vec3 gU,gD;${AIR}const vec3 S=vec3(${SUN.toArray()
    .map((v) => v.toFixed(4))
    .join()});
    void main(){vec3 N=normalize(vN)*(gl_FrontFacing?1.:-1.),v=normalize(cameraPosition-vP);
      float d=dot(N,S),pet=step(3.5,vK.y)*step(vK.y,4.5),f=clamp((d+.12)/1.12,0.,1.),
        // light from behind comes through, yellower than it went in
        b=clamp(-d,0.,1.)*pow(clamp(dot(-v,S)*.5+.5,0.,1.),1.5);
      vec3 o=vC*vec3(1.88,1.62,1.26)*vK.z*(f+pet*.30*clamp(-d,0.,1.))
        +pow(vC,vec3(.80))*mix(vec3(.80,.86,.30),vec3(1.1,.95,.85),pet)*1.5*b*vK.z
        +vC*mix(gD,gU,.5+.5*N.y)*vK.w;
      // the waxy side of a blade
      float g=pow(max(0.,dot(N,normalize(S+v))),22.)*.16*(1.-pet*.6)*step(vK.y,5.5);
      o+=vec3(1.,.96,.86)*g*vK.z*smoothstep(.15,.7,vK.x);
      gl_FragColor=vec4(air(o,vZ),1.);}`,
});

// ---------------------------------------------------------------- where they stand
const seen = (x, z) => x / -z < 1.2 + 1.2 / -z && x / -z > -1.6,
  quay = (x, z) => (x > M.Q2 - 0.1 && x < PX1 + 0.12 && z < -7.4) || (x > PX0 - 0.1 && x < 9.6 && z < -10.85),
  // the causeway carries turf between its left wall and the ballast
  verge = (x, z) => {
    if (z < -27) return -9;
    const l = RX - x;
    return Math.min(l - 1.74, 4.06 - l);
  };
// how many there are on a square metre at a distance
const thick = (D, near) => near * (D < 10 ? 1 : D < 17 ? 1 - 0.62 * ss(10, 17, D) : 0.38 * Math.pow(17 / D, 2.3));
const scatter = (box, near, f) => {
  const [x0, x1, z0, z1] = box,
    n = (x1 - x0) * (z0 - z1) * near,
    out = [];
  for (let i = 0; i < n; i++) {
    const x = rr(x0, x1),
      z = rr(z1, z0),
      D = Math.hypot(x, z, 2.6),
      r = rnd();
    if (!seen(x, z) || r > thick(D, near) / near || quay(x, z)) continue;
    const v = verge(x, z),
      onV = v > 0,
      c = onV ? ss(0, 0.28, v) : turf(x, z);
    // the cover is torn at its edge, not cut
    if (c < 0.05 || (c < 1 && rnd() > c * c)) continue;
    const y = onV ? TOP + 0.02 : ground(x, z),
      e = f(x, z, D, c, onV);
    if (e) out.push([x, y - 0.012, z, ...e]);
  }
  return out;
};
const BOX = [
  [4.6, 24, -5, -40],
  [-23, RX - 1.7, -6, -40],
];
const put = (geo, list, layer) => {
  if (!list.length) return;
  const g = geo,
    A = new Float32Array(list.length * 4),
    B = new Float32Array(list.length * 4);
  list.forEach(([x, y, z, size, tall, hue, shade], i) => {
    A.set([x, y, z, rnd() * 6.283], i * 4);
    B.set([size, tall, hue, shade], i * 4);
  });
  g.setAttribute('a', new THREE.InstancedBufferAttribute(A, 4));
  g.setAttribute('b', new THREE.InstancedBufferAttribute(B, 4));
  g.instanceCount = list.length;
  (window.__grown ??= []).push([list.length, (geo.index.count / 3) | 0]);
  const q = new THREE.Mesh(g, mat),
    P = geo.attributes.position.array;
  let high = 0,
    wide = 0;
  for (let i = 0; i < P.length; i += 3) {
    high = Math.max(high, P[i + 1]);
    wide = Math.max(wide, Math.hypot(P[i], P[i + 2]));
  }
  q.userData.reach = (i) => {
    const h = high * B[i * 4] * B[i * 4 + 1];
    return [h / 2, Math.hypot(h / 2, wide * B[i * 4]) + h * 0.35 + 0.05];
  };
  q.frustumCulled = false;
  q.layers.set(layer);
  scene.add(q);
};
// slow noise, 0 to 1: where the grass is long, and where each flower keeps company with its own kind
const lump = (x, z, k, s) => 0.5 + 0.25 * Math.sin(x * k + s * 3.1 + 1.3 * Math.sin(z * k * 0.8 + s)) + 0.25 * Math.sin(z * k * 1.27 - s * 2 + 1.1 * Math.sin(x * k * 0.7 - s * 1.7));
const long = (x, z) => ss(0.35, 0.75, lump(x, z, 0.75, 1)) * 0.6 + ss(0.3, 0.8, lump(x, z, 2.1, 4)) * 0.4;
{
  const k = (0.12 + 0.88 * QL.blades) * (M.Q.get('grow') ?? 1),
    // farther away one tuft does for several: broader, fuller
    far = (D) => 1 + 0.9 * ss(14, 34, D),
    kinds = [
      // short and dense, everywhere
      [(lo) => tuft(lo ? 9 : 15, 0.075, [0.07, 0.19], { bend: [0.3, 1.3], n: lo ? 2 : 3 }), 165, (x, z, D) => [far(D) * rr(0.8, 1.25), rr(0.8, 1.2), rnd() * 0.55, 0.9]],
      // the meadow proper
      [(lo) => tuft(lo ? 8 : 14, 0.07, [0.17, 0.36], { n: lo ? 2 : 4 }), 110, (x, z, D, c, v) => rnd() < 0.25 + 0.75 * long(x, z) && c > 0.75 && [far(D) * rr(0.75, 1.15) * (v ? 0.8 : 1), rr(0.75, 1.2), rnd() * 0.6, 1]],
      // long blades that arch over
      [(lo) => tuft(lo ? 6 : 9, 0.05, [0.32, 0.56], { bend: [0.8, 1.9], w: [0.0022, 0.0042], n: lo ? 3 : 6 }), 30, (x, z, D, c, v) => c > 0.9 && rnd() < long(x, z) * (v ? 0.5 : 1) && [far(D) * rr(0.75, 1.1) * (v ? 0.75 : 1), rr(0.8, 1.15), 0.25 + rnd() * 0.6, 1]],
      [(lo) => headed(lo, 1), 6, (x, z, D, c, v) => c > 0.8 && rnd() < 0.25 + long(x, z) && [far(D) * rr(0.75, 1.1) * (v ? 0.8 : 1), rr(0.8, 1.15), 0.4 + rnd() * 0.5, 0.8]],
      [(lo) => headed(lo, 0), 7, (x, z, D, c, v) => c > 0.8 && rnd() < 0.15 + ss(0.4, 0.8, lump(x, z, 0.5, 7)) && [far(D) * rr(0.75, 1.1) * (v ? 0.8 : 1), rr(0.8, 1.2), 0.4 + rnd() * 0.5, 0.8]],
      [clover, 11, (x, z, D) => rnd() < ss(0.5, 0.75, lump(x, z, 1.1, 11)) && [far(D) * rr(1.1, 1.6), 1, rnd() * 0.4, 0.75]],
      [daisy, 8, (x, z, D) => rnd() < ss(0.5, 0.78, lump(x, z, 0.8, 15)) && [far(D) * rr(1.15, 1.65), rr(0.9, 1.15), rnd() * 0.5, 0.4]],
      [dandelion, 5, (x, z, D) => rnd() < 0.12 + ss(0.45, 0.8, lump(x, z, 0.9, 21)) && [far(D) * rr(1.15, 1.6), 1, rnd() * 0.5, 0.4]],
      [flax, 5, (x, z, D) => rnd() < ss(0.5, 0.75, lump(x, z, 0.7, 27)) && [far(D) * rr(1.1, 1.5), rr(0.8, 1.1), rnd() * 0.5, 0.4]],
    ];
  for (const [plant, near, f] of kinds) {
    const list = BOX.flatMap((b) => scatter(b, near * k, f)),
      close = (l) => !phone && Math.hypot(l[0], l[2], 2.6) < 13.5;
    // the bank on the right is too close under the lens to show in the water
    put(plant(0).geo(), list.filter(close), 2);
    put(plant(1).geo(), list.filter((l) => !close(l)), 0);
  }
  // Where stone meets turf nobody mows: along the foot of the platform, beside the wall of the causeway and round every
  // post the grass stands denser and longer, and leans over the edge.
  const rim = [];
  for (const [x0, z0, x1, z1, n] of [
    [PX1 + 0.13, -7.5, PX1 + 0.13, -10.84, 34],
    [PX1 + 0.1, -10.8, 9.6, -10.8, 40],
    [9.68, -10.8, 9.68, -34, 22],
    [RX - 1.78, -6, RX - 1.78, -27, 20],
    [RX - 4.02, -6, RX - 4.02, -27, 12],
  ]) {
    const l = Math.hypot(x1 - x0, z1 - z0),
      [ox, oz] = [(z1 - z0) / l, (x0 - x1) / l],
      side = x0 > 0 || x0 < RX - 3 ? -1 : 1;
    for (let i = 0; i < l * n * Math.sqrt(k); i++) {
      const u = rnd(),
        off = Math.pow(rnd(), 2) * 0.2 * side,
        x = x0 + (x1 - x0) * u + ox * off,
        z = z0 + (z1 - z0) * u + oz * off,
        v = verge(x, z) > -0.1;
      if (!seen(x, z) || (!v && turf(x, z) < 0.2) || rnd() > 0.25 + 0.75 * lump(x, z, 1.7, 31)) continue;
      rim.push([x, (v ? TOP + 0.02 : ground(x, z)) - 0.012, z, far(Math.hypot(x, z)) * rr(0.8, 1.25), rr(0.8, 1.35), rnd() * 0.5, 1]);
    }
  }
  put(tuft(12, 0.06, [0.14, 0.34], { bend: [0.4, 1.6], n: 4 }).geo(), rim, 2);
  // along the line, out over the bay
  const s = [];
  for (let i = 0; i < 2600 * k; i++) {
    const at = 38 + Math.pow(rnd(), 1.6) * 40,
      p = beside(at, -rr(1.8, 4));
    s.push([p.x, TOP + 0.01, p.z, rr(1.7, 2.4), rr(0.7, 1), rnd() * 0.6, 1]);
  }
  put(tuft(8, 0.09, [0.1, 0.26], { n: 2 }).geo(), s, 2);
}

// ---------------------------------------------------------------- stones of the shore
{
  const pebble = (det, flat, seed) => {
      const g = new THREE.IcosahedronGeometry(1, det),
        p = g.attributes.position,
        v = V(0, 0, 0),
        d = [0, 1, 2, 3, 4].map((i) => V(Math.sin(seed + i * 2.1), Math.sin(seed * 1.7 + i * 1.3), Math.cos(seed * 0.6 + i * 2.9)).normalize());
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).normalize();
        // broad flats worn into a ball
        let r = 1 + 0.07 * Math.sin(v.x * 2.3 + seed) * Math.cos(v.z * 2.7 - seed);
        for (const q of d) r -= 0.26 * Math.pow(Math.max(0, v.dot(q) - 0.55), 1.4);
        p.setXYZ(i, v.x * r * 1.12, v.y * r * flat, v.z * r * 0.88);
      }
      return g;
    },
    smooth = (g) => {
      // the sphere's faces do not share their corners: give every corner the normal of the round shape it lies on
      const p = g.attributes.position,
        by = new Map(),
        key = (i) => [p.getX(i), p.getY(i), p.getZ(i)].map((q) => q.toFixed(4)).join();
      g.computeVertexNormals();
      const n = g.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const k = key(i);
        by.set(k, (by.get(k) || V(0, 0, 0)).add(V(n.getX(i), n.getY(i), n.getZ(i))));
      }
      for (let i = 0; i < p.count; i++) {
        const q = by.get(key(i)).clone().normalize();
        n.setXYZ(i, q.x, q.y, q.z);
      }
      return g;
    },
    // Not every stone has been in the surf long enough to be round. The rough ones keep the bumps of the rock; the broken
    // ones have been split since, and the split is flat, with an edge.
    rough = (g, seed) => {
      const p = g.attributes.position,
        v = V(0, 0, 0),
        w = (f, a) => Math.sin(v.x * f + seed + a) * Math.sin(v.y * f * 1.2 - seed * 2 + a) * Math.sin(v.z * f * 0.9 + seed * 3);
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i);
        v.multiplyScalar(1 + 0.11 * w(3.1, 0) + 0.07 * w(6.3, 2) + 0.035 * w(13, 4));
        p.setXYZ(i, v.x, v.y, v.z);
      }
      return g;
    },
    split = (g, seed) => {
      const p = g.attributes.position,
        n = g.attributes.normal,
        v = V(0, 0, 0),
        cuts = [0, 1, 2].map((i) => [V(Math.sin(seed * 1.3 + i * 2.2), 0.35 + 0.5 * Math.sin(seed + i * 1.9), Math.cos(seed * 0.9 + i * 2.4)).normalize(), 0.36 + 0.17 * i]);
      for (let i = 0; i < p.count; i += 3) {
        const hit = [0, 0, 0];
        for (let k = 0; k < 3; k++) {
          v.fromBufferAttribute(p, i + k);
          cuts.forEach(([c, d], j) => {
            const over = v.dot(c) - d;
            if (over <= 0) return;
            // the break is not quite even
            v.addScaledVector(c, -over + 0.018 * Math.sin(v.x * 11 + seed) * Math.sin(v.z * 13 - v.y * 9));
            hit[k] = j + 1;
          });
          p.setXYZ(i + k, v.x, v.y, v.z);
        }
        const c = hit.every((h) => h) && cuts[Math.min(...hit) - 1][0];
        if (c) for (let k = 0; k < 3; k++) n.setXYZ(i + k, c.x, c.y, c.z);
      }
      return g;
    },
    // the swash has just been here: dark and shining, up to a ragged line
    swash = {
      id: 'swash',
      map: `float sw=1.-smoothstep(.0,.10,vWp.y-.15-(gMac.g-.5)*.30-(texture2D(uNoise,vWp.xz*.9).a-.5)*.22);diffuseColor.rgb*=mix(vec3(1.),vec3(.44,.45,.47),sw*(1.-damp));
        diffuseColor.rgb*=mix(vec3(1.),vec3(.52,.60,.46),smoothstep(-.04,-.45,vWp.y));`,
      rough: 'roughnessFactor=mix(roughnessFactor,.20,sw*step(.0,vWp.y)*.85);',
    },
    m = surf('cobble', { wet: 1, weed: 0, dirt: 0.25 }, swash),
    raw = surf('rock', { wet: 1, weed: 0, dirt: 0.35, scale: 0.42, bump: 0.8 }, swash),
    hue = [[0.62, 0.64, 0.69], [0.92, 0.88, 0.82], [0.44, 0.45, 0.50], [0.78, 0.66, 0.55], [0.86, 0.86, 0.88], [0.60, 0.50, 0.48]],
    // [how many, size, where: from and to (metres up the shore), layers]
    sets = [
      [phone ? 60 : 150, [0.09, 0.2], [0.15, 2.1], [0, 3, 4, 5], 3, 0.62],
      [22, [0.22, 0.42], [0.25, 1.75], [0, 3, 4, 5], 4, 0.72],
      [phone ? 420 : 1500, [0.022, 0.065], [0.5, 2.15], [2, 4], 2, 0.6],
      // rubble that has gathered along the foot of the lowest step, under water
      [phone ? 90 : 260, [0.045, 0.19], null, [4], 3, 0.66],
    ],
    o = new THREE.Object3D(),
    c = new THREE.Color();
  sets.forEach(([n, size, where, layers, det, flat], j) => {
    const L = [];
    for (let g = 0; L.length < n && g < n * 60; g++) {
      const sunk = !where,
        x = sunk ? M.Q1 + 0.1 - 1.7 * Math.pow(rnd(), 1.8) : rr(3.4, 7.6),
        z = sunk ? rr(-4.3, -7.55) : rr(-4, -9.6),
        d = sunk ? 0 : bankR(x, z);
      if (!sunk && (d < where[0] || d > where[1] || quay(x, z))) continue;
      // big ones keep apart from each other
      const s = size[0] + (size[1] - size[0]) * Math.pow(rnd(), 1.8);
      if (j !== 2 && L.some((q) => Math.hypot(q[0] - x, q[1] - z) < (q[2] + s) * 0.92)) continue;
      L.push([x, z, s]);
    }
    // seven in ten are round; on a phone the rough ones and the broken ones share one shape
    const kinds = phone ? 2 : 4;
    for (let v = 0; v < kinds; v++) {
      const part = L.filter((_, i) => (i % 10 < 7 ? (phone ? 0 : i % 2) : phone ? 1 : 2 + (i % 2)) === v),
        seed = 3 + j * 5 + v * 11,
        base = pebble(det, flat, seed),
        round = phone ? !v : v < 2,
        im = new THREE.InstancedMesh(round ? smooth(base) : v === kinds - 1 ? split(smooth(rough(base, seed)), seed) : smooth(rough(base, seed)), round ? m : raw, part.length);
      part.forEach(([x, z, s], i) => {
        o.position.set(x, ground(x, z) + s * flat * rr(0.05, 0.5), z);
        o.rotation.set(rr(-0.3, 0.3), rr(0, 6.283), rr(-0.3, 0.3));
        o.scale.setScalar(s);
        o.updateMatrix();
        im.setMatrixAt(i, o.matrix);
        const q = hue[Math.floor(rnd() * hue.length)],
          k = rr(0.8, 1.1);
        im.setColorAt(i, c.setRGB(q[0] * k, q[1] * k, q[2] * k));
      });
      im.frustumCulled = false;
      im.layers.set(layers[0]);
      for (const l of layers.slice(1)) im.layers.enable(l);
      scene.add(im);
    }
  });
}

// ---------------------------------------------------------------- the pasture behind the meadow, down to the far beach
// From here it is the edge of a field: tussocks before tussocks, each standing for a square metre and more. They are sown
// evenly over the picture, not over the land.
{
  const list = [],
    n = 7000 * (0.25 + 0.75 * QL.blades);
  for (let i = 0; i < n; i++) {
    const D = 1 / (1 / 37 + (1 / 98 - 1 / 37) * Math.pow(rnd(), 0.8)),
      x = rr(4.6, D * 1.15),
      z = -D,
      c = turf(x, z);
    if (!seen(x, z) || c < 0.5 || rnd() > 0.35 + 0.65 * lump(x, z, 0.32, 5)) continue;
    list.push([x, ground(x, z) - 0.03, z, rr(1.7, 2.6) * (0.7 + D / 110), rr(0.42, 0.72), rnd() * 0.75, 0.85]);
  }
  put(tuft(8, 0.11, [0.13, 0.31], { bend: [0.4, 1.5], w: [0.004, 0.008], n: 2 }).geo(), list, 0);
}
