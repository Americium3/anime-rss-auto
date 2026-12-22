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
const HANG = 2.2; // the title hangs this far below the case
const KIND = [
  { e: 6.6, gap: 0.8, m: 3.2, cw: 134, ch: 182, tp: 41, tk: 12, sink: 3.3, fs: 27 },
  { e: 5, gap: 0.6, m: 2.3, cw: 97, ch: 131, tp: 34, tk: 9.5, sink: 2.5, fs: 21 },
  { e: 4.2, gap: 0.5, m: 1.9, cw: 83, ch: 105, tp: 31, tk: 8, sink: 2.1, fs: 18 },
  // the big one, for the show that is chosen; its title hangs on a sign of its own
  { e: 11, gap: 1.2, m: 4.6, cw: 302, ch: 350, tp: 0, tk: 17, sink: 5, fs: 70 },
].map((k) => {
  const ow = k.cw + 2 * (k.m + k.gap),
    oh = k.ch + 2 * (k.m + k.gap),
    w = ow + 2 * k.e,
    ph = k.tp + 7;
  // the opening, the case, the strip, and all of it together
  return { ...k, ow, oh, w, hc: oh + 2 * k.e, ph, h: oh + 2 * k.e + HANG + ph };
});
export { KIND };

// ---------------------------------------------------------------- what they are made of
// What hangs opposite. A pane shows what is behind the person who looks at it, and there the bay goes on: the same hills,
// clouds and blossom, taken from the picture that coach.js makes of the finished station.
export const MIRROR = `uniform samplerCube env;
  vec3 facing(vec3 r,float l){r.z=-abs(r.z);r.y=r.y*.7+.26;float a=.05*sin(uTime*.021);r.xz=mat2(cos(a),sin(a),-sin(a),cos(a))*r.xz;return min(textureLod(env,r,l).rgb,vec3(2.));}`,
  HASH = 'float hs1(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.547);}',
  // gloss: light the coat throws back is missing from the colour under it
  COAT = (lod, f0) => `{vec3 Vw=normalize(cameraPosition-vWp),Nw=inverseTransformDirection(normal,viewMatrix);float c=max(dot(Nw,Vw),0.),f=(${f0}+.55*pow(1.-c,4.))*(1.-.85*gR);
    reflectedLight.indirectSpecular=facing(reflect(-Vw,Nw),${lod})*f;reflectedLight.directDiffuse*=1.-f*.7;reflectedLight.indirectDiffuse*=1.-f*.7;}`,
  own = { env: shared.uRound };
// What is printed has to stay readable: a shadow that falls on a board darkens it by a sixth at most, and the board marks
// the pixels it covers, so that petals pass behind it and never through a letter.
export const SHADE = 'gSun=.84+.16*gSun;';
export const signed = (m, more) => {
  dress(m, more.own || {}, { rim: 1, ...more });
  return Object.assign(m, { stencilWrite: true, stencilRef: 1, stencilZPass: GLN.REPLACE });
};

// The frame. lp: how far from the corner along the bar, how far across it (0 at the seal, 1 outside), and depth.
// ln: where on the case, for the noise. tint.a: which case.
export const bar = signed(lam('#fff', { roughness: 0.34, metalness: 0.72 }), {
  id: 'bar',
  own,
  head: `float gR=0.;${MIRROR}`,
  map: `{float s=vLp.x,o=vLp.y,sd=vTint.a*7.3,fw=max(fwidth(s),.02);vec2 q=vLn.xy*1.5;
    vec4 n=texture2D(uNoise,q*1.7+sd),k=texture2D(uNoise,mat2(6.3,2.9,-3.7,6.9)*q+sd*1.7);
    // satin: drawn through a brush along its length, and then anodised
    float br=texture2D(uNoise,vec2(s*.0035+sd,o*3.1+vLp.z*.21)).g+texture2D(uNoise,vec2(s*.009,o*7.7+vLp.z*.5+sd)).a-1.;
    vec3 c=vec3(.835,.85,.875)*(1.+.16*br)*vTint.rgb;
    // two bars meet in a hairline; dust sits in it and in the angle behind it
    float mi=(1.-smoothstep(fw*.5,fw*1.3+.16,s))*min(1.,.42/fw);
    c*=1.-.72*mi;
    float in_=1.-smoothstep(.0,.55,o),gr=in_*(.30+.7*smoothstep(.35,.7,n.g))*(.35+.65*(1.-smoothstep(2.,30.,s)));
    c=mix(c,c*vec3(.62,.60,.57),gr*.42);
    // rubbed along its length by sleeves and cloths; knocked at the corners, down to the metal
    float sc=smoothstep(.70,.80,texture2D(uNoise,vec2(s*.011+sd,o*1.7+vLp.z*.13)).b)-.5*br;c*=1.-.08*sc;
    float cn=1.-smoothstep(1.,13.,s),ed=smoothstep(.70,.94,o)*step(-3.,vLp.z),ch=smoothstep(.0,.035,k.r*.6+k.a*.4-(.76-.20*cn))*ed;
    c=mix(c,vec3(.33,.335,.35),ch);
    gR=clamp(gr*.6+ch*.7+sc*.25,0.,1.);diffuseColor.rgb=c;}`,
  rough: 'roughnessFactor=mix(.30,.62,gR);',
  light: SHADE,
  // a metal shows the bay in its own colour, blurred by the brush
  out: `{vec3 Vw=normalize(cameraPosition-vWp),Nw=inverseTransformDirection(normal,viewMatrix);vec3 R=facing(reflect(-Vw,Nw),4.3);R=mix(R,vec3(dot(R,vec3(.25,.55,.2))),.62)*.9+.10;
    reflectedLight.indirectSpecular=R*diffuseColor.rgb*(.80-.4*gR);reflectedLight.directSpecular=min(reflectedLight.directSpecular,vec3(1.6));}`,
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
  head: `const vec4 SZ[4]=vec4[4](${KIND.map((k) => `vec4(${[k.ow, k.oh, k.sink, k.gap].map((v) => v.toFixed(2)).join()})`).join()});
    vec2 gP,gZ,gSl;float gFr,gEd,gSd,gFw;vec3 gT,gB,gW;${HASH}${MIRROR}`,
  map: `{vec4 z=SZ[int(vLp.z)];gSd=fract(vLp.z)*1.25;gZ=z.xy;gP=vec2(vLp.x,1.-vLp.y)*z.xy;gFw=fwidth(gP.x);
    gW=normalize(cross(dFdx(vWp),dFdy(vWp)));gW*=sign(dot(gW,cameraPosition-vWp));gT=normalize(cross(vec3(0.,1.,0.),gW));gB=cross(gW,gT);
    // the frame stands ${KIND[0].sink} units proud of the paper: its shadow lies along the top and the side of the sun
    vec3 S=vec3(${SUN.toArray().map((v) => v.toFixed(4)).join()});vec2 of=z.z*vec2(-dot(S,gT),dot(S,gB))/max(.2,dot(S,gW)),d=gP-of,sf=.35+.16*of;
    gFr=1.-smoothstep(-sf.x,sf.x,d.x)*smoothstep(-sf.y,sf.y,d.y);
    vec2 e2=min(gP,gZ-gP);gEd=min(e2.x,e2.y);
    // a sheet that hangs in the damp: two slow waves, and one lower corner that has come away
    vec2 q=gP/gZ.y;float a=gSd*41.;
    gSl=vec2(.052*cos(q.x*5.3+a+1.6*sin(q.y*3.1+a*.7)),.030*cos(q.y*7.3+q.x*1.9+a*1.7))*(.7+.6*fract(a*.37));
    float side=step(.5,fract(gSd*9.7)),cx=mix(gZ.x-gP.x,gP.x,side)-z.w,cy=gZ.y-gP.y-z.w,L=.105*gZ.y,t=clamp(1.-(cx+cy*.86)/L,0.,1.);
    gSl+=vec2(mix(1.,-1.,side),-1.)*t*t*.50*step(-.1,min(cx,cy));
    // there the sheet draws back from its frame, and shows how thick it is
    float bb=t*t*.19*L,cd=min(cx,cy)-bb,ed=(1.-smoothstep(0.,.26+gFw*.5,abs(cd-.2)))*smoothstep(.02,.2,t),bk=(1.-smoothstep(-gFw*.5,gFw*.5,cd))*step(.01,t);
    // the fibre of the paper, seen only from close by
    float fi=(texture2D(uNoise,gP*vec2(.11,.17)+gSd*3.).a-.5)*(1.-smoothstep(.25,.8,gFw));
    diffuseColor.rgb*=1.+.10*fi;diffuseColor.rgb=mix(mix(diffuseColor.rgb,vec3(.93),ed),vec3(.11,.115,.13),bk);totalEmissiveRadiance*=1.-bk;totalEmissiveRadiance*=.07*(1.-.5*gFr);}`,
  normal: 'normal=normalize(normal-(viewMatrix*vec4(gT*gSl.x+gB*gSl.y,0.)).xyz);',
  light: 'gSun=(.84+.16*gSun)*(1.-.70*gFr);',
  out: `{reflectedLight.indirectDiffuse*=(1.-.26*gFr)*(1.-.30*exp(-gEd/(.4*SZ[int(vLp.z)].z)));reflectedLight.directSpecular*=0.;
    vec3 Vw=normalize(cameraPosition-vWp),Np=normalize(gW+gT*.010*sin(gP.x*.043+gSd*30.)+gB*.012*sin(gP.y*.031+gSd*50.));
    // What a visitor sees in the pane: the bay behind them, sky and cloud at the top, blossom under it, gone before the
    // middle. Every case stands at an angle of its own and so shows another piece of it.
    vec2 u=gP/gZ;float ya=(gSd-.6)*2.3+gW.x*2.6+.03*sin(uTime*.05+gSd*9.);
    vec3 R=min(textureLod(env,normalize(vec3((u.x-.5)*.66+ya+Np.x*2.,.60-1.05*u.y+Np.y*2.,-1.)),vLp.z<3.?1.:2.3).rgb,vec3(1.05));
    // the blossom over there is lit from this side: it must not lie on a dark sheet like a stain
    R=mix(R,vec3(.62,.66,.74),.22);
    float hush=(1.-smoothstep(.10,.60,u.y))*(1.-.55*exp(-dot((u-vec2(.5,.42))*vec2(2.6,3.4),(u-vec2(.5,.42))*vec2(2.6,3.4))));
    vec3 up=R*(.012+.080*hush);
    // the cut edge of the sheet gathers the light and lets it out again as a thin line
    up+=vec3(.50,.60,.62)*(1.-smoothstep(.10,.24+gFw*.5,abs(gEd-.42)))*min(1.,.5/gFw)*(gP.y<gP.x&&gP.y<gZ.y*.5||gP.x<gP.y&&gP.x<gZ.x*.5?1.:.45);
    // petals that fall past on the other side
    for(float i=0.;i<2.;i++){vec2 h=vec2(fract(gSd*7.3+i*.47+uTime*(.021+.008*i)),fract(gSd*3.1+i*.61+uTime*(.055+.013*i)));vec2 w=(gP/gZ.y-vec2(h.x*1.2-.2,h.y*1.3-.15))*vec2(1.,1.5+sin(uTime*2.1+i*3.));up+=vec3(.060,.034,.044)*(1.-smoothstep(.010,.021,length(w)))*(.3+.7*hush);}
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
  normal: `{vec4 a=texture2D(uNoise,vLp.xy*2.3),b=texture2D(uNoise,vLp.xy*7.+.3);vec2 s=(a.rg-.5)*.012+(b.ba-.5)*.008;
    vec3 y=(viewMatrix*vec4(0.,1.,0.,0.)).xyz,al=normalize(cross(y,normal));
    // every colour is a layer of its own, and the darker one was fired last: its edge stands up by the thickness of a hair
    #ifdef USE_MAP
    vec2 px=1./vec2(textureSize(map,0)),fw=fwidth(vMapUv),st=max(px*.8,fw*.55);vec3 L=vec3(.3,.5,.2);
    s+=vec2(dot(texture2D(map,vMapUv+vec2(st.x,0.)).rgb-texture2D(map,vMapUv-vec2(st.x,0.)).rgb,L),dot(texture2D(map,vMapUv+vec2(0.,st.y)).rgb-texture2D(map,vMapUv-vec2(0.,st.y)).rgb,L))*.42/(1.+.5*fw.x/px.x);
    #endif
    normal=normalize(normal+al*s.x+cross(normal,al)*s.y);}`,
  light: SHADE,
  // the sky and the trees opposite lie in it, broad and soft, another piece of them in every plate
  out: `{vec3 Vw=normalize(cameraPosition-vWp),Nw=inverseTransformDirection(normal,viewMatrix);float c=max(dot(Nw,Vw),0.),f=.115+.55*pow(1.-c,4.);
    vec3 R=facing(normalize(reflect(-Vw,Nw)*vec3(1.,.4,1.)+vec3(vLp.x*1.6+sin(vWp.x*3.1+vWp.y*1.7)*.4,vLp.y*2.4+.10,0.)),1.7);
    reflectedLight.indirectSpecular=R*f;reflectedLight.directDiffuse*=1.-1.35*f;reflectedLight.indirectDiffuse*=1.-1.35*f;}`,
});
// domed glass in a pin: it throws the sun back from one small place
export const glass = signed(lam('#fff', { emissive: '#fff', roughness: 0.13 }), {
  id: 'glass',
  own,
  head: `float gR=0.;${MIRROR}`,
  map: 'totalEmissiveRadiance*=vTint.a;',
  light: SHADE,
  out: `{vec3 Vw=normalize(cameraPosition-vWp),Nw=inverseTransformDirection(normal,viewMatrix);float f=.06+.20*pow(1.-max(dot(Nw,Vw),0.),3.);
    vec3 R=facing(reflect(-Vw,Nw),3.6);reflectedLight.indirectSpecular=mix(R,vec3(dot(R,vec3(.25,.55,.2))),.5)*f;reflectedLight.directDiffuse*=1.-f*.5;
    reflectedLight.directSpecular=min(reflectedLight.directSpecular*1.5,vec3(1.8));}`,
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
// powder-coated tube: bare at the edges, and where the tide reaches it wet, and a little green
export const tube = surf('paint', { rough: 1.1, wear: 0.9, bump: 2.5, dirt: 0.35, tint: '#eef1f5' }, {
  id: 'tube',
  map: `{float y=vWp.y+(gMac.g-.5)*.05,w=smoothstep(.075,.035,y)*step(-.3,vWp.y);diffuseColor.rgb*=1.-.22*w;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.10,.17,.055),smoothstep(.030,.0,y)*(.25+.6*smoothstep(.35,.7,gMac.a))*step(vWp.y,.06));}`,
  light: 'if(vWp.y<.02)gSun*=.80+.62*min(2.2,max(0.,net(vWp.xz)-.62));',
});

// ---------------------------------------------------------------- shapes
// A closed frame round an opening w x h: rows of [out, z, normal out, normal z], out = 0 at the seal and 1 at the outside.
export const mitred = (w, h, e, U, prof, r = 0.5) => {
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
// The same for a plate that is not quite flat: the glass draws it hollow in the kiln (lean < 0), or a button is domed. Only
// the light knows; the outline and the print stay where they are.
export const pillow = (pts, w, h, lean, k = 7) => {
  const n = pts.length,
    P = [0, 0, 0],
    N = [0, 0, 1],
    V = [0.5, 0.5],
    I = [];
  for (let j = 1; j <= k; j++)
    pts.forEach(([a, b], i) => {
      const f = 1 - Math.pow(1 - j / k, 1.6),
        x = a * f,
        y = b * f,
        // steeper towards the edge
        q = new THREE.Vector3(lean * (x / (w / 2)) * f * f, lean * (y / (h / 2)) * f * f, 1).normalize();
      P.push(x, y, 0);
      N.push(q.x, q.y, q.z);
      V.push(x / w + 0.5, y / h + 0.5);
      const c = (j - 1) * n + i + 1,
        d = (j - 1) * n + ((i + 1) % n) + 1;
      if (j === 1) I.push(0, c, d);
      else I.push(c - n, c, d, c - n, d, d - n);
    });
  const g = geo(P, N, I);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(V, 2));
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

/* The case itself, its middle at height cy. `leaf` is a node of its own for what the colour of the frame does not touch.
   Returns the place that is printed. */
export const casing = (rig, sheet, kind, U, on, leaf, res, cy = 0) => {
  const K = KIND[kind],
    seed = rnd(),
    top = cy + K.hc / 2,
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
  // the clips that hold the bar shut, on the top edge
  for (const s of kind > 2 ? [-1.25, -0.42, 0.42, 1.25] : [-1, 1])
    rig.add(trim, rbox(6.4 * U, 1.3 * U, 5 * U, 0.45 * U), [s * K.w * 0.3 * U, (top + 0.4) * U, -K.tk * 0.42 * U], { on, tint: '#c4cad3', worn: 0.9 });
  return pc;
};
// One case with its strip, on the node `on` (its middle is the origin). Returns the two places that are printed.
export const build = (rig, sheet, kind, U, on, leaf, res) => {
  const K = KIND[kind],
    e = K.e,
    top = K.h / 2,
    pc = casing(rig, sheet, kind, U, on, leaf, res, top - K.hc / 2);

  // The strip for the title: a pressed plate, enamelled all round its rolled edge. It hangs under the case on two lugs.
  const roll = 1.5,
    fw = K.w - 2 * roll,
    fh = K.ph - 2 * roll,
    py = top - K.hc - HANG - K.ph / 2;
  rig.add(glaze, plaque(roundRect(K.w * U, K.ph * U, 3.4 * U, fine ? 8 : 5), 3.8 * U, roll * U, fine ? 6 : 3, { back: false, front: false }), [0, py * U, -2.3 * U], { on: leaf, tint: '#f7f8f9' });
  const sc = sheet.cell(fw, fh, res);
  rig.add(enamelled, flat(roundRect(fw * U, fh * U, 1.9 * U, fine ? 8 : 5), fw * U, fh * U), [0, py * U, -0.4 * U], { on: leaf, cell: sc, worn: 0.15 });
  for (const s of [-1, 1]) {
    screw(rig, leaf, s * (K.w / 2 - 1.15 * e), py - K.ph * 0.12, -0.4, 0.3 * e + 0.2, U);
    // a lug, with the end of its bolt
    rig.add(trim, rbox(7 * U, (HANG + 3) * U, 1.4 * U, 0.4 * U), [s * K.w * 0.3 * U, (top - K.hc - HANG / 2) * U, -3.6 * U], { on: leaf, tint: '#aeb5c0', worn: 0.9 });
  }
  return { paper: pc, strip: sc };
};

/* The stand: from y0 (metres, where the ground is) up behind a case whose lower edge is at `rise` units. */
export const stand = (rig, kind, U, on, rise, y0) => {
  const K = KIND[kind],
    r = [3.7, 3, 2.6][kind] * U,
    zp = (-K.tk - 1.4) * U - r,
    x0 = (K.w / 2 - 15 * (K.w / 156)) * U,
    y1 = (rise + K.h * 0.62) * U,
    ft = 2.4 * U,
    len = [34, 27, 22][kind] * U,
    pad = 1.3 * U,
    tag = (o = {}) => ({ on, worn: 1, ...o }),
    low = y0 + pad + ft;
  for (const s of [-1, 1]) {
    const x = s * x0;
    rig.add(tube, rod(r, y1 - low, fine ? 24 : 12, r * 0.3), [x, (low + y1) / 2, zp], tag());
    // the foot lies front to back, on two pads of rubber
    rig.add(tube, rbox(r * 3.1, ft, len, ft * 0.34), [x, y0 + pad + ft / 2, zp + len * 0.14], tag());
    if (fine) rig.add(tube, weld(r, r * 0.5), [x, low, zp], tag({ tint: '#d5dadf' }));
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
/* A pin of hard enamel: a rim and thin walls of polished metal, and glass that stands domed between them. pts: its outline,
   anticlockwise. cells: how many petals it is divided into, 0 for a plain disc. */
export const pin = (rig, sheet, pts, R, U, on, res, { cells = 0, glow = 0.12, cell = sheet.cell(R * 2.1, R * 2.1, res) } = {}) => {
  const t = 3 * U,
    lip = Math.max(1.1, R * 0.085) * U,
    body = loft(pts, [[-lip, -t, -1, 0], [0, -t, 0, -1], [0, -t, 1, 0], [0, -0.2 * U, 1, 0], [-lip * 0.1, 0.25 * U, 0.85, 0.5], [-lip * 0.32, 0.55 * U, 0.4, 0.92], [-lip * 0.55, 0.6 * U, 0, 1], [-lip * 0.82, 0.4 * U, -0.5, 0.86], [-lip, 0, -0.9, 0.4], [-lip, -0.6 * U, -1, 0]], { back: true, front: false });
  rig.add(trim, body, [0, 0, 0], { on, tint: '#e6e9f0', worn: 1 });
  // the glass: every cell a small dome of its own
  const n = pts.length,
    k = fine ? 14 : 8,
    mid = cells ? 0.55 * R * U : 0,
    P = [],
    N = [],
    I = [],
    V = [],
    dome = (x, y) => {
      const r = Math.hypot(x, y);
      if (!cells) return Math.max(0, 1 - (r / (0.8 * R * U)) ** 2);
      if (r < mid) return 0.8 * (1 - (r / mid) ** 2);
      const a = ((((Math.atan2(y, x) - Math.PI / 2) / 6.28318531) * cells + 0.5) % 1 + 1) % 1,
        q = (r - mid) / (0.95 * R * U - mid);
      return Math.max(0, 1 - (2 * a - 1) ** 2) * Math.max(0, 1 - (2 * q - 1) ** 2);
    },
    // glass shows more of a curve than it has: its light comes from the whole sky
    lean = (cells ? 0.1 : 0.34) * R * U,
    h = 0.02 * R * U;
  const g0 = lip * 0.9;
  for (let j = 0; j <= k; j++)
    for (let i = 0; i < n; i++) {
      const l = Math.hypot(...pts[i]),
        f = (j / k) * (1 - g0 / l),
        x = pts[i][0] * f,
        y = pts[i][1] * f,
        dx = (dome(x + h, y) - dome(x - h, y)) / (2 * h),
        dy = (dome(x, y + h) - dome(x, y - h)) / (2 * h),
        q = new THREE.Vector3(-dx * lean, -dy * lean, 1).normalize();
      P.push(x, y, (-0.5 + 1.1 * dome(x, y)) * U);
      N.push(q.x, q.y, q.z);
      V.push(x / (R * 2.1 * U) + 0.5, y / (R * 2.1 * U) + 0.5);
      if (j) {
        const a = (j - 1) * n + i,
          b = (j - 1) * n + ((i + 1) % n);
        I.push(a, a + n, b + n, a, b + n, b);
      }
    }
  const g = geo(P, N, I);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(V, 2));
  rig.add(glass, g, [0, 0, 0], { on, cell, worn: glow });
  for (let i = 0; i < cells; i++) {
    const a = ((i + 0.5) / cells) * 6.28318531 + Math.PI / 2,
      l = R * 0.3 * U,
      c = R * 0.69 * U;
    rig.add(trim, rbox(l, 0.9 * U, 1.1 * U, 0.4 * U), [Math.cos(a) * c, Math.sin(a) * c, -0.1 * U], { on, r: [0, 0, a], tint: '#e3e6ee', worn: 1 });
  }
  if (cells) rig.add(trim, new THREE.TorusGeometry(mid, 0.55 * U, 8, 48), [0, 0, -0.1 * U], { on, tint: '#e3e6ee', worn: 1 });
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
