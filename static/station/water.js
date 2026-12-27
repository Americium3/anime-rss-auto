// The bay. The waves are one tile of sea made of forty wave trains, summed anew every frame. From that tile come the
// slopes the light breaks on and the net of light on the bed; rings from feet, petals and fingers run in a second,
// shallow simulation that knows where the walls are.
import * as M from './main.js';
import { pass, raw, shared, glsl, WA } from './kit.js';
import { use, MIRROR, BED } from './seen.js';
import { ask, ready, gate } from './prep.js';
import { AIR } from './air.js';
import { FRONT, breeze } from './wind.js';
const { THREE, scene, cam, renderer, time, QL, rings, dry, RX, CALM, L } = M;

// ---------------------------------------------------------------- the tile of sea
const TRAINS = 40,
  K = (2 * Math.PI) / WA;
const trains = [];
{
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    used = new Set();
  while (trains.length < TRAINS) {
    const t = trains.length / TRAINS,
      n = 1.2 + 25 * Math.pow(t, 1.7),
      a = 0.62 + (rnd() + rnd() + rnd() - 1.5) * 1.75 + (rnd() < 0.16 ? Math.PI : 0),
      i = Math.round(Math.cos(a) * n),
      j = Math.round(Math.sin(a) * n),
      k = Math.hypot(i, j);
    if (!k || used.has(i + ',' + j)) {
      if (rnd() < 0.3) used.delete([...used][0]);
      continue;
    }
    used.add(i + ',' + j);
    // deep water with a skin: long waves run by gravity, the smallest ones by surface tension
    const q = k * K;
    trains.push({ i, j, w: Math.sqrt(9.81 * q * Math.tanh(q * 0.8) + 7.4e-5 * q * q * q), s: 0.034 * Math.pow(k, -0.12), p: rnd() * 6.283 });
  }
}
const N = QL.wave,
  tile = (n, o) => {
    const t = new THREE.WebGLRenderTarget(n, n, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, ...o });
    t.texture.wrapS = t.texture.wrapT = THREE.RepeatWrapping;
    t.texture.minFilter = THREE.LinearMipmapLinearFilter;
    return t;
  },
  seaT = tile(N);
seaT.texture.anisotropy = 8;
const ph = new Float32Array(TRAINS * 4),
  seaM = raw(
    `precision highp float;uniform vec4 T[${TRAINS}];in vec2 u;out vec4 o;
    // xy slope, z height, w slope squared (its average tells how rough the water looks from far away)
    void main(){vec2 s=vec2(0.);float h=0.;for(int i=0;i<${TRAINS};i++){vec4 t=T[i];float a=6.2831853*dot(t.xy,u)-t.w,k=length(t.xy)*${K.toFixed(5)};float c=cos(a);s-=t.xy*${K.toFixed(5)}/k*t.z*sin(a);h+=c*t.z/k;}o=vec4(s,h,dot(s,s));}`,
    { T: { value: ph } },
  );
trains.forEach((t, i) => {
  ph[i * 4] = t.i;
  ph[i * 4 + 1] = t.j;
  ph[i * 4 + 2] = t.s;
});

// ---------------------------------------------------------------- the net of light on the bed
// A sheet of sunlight goes through the waves and lands on the bed; where the sheet is squeezed it is bright.
const cauT = tile(N * (QL.tex > 1024 ? 4 : 2), { format: THREE.RedFormat }),
  G = QL.name === 'phone' ? 96 : 200;
shared.uCaus.value = cauT.texture;
const cauS = new THREE.Scene(),
  cauC = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
{
  const g = new THREE.PlaneGeometry(1.24, 1.24, G, G);
  g.translate(0.5, 0.5, 0);
  const m = new THREE.Mesh(
    g,
    new THREE.RawShaderMaterial({
      glslVersion: '300 es',
      depthTest: false,
      depthWrite: false,
      transparent: true,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      uniforms: { w: { value: seaT.texture } },
      vertexShader: `precision highp float;in vec3 position;uniform sampler2D w;out vec2 a,b;void main(){a=position.xy;vec2 s=textureLod(w,a,0.).xy;b=a-s*${((0.25 * 1.15) / WA).toFixed(5)}*2.4;gl_Position=vec4(b*2.-1.,0.,1.);}`,
      fragmentShader: `precision highp float;in vec2 a,b;out vec4 o;void main(){vec2 x=dFdx(a),y=dFdy(a);o=vec4(min(9.,abs(x.x*y.y-x.y*y.x)*${(cauT.width * cauT.width).toFixed(1)}),0.,0.,1.);}`,
    }),
  );
  m.frustumCulled = false;
  cauS.add(m);
}

// ---------------------------------------------------------------- rings
// Height now and a moment ago; walls send the rings back, the open side swallows them.
const RW = 16.4,
  RD = 9.6,
  X0 = RX + 1.42,
  Z0 = -11.2,
  nx = QL.name === 'phone' ? 256 : 512,
  nz = nx >> 1;
let ripA, ripB, wallT;
{
  const mask = new Uint8Array(nx * nz * 4);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) mask[(j * nx + i) * 4] = dry(X0 + ((i + 0.5) / nx) * RW, Z0 + ((j + 0.5) / nz) * RD) ? 0 : 255;
  const mt = new THREE.DataTexture(mask, nx, nz);
  mt.needsUpdate = true;
  [ripA, ripB] = [0, 1].map(
    () =>
      new THREE.WebGLRenderTarget(nx, nz, {
        type: THREE.HalfFloatType,
        format: THREE.RGFormat,
        depthBuffer: false,
        minFilter: THREE.LinearFilter,
      }),
  );
  shared.ripMask = mt;
  // how far every place is from the nearest wall or shore, up to 1.28 m: that is where the foam lives
  const D = new Float32Array(nx * nz).fill(9),
    sx = RW / nx,
    sz = RD / nz,
    dg = Math.hypot(sx, sz);
  for (let k = 0; k < nx * nz; k++) if (!mask[k * 4]) D[k] = 0;
  const near = (k, i, j, a, b, d) => {
    if (i + a >= 0 && i + a < nx && j + b >= 0 && j + b < nz) D[k] = Math.min(D[k], D[k + b * nx + a] + d);
  };
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      near(k, i, j, -1, 0, sx), near(k, i, j, 0, -1, sz), near(k, i, j, -1, -1, dg), near(k, i, j, 1, -1, dg);
    }
  for (let j = nz - 1; j >= 0; j--)
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      near(k, i, j, 1, 0, sx), near(k, i, j, 0, 1, sz), near(k, i, j, 1, 1, dg), near(k, i, j, -1, 1, dg);
    }
  const b = new Uint8Array(nx * nz);
  for (let k = 0; k < b.length; k++) b[k] = Math.min(255, (D[k] / 1.28) * 255);
  wallT = new THREE.DataTexture(b, nx, nz, THREE.RedFormat);
  wallT.minFilter = wallT.magFilter = THREE.LinearFilter;
  wallT.unpackAlignment = 1;
  wallT.needsUpdate = true;
}
// what stands in the water: x, z and how thick it is; the swell breaks round it and sends out rings of its own
const posts = Array.from({ length: 12 }, () => new THREE.Vector4());
let waded = 0;
export const wade = (x, z, r) => posts[waded++ % 12].set(x, z, r + 0.05, 1);
const drops = Array.from({ length: 6 }, () => new THREE.Vector4()),
  ripM = raw(
    `precision highp float;uniform sampler2D h,m;uniform vec4 d[6],s[12];uniform float k;in vec2 u;out vec4 o;
    void main(){ivec2 i=ivec2(gl_FragCoord.xy),e=ivec2(${nx - 1},${nz - 1});vec2 c=texelFetch(h,i,0).rg;
      if(texelFetch(m,i,0).r<.5){o=vec4(0.);return;}
      float a=0.;for(int k=0;k<4;k++){ivec2 q=clamp(i+ivec2(k==0?1:k==1?-1:0,k==2?1:k==3?-1:0),ivec2(0),e);a+=texelFetch(m,q,0).r<.5?c.r:texelFetch(h,q,0).r;}
      float n=2.*c.r-c.g+.085*(a-4.*c.r);
      vec2 b=min(u,1.-u)*vec2(${RW.toFixed(1)},${RD.toFixed(1)});n*=mix(.90,.9925,smoothstep(.0,.8,min(b.x,b.y)));
      n-=.0012*(c.r-c.g);
      vec2 p=vec2(${X0.toFixed(4)},${Z0.toFixed(4)})+u*vec2(${RW.toFixed(1)},${RD.toFixed(1)});
      for(int k=0;k<6;k++){float r=length(p-d[k].xy)/d[k].z;n+=d[k].w*(1.-r*r)*exp(-r*r);}
      for(int j=0;j<12;j++){float r=length(p-s[j].xy)/s[j].z;if(s[j].w>0.&&r<3.)n+=.00042*sin(k*(.27+.013*float(j%3))+float(j)*1.7)*exp(-r*r);}
      o=vec4(n,c.r,0.,1.);}`,
    { h: { value: null }, m: { value: shared.ripMask }, d: { value: drops }, s: { value: posts }, k: { value: 0 } },
  );
delete shared.ripMask;
const seen = rings.map((r) => r.z);
let left = 1,
  was = time.value;
const step = () => {
  ripM.uniforms.h.value = ripA.texture;
  ripM.uniforms.k.value = (ripM.uniforms.k.value + 1) % 60000;
  pass(ripB, ripM);
  [ripA, ripB] = [ripB, ripA];
  for (const d of drops) d.w = 0;
};
const ripple = () => {
  const dt = Math.min(0.1, Math.max(0, time.value - was));
  was = time.value;
  left += dt * 60;
  let n = 0;
  rings.forEach((r, i) => {
    if (r.z === seen[i] || n > 5) return;
    seen[i] = r.z;
    drops[n++].set(r.x, r.y, 0.055 + 0.035 * Math.min(2, r.w), 0.014 * r.w);
  });
  while (left >= 1 || n) {
    step();
    n = 0;
    left = Math.max(0, left - 1);
  }
  U.rip.value = ripA.texture;
  U.ripK.value = left;
};
for (const d of drops) d.set(0, 0, 1, 0);
// the rings round the posts have spread before anybody sees them
ask(ripM, ripB);
export const spread = async () => {
  await ready([ripM]);
  for (let i = 1; i < 260; i++) {
    step();
    if (i % 32 === 0) await gate();
  }
};

// ---------------------------------------------------------------- what lies under and what stands above
// Two more views of the station, both cut off at the surface: one of the bed, one from below looking up at the mirror.
const view = (k, o = {}) =>
    Object.assign(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, ...o }), {
      k,
    }),
  zT = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType),
  bedT = view(QL.name === 'phone' ? 0.5 : 0.8, { depthTexture: zT }),
  mirT = view(QL.mirror, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }),
  bedC = new THREE.PerspectiveCamera(),
  mirC = new THREE.PerspectiveCamera(),
  plane = new THREE.Plane(),
  up = new THREE.Vector3(0, 1, 0),
  v3 = new THREE.Vector3(),
  v4 = new THREE.Vector4(),
  cl = new THREE.Vector4();
bedC.matrixAutoUpdate = mirC.matrixAutoUpdate = false;
bedC.layers.set(4);
mirC.layers.set(0);
// lean the near plane of a camera onto the surface, so that nothing on this side of it is drawn (Lengyel)
const cut = (c, s) => {
  c.matrixWorldInverse.copy(c.matrixWorld).invert();
  plane.setFromNormalAndCoplanarPoint(v3.copy(up).multiplyScalar(s), new THREE.Vector3(0, s * -0.004, 0));
  plane.applyMatrix4(c.matrixWorldInverse);
  cl.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const e = c.projectionMatrix.elements;
  v4.set((Math.sign(cl.x) + e[8]) / e[0], (Math.sign(cl.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  cl.multiplyScalar(2 / cl.dot(v4));
  e[2] = cl.x;
  e[6] = cl.y;
  e[10] = cl.z + 1;
  e[14] = cl.w;
  c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
};
let round = 0,
  fresh = true;
export const under = (all) => {
  round++;
  // After a change of size both have to be drawn before the water looks at them: a depth texture that is read first is made
  // at its old size and never fits again.
  all ||= fresh;
  fresh = false;
  const { z, w } = shared.uAOk.value;
  shared.uAOk.value.z = shared.uAOk.value.w = 0;
  const fog = scene.fog;
  cam.updateMatrixWorld();
  bedC.matrixWorld.copy(cam.matrixWorld);
  bedC.projectionMatrix.copy(cam.projectionMatrix);
  cut(bedC, -1);
  scene.fog = null;
  renderer.setClearColor('#5fc4cf', 1);
  // the two views take turns
  if (all || round % 2) {
    use(BED);
    renderer.setRenderTarget(bedT);
    renderer.render(scene, bedC);
  }
  U.bedI.value.multiplyMatrices(bedC.matrixWorld, bedC.projectionMatrixInverse);
  U.bedM.value.multiplyMatrices(bedC.projectionMatrix, bedC.matrixWorldInverse);
  scene.fog = fog;
  // the same eye, mirrored in the surface; its picture is left-right reversed, so the lens has to be as well
  const a = cam.matrixWorld.elements,
    b = mirC.matrixWorld.elements;
  for (let i = 0; i < 4; i++) {
    const f = i ? 1 : -1;
    b[i * 4] = a[i * 4] * f;
    b[i * 4 + 1] = -a[i * 4 + 1] * f;
    b[i * 4 + 2] = a[i * 4 + 2] * f;
    b[i * 4 + 3] = a[i * 4 + 3];
  }
  mirC.projectionMatrix.copy(cam.projectionMatrix);
  mirC.projectionMatrix.elements[8] *= -1;
  cut(mirC, 1);
  if (all || !(round % 2)) {
    water.visible = false;
    use(MIRROR);
    renderer.setRenderTarget(mirT);
    renderer.render(scene, mirC);
    water.visible = true;
  }
  renderer.setRenderTarget(null);
  Object.assign(shared.uAOk.value, { z, w });
};

// ---------------------------------------------------------------- the surface
const U = {
  ...shared,
  sea: { value: seaT.texture },
  mir: { value: mirT.texture },
  bed: { value: bedT.texture },
  bedZ: { value: zT },
  bedI: { value: new THREE.Matrix4() },
  bedM: { value: new THREE.Matrix4() },
  rip: { value: ripA.texture },
  ripK: { value: 0 },
  walls: { value: wallT },
  px: { value: new THREE.Vector2(1, 1) },
  uWind: breeze,
  h0: { value: M.maps.hills[0] },
  h1: { value: M.maps.hills[1] },
};
export const water = new THREE.Mesh(
  new THREE.PlaneGeometry(2600, 2600).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: U,
    // multiplied in the same order as in the depth pass: any other order rounds differently, and at some angles the far
    // water then loses against its own depth and the sky shows through in pale stripes
    vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*(modelViewMatrix*vec4(p,1.));}',
    fragmentShader: `precision highp float;varying vec3 p;uniform float uTime,ripK;uniform vec2 px;uniform sampler2D uNoise,sea,mir,bed,rip,walls;uniform highp sampler2D bedZ;uniform mat4 bedI,bedM;uniform sampler2D h0,h1;
    ${glsl.sun}${AIR}${FRONT}uniform float uWind;
    vec3 L(vec3 c){return pow(c,vec3(2.2));}
    vec3 bedAt(vec2 u,out float far){float z=texture2D(bedZ,u).r;far=step(.99999,z);vec4 q=bedI*vec4(vec3(u,z)*2.-1.,1.);return q.xyz/q.w;}
    float ring(vec2 u){vec2 h=texture2D(rip,u).rg;return mix(h.g,h.r,ripK);}
    void main(){
      vec3 v=cameraPosition-p;float d=length(v);v/=d;vec2 x=p.xz,u=gl_FragCoord.xy*px;
      // the same sea at three sizes, each turned, with calmer and rougher patches drifting over it
      const mat2 A=mat2(.8,.6,-.6,.8),B=mat2(.6,-.8,.8,.6);const float W=${WA.toFixed(2)};
      vec4 a=texture2D(sea,x/W),b=texture2D(sea,A*x/(W*.41)+.31),c=texture2D(sea,B*x/(W*3.7)+.17);
      float br=texture2D(uNoise,x*.021+uTime*vec2(.0035,.002)).r,gust=min(1.,smoothstep(.44,.66,br)*.75+.55*front(x,uWind)*smoothstep(.36,.54,br)),gu=mix(.55,1.12,gust);
      vec2 s=(a.xy*.62+(b.xy*A)*.55+(c.xy*B)*.50)*gu;
      float rough=(max(0.,a.w-dot(a.xy,a.xy))*.38+max(0.,b.w-dot(b.xy,b.xy))*.30+max(0.,c.w-dot(c.xy,c.xy))*.25)*gu*gu;
      // cat's paws: where the breeze touches down, the skin of the water wrinkles
      vec4 w=texture2D(sea,B*x/(W*.155)+uTime*vec2(.013,.007));s+=(w.xy*B)*.62*gust*(1.-smoothstep(6.,26.,d));
      float wd=9.;
      vec2 r=(x-vec2(${X0.toFixed(4)},${Z0.toFixed(4)}))/vec2(${RW.toFixed(1)},${RD.toFixed(1)});
      if(r.x>0.&&r.y>0.&&r.x<1.&&r.y<1.){vec2 e=vec2(${(1 / nx).toFixed(6)},${(1 / nz).toFixed(6)}),k=vec2(ring(r+vec2(e.x,0.))-ring(r-vec2(e.x,0.)),ring(r+vec2(0.,e.y))-ring(r-vec2(0.,e.y)))*${(nx / RW / 2).toFixed(3)};s+=k/(1.+2.4*length(k));wd=texture2D(walls,r).r*1.28;if(wd>1.25)wd=9.;}
      vec3 n=normalize(vec3(-s.x,1.,-s.y));
      float sun=sunAt(p,vec3(0.,1.,0.));

      // down through it: the bed is seen bent, and every metre of water takes the red out first
      float f0,f1;vec3 g=bedAt(u,f0);float dp=clamp(-g.y,0.,1.2);
      vec3 to=g+vec3(-n.x,0.,-n.z)*dp*.30;vec4 q=bedM*vec4(to,1.);vec2 u1=clamp(q.xy/q.w*.5+.5,.001,.999);
      vec3 g1=bedAt(u1,f1);
      // bend no further than the shallower of the two places allows, or a wall is torn from its own foot
      to=g+vec3(-n.x,0.,-n.z)*min(dp,clamp(-g1.y,0.,1.2))*.30;q=bedM*vec4(to,1.);u1=clamp(q.xy/q.w*.5+.5,.001,.999);g1=bedAt(u1,f1);if(f0>.5){u1=u;f1=1.;}
      float th=f1>.5?30.:distance(g1,p);
      // even a hand's breadth of the sea is a little green; a fathom of it is teal
      vec3 T=exp(-vec3(.80,.135,.105)*(th+.30*smoothstep(.0,.16,th))),body=mix(L(vec3(.16,.60,.66)),L(vec3(.13,.56,.76)),smoothstep(8.,90.,d))*mix(.80,1.,sun);
      vec3 dn=texture2D(bed,u1).rgb*T+body*(1.-T);
      // light coming through the back of a wave
      dn+=L(vec3(.40,.88,.84))*max(0.,s.y*.9+.02)*.30*sun*smoothstep(.0,.6,th);

      // up off it
      float cs=max(dot(n,v),.0),wide=clamp(rough*3.,0.,.5);
      float fr=.035+.965*pow(1.-clamp(mix(cs,max(cs,.22),wide),0.,1.),4.3);
      vec2 um=vec2(1.-u.x,u.y)+vec2(s.x*.085,-abs(s.y)*.10-s.y*.05)*vec2(-1.,1.)*mix(.55,1.,smoothstep(3.,16.,d));
      um=clamp(um,.002,.998);
      vec3 up=texture2D(mir,um,1.1).rgb;
      vec3 col=mix(dn,up,fr);

      // where it meets stone it breaks into a thin line of foam
      // (near by, from the map of the walls; far off, from how near the thing is that is seen through the water)
      float n1=texture2D(uNoise,x*.9+uTime*.02).a,n2=texture2D(uNoise,x*3.3-uTime*.045).r,n3=texture2D(uNoise,x*7.9+uTime*.05).g,fo;
      if(wd<9.){float reach=.018+.062*n1*n1+.018*sin(uTime*.85+n1*7.+x.x*1.1+x.y*.7)+a.z*.30,lace=smoothstep(.36,.66,n2*.55+n3*.45);
        fo=(1.-smoothstep(reach*.35,max(.012,reach),wd))*(.35+.65*lace)+(1.-smoothstep(.04,.34,wd))*smoothstep(.66,.74,texture2D(uNoise,x*17.+uTime*.03).a*.5+n3*.3+n2*.2)*smoothstep(.45,.62,n1)*.45;}
      else{float ln=th+(n1-.5)*.16+a.z*1.3;fo=(1.-smoothstep(.02,.115,ln))*(1.-f1)*(.35+.65*smoothstep(.42,.62,n2));}
      col=mix(col,vec3(.90,.95,.96)*mix(.56,.96,sun),clamp(fo,0.,1.)*.74);

      // the sun in the far ripples
      vec2 gc=x*vec2(5.,2.2);vec4 t=texture2D(uNoise,gc*.13+uTime*vec2(.05,.02)),t2=texture2D(uNoise,gc*.17-uTime*vec2(.03,.045));
      float sp=smoothstep(.70,.80,t.a*.5+t2.a*.5+.10*t.r)*smoothstep(12.,34.,d)*(1.-smoothstep(90.,260.,d));
      col+=vec3(1.,.98,.92)*sp*1.7*sun;
      // out there the surface ends at the far shore: beach and boulders are in the picture of the hills (light.js)
      float sl=-v.y/length(v.xz),ta=atan(-v.x,v.z);col=mix(air(col,d),HAZE,mist(sl));
      if(d>200.){vec2 g=vec2(ta/2.3+.5,(max(sl,-.0118)+.02)/.32),k=vec2(ta/6.2831853+.5,g.y);vec4 h=abs(ta)<1.1?texture2D(h0,g):texture2D(h1,k);col=mix(col,mix(h.rgb,HAZE,mist(sl)),h.a);}
      gl_FragColor=vec4(col,1.);
    }`,
  }),
);
water.renderOrder = -1;
water.layers.enable(5);
water.frustumCulled = false;
// it is not in its own mirror
water.userData.shy = true;
scene.add(water);
export const size = (w, h) => {
  fresh = true;
  for (const t of [bedT, mirT]) t.setSize(Math.round(w * t.k), Math.round(h * t.k));
  U.px.value.set(1 / w, 1 / h);
};
size(Math.round(L.W * M.DPR), Math.round(L.H * M.DPR));

export const flow = () => {
  const t = time.value * (CALM ? 0.4 : 1);
  trains.forEach((w, i) => (ph[i * 4 + 3] = (w.p + w.w * t) % 6.28318531));
  pass(seaT, seaM);
  const auto = renderer.autoClear;
  renderer.autoClear = true;
  renderer.setClearColor('#000', 0);
  renderer.setRenderTarget(cauT);
  renderer.render(cauS, cauC);
  renderer.setRenderTarget(null);
  renderer.autoClear = auto;
  ripple();
};
