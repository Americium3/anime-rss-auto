// The bay. The waves are one tile of sea made of forty wave trains, summed anew every frame. From that tile come the
// slopes the light breaks on and the net of light on the bed; rings from feet, petals and fingers run in a second,
// shallow simulation that knows where the walls are.
import * as M from './main.js';
import { pass, raw, shared, glsl, WA } from './kit.js';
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
let ripA, ripB;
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
}
const drops = Array.from({ length: 6 }, () => new THREE.Vector4()),
  ripM = raw(
    `precision highp float;uniform sampler2D h,m;uniform vec4 d[6];in vec2 u;out vec4 o;
    void main(){ivec2 i=ivec2(gl_FragCoord.xy),e=ivec2(${nx - 1},${nz - 1});vec2 c=texelFetch(h,i,0).rg;
      if(texelFetch(m,i,0).r<.5){o=vec4(0.);return;}
      float s=0.;for(int k=0;k<4;k++){ivec2 q=clamp(i+ivec2(k==0?1:k==1?-1:0,k==2?1:k==3?-1:0),ivec2(0),e);s+=texelFetch(m,q,0).r<.5?c.r:texelFetch(h,q,0).r;}
      float n=2.*c.r-c.g+.085*(s-4.*c.r);
      vec2 b=min(u,1.-u)*vec2(${RW.toFixed(1)},${RD.toFixed(1)});n*=mix(.90,.9925,smoothstep(.0,.8,min(b.x,b.y)));
      n-=.0012*(c.r-c.g);
      vec2 p=vec2(${X0.toFixed(4)},${Z0.toFixed(4)})+u*vec2(${RW.toFixed(1)},${RD.toFixed(1)});
      for(int k=0;k<6;k++){float r=length(p-d[k].xy)/d[k].z;n+=d[k].w*(1.-r*r)*exp(-r*r);}
      o=vec4(n,c.r,0.,1.);}`,
    { h: { value: null }, m: { value: shared.ripMask }, d: { value: drops } },
  );
delete shared.ripMask;
const seen = rings.map((r) => r.z);
let left = 0,
  was = time.value;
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
    ripM.uniforms.h.value = ripA.texture;
    pass(ripB, ripM);
    [ripA, ripB] = [ripB, ripA];
    for (const d of drops) d.w = 0;
    n = 0;
    left = Math.max(0, left - 1);
  }
  U.rip.value = ripA.texture;
  U.ripK.value = left;
};
for (const d of drops) d.set(0, 0, 1, 0);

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
  px: { value: new THREE.Vector2(1, 1) },
};
export const water = new THREE.Mesh(
  new THREE.PlaneGeometry(2600, 2600).rotateX(-Math.PI / 2),
  new THREE.ShaderMaterial({
    uniforms: U,
    vertexShader: 'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}',
    fragmentShader: `precision highp float;varying vec3 p;uniform float uTime,ripK;uniform vec2 px;uniform sampler2D uNoise,sea,mir,bed,rip;uniform highp sampler2D bedZ;uniform mat4 bedI,bedM;
    ${glsl.sun}
    vec3 L(vec3 c){return pow(c,vec3(2.2));}
    vec3 bedAt(vec2 u,out float far){float z=texture2D(bedZ,u).r;far=step(.99999,z);vec4 q=bedI*vec4(vec3(u,z)*2.-1.,1.);return q.xyz/q.w;}
    float ring(vec2 u){vec2 h=texture2D(rip,u).rg;return mix(h.g,h.r,ripK);}
    void main(){
      vec3 v=cameraPosition-p;float d=length(v);v/=d;vec2 x=p.xz,u=gl_FragCoord.xy*px;
      // the same sea at three sizes, each turned, with calmer and rougher patches drifting over it
      const mat2 A=mat2(.8,.6,-.6,.8),B=mat2(.6,-.8,.8,.6);const float W=${WA.toFixed(2)};
      vec4 a=texture2D(sea,x/W),b=texture2D(sea,A*x/(W*.41)+.31),c=texture2D(sea,B*x/(W*3.7)+.17);
      float br=texture2D(uNoise,x*.021+uTime*vec2(.0035,.002)).r,gu=mix(.62,1.25,smoothstep(.32,.68,br));
      vec2 s=(a.xy*.62+(b.xy*A)*.55+(c.xy*B)*.50)*gu;
      float rough=(max(0.,a.w-dot(a.xy,a.xy))*.38+max(0.,b.w-dot(b.xy,b.xy))*.30+max(0.,c.w-dot(c.xy,c.xy))*.25)*gu*gu;
      vec2 r=(x-vec2(${X0.toFixed(4)},${Z0.toFixed(4)}))/vec2(${RW.toFixed(1)},${RD.toFixed(1)});
      if(r.x>0.&&r.y>0.&&r.x<1.&&r.y<1.){vec2 e=vec2(${(1 / nx).toFixed(6)},${(1 / nz).toFixed(6)}),k=vec2(ring(r+vec2(e.x,0.))-ring(r-vec2(e.x,0.)),ring(r+vec2(0.,e.y))-ring(r-vec2(0.,e.y)))*${(nx / RW / 2).toFixed(3)};s+=k/(1.+2.4*length(k));}
      vec3 n=normalize(vec3(-s.x,1.,-s.y));
      float sun=sunAt(p,vec3(0.,1.,0.));

      // down through it: the bed is seen bent, and every metre of water takes the red out first
      float f0,f1;vec3 g=bedAt(u,f0);float dp=clamp(-g.y,0.,1.2);
      vec3 to=g+vec3(-n.x,0.,-n.z)*dp*.30;vec4 q=bedM*vec4(to,1.);vec2 u1=clamp(q.xy/q.w*.5+.5,.001,.999);
      vec3 g1=bedAt(u1,f1);
      // bend no further than the shallower of the two places allows, or a wall is torn from its own foot
      to=g+vec3(-n.x,0.,-n.z)*min(dp,clamp(-g1.y,0.,1.2))*.30;q=bedM*vec4(to,1.);u1=clamp(q.xy/q.w*.5+.5,.001,.999);g1=bedAt(u1,f1);if(f0>.5){u1=u;f1=1.;}
      float th=f1>.5?30.:distance(g1,p);
      vec3 T=exp(-vec3(1.75,.12,.075)*th),body=mix(L(vec3(.27,.84,.90)),L(vec3(.15,.63,.88)),smoothstep(8.,90.,d))*mix(.66,1.,sun);
      vec3 dn=texture2D(bed,u1).rgb*T+body*(1.-T)*1.02;
      // light coming through the back of a wave
      dn+=L(vec3(.45,.95,.88))*max(0.,s.y*.9+.02)*.55*sun;

      // up off it
      float cs=max(dot(n,v),.0),wide=clamp(rough*3.,0.,.5);
      float fr=.02+.98*pow(1.-clamp(mix(cs,max(cs,.22),wide),0.,1.),5.);
      vec2 um=vec2(1.-u.x,u.y)+vec2(s.x*.085,-abs(s.y)*.10-s.y*.05)*vec2(-1.,1.)*mix(.35,1.,smoothstep(3.,16.,d));
      um=clamp(um,.002,.998);
      vec3 up=texture2D(mir,um,.6).rgb;
      vec3 col=mix(dn,up,fr);

      // where it meets stone it breaks into a thin line of foam
      float ln=th+(texture2D(uNoise,x*1.7+uTime*.03).a-.5)*.16+a.z*1.3;
      float fo=smoothstep(.115,.02,ln)*(1.-f1);fo*=.35+.65*smoothstep(.42,.62,texture2D(uNoise,x*3.1-uTime*.05).r);
      col=mix(col,vec3(.98,1.,1.)*mix(.72,1.06,sun),clamp(fo,0.,1.)*.80);

      // the sun in the far ripples
      vec2 gc=x*vec2(5.,2.2);vec4 t=texture2D(uNoise,gc*.13+uTime*vec2(.05,.02)),t2=texture2D(uNoise,gc*.17-uTime*vec2(.03,.045));
      float sp=smoothstep(.70,.80,t.a*.5+t2.a*.5+.10*t.r)*smoothstep(12.,34.,d)*smoothstep(260.,90.,d);
      col+=vec3(1.,.98,.92)*sp*1.7*sun;
      col=mix(col,L(vec3(.66,.90,.97)),smoothstep(140.,520.,d)*.8);
      gl_FragColor=vec4(col,1.);
    }`,
  }),
);
water.renderOrder = -1;
water.layers.enable(5);
water.frustumCulled = false;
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
