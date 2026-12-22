// The poster cases of the rows. Each one is a snap frame of white enamelled aluminium with a mitred corner, a rubber seal and
// a sheet of clear acrylic; the cover is paper and hangs a few millimetres behind it. The title has an enamelled strip of its
// own in a rail below. The whole hangs on two welded tubes with a foot. No two cases are quite the same.
// All sizes here are in the units of the layout, 1/900 of the height of the window; U turns them into metres.
import * as M from './main.js';
import { surf, dress, shared, geo, rbox, lathe, rod, plaque, roundRect, circle, loft, GLN } from './kit.js';
const { THREE, SUN, QL, lam, rr, rnd } = M;
const fine = QL.name !== 'phone';

// e: how wide the frame is, gap: between seal and paper, m: white margin of the print, cw x ch: the cover, tp: room for the
// title, tk: how thick the case is, sink: how deep the paper lies
const KIND = [
  { e: 5, gap: 0.7, m: 2.3, cw: 140, ch: 190, tp: 41, tk: 9, sink: 2.5, fs: 27 },
  { e: 3.8, gap: 0.5, m: 1.7, cw: 101, ch: 136, tp: 34, tk: 7, sink: 1.9, fs: 21 },
  { e: 3.2, gap: 0.4, m: 1.4, cw: 86, ch: 109, tp: 31, tk: 6, sink: 1.6, fs: 18 },
].map((k) => {
  const ow = k.cw + 2 * (k.m + k.gap),
    oh = k.ch + 2 * (k.m + k.gap),
    w = ow + 2 * k.e,
    ph = k.tp + 7;
  // the opening, the case, the strip, and all of it together
  return { ...k, ow, oh, w, hc: oh + 2 * k.e, ph, h: oh + 2 * k.e + 0.8 + ph };
});
export { KIND };

// ---------------------------------------------------------------- what they are made of
// What hangs opposite. A pane shows what is behind the person who looks at it, and there the bay goes on: the same hills,
// clouds and blossom, taken from the picture that coach.js makes of the finished station.
const MIRROR = `uniform samplerCube env;
  vec3 facing(vec3 r,float l){r.z=-abs(r.z);r.y=r.y*.7+.26;float a=.05*sin(uTime*.021);r.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*r.xz;return min(textureLod(env,r,l).rgb,vec3(2.));}`,
  HASH = 'float hs1(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.547);}',
  // gloss: light the coat throws back is missing from the colour under it
  COAT = (lod, f0) => `{vec3 Vw=normalize(cameraPosition-vWp),Nw=inverseTransformDirection(normal,viewMatrix);float c=max(dot(Nw,Vw),0.),f=(${f0}+.55*pow(1.-c,4.))*(1.-.85*gR);
    reflectedLight.indirectSpecular=facing(reflect(-Vw,Nw),${lod})*f;reflectedLight.directDiffuse*=1.-f*.7;reflectedLight.indirectDiffuse*=1.-f*.7;}`,
  own = { env: shared.uRound };
// What is printed has to stay readable: a shadow that falls on a board darkens it by a sixth at most, and the board marks
// the pixels it covers, so that petals pass behind it and never through a letter.
const SHADE = 'gSun=.84+.16*gSun;';
export const signed = (m, more) => {
  dress(m, more.own || {}, more);
  return Object.assign(m, { stencilWrite: true, stencilRef: 1, stencilZPass: GLN.REPLACE });
};

// The frame. lp: how far from the corner along the bar, how far across it (0 at the seal, 1 outside), and depth.
// ln: where on the case, for the noise. tint.a: which case.
export const bar = signed(lam('#fff', { roughness: 0.2 }), {
  id: 'bar',
  own,
  head: `float gR=0.;${MIRROR}`,
  map: `{float s=vLp.x,o=vLp.y,sd=vTint.a*7.3,fw=max(fwidth(s),.02);vec2 q=vLn.xy*1.5;
    vec4 n=texture2D(uNoise,q*1.7+sd),k=texture2D(uNoise,mat2(6.3,2.9,-3.7,6.9)*q+sd*1.7);
    vec3 c=vec3(.84,.85,.865)*vTint.rgb;
    // two bars meet in a hairline; dust sits in it and in the angle behind it
    float mi=(1.-smoothstep(fw*.4,fw*1.2+.10,s))*min(1.,.24/fw);
    c*=1.-.62*mi;
    float in_=1.-smoothstep(.0,.55,o),gr=in_*(.30+.7*smoothstep(.35,.7,n.g))*(.35+.65*(1.-smoothstep(2.,30.,s)));
    c=mix(c,c*vec3(.62,.60,.57),gr*.42);
    // rubbed along its length by sleeves and cloths; knocked at the corners, down to the metal
    float sc=smoothstep(.70,.80,texture2D(uNoise,vec2(s*.011+sd,o*1.7+vLp.z*.13)).b);c*=1.-.10*sc;
    float cn=1.-smoothstep(1.,13.,s),ed=smoothstep(.70,.94,o)*step(-3.,vLp.z),ch=smoothstep(.0,.035,k.r*.6+k.a*.4-(.70-.17*cn))*ed;
    c=mix(c,vec3(.33,.335,.35),ch);
    gR=clamp(gr*.6+ch*.7+sc*.25,0.,1.);diffuseColor.rgb=c;}`,
  rough: 'roughnessFactor=mix(.17,.62,gR);',
  light: SHADE,
  // the sun itself is not in the picture of the bay: it lies as a thin line along the rolled lip
  out: COAT('1.2', '.085'),
});

// The paper and the pane in front of it. lp: the place on the opening, 0..1 from the lower left, and kind + seed.
export const paper = signed(lam('#fff', { emissive: '#fff', roughness: 0.9 }), {
  id: 'paper',
  own,
  vars: 'varying float vGl;',
  vert: `
    #ifdef RIG
    vGl=texelFetch(rigT,ivec2(3,int(pi)),0).a;
    #endif
    `,
  head: `const vec4 SZ[3]=vec4[3](${KIND.map((k) => `vec4(${[k.ow, k.oh, k.sink, k.gap].map((v) => v.toFixed(2)).join()})`).join()});
    vec2 gP,gZ,gSl;float gFr,gEd,gSd,gFw;vec3 gT,gB,gW;${HASH}${MIRROR}`,
  map: `{vec4 z=SZ[int(vLp.z)];gSd=fract(vLp.z)*1.25;gZ=z.xy;gP=vec2(vLp.x,1.-vLp.y)*z.xy;gFw=fwidth(gP.x);
    gW=normalize(cross(dFdx(vWp),dFdy(vWp)));gW*=sign(dot(gW,cameraPosition-vWp));gT=normalize(cross(vec3(0.,1.,0.),gW));gB=cross(gW,gT);
    // the frame stands ${KIND[0].sink} units proud of the paper: its shadow lies along the top and the side of the sun
    vec3 S=vec3(${SUN.toArray().map((v) => v.toFixed(4)).join()});vec2 of=z.z*vec2(-dot(S,gT),dot(S,gB))/max(.2,dot(S,gW)),d=gP-of,sf=.35+.16*of;
    gFr=1.-smoothstep(-sf.x,sf.x,d.x)*smoothstep(-sf.y,sf.y,d.y);
    vec2 e2=min(gP,gZ-gP);gEd=min(e2.x,e2.y);
    // a sheet that hangs in the damp: two slow waves, and one lower corner that has come away
    vec2 q=gP/gZ.y;float a=gSd*41.;
    gSl=vec2(.020*cos(q.x*6.1+a+1.6*sin(q.y*3.1+a*.7)),.012*cos(q.y*8.3+q.x*1.9+a*1.7))*(.6+.8*fract(a*.37));
    float side=step(.5,fract(gSd*9.7)),cx=mix(gZ.x-gP.x,gP.x,side)-z.w,cy=gZ.y-gP.y-z.w,L=.105*gZ.y,t=clamp(1.-(cx+cy*.86)/L,0.,1.);
    gSl+=vec2(mix(1.,-1.,side),-1.)*t*t*.34*step(-.1,min(cx,cy));
    // the fibre of the paper, seen only from close by
    float fi=(texture2D(uNoise,gP*vec2(.11,.17)+gSd*3.).a-.5)*(1.-smoothstep(.25,.8,gFw));
    diffuseColor.rgb*=1.+.10*fi;totalEmissiveRadiance*=.07*(1.-.5*gFr);}`,
  normal: 'normal=normalize(normal-(viewMatrix*vec4(gT*gSl.x+gB*gSl.y,0.)).xyz);',
  light: 'gSun=(.84+.16*gSun)*(1.-.70*gFr);',
  out: `{reflectedLight.indirectDiffuse*=(1.-.26*gFr)*(1.-.30*exp(-gEd/(.4*SZ[int(vLp.z)].z)));reflectedLight.directSpecular*=0.;
    vec3 Vw=normalize(cameraPosition-vWp),Np=normalize(gW+gT*.010*sin(gP.x*.043+gSd*30.)+gB*.012*sin(gP.y*.031+gSd*50.));
    float c=max(dot(Np,Vw),0.),f=.062+.80*pow(1.-c,5.);
    vec3 R=facing(reflect(-Vw,Np),.7);R=mix(vec3(dot(R,vec3(.3,.55,.15))),R,.55);
    // faces are in the upper middle of a cover: the pane is quiet there
    vec2 u=gP/gZ-vec2(.5,.38);float hush=1.-.72*exp(-dot(u*vec2(1.5,1.7),u*vec2(1.5,1.7))*3.2);
    vec3 up=min(max(R-.46,0.)*1.5*f*hush,vec3(.095));
    // petals that fall past on the other side
    for(float i=0.;i<2.;i++){vec2 h=vec2(fract(gSd*7.3+i*.47+uTime*(.021+.008*i)),fract(gSd*3.1+i*.61+uTime*(.055+.013*i)));vec2 w=(gP/gZ.y-vec2(h.x*1.2-.2,h.y*1.3-.15))*vec2(1.,1.5+sin(uTime*2.1+i*3.));up+=vec3(.060,.034,.044)*(1.-smoothstep(.010,.021,length(w)))*hush;}
    // hairlines from the cleaning, a little dust where it settles
    float hl=0.;for(float i=0.;i<4.;i++){float r=hs1(vec2(gSd*31.,i)),b=hs1(vec2(i,gSd*17.)),an=(r-.5)*2.2;vec2 o=gP-gZ*vec2(b,fract(r*7.7)),n2=vec2(sin(an),cos(an));float l=abs(dot(o,n2)+.0016*dot(o,o)),al=abs(dot(o,vec2(n2.y,-n2.x)));hl+=(1.-smoothstep(gFw*.3,gFw+.08,l))*min(1.,.16/gFw)*(1.-smoothstep(14.,38.,al));}
    up+=vec3(.07,.075,.08)*hl;
    float du=(1.-smoothstep(0.,.10*gZ.y,gZ.y-gP.y))*(.25+.75*smoothstep(.4,.7,texture2D(uNoise,gP*.021+gSd).b));
    vec3 lit=vec3(.55,.53,.50);reflectedLight.directDiffuse=mix(reflectedLight.directDiffuse,lit*(1.-.6*gFr),du*.07);
    // drops of the morning in the lower corners of some
    if(gFw<.6&&gSd>.45){vec2 g=gP/7.5,ce=floor(g),h=vec2(hs1(ce+gSd),hs1(ce.yx*1.7+gSd*3.));vec2 v=(fract(g)-.5-(h-.5)*.6)*7.5;float r=.45+1.05*h.x*h.y,in_=step(.72,hs1(ce*3.1+gSd))*smoothstep(.80,.97,gP.y/gZ.y+.12*abs(gP.x/gZ.x-.5)),D=length(v)/r;
      if(D<1.&&in_>.3){up+=vec3(.10)*smoothstep(.2,1.,D)*step(0.,v.y)+vec3(.9)*(1.-smoothstep(.12,.30,length(v/r+vec2(.38,.42))));reflectedLight.directDiffuse*=1.-.25*smoothstep(.3,1.,D)*step(v.y,0.);}}
    // when the case is touched, the light runs over it once
    if(vGl>0.){float b=(gP.x+gP.y*.42)/(gZ.x+gZ.y*.42)-vGl*1.5+.25;up+=(vec3(.62,.66,.70)*exp(-b*b*420.)+vec3(.20)*exp(-pow(b+.085,2.)*2600.))*smoothstep(0.,.12,vGl)*(1.-smoothstep(.88,1.,vGl))*.55;}
    reflectedLight.indirectSpecular=up;}`,
});

// Whatever is printed in enamel: letters, bands and ground are glass on steel. tint.a: how much it glows by itself to stay
// white in the shade.
export const enamelled = signed(lam('#fff', { emissive: '#fff', roughness: 0.16 }), {
  id: 'enamelled',
  own,
  head: `float gR=0.;${MIRROR}`,
  map: 'totalEmissiveRadiance*=vTint.a;',
  // the glass has run before it set: the skin of an orange
  normal: `{vec4 a=texture2D(uNoise,vLp.xy*2.3),b=texture2D(uNoise,vLp.xy*7.+.3);vec2 s=(a.rg-.5)*.022+(b.ba-.5)*.012;
    vec3 y=(viewMatrix*vec4(0.,1.,0.,0.)).xyz,al=normalize(cross(y,normal));normal=normalize(normal+al*s.x+cross(normal,al)*s.y);}`,
  light: SHADE,
  out: COAT('2.', '.05'),
});
// the plain enamel round it
export const glaze = signed(lam('#fff', { roughness: 0.2 }), { id: 'glaze', own, head: `float gR=0.;${MIRROR}`, light: SHADE, out: COAT('2.', '.05') });
// screws, seals, clips: tint.a says how much of a metal it is
export const trim = signed(lam('#fff', { roughness: 0.5, side: THREE.DoubleSide }), {
  id: 'trim',
  own: {},
  normal: 'metalnessFactor=vTint.a;roughnessFactor=mix(.62,.30,vTint.a);',
  light: SHADE,
  out: 'reflectedLight.indirectSpecular*=1.+.7*vTint.a;',
});
// powder-coated tube: bare at the edges, and where the tide reaches it dark, wet and a little green
export const tube = surf('paint', { rough: 1.35, wear: 0.9, bump: 2.5, dirt: 0.5, wet: 1, tint: '#eef1f5' });

// ---------------------------------------------------------------- shapes
// A closed frame round an opening w x h: rows of [out, z, normal out, normal z], out = 0 at the seal and 1 at the outside.
const mitred = (w, h, e, U, prof, r = 0.5) => {
  const k = 6,
    C = roundRect(w, h, r, k),
    L = [];
  C.forEach(([x, y], i) => {
    const q = Math.floor(i / (k + 1)),
      a = (q + (i % (k + 1)) / k) * (Math.PI / 2),
      s = Math.abs((i % (k + 1)) / k - 0.5) * (Math.PI / 2);
    L.push({ x, y, nx: Math.cos(a), ny: Math.sin(a), s });
    // the middle of each side, so that the way from the corner is known on both halves
    if (i % (k + 1) === k) {
      const [u, v] = C[(i + 1) % C.length];
      L.push({ x: (x + u) / 2, y: (y + v) / 2, nx: Math.round(Math.cos(a)), ny: Math.round(Math.sin(a)), s: -1, l: Math.hypot(u - x, v - y) / 2 });
    }
  });
  const n = L.length,
    P = [],
    N = [],
    A = [],
    B = [],
    I = [];
  prof.forEach(([o, z, no, nz], j) => {
    for (const p of L) {
      const d = o * e;
      P.push((p.x + p.nx * d) * U, (p.y + p.ny * d) * U, z * U);
      N.push(p.nx * no, p.ny * no, nz);
      A.push(p.s < 0 ? p.l : p.s * (r + d), o, z);
      B.push(((p.x + p.nx * d) * U) / 1.5, ((p.y + p.ny * d) * U) / 1.5, 0);
    }
    if (j)
      for (let i = 0; i < n; i++) {
        const a = (j - 1) * n + i,
          b = (j - 1) * n + ((i + 1) % n);
        I.push(a, b, b + n, a, b + n, a + n);
      }
  });
  const g = geo(P, N, I);
  g.setAttribute('lp', new THREE.Float32BufferAttribute(A, 3));
  g.setAttribute('ln', new THREE.Float32BufferAttribute(B, 3));
  return g;
};
const quad = (w, h, U, kind) => {
  const g = new THREE.PlaneGeometry(w * U, h * U),
    u = g.attributes.uv;
  g.setAttribute('lp', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap((i) => [u.getX(i), u.getY(i), kind]), 3));
  g.setAttribute('ln', g.attributes.normal.clone());
  return g;
};
// a flat piece with this outline, its middle in the middle of a picture w x h
export const flat = (pts, w, h) => {
  const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)))),
    p = g.attributes.position,
    u = g.attributes.uv;
  for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  return g;
};
// the seam that a welder lays round the end of a tube: a chain of small overlapping scales
const weld = (r, b, n = 20) => {
  const P = [],
    N = [],
    I = [],
    k = 6,
    m = n * 4;
  for (let i = 0; i <= m; i++) {
    const a = (i / m) * 6.28318531,
      s = b * (0.86 + 0.2 * Math.abs(Math.sin((i / 4) * Math.PI)));
    for (let j = 0; j <= k; j++) {
      const q = (j / k) * Math.PI * 0.5,
        x = r + s * Math.cos(q) - s * 0.15,
        y = s * Math.sin(q) * 1.1;
      P.push(Math.cos(a) * x, y, Math.sin(a) * x);
      N.push(Math.cos(a) * Math.cos(q), Math.sin(q), Math.sin(a) * Math.cos(q));
      if (i && j) {
        const c = i * (k + 1) + j,
          d = c - k - 1;
        I.push(c - 1, d, c, c - 1, d - 1, d);
      }
    }
  }
  return geo(P, N, I);
};
// a pan head with a slot
export const screw = (rig, on, x, y, z, r, U, tint = '#c9ced6') => {
  const R = r * U,
    a = rr(0, 3.14);
  rig.add(trim, lathe([[R, 0], [R, R * 0.28], [R * 0.82, R * 0.52], [R * 0.45, R * 0.64], [0, R * 0.68]], fine ? 20 : 10), [x * U, y * U, z * U], { on, r: [Math.PI / 2, 0, 0], tint, worn: 1 });
  rig.add(trim, new THREE.BoxGeometry(R * 1.55, R * 0.26, R * 0.1), [x * U, y * U, z * U + R * 0.66], { on, r: [0, 0, a], tint: '#33363c', worn: 0.2 });
};

/* One case with its strip, on the node `on` (its middle is the origin). `leaf` is a node of its own for what the colour of
   the frame does not touch. Returns the two places that are printed. */
export const build = (rig, sheet, kind, U, on, leaf, res) => {
  const K = KIND[kind],
    seed = rnd(),
    top = K.h / 2,
    cy = top - K.hc / 2,
    sink = -K.sink,
    e = K.e,
    // pressed from two parts: the base with its groove, and the bar that snaps over it, rolled at the lip and falling to the seal
    prof = [
      [1, -K.tk, 1, 0],
      [1, -K.tk * 0.56, 1, 0],
      [1, -K.tk * 0.56, 0, 1],
      [0.93, -K.tk * 0.56, 0, 1],
      [0.93, -K.tk * 0.5, 1, 0],
      [1, -K.tk * 0.5, 0, -1],
      [1, -K.tk * 0.5, 1, 0],
      [1, -0.2 * e, 1, 0],
      [0.985, -0.11 * e, 0.92, 0.38],
      [0.94, -0.045 * e, 0.7, 0.7],
      [0.87, -0.008 * e, 0.38, 0.92],
      [0.78, 0, 0, 1],
      [0.5, 0, 0, 1],
      [0.455, -0.012 * e, -0.35, 0.93],
      [0.43, -0.035 * e, -0.55, 0.83],
      [0.15, sink * 0.62, -0.55, 0.83],
      [0.13, sink * 0.68, -0.9, 0.43],
      [0.12, sink * 0.8, -1, 0],
      [0.12, sink - 0.1, -1, 0],
    ];
  const at = { on, worn: seed, still: 1 };
  rig.add(bar, mitred(K.ow, K.oh, e, U, prof), [0, cy * U, 0], at);
  // the seal
  rig.add(
    trim,
    mitred(K.ow, K.oh, e, U, [
      [0.13, sink * 0.72, 0.4, 0.92],
      [0.07, sink * 0.7, -0.2, 0.98],
      [0.015, sink * 0.8, -0.8, 0.6],
      [0, sink - 0.05, -1, 0],
    ]),
    [0, cy * U, 0],
    { on: leaf, tint: '#26282e', worn: 0 },
  );
  // the back, with two pressed ribs
  rig.add(glaze, rbox((K.w - 1) * U, (K.hc - 1) * U, 1 * U, 0.4 * U), [0, cy * U, (-K.tk + 0.6) * U], { on, tint: '#b9c0ca' });
  for (const s of [-1, 1]) rig.add(glaze, rbox(7 * U, K.hc * 0.8 * U, 1.6 * U, 0.7 * U), [s * K.w * 0.25 * U, cy * U, (-K.tk - 0.4) * U], { on, tint: '#aeb6c2' });
  // the print
  const pc = sheet.cell(K.ow, K.oh, res);
  rig.add(paper, quad(K.ow, K.oh, U, kind + seed * 0.8), [0, cy * U, sink * U], { on: leaf, cell: pc, still: 1 });

  // The strip for the title: a pressed plate with a rolled edge, held between two channels.
  const y1 = top - K.hc - 0.8,
    py = y1 - K.ph / 2,
    lip = 0.3 * e;
  rig.add(glaze, plaque(roundRect(K.w * U, K.ph * U, 1.6 * U, 5), 2.6 * U, 0.8 * U, fine ? 4 : 2, { back: false, front: false }), [0, py * U, -1.7 * U], { on: leaf, tint: '#e6e9ee' });
  const sc = sheet.cell(K.w - 1.6, K.ph - 1.6, res);
  rig.add(enamelled, flat(roundRect((K.w - 1.6) * U, (K.ph - 1.6) * U, 0.9 * U, 5), (K.w - 1.6) * U, (K.ph - 1.6) * U), [0, py * U, -0.4 * U], { on: leaf, cell: sc, worn: 0.15 });
  for (const s of [-1, 1]) {
    rig.add(glaze, rbox((K.w + 0.6) * U, lip * U, 4.4 * U, 0.35 * U), [0, (py + s * (K.ph / 2 - lip * 0.35)) * U, -1.6 * U], { on, tint: '#e2e6ec' });
    screw(rig, leaf, s * (K.w / 2 - 0.92 * e), py - K.ph * 0.16, -0.4, 0.32 * e + 0.25, U);
    // the two clips that hold the bar shut, on the top edge
    rig.add(trim, rbox(5.4 * U, 1.1 * U, 4 * U, 0.4 * U), [s * K.w * 0.3 * U, (top + 0.35) * U, -K.tk * 0.42 * U], { on, tint: '#c4cad3', worn: 0.9 });
  }
  return { paper: pc, strip: sc, h: K.h, w: K.w, strips: [K.w - 1.6, K.ph - 1.6] };
};

/* The stand: from y0 (metres, where the ground is) up behind a case whose lower edge is at `rise` units. */
export const stand = (rig, kind, U, on, rise, y0) => {
  const K = KIND[kind],
    r = [3, 2.5, 2.2][kind] * U,
    zp = (-K.tk - 1.4) * U - r,
    x0 = (K.w / 2 - 15 * (K.w / 156)) * U,
    y1 = (rise + K.h * 0.62) * U,
    ft = 1.9 * U,
    len = [30, 24, 20][kind] * U,
    pad = 1.3 * U,
    tag = (o = {}) => ({ on, worn: 1, ...o }),
    low = y0 + pad + ft;
  for (const s of [-1, 1]) {
    const x = s * x0;
    rig.add(tube, rod(r, y1 - low, fine ? 24 : 12, r * 0.3), [x, (low + y1) / 2, zp], tag());
    // the foot lies front to back, on two pads of rubber
    rig.add(tube, rbox(r * 3.1, ft, len, ft * 0.34), [x, y0 + pad + ft / 2, zp + len * 0.14], tag());
    if (fine) rig.add(tube, weld(r, r * 0.42), [x, low, zp], tag({ tint: '#c9ced4' }));
    for (const q of [-1, 1]) rig.add(trim, rbox(r * 3.5, pad * 2, len * 0.16, pad * 0.5), [x, y0 + pad, zp + len * (0.14 + q * 0.41)], { on, tint: '#2b2d33', worn: 0 });
    // the case hangs on two angles
    for (const h of [0.02, 0.5]) {
      const y = (rise + K.h * h + 4) * U;
      rig.add(trim, rbox(r * 3.4, 5 * U, 1.2 * U, 0.3 * U), [x, y, zp + r], { on, tint: '#b4bcc7', worn: 0.85 });
    }
    rig.add(trim, rbox(r * 3.2, 1.3 * U, (K.tk + 3) * U, 0.4 * U), [x, (rise - 0.7) * U, zp / 2 - 0.5 * U], { on, tint: '#b4bcc7', worn: 0.85 });
    if (fine) {
      const g = lathe([[0, 0], [r * 0.62, 0], [r * 0.62, r * 0.3], [r * 0.4, r * 0.46], [0, r * 0.5]], 6);
      rig.add(trim, g, [x, (rise - 1.4) * U, -K.tk * 0.5 * U], { on, r: [Math.PI, 0, 0], tint: '#a9afb8', worn: 1 });
    }
  }
  // the tie between the two, welded in
  const yb = Math.max(low + 5 * U, (rise * 0.52) * U);
  rig.add(tube, rod(r * 0.7, x0 * 2 - r * 1.9, fine ? 20 : 10, r * 0.1), [0, yb, zp], tag({ r: [0, 0, Math.PI / 2] }));
  if (fine) for (const s of [-1, 1]) rig.add(tube, weld(r * 0.7, r * 0.34, 14), [s * (x0 - r), yb, zp], tag({ r: [0, 0, (s * Math.PI) / 2], tint: '#c9ced4' }));
  return zp;
};

// ---------------------------------------------------------------- pins
/* A pin of hard enamel: a rim and thin walls of polished metal, and glass between them. pts: its outline, anticlockwise. */
export const pin = (rig, sheet, pts, R, U, on, res, { walls = 0, glow = 0.12 } = {}) => {
  const t = 2.6 * U,
    lip = Math.max(0.9, R * 0.05) * U,
    body = loft(pts, [[-lip, -t, -1, 0], [0, -t, 0, -1], [0, -t, 1, 0], [0, -0.5 * U, 1, 0], [-lip * 0.2, -0.12 * U, 0.7, 0.7], [-lip * 0.5, 0, 0, 1], [-lip * 0.8, -0.1 * U, -0.7, 0.7], [-lip, -0.5 * U, -1, 0]], { back: true, front: false });
  rig.add(trim, body, [0, 0, 0], { on, tint: '#e3e6ee', worn: 1 });
  const g = flat(pts, R * 2.1 * U, R * 2.1 * U),
    cell = sheet.cell(R * 2.1, R * 2.1, res);
  rig.add(enamelled, g, [0, 0, -0.42 * U], { on, cell, worn: glow });
  for (let i = 0; i < walls; i++) {
    const a = ((i + 0.5) / walls) * 6.28318531 + Math.PI / 2,
      l = R * 0.33 * U,
      c = R * 0.7 * U;
    rig.add(trim, rbox(l, 0.8 * U, 0.7 * U, 0.3 * U), [Math.cos(a) * c, Math.sin(a) * c, -0.25 * U], { on, r: [0, 0, a], tint: '#e3e6ee', worn: 1 });
  }
  if (walls) rig.add(trim, new THREE.TorusGeometry(R * 0.55 * U, 0.42 * U, 6, 40), [0, 0, -0.3 * U], { on, tint: '#e3e6ee', worn: 1 });
  return cell;
};
export const ringOf = (r) => circle(r, fine ? 48 : 24);

// A petal that has come to rest: a small bent leaf, notched at its tip. The sun shines through it, so it has no dark side.
export const flesh = signed(lam('#fff', { roughness: 0.75, side: THREE.DoubleSide, emissive: '#ff8fb2', emissiveIntensity: 0.3 }), { id: 'flesh', light: 'gSun=1.;' });
export const petal = (() => {
  const P = [],
    I = [],
    n = 12,
    m = 6;
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      w = 0.56 * Math.pow(Math.sin(Math.PI * (0.05 + 0.8 * t)), 0.75);
    for (let j = 0; j <= m; j++) {
      const s = (j / m) * 2 - 1,
        // the two lobes at the tip
        tip = t * t * t * (0.1 * Math.sin(Math.min(1, Math.abs(s) * 1.6) * Math.PI) - 0.17 * (1 - Math.min(1, Math.abs(s) * 2.2)) - 0.16 * Math.abs(s) ** 3);
      P.push(s * w, 0.2 * s * s + 0.26 * t * t - 0.05 * Math.sin(t * 7 + s * 2), (t - 0.5) * 1.5 + tip);
      if (i && j) {
        const c = i * (m + 1) + j,
          d = c - m - 1;
        I.push(d - 1, c - 1, d, d, c - 1, c);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
})();
