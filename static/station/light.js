// Midday: one warm sun over the left shoulder with two shadow maps of its own, a painted sky, and the light that sky
// gives back to the shade.
import * as THREE from './vendor/three.js';
import { shared, glsl } from './kit.js';
import { AIR } from './air.js';
import { Round, early, job, ready, lamps } from './prep.js';

// from which slope of the view to which each strip of cloud reaches (far.js draws them)
export const SKY = [
  [-0.02, 0.62],
  [0.2, 0.84],
];
// clouds are stored darker than they are, so that white still fits in
const CLOUD = '1.25';
export const SUN = new THREE.Vector3(-0.62, 0.74, 0.27).normalize();
export const NOISE = `float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+1.),f.x),f.y);}`;

// Fair-weather clouds drift over the bay, and their shadows over everything alike: meadow, trees, water, platform. Where
// the viewer stands it stays sunny.
export const VEIL = `uniform float uVeil;
  float veil(vec2 x){vec2 q=x*vec2(.019,.027)-uVeil*vec2(.030,.011);float n=sin(q.x*2.1+1.7*sin(q.y*1.3+.4))+sin(q.y*2.7-1.1*sin(q.x*.9+2.)+1.);
    return 1.-.40*smoothstep(.35,1.55,n)*smoothstep(11.,32.,-x.y);}`;

// ---------------------------------------------------------------- shadows
// The near map covers the steps and the signs, the far one the platform, the trees and the line. Both are drawn here
// rather than by three, so that every shader on the station can ask the same question of them.
// In colour they keep the plain depth, which is what tells how far away the thing is that casts the shadow: a shadow is
// crisp where it touches its caster and goes soft with distance.
const FARZ = 110;
let casc = [];
export const sunSetup = (renderer, ql) => {
  const soft = ql.pcss;
  casc = [
    { c: [0.4, 1.2, -9.6], h: 11.6 },
    { c: [-2, 2, -25], h: 25 },
  ].map(({ c, h }) => {
    const cam = new THREE.OrthographicCamera(-h, h, h, -h, 5, FARZ);
    cam.up.set(0, 1, 0);
    cam.position.set(...c).addScaledVector(SUN, 58);
    cam.lookAt(...c);
    // whole texels, or the shadows crawl when the map is moved
    cam.updateMatrixWorld();
    cam.layers.set(3);
    const depth = new THREE.DepthTexture(ql.shadow, ql.shadow, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    const t = new THREE.WebGLRenderTarget(ql.shadow, ql.shadow, {
      depthTexture: depth,
      format: THREE.RedFormat,
      type: soft ? THREE.FloatType : THREE.UnsignedByteType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
    });
    // It has to exist before anything asks it for a shadow, or the graphics card gets a plain texture where it expects one
    // that compares, and refuses to draw.
    renderer.initRenderTarget(t);
    const m = new THREE.Matrix4()
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(cam.projectionMatrix)
      .multiply(cam.matrixWorldInverse);
    return { cam, t, m, depth, h, texel: (h * 2) / ql.shadow };
  });
  const [a, b] = casc;
  Object.assign(shared, {
    shA: { value: a.depth },
    shB: { value: b.depth },
    szA: { value: a.t.texture },
    szB: { value: b.t.texture },
    shMA: { value: a.m },
    shMB: { value: b.m },
    shK: { value: new THREE.Vector4(1 / (a.h * 2), 1 / (b.h * 2), a.texel, b.texel) },
  });
  const HEAD = `uniform highp sampler2DShadow shA,shB;uniform mat4 shMA,shMB;uniform vec4 shK;
  const vec3 SUND=vec3(${SUN.toArray()
    .map((v) => v.toFixed(5))
    .join()});
  float ign(vec2 p){return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715))));}`,
    // the same walk through both maps for either way of filtering
    WALK = (call, bias) => `
    float sl=clamp(1.-dot(n,SUND),0.,1.);
    vec3 c=(shMA*vec4(p+n*shK.z*(.6+2.2*sl)+SUND*${bias},1.)).xyz,e=abs(c-.5);
    if(max(e.x,e.y)<.49)return ${call('A', 'x', 'z')};
    c=(shMB*vec4(p+n*shK.w*(.6+2.2*sl)+SUND*${bias}*2.,1.)).xyz;e=abs(c-.5);
    if(max(e.x,max(e.y,e.z))<.495)return ${call('B', 'y', 'w')};
    return 1.;`;
  // Two ways to ask. sunlit() looks into the map itself, a few taps: for the mirror, the bed of the bay, whatever is too thin
  // to be in the first pass, and blossom, which asks once for each cluster. sunAt() reads the finished shade that lens.js has gathered for this pixel, if the
  // surface it was gathered for is this one.
  // (textureGrad, not textureLod: for Direct3D that one becomes a lookup which a vertex shader may not make)
  glsl.look = `${HEAD}${VEIL}
  #ifndef TAPS
  #define TAPS 6
  #endif
  float soft(highp sampler2DShadow s,vec3 c,float k){
    float o=0.;for(int i=0;i<TAPS;i++){float r=sqrt((float(i)+.5)/float(TAPS)),t=float(i)*2.3999632+.4;o+=textureGrad(s,vec3(c.xy+vec2(cos(t),sin(t))*r*k*1.5,c.z),vec2(0),vec2(0));}return o/float(TAPS);}
  float bare(vec3 p,vec3 n){if(dot(n,SUND)<-.02)return 0.;${WALK((m, k, t) => `soft(sh${m},c,shK.${k}*shK.${t})`, '.006')}}
  float sunlit(vec3 p,vec3 n){return bare(p,n)*veil(p.xz);}`;
  glsl.sun = `${glsl.look}uniform vec4 uAOk;uniform highp sampler2D uSM;
  float shadeAt(vec3 p,vec3 n){
    float z=1./gl_FragCoord.w,tol=.012+z*.0015+1.5*fwidth(z);
    if(uAOk.w<.5)return bare(p,n);
    ivec2 i=ivec2(gl_FragCoord.xy);vec2 m=texelFetch(uSM,i,0).rg,q;float d=abs(m.g-z),e;
    if(d<tol)return m.r;
    q=texelFetch(uSM,i+ivec2(1,0),0).rg;e=abs(q.g-z);if(e<d){d=e;m=q;}
    q=texelFetch(uSM,i-ivec2(1,0),0).rg;e=abs(q.g-z);if(e<d){d=e;m=q;}
    q=texelFetch(uSM,i+ivec2(0,1),0).rg;e=abs(q.g-z);if(e<d){d=e;m=q;}
    q=texelFetch(uSM,i-ivec2(0,1),0).rg;e=abs(q.g-z);if(e<d){d=e;m=q;}
    return d<tol*2.?m.r:bare(p,n);}
  float sunAt(vec3 p,vec3 n){return shadeAt(p,n)*veil(p.xz);}`;
  // A few taps a frame, turned by a new angle each time: over some twenty frames they add up to a wide clean penumbra,
  // narrow where a thing touches its shadow and broad far from it.
  glsl.pcss = `${HEAD}uniform highp sampler2D szA,szB;uniform float k;
  float soft(highp sampler2DShadow s,highp sampler2D z,vec3 c,float w,float tx){
    float a=6.2831853*fract(ign(gl_FragCoord.xy)+k*.61803399),j=fract(ign(gl_FragCoord.yx+17.)+k*.75487767),R=.34*w,d=0.,n=0.;
    for(int i=0;i<5;i++){float r=sqrt((float(i)+j)/5.),t=float(i)*2.3999632+a,b=textureLod(z,c.xy+vec2(cos(t),sin(t))*r*R,0.).r;if(b<c.z-.0004){d+=b;n++;}}
    if(n<.5)return 1.;
    float p=clamp((c.z-d/n)*${(FARZ - 5).toFixed(1)}*.040*w,tx*w*1.1,R),o=0.;
    for(int i=0;i<6;i++){float r=sqrt((float(i)+j)/6.),t=float(i)*2.3999632+a+1.7;o+=textureGrad(s,vec3(c.xy+vec2(cos(t),sin(t))*r*p,c.z),vec2(0),vec2(0));}
    return o/6.;}
  float sunlit(vec3 p,vec3 n){${WALK((m, k, t) => `soft(sh${m},sz${m},c,shK.${k},shK.${t})`, '.012')}}`;
};
// what draws a thing into the shadow maps; `more` may bend the vertices or cut holes (alpha)
export const caster = (more = {}) =>
  Object.assign(
    new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: more.uniforms || {},
      vertexShader: `varying float vZ;${more.vhead || ''}void main(){vec3 transformed=position;mat4 im=mat4(1.);
        #ifdef USE_INSTANCING
        im=instanceMatrix;
        #endif
        ${more.vert || ''}
        vec4 w=modelMatrix*im*vec4(transformed,1.);${more.world || ''}
        gl_Position=projectionMatrix*viewMatrix*w;vZ=gl_Position.z*.5+.5;}`,
      fragmentShader: `varying float vZ;${more.head || ''}void main(){${more.frag || ''}gl_FragColor=vec4(vZ,0.,0.,1.);}`,
    }),
    { allowOverride: !more.frag && !more.vert && !more.world },
  );
const plain = caster();
let turn = 0;
let rigs = [];
// both maps have to be drawn anew
export const stale = () => casc.forEach((c) => (c.was = null));
const moved = (was, e) => rigs.length !== was.length || rigs.some((r, i) => r.strayed(was[i], e));
/* rigs: everything that can move and throw a shadow. use(null) puts all of a thing on, not only what the camera sees */
export const drawSun = (renderer, scene, all, list, use) => {
  rigs = list;
  const was = scene.overrideMaterial,
    col = renderer.getClearColor(new THREE.Color()).clone(),
    al = renderer.getClearAlpha();
  scene.overrideMaterial = plain;
  renderer.setClearColor('#fff', 1);
  let on = 0;
  casc.forEach((c, i) => {
    // the steps and signs on every other frame at most, the trees and the line on every sixth
    if (!all && (i ? turn % 6 !== 1 : turn % 2)) return;
    // and only when something that throws a shadow has moved by the width of a hair or two
    if (!all && c.was && !moved(c.was, c.texel * 0.35)) return;
    c.was = rigs.map((r) => r.data.slice());
    on++ || use(null);
    renderer.setRenderTarget(c.t);
    renderer.clear();
    renderer.render(scene, c.cam);
  });
  turn++;
  renderer.setClearColor(col, al);
  renderer.setRenderTarget(null);
  scene.overrideMaterial = was;
};

// ---------------------------------------------------------------- sky
const SKYV = 'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const skyF = (
  env,
) => `precision highp float;varying vec3 d;uniform float t;uniform sampler2D c0,c1,h0,h1t;${NOISE}${AIR}
 vec3 L(vec3 c){return pow(c,vec3(2.2));}
 float fb(vec2 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*vn(p);p=mat2(1.6,1.2,-1.2,1.6)*p+3.1;a*=.5;}return s;}
 // a strip of clouds; they boil very slowly
 vec4 tap(sampler2D s,vec2 u,vec2 lim){vec2 p=vec2(u.x,(u.y-lim.x)/(lim.y-lim.x)),X=dFdx(p),Y=dFdy(p);p+=(vec2(vn(u*vec2(210.,34.)+t*.05),vn(u*vec2(210.,34.)-t*.04+9.))-.5)*vec2(.0005,.0045);
  vec4 k=textureGrad(s,vec2(p.x,clamp(p.y,.001,.999)),X,Y);k.a*=step(p.y,.998);k.rgb*=${CLOUD};return k;}
 void main(){vec3 n=normalize(d);float th=atan(n.x,-n.z),v=n.y/max(length(n.xz),.001);float e=clamp(v,0.,2.);
  // near the horizon one looks through so much air that nothing but its own colour is left
  vec3 c=mix(HAZE*vec3(1.06,1.05,1.03),L(vec3(.53,.82,.995)),smoothstep(0.,.17,e));c=mix(c,L(vec3(.20,.60,.98)),smoothstep(.10,.46,e));c=mix(c,L(vec3(.09,.42,.90)),smoothstep(.38,1.15,e));
  float x=th/6.2831853+.5;
  vec2 q=n.xz/max(n.y+.12,.05);float ci=fb(q*vec2(.55,1.5)+vec2(t*.006,0.));ci=smoothstep(.52,.86,ci)*smoothstep(.10,.34,e);c=mix(c,vec3(1.),ci*.42);
  // the bank stands far out over the sea, its feet farther than its heads; the small clouds are nearer
  vec4 A=tap(c0,vec2(x-t*.00008,v),vec2(${SKY[0].map((v) => v.toFixed(3))}));c=mix(c,air(A.rgb,mix(3600.,900.,smoothstep(0.,.42,e))),A.a);
  vec4 B=tap(c1,vec2(x-t*.00022,v),vec2(${SKY[1].map((v) => v.toFixed(3))}))*step(.21,v);c=mix(c,air(B.rgb,mix(1500.,500.,smoothstep(.2,.6,e))),B.a);
  // the hills: a sharp strip ahead, a coarse one behind
  // (how fast they pass is measured before the test: along its edge there would be no neighbour to measure against)
  float hy=(max(v,-.0118)+.02)/.32;vec2 g=vec2(th/2.3+.5,hy),k=vec2(x,hy),gX=dFdx(g),gY=dFdy(g),kX=dFdx(k),kY=dFdy(k);
  if(hy<1.){vec4 h=abs(th)<1.1?textureGrad(h0,g,gX,gY):textureGrad(h1t,k,kX,kY);h.a*=1.-smoothstep(.86,.94,hy);
    // shadows of clouds wander over them, over the near ones more than over those that are mostly air
    h.rgb*=1.-.34*smoothstep(.50,.72,vn(vec2(x*22.-t*.03,hy*2.2+t*.004)))*(1.-smoothstep(.10,.45,h.b));
    c=mix(c,mix(h.rgb,HAZE,mist(v)),h.a);}
  ${
    env
      ? `// for the light in the shade: a paler sky than the one you see, bright cloud behind the viewer, and the quay, the
  // blossom and the sea giving some of it back from below
  float lu=dot(c,vec3(.3,.5,.2));c=mix(c,vec3(lu)*vec3(.94,.98,1.12),.46)*1.05+.04;
  float bk=smoothstep(-.25,.9,n.z)*smoothstep(-.05,.35,n.y)*smoothstep(1.,.55,n.y);c=mix(c,vec3(1.62,1.58,1.56),bk*(.45+.55*smoothstep(.35,.7,fb(n.xy*3.+4.))));
  vec3 gd=mix(vec3(.62,.56,.60),vec3(.30,.56,.64),smoothstep(.05,.5,abs(n.x)+.2*n.y));c=mix(c,gd,smoothstep(.03,-.10,n.y));`
      : ''
  }
  gl_FragColor=vec4(c,1.);}`;
export const skySetup = (renderer, scene, maps, time, eyeY) => {
  const uni = { t: time, c0: { value: maps.clouds[0] }, c1: { value: maps.clouds[1] }, h0: { value: maps.hills[0] }, h1t: { value: maps.hills[1] } },
    ball = (env) => {
      const s = new THREE.Mesh(
        new THREE.SphereGeometry(900, 96, 64),
        new THREE.ShaderMaterial({
          side: THREE.BackSide,
          depthWrite: false,
          depthTest: false,
          uniforms: uni,
          vertexShader: SKYV,
          fragmentShader: skyF(env),
        }),
      );
      s.renderOrder = -10;
      s.frustumCulled = false;
      return s;
    };
  const sky = ball(0);
  sky.position.y = eyeY;
  scene.add(sky);
  const room = new THREE.Scene(),
    all = new Round(256),
    eyes = new THREE.CubeCamera(0.1, 2000, null);
  room.add(ball(1));
  scene.environment = all.texture;
  const want = early(room, eyes.children[0], all.from);
  job('sky', async () => {
    await ready(want);
    await all.see(room, eyes);
    await all.blur();
    all.pm.dispose();
  });
  scene.environmentIntensity = 0.52;
  const sun = new THREE.DirectionalLight('#fff0d6', 7.6);
  sun.position.copy(SUN).multiplyScalar(60);
  // the camera that looks at the bed of the bay sees only layer 4, and it needs the sun as well
  sun.layers.enable(4);
  scene.add(sun, sun.target);
  lamps(scene);
  return { sky, sun };
};
