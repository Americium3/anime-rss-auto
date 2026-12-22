// What lies too far away to come any nearer: the hills across the bay with every tree on them, and the clouds. Both are
// modelled, drawn once while the page loads, and kept as strips that the sky then unrolls round the viewer.
// A strip is a cylinder: across it runs the angle (0 straight ahead, to the right positive), up it the slope of the view.
import * as THREE from './vendor/three.js';
import { SUN, SKY } from './light.js';

const EYE = 3.6,
  PI = Math.PI;
// a generator of its own, so that nothing here shifts what the rest of the station draws from its dice
let seed = 977;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
  rr = (a, b) => a + rnd() * (b - a),
  ss = (a, b, x) => {
    x = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return x * x * (3 - 2 * x);
  };
const h2 = (i, j, s) => {
    let h = Math.imul(i, 0x5f3759df) ^ Math.imul(j, 0x2545f491) ^ Math.imul(s, 0x27d4eb2d);
    h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  },
  // smooth noise around zero, about -1 to 1
  gn = (x, y, s) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      f = x - i,
      g = y - j,
      u = f * f * f * (f * (f * 6 - 15) + 10),
      v = g * g * g * (g * (g * 6 - 15) + 10),
      d = (a, b) => {
        const q = h2(i + a, j + b, s) * 2 * PI;
        return Math.cos(q) * (f - a) + Math.sin(q) * (g - b);
      },
      p = d(0, 0),
      q = d(0, 1);
    return 1.5 * (p + (d(1, 0) - p) * u + (q + (d(1, 1) - q) * u - p - (d(1, 0) - p) * u) * v);
  },
  fb = (x, y, s, o) => {
    let r = 0,
      a = 0.5;
    for (let i = 0; i < o; i++) {
      r += a * gn(x, y, s + i);
      x = x * 2 + 3.1;
      y = y * 2 - 1.7;
      a *= 0.5;
    }
    return r;
  };

const VN = `float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}`,
  S3 = `const vec3 S=vec3(${SUN.toArray()
    .map((v) => v.toFixed(4))
    .join()});`;

// ---------------------------------------------------------------- the hills
// The skyline all the way round, as the slope it is seen at, and how much of it belongs to the near side of the bay.
const TOP = [
    88, 81, 76, 64, 87, 93, 91, 85, 101, 108, 122, 141, 126, 137, 137, 119, 127, 131, 103, 82, 75, 71, 80, 80, 69, 92, 107, 97, 99, 121, 142, 158, 155, 138, 108,
    105, 109, 109, 95, 90, 103, 88, 90, 100, 110, 124, 133, 134, 135, 129, 133, 124, 121, 127, 161, 176, 178, 170, 176, 138, 118, 107, 68, 68, 79, 96, 106, 117,
    129, 160, 165, 169, 199, 212, 195, 160, 121, 116, 108, 96, 80, 90, 86, 96, 122, 104, 94, 87, 95, 104, 116, 112, 112, 99, 88, 94, 102, 106, 87, 89, 103, 101, 97,
    121, 139, 147, 155, 147, 143, 139, 137, 138, 135, 116, 112, 111, 119, 132, 134, 127, 114, 111, 86, 72, 55, 52, 67, 85,
  ],
  NEAR = [
    [0, 0.45],
    [0.03, 0.4],
    [0.16, 0.32],
    [0.3, 0.45],
    [0.34, 0.9],
    [0.4, 0.98],
    [0.42, 0.72],
    [0.465, 0.62],
    [0.49, 0.62],
    [0.52, 0.86],
    [0.55, 0.98],
    [0.6, 0.94],
    [0.63, 0.55],
    [0.68, 0.45],
    [0.74, 0.5],
    [0.78, 0.86],
    [0.81, 0.98],
    [0.94, 0.98],
    [0.97, 0.6],
    [1, 0.45],
  ];
const turn = (a) => (((a / (2 * PI) + 0.5) % 1) + 1) % 1,
  top = (a) => {
    const x = turn(a) * 128 - 0.5,
      i = Math.floor(x),
      f = x - i,
      u = f * f * (3 - 2 * f);
    return (TOP[(i + 128) % 128] * (1 - u) + TOP[(i + 1) % 128] * u) / 1000;
  },
  near = (a) => {
    const u = turn(a);
    let i = 1;
    while (NEAR[i][0] < u) i++;
    const [p, q] = [NEAR[i - 1], NEAR[i]];
    return p[1] + (q[1] - p[1]) * ss(p[0], q[0], u);
  };
// a band of land: rows from the shore up to its crest
const land = ({ na, ns, r0, rc, crest, rough, spur, s }) => {
  const R = new Float32Array((na + 1) * (ns + 1)),
    Y = new Float32Array(R.length),
    at = (i, j) => i + j * (na + 1);
  for (let i = 0; i <= na; i++) {
    const a = (i / na) * 2 * PI - PI,
      // the last column is the first one again
      b = i === na ? -PI : a,
      sn = Math.sin(b),
      cs = Math.cos(b),
      rim = rc * (1 + 0.16 * gn(sn * 3, cs * 3, s)),
      H = crest(b) * rim + EYE;
    for (let j = 0; j <= ns; j++) {
      const u = j / ns,
        r = r0 * (1 + 0.06 * gn(sn * 9, cs * 9, s + 3)) * (1 - u) + rim * u,
        x = sn * r,
        z = cs * r,
        w = spur * 0.6,
        X = x / spur + gn(x / w, z / w, s + 11) * 0.35,
        Z = z / spur + gn(x / w, z / w, s + 12) * 0.35,
        // spurs run down from the crest with ravines between them
        rid = 1 - 2 * Math.abs(gn(X, Z, s + 5)) - Math.abs(gn(X * 2.1, Z * 2.1, s + 6)) * 0.7,
        rise = 0.12 * u + 0.88 * Math.pow(ss(-0.04, 1.12, u), 0.92);
      R[at(i, j)] = r;
      Y[at(i, j)] = -0.6 + H * rise + H * 0.42 * rid * Math.pow(u, 0.8) * (1 - u) * 1.9 + H * rough * fb(x / 90, z / 90, s + 20, 4) * (0.25 + 0.75 * Math.sqrt(u)) * ss(0.02, 0.2, u);
    }
  }
  // which way the ground faces, and how deep in a fold it lies
  const N = new Float32Array(R.length * 3),
    O = new Float32Array(R.length),
    pos = (i, j) => {
      i = ((i % na) + na) % na;
      const k = at(i, Math.min(ns, Math.max(0, j))),
        a = (i / na) * 2 * PI - PI;
      return [Math.sin(a) * R[k], Y[k], -Math.cos(a) * R[k]];
    };
  for (let i = 0; i <= na; i++)
    for (let j = 0; j <= ns; j++) {
      const p = pos(i - 1, j),
        q = pos(i + 1, j),
        e = pos(i, j - 1),
        f = pos(i, j + 1),
        A = [q[0] - p[0], q[1] - p[1], q[2] - p[2]],
        B = [f[0] - e[0], f[1] - e[1], f[2] - e[2]],
        n = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]],
        l = (n[1] < 0 ? -1 : 1) * Math.hypot(...n);
      N.set([n[0] / l, n[1] / l, n[2] / l], at(i, j) * 3);
      let m = 0;
      const k = Math.max(2, Math.round(ns / 9)),
        g = Math.max(2, Math.round(na / 260));
      for (const [d, c] of [[-g, 0], [g, 0], [0, -k], [0, k], [-g, k], [g, k], [-g, -k], [g, -k]]) m += pos(i + d, j + c)[1];
      O[at(i, j)] = Math.min(1, Math.max(0.35, 0.86 - (m / 8 - Y[at(i, j)]) / (spur * 0.10)));
    }
  const pick = (a, u) => {
    const x = Math.min(na - 0.001, ((a + PI) / (2 * PI)) * na),
      y = Math.min(ns - 0.001, u * ns),
      i = Math.floor(x),
      j = Math.floor(y),
      f = x - i,
      g = y - j,
      w = [(1 - f) * (1 - g), f * (1 - g), (1 - f) * g, f * g],
      k = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)],
      mix = (A, o = 0, n = 1) => k.reduce((t, q, m) => t + A[q * n + o] * w[m], 0);
    return { r: mix(R), y: mix(Y), o: mix(O), n: [mix(N, 0, 3), mix(N, 1, 3), mix(N, 2, 3)] };
  };
  const g = new THREE.BufferGeometry(),
    P = new Float32Array(R.length * 4),
    I = [];
  for (let j = 0; j <= ns; j++)
    for (let i = 0; i <= na; i++) {
      const k = at(i, j);
      P.set([(i / na) * 2 * PI - PI, R[k], Y[k], O[k]], k * 4);
      if (i && j) I.push(k - na - 2, k - na - 1, k, k - na - 2, k, k - 1);
    }
  g.setAttribute('p', new THREE.BufferAttribute(P, 4));
  g.setAttribute('n', new THREE.BufferAttribute(N, 3));
  g.setIndex(I);
  return { g, pick };
};

const V0 = -0.02,
  V1 = 0.3;
// the light on anything out there, and the air in front of it
const AIR = `${S3}${VN}
  vec3 lit(vec3 c,vec3 n,float o){return c*(vec3(3.05,2.72,2.25)*smoothstep(-.12,.96,dot(n,S))*mix(.55,1.,o)+vec3(.62,.80,1.12)*(.62+.38*n.y)*o);}
  vec3 air(vec3 c,float r,float y){float k=1.-exp(-r/2700.)*(1.-.10*exp(-y/26.));return mix(c,vec3(.40,.71,.96),k*.92);}`;
const STRIP = `uniform vec3 win;vec4 strip(float a,float v,float r){return vec4((a-win.x)/win.y,((v-(${V0.toFixed(3)}))/${(V1 - V0).toFixed(3)})*2.-1.,r/5000.*2.-1.,1.);}`;
const soil = () =>
  new THREE.RawShaderMaterial({
    glslVersion: '300 es',
    side: THREE.DoubleSide,
    uniforms: { win: { value: new THREE.Vector3(0, PI, 0) } },
    vertexShader: `precision highp float;in vec4 p;in vec3 n;out vec3 N,W;out float o,r;${STRIP}void main(){N=n;o=p.w;r=p.y;W=vec3(sin(p.x)*p.y,p.z,-cos(p.x)*p.y);gl_Position=strip(p.x,(p.z-${EYE})/p.y,p.y);}`,
    fragmentShader: `precision highp float;in vec3 N,W;in float o,r;out vec4 c;${AIR}
      void main(){float g=vn(W.xz*.05)*.6+vn(W.xz*.21)*.4,f=vn(W.xz*.9);
        // meadow where no trees stand, stones and pale sand where the bay begins
        vec3 a=mix(vec3(.080,.165,.032),vec3(.150,.225,.050),g)*(.8+.4*f);
        float sh=smoothstep(5.5,1.6,W.y+vn(W.xz*.12)*2.4);a=mix(a,mix(vec3(.24,.22,.20),vec3(.50,.45,.38),f)*(.7+.5*vn(W.xz*.5)),sh);
        a*=mix(1.,.55,smoothstep(.55,-.2,W.y));c=vec4(air(lit(a,normalize(N),o),r,W.y),1.);}`,
  });
// a tree seen from the far side of the bay: a crown heaped up from seven round masses, or the spire of a cedar
const trees = () =>
  new THREE.RawShaderMaterial({
    glslVersion: '300 es',
    transparent: true,
    uniforms: { win: { value: new THREE.Vector3(0, PI, 0) } },
    vertexShader: `precision highp float;in vec3 position;in vec4 a,b;in vec3 n;out vec2 q;out vec3 N;flat out vec4 k;out float o,r,y;${STRIP}
      void main(){q=position.xy*2.;k=b;N=n;o=b.z;r=a.y;float s=a.w;y=a.z+(q.y*.9+.62)*s;gl_Position=strip(a.x+q.x*s/a.y,(y-${EYE})/a.y,a.y-s*1.5);
        // turn the ground's normal into the frame of whoever looks at the tree
        float c=cos(a.x),i=sin(a.x);N=vec3(n.x*c+n.z*i,n.y,-n.x*i+n.z*c);k.w=a.x;}`,
    fragmentShader: `precision highp float;in vec2 q;in vec3 N;flat in vec4 k;in float o,r,y;out vec4 c;${AIR}
      void main(){vec3 n;float al,dp=1.;float px=max(fwidth(q.x),.002),s=k.x*61.;vec3 a;
        if(k.y<1.5){
          float z=-1.;n=vec3(0.,0.,1.);float e=(vn(q*7.+s)-.5)*.16+(vn(q*17.+s)-.5)*.10;
          for(int i=0;i<7;i++){float f=float(i),t=f*2.399+s,m=f<.5?0.:.50;vec2 p=q-vec2(cos(t)*m,sin(t)*m*.72+(f<.5?.02:.06));float R=(f<.5?.62:.30+.17*h1(vec2(s,f)))+e,d=dot(p,p),h=R*R-d;if(h>0.){float w=sqrt(h)+(f<.5?0.:.18*h1(vec2(f,s)));if(w>z){z=w;n=vec3(p,sqrt(h))/R;}}}
          float rim=-9.;for(int i=0;i<7;i++){float f=float(i),t=f*2.399+s,m=f<.5?0.:.50;vec2 p=q-vec2(cos(t)*m,sin(t)*m*.72+(f<.5?.02:.06));float R=(f<.5?.62:.30+.17*h1(vec2(s,f)))+e;rim=max(rim,R-length(p));}
          al=smoothstep(-px,px,rim);n=normalize(n+vec3(q*.55,.1)+vec3(vn(q*11.+s)-.5,vn(q*11.+s+9.)-.5,0.)*.9);dp=smoothstep(-1.,.35,q.y);
          float w=h1(vec2(s,3.)),v=h1(vec2(s,5.));
          a=k.y<.5?mix(mix(vec3(.038,.108,.022),vec3(.095,.190,.034),w),vec3(.155,.225,.044),step(.84,v)*.8):mix(vec3(.36,.150,.205),vec3(.46,.26,.31),w);
        }else{
          float t=(1.-q.y)*.5,w=.40*pow(t,.85)*(.80+.28*fract(t*6.5+s))+(vn(q*13.+s)-.5)*.07,d=w-abs(q.x);al=smoothstep(-px,px,d)*step(t,.98);float x=clamp(q.x/max(w,.01),-1.,1.);n=normalize(vec3(x*.9,.28+.5*(fract(t*6.5+s)-.5),sqrt(1.-x*x*.8)));dp=mix(1.,.55,t);a=mix(vec3(.030,.080,.030),vec3(.060,.125,.036),h1(vec2(s,3.)));
        }
        if(al<.01)discard;
        vec3 m=normalize(n*.85+N*.65);float ca=cos(k.w),sa=sin(k.w);vec3 g=vec3(m.x*ca-m.z*sa,m.y,m.x*sa+m.z*ca);
        c=vec4(air(lit(a*mix(.42,1.08,dp),g,o*mix(.62,1.,dp)),r,y),al);}`,
  });
const plane = (() => {
  const g = new THREE.InstancedBufferGeometry(),
    p = new THREE.PlaneGeometry(1, 1);
  g.index = p.index;
  g.setAttribute('position', p.attributes.position);
  return () => g.clone();
})();
const wood = (L, n, size, dense) => {
  const A = [],
    list = [];
  for (let i = 0; i < n; i++) {
    const a = rr(-PI, PI),
      u = 0.035 + 0.965 * Math.pow(rnd(), dense),
      p = L.pick(a, u),
      x = Math.sin(a) * p.r,
      z = -Math.cos(a) * p.r;
    if (p.y < 1.6) continue;
    // open meadows, stands of cedar, and cherries that have found their own places
    const open = gn(x / 210, z / 210, 71) + 0.35 * gn(x / 60, z / 60, 72),
      cedar = gn(x / 170, z / 170, 81) + 0.25 * gn(x / 40, z / 40, 82),
      bloom = gn(x / 130, z / 130, 91) + 0.3 * gn(x / 45, z / 45, 92);
    if (open > 0.5 && rnd() < 0.93) continue;
    const grown = bloom > 0.46 ? (rnd() < 0.72 ? 1 : 0) : rnd() < 0.018 ? 1 : cedar > 0.22 ? (rnd() < 0.85 ? 2 : 0) : 0,
      // a single cherry looks right among green trees; out on a meadow it looks like something left behind
      kind = grown === 1 && bloom <= 0.46 && open > 0.1 ? 0 : grown,
      s = size * rr(0.72, 1.3) * (kind === 1 ? 0.88 : kind === 2 ? 1.15 : 1) * (1 - 0.25 * ss(0.25, 0, u));
    list.push([a, p.r, p.y, s, rnd(), kind, p.o, 0, ...p.n]);
    // the wrap at the back
    if (Math.PI - Math.abs(a) < 0.03) list.push([a - Math.sign(a) * 2 * PI, p.r, p.y, s, 0.5, kind, p.o, 0, ...p.n]);
  }
  list.sort((p, q) => q[1] - p[1]);
  const g = plane(),
    B = [],
    N = [];
  for (const l of list) {
    A.push(l[0], l[1], l[2], l[3]);
    B.push(l[4], l[5], l[6], l[7]);
    N.push(l[8], l[9], l[10]);
  }
  g.setAttribute('a', new THREE.InstancedBufferAttribute(new Float32Array(A), 4));
  g.setAttribute('b', new THREE.InstancedBufferAttribute(new Float32Array(B), 4));
  g.setAttribute('n', new THREE.InstancedBufferAttribute(new Float32Array(N), 3));
  g.instanceCount = list.length;
  return g;
};
const target = (w, h, o) => {
  const t = new THREE.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 8, ...o });
  t.texture.wrapS = THREE.RepeatWrapping;
  return t;
};
const shoot = (renderer, t, parts, set) => {
  const S = new THREE.Scene(),
    cam = new THREE.OrthographicCamera(),
    was = renderer.getClearColor(new THREE.Color()).clone(),
    al = renderer.getClearAlpha();
  parts.forEach(([g, m], i) => {
    set?.(m);
    const q = new THREE.Mesh(g, m);
    q.frustumCulled = false;
    q.renderOrder = i;
    S.add(q);
  });
  renderer.setClearColor(new THREE.Color(0.4, 0.71, 0.96), 0);
  renderer.setRenderTarget(t);
  renderer.clear();
  renderer.render(S, cam);
  renderer.setRenderTarget(null);
  renderer.setClearColor(was, al);
  return t.texture;
};
// how far to each side the sharp picture of the hills reaches; behind the viewer a coarse one is enough
const WIN = 1.15;
export const hills = (renderer, ql) => {
  const phone = ql.name === 'phone',
    big = Math.min(renderer.capabilities.maxTextureSize, phone ? 4096 : 8192),
    back = land({ na: phone ? 700 : 1500, ns: 40, r0: 2300, rc: 3300, crest: (a) => top(a) * (1 + 0.05 * gn(Math.sin(a) * 40, Math.cos(a) * 40, 5)), rough: 0.1, spur: 620, s: 300 }),
    front = land({ na: phone ? 900 : 2400, ns: phone ? 48 : 90, r0: 340, rc: 980, crest: (a) => top(a) * near(a) * (1 + 0.05 * gn(Math.sin(a) * 30, Math.cos(a) * 30, 6)), rough: 0.12, spur: 210, s: 100 }),
    parts = [
      [back.g, soil()],
      [wood(back, phone ? 26000 : 70000, 15, 0.75), trees()],
      [front.g, soil()],
      [wood(front, phone ? 24000 : 62000, 7.4, 0.62), trees()],
    ],
    make = (w, x, y) =>
      shoot(renderer, target(w, Math.round((w * (V1 - V0)) / (2 * y)), { colorSpace: THREE.SRGBColorSpace, samples: 4 }), parts, (m) => m.uniforms.win.value.set(x, y, 0)),
    out = [make(big, 0, WIN), make(big / 2, 0, PI)];
  for (const [g, m] of parts) {
    g.dispose();
    m.dispose();
  }
  return out;
};

// ---------------------------------------------------------------- the clouds
// A cloud is a heap of round masses, each covered with smaller ones, and those with smaller ones again. Every mass keeps
// the direction it bulges in, so the light finds the large forms first and the curls on them second.
const puffs = () =>
  new THREE.RawShaderMaterial({
    glslVersion: '300 es',
    uniforms: { win: { value: new THREE.Vector4() } },
    vertexShader: `precision highp float;in vec3 position;in vec4 a,b;in vec3 n;out vec2 q;flat out vec3 N,L;flat out vec4 k;uniform vec4 win;${S3}
      void main(){q=position.xy*2.3;k=b;N=n;float c=cos(b.w),s=sin(b.w);L=vec3(S.x*c+S.z*s,S.y,-S.x*s+S.z*c);
        gl_Position=vec4((a.x+q.x*a.w)/3.14159265,((a.y+q.y*a.w)-win.x)/(win.y-win.x)*2.-1.,0.,1.);k.x=a.z;k.w=a.w;}`,
    fragmentShader: `precision highp float;in vec2 q;flat in vec3 N,L;flat in vec4 k;out vec4 c;${VN}
      float f(vec2 p){return vn(p)*.5+vn(p*2.1+7.)*.27+vn(p*4.3+3.)*.15+vn(p*8.7+1.)*.08;}
      void main(){vec2 s=vec2(k.y*71.,k.y*37.);float e=.06,b=f(q*2.4+s),x=f((q+vec2(e,0.))*2.4+s),y=f((q+vec2(0.,e))*2.4+s);
        float R=.80+.52*(b-.32),d=dot(q,q)/(R*R);if(d>1.)discard;float z=sqrt(1.-d);
        vec3 n=normalize(vec3(q/R,z+.15)-vec3(x-b,y-b,0.)/e*.24);
        n=normalize(n*.66+N);
        float l=smoothstep(-.38,.95,dot(n,L)),o=k.z;l=l*mix(.28,1.,o)*.86+.14*smoothstep(-1.,1.,n.y)*o;
        c=vec4(clamp(l,0.,1.),1.,0.,1.);gl_FragDepth=clamp(.5-(k.x+z*k.w)*.35,0.,1.);}`,
  });
const heap = (list, { a, v, w, h, z = 0, flat = 0.5, towers = 1 }) => {
  const big = [];
  // ---- the large masses: a broad foot, then towers that lean a little and grow narrower
  const foot = Math.max(3, Math.round((w / h) * 4));
  for (let i = 0; i < foot; i++) {
    const u = foot > 1 ? (i / (foot - 1)) * 2 - 1 : 0,
      r = h * rr(0.2, 0.3) * (1 - 0.45 * u * u);
    big.push([u * w * 0.86, r * flat + rr(0, 0.05) * h, rr(-0.35, 0.35) * w * 0.5, r]);
  }
  for (let t = 0; t < towers; t++) {
    const x0 = towers > 1 ? ((t + 0.5) / towers - 0.5) * w * 1.3 + rr(-0.1, 0.1) * w : rr(-0.15, 0.15) * w,
      hh = h * (t ? rr(0.55, 0.85) : 1),
      lean = rr(-0.18, 0.18) * hh,
      n = 6;
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1),
        r = hh * (0.27 - 0.1 * u) * rr(0.88, 1.12);
      big.push([x0 + lean * u + rr(-0.10, 0.10) * hh * (1 - u * 0.4), hh * (0.14 + 0.72 * u), rr(-0.12, 0.2) * hh, r]);
      if (i && i < n - 1) big.push([x0 + lean * u + (rnd() < 0.5 ? -1 : 1) * r * rr(0.6, 1), hh * (0.1 + 0.7 * u), rr(-0.05, 0.25) * hh, r * rr(0.5, 0.75)]);
    }
  }
  // the sun as this cloud sees it, in its own frame: right, up, towards the viewer
  const c = Math.cos(a),
    s = Math.sin(a),
    L = [SUN.x * c + SUN.z * s, SUN.y, -SUN.x * s + SUN.z * c],
    mid = [0, h * 0.42, -0.1 * h];
  const shade = (p, own) => {
    let t = 0;
    for (const b of big) {
      if (b === own) continue;
      const d = [b[0] - p[0], b[1] - p[1], b[2] - p[2]],
        k = d[0] * L[0] + d[1] * L[1] + d[2] * L[2];
      if (k < 0) continue;
      const o = Math.sqrt(Math.max(0, d[0] ** 2 + d[1] ** 2 + d[2] ** 2 - k * k));
      t += 1.1 * ss(b[3] * 1.15, b[3] * 0.35, o);
    }
    return Math.exp(-t);
  };
  const out = (p, r, n, o) => {
    const l = Math.hypot(...n) || 1;
    for (const q of Math.abs(a + p[0]) + r > PI ? [0, -Math.sign(a) * 2 * PI] : [0])
      list.push([a + p[0] + q, v + p[1], z + p[2], r, rnd(), o, a, n[0] / l, n[1] / l, n[2] / l]);
  };
  const ball = (lo) => {
    let d;
    do d = [rr(-1, 1), rr(-1, 1), rr(-1, 1)];
    while (Math.hypot(...d) > 1 || Math.hypot(...d) < 0.2 || d[2] / Math.hypot(...d) < lo);
    const l = Math.hypot(...d);
    return d.map((x) => x / l);
  };
  for (const b of big) {
    const n1 = [b[0] - mid[0], b[1] - mid[1], b[2] - mid[2] + 0.12 * h],
      l1 = Math.hypot(...n1) || 1,
      N1 = n1.map((x) => x / l1);
    out(b, b[3] * 0.96, N1, shade(b, b) * 0.8);
    for (let i = 0; i < 30; i++) {
      const d = ball(-0.25),
        r = b[3] * rr(0.24, 0.46),
        p = [b[0] + d[0] * b[3] * 0.86, b[1] + d[1] * b[3] * 0.86, b[2] + d[2] * b[3] * 0.86];
      // the underside is flat: nothing hangs below the foot
      if (p[1] < r * 0.3) continue;
      const o = shade(p, b) * (0.45 + 0.55 * ss(-0.05, 0.45, p[1] / h)),
        n2 = [N1[0] * 0.55 + d[0] * 0.8, N1[1] * 0.55 + d[1] * 0.8, N1[2] * 0.55 + d[2] * 0.8];
      out(p, r, n2, o);
      for (let j = 0; j < 9; j++) {
        const e = ball(-0.2),
          t = r * rr(0.24, 0.5);
        out([p[0] + e[0] * r * 0.9, p[1] + e[1] * r * 0.9, p[2] + e[2] * r * 0.9], t, [n2[0] + e[0] * 0.55, n2[1] + e[1] * 0.55, n2[2] + e[2] * 0.55], o * (0.9 + 0.1 * e[1]));
      }
    }
  }
};
const pile = (list) => {
  const g = plane(),
    A = new Float32Array(list.length * 4),
    B = new Float32Array(list.length * 4),
    N = new Float32Array(list.length * 3);
  list.forEach((l, i) => {
    A.set(l.slice(0, 4), i * 4);
    B.set([0, l[4], l[5], l[6]], i * 4);
    N.set(l.slice(7), i * 3);
  });
  g.setAttribute('a', new THREE.InstancedBufferAttribute(A, 4));
  g.setAttribute('b', new THREE.InstancedBufferAttribute(B, 4));
  g.setAttribute('n', new THREE.InstancedBufferAttribute(N, 3));
  g.instanceCount = list.length;
  return g;
};
export const clouds = (renderer, ql) => {
  const cap = renderer.capabilities.maxTextureSize,
    W = Math.min(cap, { phone: 4096, mid: 8192, high: 8192, ultra: 16384 }[ql.name]),
    bank = [],
    fair = [];
  // ---- the bank along the horizon, tower by tower: angle in turns, half its width, its height, towers
  for (const [u, w, h, t, z] of [
    [0.012, 0.13, 0.3, 1, 0],
    [0.058, 0.12, 0.36, 1, 0.1],
    [0.098, 0.15, 0.25, 2, 0],
    [0.16, 0.19, 0.29, 2, 0],
    [0.214, 0.23, 0.53, 1, 0.2],
    [0.284, 0.14, 0.29, 1, 0],
    [0.34, 0.24, 0.5, 2, 0.2],
    [0.384, 0.12, 0.29, 1, 0],
    [0.432, 0.22, 0.51, 1, 0.2],
    [0.505, 0.14, 0.12, 2, 0],
    [0.553, 0.15, 0.28, 2, 0],
    [0.604, 0.26, 0.55, 2, 0.2],
    [0.655, 0.15, 0.32, 1, 0],
    [0.717, 0.19, 0.42, 1, 0.1],
    [0.768, 0.12, 0.1, 2, 0],
    [0.812, 0.2, 0.45, 1, 0.2],
    [0.856, 0.2, 0.41, 2, 0],
    [0.906, 0.14, 0.43, 1, 0.1],
    [0.965, 0.17, 0.35, 2, 0],
  ])
    heap(bank, { a: (u - 0.5) * 2 * PI, v: -0.015, w, h, z, towers: t });
  // ---- single clouds in fair weather, flat underneath
  for (const [u, v, w, h] of [
    [0.086, 0.63, 0.19, 0.13],
    [0.125, 0.47, 0.22, 0.12],
    [0.253, 0.66, 0.16, 0.16],
    [0.222, 0.4, 0.1, 0.1],
    [0.356, 0.61, 0.08, 0.13],
    [0.403, 0.54, 0.1, 0.11],
    [0.483, 0.43, 0.1, 0.075],
    [0.573, 0.58, 0.07, 0.1],
    [0.632, 0.57, 0.14, 0.13],
    [0.687, 0.53, 0.12, 0.1],
    [0.766, 0.62, 0.12, 0.12],
    [0.802, 0.52, 0.09, 0.1],
    [0.835, 0.44, 0.09, 0.11],
    [0.915, 0.6, 0.18, 0.15],
    [0.958, 0.42, 0.07, 0.09],
    [0.01, 0.46, 0.09, 0.09],
  ])
    heap(fair, { a: (u - 0.5) * 2 * PI, v, w: w * 0.8, h, flat: 0.35, towers: 2 });
  const make = (list, i, w) => {
    const g = pile(list),
      m = puffs(),
      [lo, hi] = SKY[i];
    m.uniforms.win.value.set(lo, hi, 0, 0);
    // red is the light on the cloud, green how much of the pixel it covers
    const t = shoot(renderer, target(w, Math.round((w * (hi - lo)) / (2 * PI)), { format: THREE.RGFormat }), [[g, m]]);
    g.dispose();
    m.dispose();
    return t;
  };
  return [make(bank, 0, W), make(fair, 1, W / 2)];
};
