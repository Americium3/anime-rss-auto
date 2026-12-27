// The railcar: a small driverless diesel for a line along the sea. Everything is modelled in the car's own space: y counts
// from the top of the rail, the front is at z = 0 and looks along +z, the platform is on the +x side. Both cars, all doors
// and all wheels are copies of one model; train.js says where each copy stands.
import * as M from './main.js';
import { Bag, rbox, rod, lathe, pipe, plaque, roundRect, geo, dress, shared, glsl, RIG } from './kit.js';
import { Rig } from './rig.js';
import { text, HAND } from './type.js';
import { Round, breath } from './prep.js';
import { AIR } from './air.js';
const { THREE, scene, renderer, QL, tex, RX, RAIL } = M;

const fine = QL.name !== 'phone',
  V3 = THREE.Vector3;
export const LEN = 11.5,
  BOGIE = [2.1, 9.4],
  AXLE = 0.9,
  WHEEL = 0.38,
  DOORS = [-2.45, -9.05];
const FLOOR = 1.36,
  LEAF = 0.6,
  SILL = 0.96,
  EAVE = 3.38,
  WIN = { y0: 2.3, y1: 3.16, w: 0.92, at: [-4.145, -5.215, -6.285, -7.355] };

// ---------------------------------------------------------------- the light round the train
// What glass and gloss paint show is the real station: it is drawn once into a cube from where the front stands.
const cube = new THREE.WebGLCubeRenderTarget(fine ? 512 : 256, {
    type: THREE.HalfFloatType,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  }),
  eyes = new THREE.CubeCamera(0.3, 2000, null);
renderer.initRenderTarget(cube);
const near = new Round(cube.width, cube);
eyes.position.set(RX + 0.3, RAIL + 2.6, -12.6);
// the train does not see itself, and nothing that was gathered for the window's own view counts here
const apart = (f) => {
  const { z, w } = shared.uAOk.value,
    was = train.visible;
  train.visible = false;
  train.userData.shy = true;
  shared.uAOk.value.z = shared.uAOk.value.w = 0;
  f();
  Object.assign(shared.uAOk.value, { z, w });
  train.userData.shy = false;
  train.visible = was;
};
export const lookRound = async () => {
  await near.see(scene, eyes, apart);
  shared.uRound.value = cube.texture;
  await near.blur();
};
// one of the six looks, for whoever wants to know what they take
lookRound.once = () => apart(() => near.face(cube, 0, 0, scene, eyes.children[0]));
export const train = new THREE.Group();
scene.add(train);

// ---------------------------------------------------------------- materials
// every one of them lives under the same reflections
const under = (o, more) => {
  const m = new THREE.MeshStandardMaterial({ envMap: near.texture, envMapIntensity: 0.52, ...o });
  return dress(m, more?.own, more);
};
// a small height in metres turned into a normal
const BUMP = `vec3 bumped(vec3 n,float h){vec3 a=dFdx(-vViewPosition),b=dFdy(-vViewPosition),r1=cross(b,n),r2=cross(n,a);float d=dot(a,r1);vec3 g=sign(d)*(dFdx(h)*r1+dFdy(h)*r2);return normalize(abs(d)*n-g);}`;
// Gloss paint on sheet steel. The livery is masked on in the shader, so its edges stay sharp at any distance; the sheets
// are drawn in a little between their frames, which is what makes a reflection swim along the side of a real car.
const JOINTS = [-1.27, -3.64, -5.75, -7.86, -10.24],
  coat = under(
    { color: '#fff', roughness: 0.16 },
    {
      id: 'coat',
      head: `${BUMP}
      float gH,gR;vec2 gS;uniform samplerCube env;
      float line(float d,float w){float f=max(w,fwidth(d));return smoothstep(f,f*.3,abs(d))*min(1.,w/f);}
      float dots(vec2 p,float every,float r){vec2 q=vec2(p.x-every*floor(p.x/every+.5),p.y);float f=max(fwidth(p.x),fwidth(p.y));return smoothstep(r,r*.35,length(q))*smoothstep(r*1.6,r*.5,f);}`,
      map: `{vec3 q=vLp;float front=smoothstep(.45,.75,vLn.z),u=q.x-sign(q.x)*min(0.,q.z+.36),dip=.24*max(0.,1.-q.x*q.x/1.85)*step(-1.6,q.z),y=q.y+dip,e=max(fwidth(y),.0006);
      vec3 white=vec3(.80,.815,.835),blue=vec3(.030,.30,.72),pink=vec3(.86,.205,.40);
      float roof=smoothstep(3.60,3.63,q.y);
      #define MASK(a,b) (smoothstep(a-e,a+e,y)*smoothstep(b+e,b-e,y))
      float B=MASK(1.775,2.13+dip),P=MASK(1.655,1.742);
      vec3 c=mix(mix(white,blue,B),pink,P);c=mix(c,vec3(.44,.47,.50),roof);
      // the masked colours stand up from the white by the thickness of the paint
      gH=(B+P)*.00016*step(e,.0016);
      // sheets: drawn in between the frames, spot-welded to them, butted together with a thin joint
      float s=0.,w=0.;
      if(front<.5&&q.y<3.4){
        ${JOINTS.map((z) => `s=max(s,line(q.z-(${z}),.0022));w=max(w,max(dots(vec2(q.y,q.z-(${(z + 0.022).toFixed(3)})),.055,.0055),dots(vec2(q.y,q.z-(${(z - 0.022).toFixed(3)})),.055,.0055)));`).join('')}
        s=max(s,line(q.y-1.235,.0022));w=max(w,max(dots(vec2(q.z,q.y-1.212),.055,.0055),dots(vec2(q.z,q.y-2.222),.055,.0055)));
      }
      gH-=s*.0016+w*.0006;
      {float a=u*11.4+.6*sin(q.y*3.1),b=q.y*5.2+u*.7+1.,g=u*23.+2.*sin(q.y*7.3),d=q.y*15.+u*3.,k=.0005*(1.-front*.6);
      gS=.00085*vec2(11.4*cos(a)*sin(b)+.7*sin(a)*cos(b),1.86*cos(q.y*3.1)*cos(a)*sin(b)+5.2*sin(a)*cos(b))
        +k*vec2(23.*cos(g)*sin(d)+3.*sin(g)*cos(d),14.6*cos(q.y*7.3)*cos(g)*sin(d)+15.*sin(g)*cos(d));}
      c*=1.-.55*s;
      // weather: soot and brake dust from below, threads of rain from the gutter and from under the windows, chips low down
      vec4 n=texture2D(uNoise,vec2(u*.31,q.y*.27)+q.x*.05),m=texture2D(uNoise,vec2(u*2.3,q.y*.05+.3)),k=texture2D(uNoise,vec2(u,q.y)*1.9);
      float low=smoothstep(1.62,.94,q.y+(n.g-.5)*.5)*(.35+.65*k.b),
        st=smoothstep(.56,.78,m.a)*(1.-.45*front)*(smoothstep(2.27,2.20,q.y)*exp(-max(0.,2.27-q.y)*2.6)+.7*smoothstep(3.52,3.46,q.y)*exp(-max(0.,3.5-q.y)*3.4)),
        film=smoothstep(.42,.75,n.r)*.10;
      gR=clamp(low*.75+st*.55+film,0.,1.);
      c=mix(c,c*vec3(.50,.42,.35)+vec3(.030,.022,.016),low*.62);
      c=mix(c,c*vec3(.46,.45,.45),st*.55);
      c=mix(c,vec3(dot(c,vec3(.33)))*vec3(1.,.97,.92)*.9,film);
      vec2 cp=q.xy*43.;vec2 ci=floor(cp),cf=fract(cp)-.5;float cr=fract(sin(dot(ci,vec2(12.9898,78.233)))*43758.547),cs=fract(cr*61.7);
      cf+=(vec2(fract(cr*17.3),fract(cr*91.1))-.5)*.5;
      float ch=step(.5,front)*step(1.-.085*smoothstep(1.75,1.0,q.y)*smoothstep(.40,.62,k.g),cr)*smoothstep(.10+.16*cs,.05+.10*cs,length(cf*vec2(1.,.7+.5*cs)));
      c=mix(c,vec3(.20,.19,.19),ch);gH-=ch*.0003;gR=max(gR,ch);
      diffuseColor.rgb=c*vTint.rgb;gR=max(gR,roof*.8);}`,
      rough: 'roughnessFactor=mix(.13,.72,gR);',
      // how the sheets are drawn in is known as a slope, along the car and up; measured from the height it would come out in ribs
      normal: `normal=bumped(normal,gH);{vec3 up=(viewMatrix*vec4(0.,1.,0.,0.)).xyz,al=cross(up,normal);normal=normalize(normal-al*gS.x-normalize(cross(normal,al))*gS.y);}`,
      // Under the clear coat: a sharp picture of the station that takes light away from the paint below it, faint seen straight on
      // and strong along the curves. Low down it is the ground that shows, darker than the sky.
      out: `{vec3 Vw=normalize(cameraPosition-vWp),Nw=inverseTransformDirection(normal,viewMatrix);float c=max(dot(Nw,Vw),0.),f=(.075+.62*pow(1.-c,4.))*(1.-.85*gR);
      vec3 r=reflect(-Vw,Nw),R=textureLod(env,r,1.2).rgb;R*=mix(.55,1.,smoothstep(-.12,.10,r.y));
      reflectedLight.indirectSpecular=min(R,vec3(2.2))*f*1.15;reflectedLight.directDiffuse*=1.-f*.75;reflectedLight.indirectDiffuse*=1.-f*.75;}`,
      own: { env: { value: cube.texture } },
    },
  ),
  // everything else that is painted: matt, with dust on whatever faces up
  matt = under(
    { color: '#fff', roughness: 0.55 },
    {
      id: 'matt',
      map: `float du=texture2D(uNoise,vLp.xz*.9+vLp.y*.7).a,bare=0.;diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.40,.36,.31),smoothstep(.2,.9,vLn.y)*smoothstep(.40,.62,du)*.35);
      // The plough takes what lies on the line: long scratches from branches, chips from flying stones with rust round them, and
      // dust that gets thicker towards the lip.
      if(vLp.y<.76&&vLp.z>-.4&&vLn.z>.5){vec2 p=vLp.xy;float lo=smoothstep(.66,.18,p.y);
        vec4 a=texture2D(uNoise,vec2(p.x*.34+p.y*.1,p.y*17.-p.x*1.1)),b=texture2D(uNoise,vec2(p.x*.5-p.y*.2+.4,p.y*24.+p.x*3.4)),k=texture2D(uNoise,p*1.3);
        float sc=smoothstep(.70,.80,a.r)*.42+smoothstep(.72,.82,b.b)*.38;sc*=smoothstep(.36,.60,k.r)*(.35+.65*lo);
        float hit=0.,ru=0.;for(float i=0.;i<2.;i++){vec2 q=p*(19.+i*22.)+i*7.3,c=floor(q),f=fract(q)-.5;float r=fract(sin(dot(c,vec2(12.9898,78.233)))*43758.547),s=fract(r*61.7);
          f+=(vec2(fract(r*17.3),fract(r*91.1))-.5)*.45;float on=step(1.-(.05+.24*lo)*smoothstep(.35,.6,k.g),r),l=length(f*vec2(1.,.75+.5*s))+(texture2D(uNoise,p*9.).a-.5)*.12;
          hit=max(hit,on*smoothstep(.10+.10*s,.06+.08*s,l));ru=max(ru,on*smoothstep(.34,.10,l));}
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.26,.20,.155),lo*(.25+.55*k.b)*.8);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.23,.095,.045),ru*.75);
        bare=clamp(sc+hit,0.,1.);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.50,.49,.48),bare*.8);du=mix(du,.9,lo);}`,
      rough: 'roughnessFactor*=(.8+.5*du)*(1.-.35*bare);',
    },
  ),
  // below the floor: dust, oil, and the rust that brakes throw
  dusty = under(
    { color: '#fff', roughness: 0.8, metalness: 0.25 },
    {
      id: 'dusty',
      // one coat of brown dust everywhere, finer the closer one looks; oil has run down it in a few places and shines
      map: `vec2 dp=mix(vLp.xy,vLp.zy,step(.5,abs(vLn.x)));dp=mix(dp,vLp.xz,step(.7,abs(vLn.y)));dp+=vLp.zx*.13;
      float d0=texture2D(uNoise,dp*.7).g,d1=texture2D(uNoise,dp*3.1).b,d2=texture2D(uNoise,dp*11.).a,du=d0*.5+d1*.3+d2*.2,oil=smoothstep(.60,.72,texture2D(uNoise,vec2(dp.x*2.1,dp.y*.35)).a)*(1.-.6*d1);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.185,.128,.088),.30+.42*smoothstep(.30,.70,du));
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.33,.27,.21),smoothstep(.1,.9,vLn.y)*(.25+.35*du));
      diffuseColor.rgb*=(.84+.32*d2)*(1.-.45*oil);`,
      rough: 'roughnessFactor=mix(roughnessFactor*(.85+.3*d2),.34,oil);',
      out: 'reflectedLight.indirectDiffuse*=1.2;reflectedLight.indirectSpecular*=.5;',
    },
  ),
  metal = under({ color: '#fff', roughness: 0.34, metalness: 0.92 }, { id: 'metal', out: 'reflectedLight.indirectSpecular*=1.5;' }),
  // steel that the rails and the brakes keep bright; the car stands over it, so it sees little of the sky
  worn = under({ color: '#fff', roughness: 0.38, metalness: 0.9 }, { id: 'worn', out: 'reflectedLight.indirectSpecular*=.55;' }),
  chrome = under({ color: '#fff', roughness: 0.07, metalness: 1 }, { id: 'chrome', out: 'reflectedLight.indirectSpecular*=1.8;' }),
  rubber = under({ color: '#101114', roughness: 0.5 }),
  // the room inside has the sky only through its windows, and two rows of lamps
  room = under(
    { color: '#fff', roughness: 0.6 },
    {
      id: 'room',
      out: `reflectedLight.indirectDiffuse*=.24;{vec3 Nw=inverseTransformDirection(normal,viewMatrix);reflectedLight.indirectDiffuse+=BRDF_Lambert(diffuseColor.rgb)*vec3(1.,.97,.90)*(.55+.45*Nw.y+.35*(1.-abs(Nw.y)))*.62*mix(.30,1.,smoothstep(1.5,3.2,vLp.y))*mix(.62,1.,smoothstep(-1.30,-1.36,vLp.z));}reflectedLight.indirectSpecular*=.5;`,
    },
  ),
  glow = under({ color: '#000', roughness: 0.4 }, { id: 'glow', map: 'totalEmissiveRadiance=vTint.rgb*vTint.rgb*vTint.rgb*3.2+vTint.rgb*.7;' }),
  // clear plastic over a lamp that is off
  lens = under(
    { color: '#fff', roughness: 0.12 },
    {
      id: 'lens',
      head: BUMP,
      map: 'totalEmissiveRadiance=diffuseColor.rgb*.10;',
      normal: 'normal=bumped(normal,.0014*sin(vLp.x*520.)*sin(vLp.y*520.)*smoothstep(.006,.002,fwidth(vLp.x)));',
      out: 'reflectedLight.indirectSpecular*=1.9;',
    },
  );

// Glass, drawn over what is behind it: it darkens and tints that a little and lays the reflection of the station on top.
// `tint.a` is how much of the reflection it takes; where the wipers do not reach there is a film of salt and dust.
const glass = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: 205, // one minus source alpha
  uniforms: { ...shared, env: { value: cube.texture } },
  vertexShader: `attribute vec3 lp;attribute vec4 tint;varying vec3 vW,vN,vL;varying vec4 vT;
    ${RIG}
    void main(){mat4 m=rig(pi);vec4 w=m*vec4(position,1.);vW=w.xyz;vN=mat3(m)*normal;vL=lp;vT=tint;gl_Position=projectionMatrix*viewMatrix*w;}`,
  fragmentShader: `varying vec3 vW,vN,vL;varying vec4 vT;uniform samplerCube env;uniform sampler2D uNoise;${glsl.look}${AIR}
    // What stands behind the viewer and shows in the windscreen: open sky, the rim of one big cloud, the crowns of the trees
    // and a pole with its arm. A blurred picture of the real place would only look like dirt on the glass.
    vec3 behind(vec3 p,vec3 r){float y=r.y/max(length(r.xz),.05),a=atan(r.x,r.z);
      vec3 c=mix(vec3(.60,.80,.96),vec3(.10,.36,.84),smoothstep(.05,.85,y));
      float h=.50+.13*sin(a*2.3+.5)+.075*abs(sin(a*5.3+.4))+.03*abs(sin(a*12.7)),e=.012+fwidth(y);
      c=mix(c,mix(vec3(.60,.72,.90),vec3(1.12,1.10,1.06),smoothstep(h-.34,h-.03,y)),smoothstep(h+e,h-e,y));
      h=.17+.055*sin(a*4.1+2.)+.04*abs(sin(a*9.7+1.))+.014*abs(sin(a*31.));
      c=mix(c,mix(vec3(.36,.20,.27),vec3(.95,.60,.72),smoothstep(h-.20,h,y)),smoothstep(h+e,h-e,y));
      vec2 q=vec2(${(RX - 6.3).toFixed(2)},-1.6)-p.xz,d=normalize(r.xz);float f=dot(q,d),o=abs(q.x*d.y-q.y*d.x),w=p.y+y*f,k=.02+fwidth(o);
      if(f>0.){c=mix(c,vec3(.12,.10,.10),smoothstep(.15+k,.15-k,o)*smoothstep(9.4,9.3,w));c=mix(c,vec3(.13,.11,.10),smoothstep(.95+k,.95-k,o)*smoothstep(.09,.05,abs(w-8.5)));}
      return c;}
    void main(){vec3 n=normalize(vN),v=cameraPosition-vW;float d=length(v);v/=d;if(dot(n,v)<0.)n=-n;
      // rolled glass is never quite flat
      n=normalize(n+.006*vec3(sin(vL.y*7.+vL.x*3.),sin(vL.x*6.+vL.z*5.+vL.y*2.),sin(vL.z*8.+vL.y*4.)));
      float c=max(dot(n,v),0.),f=vT.a*(.10+.90*pow(1.-c,5.));vec3 r=reflect(-v,n);
      bool ws=vL.z>-.62&&vL.y>2.1;
      vec3 R=ws?behind(vW,r):textureLod(env,r,.6).rgb;
      float s=sunlit(vW,n),h=max(dot(normalize(v+SUND),n),0.);
      vec3 col=min(R,vec3(3.))*f+vec3(1.,.95,.86)*pow(h,1800.)*22.*s;
      // the film, with two clean fans where the blades go over the windscreen
      vec2 q=vL.xy;float dust=texture2D(uNoise,vec2(vL.x+vL.z,vL.y)*.9).g,fan=1.;
      if(vL.z>-.45){for(float i=-1.;i<2.;i+=2.){vec2 p=q-vec2(i*.13,2.215);float a=atan(p.y,p.x*i),l=length(p);fan=min(fan,1.-smoothstep(.30,.315,l)*smoothstep(.93,.915,l)*smoothstep(.06,.10,a)*smoothstep(1.80,1.74,a));}}
      float fl=(.016+.050*smoothstep(.40,.66,dust))*mix(.22,1.,fan)+.045*smoothstep(2.55,2.25,vL.y)*fan;fl*=smoothstep(2.05,2.15,vL.y);
      col+=vec3(.82,.80,.76)*fl*(.32+.95*s*max(dot(n,SUND),0.));
      // the lamps are lit: by day no more than a warm bloom in the cover
      if(vL.z>-.4&&vL.y<2.1){vec2 a=vec2(abs(vL.x)-1.005,vL.y-1.9);col+=vec3(1.,.70,.36)*(.55*exp(-dot(a,a)/.0011)+.20*exp(-dot(a,a)/.0050));}
      float al=1.-(1.-f)*(1.-fl)*dot(vT.rgb,vec3(.3333));
      col=air(col,d,al);
      gl_FragColor=vec4(col,al);}`,
});

// ---------------------------------------------------------------- the two sides and the front, as maps from flat to curved
const X = (y) => (y < 1.5 ? 1.4 - 0.34 * (1.5 - y) ** 2 : y < 2.15 ? 1.4 : 1.4 - 0.0243 * (y - 2.15) ** 2),
  Xy = (y) => (y < 1.5 ? 0.68 * (1.5 - y) : y < 2.15 ? 0 : -0.0486 * (y - 2.15)),
  // upright to the belt, then leaning back a little more the higher it gets, and bowed outwards across
  Z = (x, y) => {
    const t = Math.max(0, y - 1.9);
    return (
      (y < 1.5 ? -0.33 * (1.5 - y) ** 2 : t < 0.5 ? -0.16 * t * t : -0.16 * (t - 0.25)) - 0.04 * t * t - 0.07 * x * x - 0.035 * x ** 4
    );
  };
const side = (s) => ({
    at: (z, y, o = 0) => {
      const d = Xy(y),
        l = Math.hypot(1, d);
      return [s * (X(y) + o / l), y - (o * d) / l, z];
    },
    n: (z, y) => {
      const d = Xy(y),
        l = Math.hypot(1, d);
      return [s / l, -d / l, 0];
    },
  }),
  front = {
    at: (x, y, o = 0) => {
      const n = front.n(x, y);
      return [x + n[0] * o, y + n[1] * o, Z(x, y) + n[2] * o];
    },
    n: (x, y) => {
      const e = 0.002,
        a = (Z(x - e, y) - Z(x + e, y)) / (2 * e),
        b = (Z(x, y - e) - Z(x, y + e)) / (2 * e),
        l = Math.hypot(a, b, 1);
      return [a / l, b / l, 1 / l];
    },
  },
  // a flat wall across the car
  across = (z, s = 1) => ({ at: (x, y, o = 0) => [x, y, z + s * o], n: () => [0, 0, s] });

// split long edges until none is longer than h; two triangles that share an edge split it at the same point
const refine = (P, I, h, k = [1, 1]) => {
  for (let go = 1, round = 0; go && round < 7; round++) {
    go = 0;
    const mid = new Map(),
      J = [],
      m = (a, b) => {
        const key = a < b ? a * 1e6 + b : b * 1e6 + a;
        if (mid.has(key)) return mid.get(key);
        const p = P[a],
          q = P[b];
        let i = -1;
        if (Math.hypot((p[0] - q[0]) * k[0], (p[1] - q[1]) * k[1]) > h) {
          i = P.length;
          P.push([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]);
          go = 1;
        }
        mid.set(key, i);
        return i;
      };
    for (let t = 0; t < I.length; t += 3) {
      let [a, b, c] = [I[t], I[t + 1], I[t + 2]],
        [x, y, z] = [m(a, b), m(b, c), m(c, a)];
      const n = (x >= 0) + (y >= 0) + (z >= 0);
      if (!n) J.push(a, b, c);
      else if (n === 3) J.push(a, x, z, x, b, y, z, y, c, x, y, z);
      else {
        // turn it until the odd edge out is where the two cases below expect it
        while (n === 2 ? z >= 0 : x < 0) [a, b, c, x, y, z] = [b, c, a, y, z, x];
        if (n === 2) J.push(x, b, y, a, x, y, a, y, c);
        else J.push(a, x, c, x, b, c);
      }
    }
    I = J;
  }
  return I;
};
// texture space for a part that already stands where it belongs: the car's own space
const inCar = (g, p = [0, 0, 0], r) => {
  if (r) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...r)));
  g.translate(...p);
  g.setAttribute('lp', g.attributes.position.clone());
  g.setAttribute('ln', g.attributes.normal.clone());
  return g;
};
// a sheet of metal or glass laid on one of the maps, with openings
const sheet = (map, pts, { holes = [], h = 0.12, k, off = 0, back, uv } = {}) => {
  const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(...p)));
  for (const q of holes) s.holes.push(new THREE.Path(q.map((p) => new THREE.Vector2(...p))));
  const f = new THREE.ShapeGeometry(s),
    a = f.attributes.position,
    F = Array.from({ length: a.count }, (_, i) => [a.getX(i), a.getY(i)]),
    I = refine(F, [...f.index.array], fine ? h : h * 2, k),
    P = [],
    N = [];
  for (const [u, v] of F) {
    P.push(...map.at(u, v, off));
    N.push(...map.n(u, v).map((x) => (back ? -x : x)));
  }
  const p = (i) => new V3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
  // the first triangle with an area tells which way round they all are
  for (let t = 0; t < I.length; t += 3) {
    const c = p(I[t + 1]).sub(p(I[t])).cross(p(I[t + 2]).sub(p(I[t])));
    if (c.length() < 1e-7) continue;
    if (c.dot(new V3(N[I[t] * 3], N[I[t] * 3 + 1], N[I[t] * 3 + 2])) < 0)
      for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]];
    break;
  }
  const g = inCar(geo(P, N, I));
  if (uv) {
    const [u0, v0, u1, v1] = [Math.min(...pts.map((q) => q[0])), Math.min(...pts.map((q) => q[1])), Math.max(...pts.map((q) => q[0])), Math.max(...pts.map((q) => q[1]))],
      [a0, b0, a1, b1] = uv,
      l = g.attributes.lp;
    F.forEach(([u, v], i) => l.setXYZ(i, a0 + ((u - u0) / (u1 - u0)) * (a1 - a0), b0 + ((v - v0) / (v1 - v0)) * (b1 - b0), 0));
  }
  return g;
};
// no stretch of an outline longer than h, so that it follows the bend of what it lies on
const dense = (pts, h, open) =>
  pts.flatMap((p, i) => {
    if (open && i === pts.length - 1) return [p];
    const q = pts[(i + 1) % pts.length],
      n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / h));
    return Array.from({ length: n }, (_, k) => [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]);
  });
// A strip that follows an outline on one of the maps: rows of [how far out, how high]. Seals, frames, folded edges.
const rim = (map, line, rows, { open, flip } = {}) => {
  const pts = dense(line, fine ? 0.06 : 0.12, open),
    n = pts.length,
    P = [],
    I = [],
    U = [];
  pts.forEach(([x, y], i) => {
    const [ax, ay] = open && !i ? [2 * x - pts[1][0], 2 * y - pts[1][1]] : pts[(i + n - 1) % n],
      [bx, by] = open && i === n - 1 ? [2 * x - pts[n - 2][0], 2 * y - pts[n - 2][1]] : pts[(i + 1) % n],
      l1 = Math.hypot(x - ax, y - ay) || 1,
      l2 = Math.hypot(bx - x, by - y) || 1,
      a = (y - ay) / l1 + (by - y) / l2,
      b = -(x - ax) / l1 - (bx - x) / l2,
      l = Math.hypot(a, b) || 1,
      // keep the width round a corner
      q = Math.min(1.6, 2 / l) / l;
    U.push([a * q, b * q]);
  });
  for (const [out, h] of rows) pts.forEach(([x, y], i) => P.push(...map.at(x + U[i][0] * out, y + U[i][1] * out, h)));
  for (let j = 1; j < rows.length; j++)
    for (let i = 0; i < n - (open ? 1 : 0); i++) {
      const a = (j - 1) * n + i,
        b = (j - 1) * n + ((i + 1) % n);
      I.push(a, b, b + n, a, b + n, a + n);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  // it has to look away from the sheet it lies on
  let s = 0;
  const N = g.attributes.normal,
    top = rows.reduce((a, r, j) => (r[1] > rows[a][1] ? j : a), 0);
  pts.forEach(([x, y], i) => {
    const m = map.n(x, y),
      a = top * n + i;
    s += N.getX(a) * m[0] + N.getY(a) * m[1] + N.getZ(a) * m[2];
  });
  if (s < 0 !== !!flip) {
    for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]];
    g.setIndex(I);
    g.computeVertexNormals();
  }
  return inCar(g);
};
// a polygon with its corners rounded; r may be one radius or one for each corner
const soft = (pts, r, k = 7) =>
  pts.flatMap(([x, y], i) => {
    const n = pts.length,
      R = Array.isArray(r) ? r[i] : r,
      to = ([a, b]) => {
        const l = Math.hypot(a - x, b - y),
          t = Math.min(R / l, 0.5);
        return [x + (a - x) * t, y + (b - y) * t];
      },
      a = to(pts[(i + n - 1) % n]),
      b = to(pts[(i + 1) % n]);
    if (!R) return [[x, y]];
    return Array.from({ length: k + 1 }, (_, j) => {
      const t = j / k,
        // between the arc of a circle and a plain curve: near enough to both
        w = 0.7071,
        d = (1 - t) ** 2 + 2 * w * t * (1 - t) + t * t;
      return [0, 1].map((c) => ((1 - t) ** 2 * a[c] + 2 * w * t * (1 - t) * [x, y][c] + t * t * b[c]) / d);
    });
  });
const shift = (pts, x, y) => pts.map(([a, b]) => [a + x, b + y]),
  frame = (z0, z1, y0, y1, r) => shift(roundRect(z1 - z0, y1 - y0, r, fine ? 7 : 4), (z0 + z1) / 2, (y0 + y1) / 2);
// a profile in (z, y) with thickness across the car
const prism = (pts, w, r = 0.006) => plaque(pts, w, r).applyMatrix4(new THREE.Matrix4().makeRotationY(-Math.PI / 2));
// a part whose own z axis stands on the surface
const turnTo = (map, u, v, spin = 0) => {
  const n = new V3(...map.n(u, v)),
    y = new V3(0, 1, 0).addScaledVector(n, -n.y).normalize(),
    x = y.clone().cross(n);
  return new THREE.Quaternion()
    .setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, n))
    .multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), spin));
};
const put = (b, mat, g, map, u, v, off = 0, o = {}) => b.add(mat, g, map.at(u, v, off), { ...o, q: turnTo(map, u, v, o.spin) });

// ---------------------------------------------------------------- the shell
// (it is a lot of metal: between its parts the page may do something else)
await breath();
const shell = new Bag(),
  small = new Bag(), // too fine for the mirror in the water
  own = { still: 1 };
const bez = (a, b, c, d, k) =>
  Array.from({ length: k }, (_, i) => {
    const t = (i + 1) / k,
      s = 1 - t;
    return [0, 1].map((q) => s * s * s * a[q] + 3 * s * s * t * b[q] + 3 * s * t * t * c[q] + t * t * t * d[q]);
  });
// the outline of the car from the right foot over the roof to the left one
const WALLN = 22,
  half = [
    ...Array.from({ length: WALLN + 1 }, (_, i) => {
      const y = SILL + ((EAVE - SILL) * i) / WALLN;
      return [X(y), y];
    }),
    ...bez([X(EAVE), EAVE], [1.342, 3.7], [1.06, 3.885], [0.66, 3.965], fine ? 16 : 8),
    ...bez([0.66, 3.965], [0.45, 4.01], [0.2, 4.03], [0, 4.03], fine ? 7 : 4),
  ],
  ROUND = [...half, ...half.slice(0, -1).reverse().map(([x, y]) => [-x, y])],
  // how the shell rolls over into the front: inwards by a, back by b
  roll = ROUND.map(([x, y], i) => {
    const a = ROUND[Math.max(0, i - 1)],
      b = ROUND[Math.min(ROUND.length - 1, i + 1)],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]),
      n = y < EAVE + 0.001 ? [Math.sign(x), 0] : [(b[1] - a[1]) / l, -(b[0] - a[0]) / l],
      t = n[1] * n[1];
    return { n, a: 0.19 + 0.09 * t, b: 0.32 + 0.36 * n[1] };
  }),
  turn = (i, f) => {
    const [x, y] = ROUND[i],
      { n, a, b } = roll[i],
      u = x - n[0] * a * (1 - Math.cos(f)),
      v = y - n[1] * a * (1 - Math.cos(f));
    return [u, v, Z(u, v) - b * (1 - Math.sin(f))];
  };
{
  const m = fine ? 12 : 7,
    n = ROUND.length,
    P = [],
    I = [];
  for (let j = 0; j <= m; j++) for (let i = 0; i < n; i++) P.push(...turn(i, (j / m) * Math.PI * 0.5));
  for (let j = 0; j < m; j++)
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      I.push(a, a + 1, a + n + 1, a, a + n + 1, a + n);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  const N = g.attributes.normal;
  // on both edges it takes over the normals of what it meets
  for (let i = 0; i < n; i++) {
    const a = ROUND[Math.max(0, i - 1)],
      b = ROUND[Math.min(n - 1, i + 1)],
      l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    N.setXYZ(i, (b[1] - a[1]) / l, -(b[0] - a[0]) / l, 0);
    const [x, y] = P.slice((m * n + i) * 3, (m * n + i) * 3 + 2);
    N.setXYZ(m * n + i, ...front.n(x, y));
  }
  shell.add(coat, inCar(g), undefined, own);
  // the roof runs straight to the back
  const R = [],
    RN = [],
    RI = [],
    i0 = WALLN,
    i1 = n - 1 - WALLN;
  for (let i = i0; i <= i1; i++) {
    const p = turn(i, 0),
      k = N.array.slice(i * 3, i * 3 + 3);
    R.push(...p, p[0], p[1], -LEN);
    RN.push(...k, ...k);
    if (i > i0) {
      const a = (i - i0) * 2;
      RI.push(a - 2, a, a + 1, a - 2, a + 1, a - 1);
    }
  }
  const r = geo(R, RN, RI),
    c = new V3(R[3] - R[0], R[4] - R[1], R[5] - R[2]);
  if (c.cross(new V3(R[6] - R[0], R[7] - R[1], R[8] - R[2])).dot(new V3(...RN.slice(0, 3))) > 0)
    r.setIndex(RI.map((_, i) => RI[i - (i % 3) + [0, 2, 1][i % 3]]));
  shell.add(coat, inCar(r), undefined, own);
}
// openings in a side
const DOOR = (z) => soft([[z - LEAF, FLOOR - 0.04], [z + LEAF, FLOOR - 0.04], [z + LEAF, 3.3], [z - LEAF, 3.3]], [0, 0, 0.05, 0.05]),
  // the little window beside the desk leans with the front
  CABW = soft([[-1.2, WIN.y0 + 0.04], [-0.86, WIN.y0 + 0.04], [-0.97, WIN.y1], [-1.2, WIN.y1]], [0.05, 0.05, 0.07, 0.05]),
  ENDW = frame(-11.12, -10.4, WIN.y0, WIN.y1, 0.07),
  WINS = WIN.at.map((z) => frame(z - WIN.w / 2, z + WIN.w / 2, WIN.y0, WIN.y1, 0.07));
const grown = (pts, d) => {
  // the same outline, d further out
  const n = pts.length;
  return pts.map(([x, y], i) => {
    const [ax, ay] = pts[(i + n - 1) % n],
      [bx, by] = pts[(i + 1) % n],
      a = by - ay,
      b = ax - bx,
      l = Math.hypot(a, b) || 1;
    return [x + (a / l) * d, y + (b / l) * d];
  });
};
const PANE = [0.72, 0.8, 0.8, 1]; // what the glass lets through, and how much of the reflection it takes
const window3 = (map, pts, { vent, dark } = {}) => {
  // aluminium frame proud of the skin, a black bead, the pane set back in it
  shell.add(metal, rim(map, pts, [[0.024, 0], [0.024, 0.005], [0.02, 0.0085], [-0.008, 0.0085], [-0.012, 0.005], [-0.012, -0.02]]), undefined, { ...own, tint: '#c3cad4' });
  shell.add(rubber, rim(map, pts, [[-0.012, 0.001], [-0.015, 0.003], [-0.021, 0.001], [-0.023, -0.014]]), undefined, own);
  shell.add(glass, sheet(map, grown(pts, -0.02), { off: -0.012, h: 0.3 }), undefined, { ...own, tint: new THREE.Color(PANE[0], PANE[1], PANE[2]), worn: dark ? 0.8 : 1 });
  shell.add(room, rim(map, pts, [[-0.022, -0.015], [-0.02, -0.03], [-0.014, -0.085], [0.02, -0.092]], { flip: 1 }), undefined, { ...own, tint: '#d8d4c8' });
  if (vent) {
    const z = pts.reduce((a, p) => a + p[0], 0) / pts.length,
      w = Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])) - 0.03;
    put(shell, metal, rbox(w, 0.034, 0.022, 0.005), map, z, 2.905, -0.006, { tint: '#c3cad4' });
    put(small, rubber, rbox(w, 0.008, 0.024, 0.002), map, z, 2.927, -0.005);
    // the two catches that let the vent tip in
    for (const e of [-1, 1]) put(small, matt, rbox(0.05, 0.018, 0.02, 0.005), map, z + e * w * 0.32, 2.94, -0.03, { tint: '#23262c' });
  }
};
const end = -LEN;
for (const s of [1, -1]) {
  const S = side(s),
    // its front edge is the line where the shell starts to roll
    lead = Array.from({ length: WALLN + 1 }, (_, i) => {
      const p = turn(i, 0);
      return [p[2], p[1]];
    }),
    wall = [[end, EAVE], [end, SILL], ...lead],
    open = [CABW, ENDW, ...WINS, ...DOORS.map(DOOR)];
  shell.add(coat, sheet(S, wall, { holes: open, h: 0.16, k: [0.12, 1] }), undefined, own);
  // the lining, with the same openings a hand's breadth further in
  shell.add(
    room,
    sheet(S, [[end + 0.04, 3.3], [end + 0.04, FLOOR], [-0.86, FLOOR], [-0.98, 3.3]], { holes: open.map((p) => grown(p, 0.02)), h: 0.3, k: [0.12, 1], off: -0.092, back: 1 }),
    undefined,
    { ...own, tint: '#d9d5ca' },
  );
  window3(S, CABW);
  window3(S, ENDW);
  for (const w of WINS) window3(S, w, { vent: 1 });
  for (const z of DOORS) {
    const p = DOOR(z);
    // a pressed frame round the doorway, a dark gap the leaves run in, a lit threshold
    shell.add(metal, rim(S, p.slice(1).concat([p[0]]).reverse(), [[0, -0.09], [0, -0.004], [-0.004, 0.004], [-0.022, 0.006], [-0.028, 0.003], [-0.028, -0.001]], { open: 1 }), undefined, { ...own, tint: '#ccd2da' });
    const [x, y] = S.at(z, FLOOR - 0.03);
    shell.add(metal, rbox(0.13, 0.03, LEAF * 2 - 0.01, 0.006), [x - s * 0.03, y, z], { tint: '#d8dbe0' });
    // ribs worn bright by feet, and the yellow edge
    for (let i = 0; i < 4; i++) small.add(chrome, rbox(0.008, 0.006, LEAF * 2 - 0.04, 0.002), [x - s * (0.075 - i * 0.02), y + 0.017, z], { tint: '#e6e6e6' });
    small.add(matt, rbox(0.02, 0.012, LEAF * 2 - 0.02, 0.003), [x + s * 0.028, y + 0.012, z], { tint: '#f0b81e' });
    shell.add(rubber, rbox(0.085, 0.02, LEAF * 2, 0.002), [s * (X(3.3) - 0.05), 3.305, z]);
    // the lamp that says the doors are moving
    put(small, matt, plaque(roundRect(0.13, 0.05, 0.02), 0.03, 0.008), S, z, 3.352, 0.006, { tint: '#d5dae1' });
    put(small, glow, plaque(roundRect(0.085, 0.024, 0.011), 0.02, 0.008), S, z, 3.352, 0.02, { tint: '#ff9d3c' });
    // the button beside the door, and a grab rail
    put(small, metal, rod(0.026, 0.012, 20), S, z - LEAF - 0.16, 2.02, 0.006, { tint: '#c9ced6' });
    put(small, glow, rod(0.016, 0.012, 18).rotateX(Math.PI / 2), S, z - LEAF - 0.16, 2.02, 0.012, { tint: '#58d08a' });
    const g = [[z + LEAF + 0.1, 1.62, 0.002], [z + LEAF + 0.1, 1.63, 0.03], [z + LEAF + 0.1, 1.66, 0.05], [z + LEAF + 0.1, 2.05, 0.05], [z + LEAF + 0.1, 2.09, 0.03], [z + LEAF + 0.1, 2.1, 0.002]].map((q) => S.at(...q));
    small.add(chrome, pipe(g, 0.011, 8, 22), undefined, { tint: '#dfe3e8' });
  }
  // the gutter: a folded strip with a lip, and the pipe that empties it
  const gi = half.findIndex(([, y]) => y > 3.5),
    [gx, gy] = half[gi];
  shell.add(coat, inCar(rbox(0.03, 0.012, LEN - 1.1, 0.003), [s * (gx + 0.012), gy, -LEN / 2 - 0.52]), undefined, own);
  shell.add(coat, inCar(rbox(0.006, 0.026, LEN - 1.1, 0.002), [s * (gx + 0.026), gy + 0.008, -LEN / 2 - 0.52]), undefined, own);
  small.add(coat, inCar(pipe([[gx + 0.012, gy, -1.12], [gx + 0.03, gy - 0.06, -1.1], [X(3.2) + 0.016, 3.2, -1.255], [X(2.2) + 0.014, 2.2, -1.255], [X(1.3) + 0.014, 1.3, -1.255]].map(([x, y, z]) => [s * x, y, z]), 0.009, 8, 40)), undefined, own);
  // a strip along the foot of the wall, folded in
  shell.add(coat, inCar(rbox(0.05, 0.03, LEN - 0.75, 0.006), [s * (X(SILL) - 0.018), SILL, -LEN / 2 - 0.32]), undefined, own);
  // access flaps low on the side: a thin plate, two hinges, two quarter-turn locks
  for (const [z, w] of [[-4.6, 0.62], [-6.7, 0.5], [-1.0 - 0.45, 0.3]]) {
    const q = frame(z - w / 2, z + w / 2, 1.27, 1.6, 0.03);
    shell.add(coat, sheet(S, q, { off: 0.0035, h: 0.1 }), undefined, own);
    shell.add(coat, rim(S, q, [[0.0035, -0.002], [0.003, 0.0018], [0, 0.0035]]), undefined, own);
    small.add(rubber, rim(S, q, [[0.0075, 0.0004], [0.0032, 0.0004]]), undefined, own);
    for (const e of [-1, 1]) {
      put(small, metal, rod(0.007, 0.07, 10).rotateZ(Math.PI / 2), S, z + e * w * 0.28, 1.603, 0.006, { tint: '#aeb6c1' });
      put(small, metal, rod(0.016, 0.008, 18).rotateX(Math.PI / 2), S, z + e * w * 0.3, 1.33, 0.005, { tint: '#c9ced6' });
      put(small, rubber, rbox(0.022, 0.004, 0.003, 0.001), S, z + e * w * 0.3, 1.33, 0.0095, { spin: 0.5 });
    }
  }
}
// the back wall with its gangway
{
  const E = across(end, -1);
  shell.add(coat, sheet(E, ROUND, { holes: [frame(-0.45, 0.45, FLOOR, 3.3, 0.05)], h: 2 }), undefined, own);
  for (let i = 0; i < 3; i++) shell.add(rubber, rim(E, frame(-0.52, 0.52, FLOOR - 0.06, 3.36, 0.1), [[-0.05, i * 0.042], [0.06, i * 0.042 + 0.021], [-0.05, i * 0.042 + 0.042]]), undefined, own);
}

// ---------------------------------------------------------------- the front
await breath();
const WS = soft([[1.1, 2.2], [0.985, 3.56], [-0.985, 3.56], [-1.1, 2.2]], [0.11, 0.17, 0.17, 0.11], fine ? 10 : 5),
  LAMP = (s) => shift(roundRect(0.46, 0.2, 0.095, fine ? 10 : 5), s * 0.9, 1.9),
  SIGN = frame(-0.6, 0.6, 3.235, 3.475, 0.025);
{
  const m = Math.PI / 2,
    face = ROUND.map((_, i) => turn(i, m).slice(0, 2));
  shell.add(coat, sheet(front, face, { holes: [WS, LAMP(1), LAMP(-1)], h: 0.085 }), undefined, own);
  // ---- the windscreen: a fat black seal with a filler strip, one bent pane, a black border printed on its inside
  shell.add(rubber, rim(front, WS, [[0.03, -0.001], [0.029, 0.008], [0.022, 0.0145], [0.011, 0.0155], [0.004, 0.012], [0, 0.0135], [-0.01, 0.0125], [-0.017, 0.006], [-0.018, -0.012]]), undefined, own);
  small.add(metal, rim(front, WS, [[0.0055, 0.0125], [0.0035, 0.0142], [0.001, 0.0142], [-0.001, 0.0128]]), undefined, { ...own, tint: '#9aa2ad' });
  shell.add(glass, sheet(front, grown(WS, -0.015), { off: 0.001, h: 0.09 }), undefined, { ...own, tint: new THREE.Color(0.82, 0.88, 0.88), worn: 1 });
  const pane = (s) => {
      const q = soft([[1.0, 2.29], [0.905, 3.17], [0.045, 3.17], [0.045, 2.29]], [0.09, 0.09, 0.05, 0.05]).map(([x, y]) => [x * s, y]);
      return s > 0 ? q : q.reverse();
    },
    print = [pane(1), pane(-1), SIGN];
  shell.add(rubber, sheet(front, grown(WS, -0.012), { holes: print, off: -0.007, h: 0.09 }), undefined, own);
  shell.add(rubber, sheet(front, grown(WS, 0.01), { holes: print, off: -0.03, h: 0.12, back: 1 }), undefined, own);
  for (const p of print) shell.add(rubber, rim(front, p, [[0, -0.007], [0, -0.03]], { flip: 1 }), undefined, own);
  // ---- wipers: a boss, a sprung arm, a bridge and the blade, parked low
  for (const s of [-1, 1]) {
    const p = (u, v, o) => front.at(u, v, o),
      a = [s * 0.13, 2.215];
    put(small, matt, lathe([[0, 0], [0.03, 0], [0.03, 0.012], [0.02, 0.03], [0.014, 0.034], [0, 0.034]], 18).rotateX(m), front, a[0], 2.182, 0.012, { tint: '#1d2025' });
    small.add(matt, pipe([p(a[0], 2.185, 0.036), p(s * 0.3, 2.232, 0.046), p(s * 0.52, 2.285, 0.036)], 0.0085, 8, 18), undefined, { tint: '#1d2025' });
    small.add(matt, pipe([p(s * 0.34, 2.25, 0.034), p(s * 0.52, 2.29, 0.04), p(s * 0.72, 2.325, 0.034)], 0.0055, 6, 14), undefined, { tint: '#1d2025' });
    small.add(rubber, pipe([p(s * 0.2, 2.226, 0.02), p(s * 0.45, 2.276, 0.021), p(s * 0.7, 2.326, 0.021), p(s * 0.93, 2.367, 0.02)], 0.0075, 6, 24));
    small.add(rubber, pipe([p(s * 0.2, 2.224, 0.008), p(s * 0.45, 2.274, 0.008), p(s * 0.7, 2.324, 0.008), p(s * 0.93, 2.365, 0.008)], 0.004, 5, 24));
    // the washer: a small nozzle and its hose
    put(small, matt, rbox(0.026, 0.02, 0.022, 0.006), front, s * 0.3, 2.176, 0.014, { tint: '#23262c' });
  }
  // ---- lamps: a chromed ring, a black box, reflectors, a clear cover
  for (const s of [-1, 1]) {
    const L = LAMP(s);
    shell.add(chrome, rim(front, L, [[0.02, -0.001], [0.0195, 0.0075], [0.013, 0.0125], [0.005, 0.011], [0.001, 0.005], [0, -0.004]]), undefined, { ...own, tint: '#e9edf2' });
    small.add(rubber, rim(front, L, [[0.0245, 0.0006], [0.0195, 0.0022]]), undefined, own);
    shell.add(rubber, rim(front, L, [[0, 0], [-0.004, -0.085]], { flip: 0 }), undefined, own);
    shell.add(matt, sheet(front, L, { off: -0.082, h: 0.2 }), undefined, { ...own, tint: '#2a2e35' });
    shell.add(glass, sheet(front, grown(L, -0.002), { off: -0.002, h: 0.08 }), undefined, { ...own, tint: new THREE.Color(0.97, 0.97, 0.97), worn: 0.75 });
    for (const [x, r, on] of [[s * 1.005, 0.082, 1], [s * 0.79, 0.06, 0]]) {
      const bowl = Array.from({ length: 9 }, (_, i) => [0.012 + (r - 0.012) * (i / 8), 0.058 * (i / 8) ** 2]).concat([[r + 0.004, 0.06], [r + 0.006, 0.056], [r + 0.007, 0]]),
        q = turnTo(front, x, 1.9),
        ax = new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), m);
      // the inside of the bowl has to face out: turned the other way round
      const g = lathe(bowl.slice(0, 9), fine ? 40 : 20);
      shell.add(chrome, on ? g : lathe(bowl.slice(0, 9), 28), front.at(x, 1.9, -0.078), { q: q.clone().multiply(ax), tint: on ? '#fff' : '#ffb3ad' });
      shell.add(chrome, lathe([[r - 0.001, 0.056], [r + 0.004, 0.06], [r + 0.009, 0.055], [r + 0.009, 0.02]].reverse(), 36), front.at(x, 1.9, -0.078), { q: q.clone().multiply(ax), tint: '#dfe3e8' });
      if (on) {
        // two bright bulbs, one over the other, behind an upright-ribbed glass
        for (const e of [-1, 1]) shell.add(glow, new THREE.SphereGeometry(0.02, 16, 10), front.at(x, 1.9 + e * 0.03, -0.045), { tint: '#fff1cf' });
        const R = Array.from({ length: 23 }, (_, i) => (i / 22 - 0.5) * 2 * r * 0.94);
        for (const u of R) {
          const h = Math.sqrt(Math.max(0, r * r * 0.9 - u * u));
          if (h > 0.01) small.add(glass, inCar(rbox(0.0062, h * 2, 0.005, 0.0024), [0, 0, 0]), front.at(x + u, 1.9, -0.02), { q, tint: new THREE.Color(0.93, 0.93, 0.92), worn: 0.9 });
        }
      } else {
        const g2 = lathe([[r * 0.97, 0], [r * 0.96, 0.012], [r * 0.7, 0.02], [0, 0.023]], 32);
        g2.setAttribute('lp', new THREE.Float32BufferAttribute([...Array(g2.attributes.position.count)].flatMap((_, i) => [g2.attributes.position.getX(i), g2.attributes.position.getZ(i), 0]), 3));
        g2.setAttribute('ln', g2.attributes.normal.clone());
        shell.add(lens, g2, front.at(x, 1.9, -0.028), { q: q.clone().multiply(ax), tint: '#c8141e', still: 1 });
      }
    }
  }
  // ---- the blossom: five pressed petals of white enamel on a thin plate
  {
    const petal = [];
    const B = (a, b, c, d, k) => bez(a, b, c, d, k);
    petal.push([0, 0.008], ...B([0, 0.008], [0.05, 0.03], [0.052, 0.075], [0.019, 0.098], 9), [0, 0.083], ...B([-0.019, 0.098], [-0.052, 0.075], [-0.05, 0.03], [0, 0.008], 9).slice(0, -1));
    petal.splice(11, 0, [-0.019, 0.098]);
    const g = plaque(petal, 0.012, 0.004, 3);
    for (let i = 0; i < 5; i++) put(shell, matt, g, front, 0, 1.9, 0.006, { spin: (i * Math.PI) / 2.5, tint: '#f6f8fb', still: 1 });
    for (let i = 0; i < 5; i++) {
      const a = (i + 0.5) * (Math.PI / 2.5) + Math.PI / 2;
      put(small, metal, rod(0.0022, 0.03, 6), front, Math.cos(a - 0.628) * 0.032, 1.9 + Math.sin(a - 0.628) * 0.032, 0.0135, { spin: a - 0.628 - Math.PI / 2, tint: '#f0a9c0' });
    }
    put(small, metal, lathe([[0, 0], [0.014, 0], [0.013, 0.004], [0, 0.007]], 20).rotateX(m), front, 0, 1.9, 0.012, { tint: '#f2c6d4' });
  }
  // ---- low on the front: two flaps, grab rails, steps, sockets for the jumper cables, ribs that lock into another car
  for (const s of [-1, 1]) {
    const q = frame(s * 0.74 - 0.24, s * 0.74 + 0.24, 1.17, 1.4, 0.03);
    shell.add(coat, sheet(front, q, { off: 0.004, h: 0.07 }), undefined, own);
    shell.add(coat, rim(front, q, [[0.004, -0.002], [0.0032, 0.002], [0, 0.004]]), undefined, own);
    small.add(rubber, rim(front, q, [[0.0085, 0.0005], [0.0036, 0.0005]]), undefined, own);
    for (const e of [-1, 1]) {
      put(small, metal, rod(0.0075, 0.075, 10).rotateZ(m), front, s * 0.74 + e * 0.15, 1.402, 0.008, { tint: '#aeb6c1' });
      put(small, metal, rod(0.017, 0.008, 18).rotateX(m), front, s * 0.74 + e * 0.16, 1.21, 0.006, { tint: '#c9ced6' });
      put(small, rubber, rbox(0.023, 0.0045, 0.003, 0.001), front, s * 0.74 + e * 0.16, 1.21, 0.0105, { spin: 0.4 + e });
    }
    const y = 1.475,
      r = [[0.42, 0.0], [0.42, 0.035], [0.45, 0.055], [0.72, 0.055], [0.99, 0.055], [1.02, 0.035], [1.02, 0.0]].map(([x, o]) => front.at(s * x, y, o));
    small.add(chrome, pipe(r, 0.0115, 8, 36), undefined, { tint: '#dfe3e8' });
    for (const x of [0.42, 1.02]) put(small, metal, rod(0.024, 0.008, 16).rotateX(m), front, s * x, y, 0.003, { tint: '#c9ced6' });
    // a folded step under the corner
    small.add(dusty, pipe([[s * 0.98, 0.97, -0.34], [s * 0.98, 0.62, -0.2], [s * 0.98, 0.58, -0.17], [s * 1.2, 0.58, -0.24], [s * 1.2, 0.62, -0.27], [s * 1.2, 0.97, -0.42]], 0.012, 7, 36), undefined, { tint: '#4b4f57' });
    small.add(dusty, rbox(0.23, 0.012, 0.09, 0.004), [s * 1.09, 0.585, -0.2], { r: [0, s * 0.3, 0], tint: '#7a7f88' });
    put(shell, matt, plaque(roundRect(0.16, 0.13, 0.025), 0.05, 0.012), front, s * 0.27, 1.29, 0.02, { tint: '#c6ccd4' });
    put(small, matt, lathe([[0, 0], [0.047, 0], [0.047, 0.02], [0.04, 0.03], [0, 0.032]], 24).rotateX(m), front, s * 0.27, 1.29, 0.045, { tint: '#2c3037' });
    put(small, metal, rbox(0.018, 0.1, 0.01, 0.003), front, s * 0.27, 1.29, 0.08, { tint: '#aeb6c1' });
  }
  for (let i = 0; i < 3; i++) {
    const y = 1.0 + i * 0.05,
      L = Array.from({ length: 13 }, (_, k) => (k / 12 - 0.5) * 1.5).map((x) => front.at(x, y, 0.024));
    shell.add(matt, pipe(L, 0.016, 8, 30), undefined, { tint: '#8b939e' });
    small.add(dusty, pipe(L.map(([x, yy, z]) => [x, yy - 0.02, z - 0.012]), 0.01, 6, 30), undefined, { tint: '#3b3f47' });
    for (const e of [L[0], L[12]]) shell.add(matt, new THREE.SphereGeometry(0.016, 12, 8), e, { tint: '#8b939e' });
  }
}

// ---------------------------------------------------------------- lettering
await breath();
// one sheet for all of it: the car's number and the small plates every railcar carries
const letters = tex(1024, 512, (x, w, h) => {
  x.clearRect(0, 0, w, h);
  const t = (s, a, b, z, c = '#1c3560', o = {}) => text(x, s, a, b, z, c, { f: HAND, ...o });
  t('101', 250, 128, 190, '#1c3560', { sp: 10 });
  t('自重 28.5 t', 700, 50, 54);
  t('定员 62 人', 700, 122, 54);
  t('载重 6.0 t', 700, 194, 54);
  t('全长 11.5 m', 700, 266, 54);
  t('紧急开门', 160, 330, 62, '#c3232c');
  t('检修 26-8', 160, 420, 56);
  t('当心触电', 440, 330, 56, '#8a5a00');
  t('空气弹簧', 440, 420, 56);
});
const plates = under(
  { color: '#fff', roughness: 0.4, transparent: true, depthWrite: false },
  {
    id: 'plates',
    own: { dT: { value: letters } },
    head: 'uniform sampler2D dT;',
    map: '{vec4 d=texture2D(dT,vLp.xy);diffuseColor=vec4(d.rgb/max(d.a,.01)*vTint.rgb,d.a*.95);}',
  },
);
plates.polygonOffset = true;
plates.polygonOffsetFactor = -2;
{
  const word = (map, z, y, w, h, uv, s = 1) => {
    const q = [[z - w / 2, y - h / 2], [z + w / 2, y - h / 2], [z + w / 2, y + h / 2], [z - w / 2, y + h / 2]];
    small.add(plates, sheet(map, q, { off: 0.0012, h: 0.1, uv: s > 0 ? uv : [uv[2], uv[1], uv[0], uv[3]] }), undefined, own);
  };
  word(front, 0, 1.285, 0.28, 0.14, [0.02, 0.5, 0.47, 1]);
  for (const s of [1, -1]) {
    const S = side(s);
    // seen from outside, the right side runs from right to left
    word(S, -3.34, 1.98 - 0.52, 0.3, 0.15, [0.02, 0.5, 0.47, 1], -s);
    word(S, -10.72, 1.44, 0.34, 0.24, [0.5, 0.4, 0.88, 1], -s);
    word(S, -10.2, 1.9 - 0.42, 0.14, 0.05, [0.02, 0.28, 0.3, 0.44], -s);
    word(S, -5.75, 1.44, 0.14, 0.05, [0.02, 0.1, 0.3, 0.26], -s);
  }
}
// the display: rows of amber diodes behind the glass
{
  // The name is set diode by diode: strokes three wide, capitals twenty-two high, a tail that goes six below the line.
  // A letter is its first row, then its rows from there down, each with how often it is repeated.
  const WORD = {
      A: [0, '....#####....', 3, '...###.###...', 4, '..###...###..', 4, '.###.....###.', 2, '.###########.', 3, '.###.....###.', 2, '###.......###', 4],
      n: [6, '###.####..', 1, '#########.', 1, '##########', 1, '####..####', 1, '###....###', 12],
      i: [0, '...', 1, '###', 3, '...', 2, '###', 16],
      m: [6, '###.###...###..', 1, '########.#####.', 1, '###############', 1, '####..####..###', 1, '###...###...###', 12],
      e: [6, '..######..', 1, '.########.', 1, '####..####', 1, '###....###', 4, '##########', 2, '###.......', 3, '###....###', 1, '####..####', 1, '.########.', 1, '..######..', 1],
      u: [6, '###....###', 12, '####..####', 1, '##########', 1, '.#########', 1, '..####.###', 1],
      t: [2, '.###...', 4, '#######', 2, '.###...', 11, '.####..', 1, '.######', 1, '..#####', 1],
      o: [6, '..######..', 1, '.########.', 1, '####..####', 1, '###....###', 10, '####..####', 1, '.########.', 1, '..######..', 1],
      p: [6, '###.####..', 1, '#########.', 1, '####..####', 1, '###....###', 10, '####..####', 1, '#########.', 1, '###.####..', 1, '###.......', 6],
      l: [0, '###', 22],
      ' ': [0, '..', 1],
    },
    NX = 176,
    NY = 38,
    dots = tex(NX, NY, (x, w, h) => {
      x.fillStyle = '#000';
      x.fillRect(0, 0, w, h);
      x.fillStyle = '#fff';
      const name = [...'Anime Autopilot'];
      let u = Math.round((w - name.reduce((a, c) => a + WORD[c][1].length, 0) - 3 * (name.length - 1)) / 2);
      for (const c of name) {
        let [y, ...rows] = WORD[c];
        for (y += 5; rows.length; ) {
          const [row, n] = rows.splice(0, 2);
          [...row].forEach((q, i) => q === '#' && x.fillRect(u + i, y, 1, n));
          y += n;
        }
        u += WORD[c][1].length + 3;
      }
    });
  dots.magFilter = THREE.NearestFilter;
  dots.generateMipmaps = true;
  const led = under(
    { color: '#07080b', roughness: 0.55 },
    {
      id: 'led',
      own: { dT: { value: dots } },
      head: 'uniform sampler2D dT;',
      map: `{vec2 g=vLp.xy*vec2(${NX}.,${NY}.),f=fract(g)-.5;float w=max(fwidth(g.x),fwidth(g.y)),on=smoothstep(.30,.62,texture2D(dT,vLp.xy).r),d=mix(smoothstep(.40,.26,length(f)),.40,smoothstep(.35,.9,w));
      totalEmissiveRadiance=vec3(1.,.50,.065)*on*d*7.5+vec3(.10,.055,.02)*d*.25;}`,
    },
  );
  const flat = across(-0.36);
  shell.add(led, sheet(flat, frame(-0.6, 0.6, 3.225, 3.485, 0.004), { h: 1, uv: [0, 0, 1, 1] }), undefined, own);
  shell.add(matt, rbox(1.3, 0.32, 0.1, 0.01), [0, 3.35, -0.43], { tint: '#15171b' });
}

// ---------------------------------------------------------------- the cab, and the room behind it
await breath();
const inside = new Bag();
{
  const m = Math.PI / 2;
  inside.add(room, rbox(2.62, 0.05, LEN - 0.75, 0.004), [0, FLOOR - 0.03, -LEN / 2 - 0.36], { tint: '#6d7a86' });
  inside.add(room, rbox(2.56, 0.03, LEN - 1.0, 0.004), [0, 3.36, -LEN / 2 - 0.48], { tint: '#e4e1d8' });
  // ---- the desk: a hood over two screens, a row of dials, the lever nobody has to touch
  inside.add(room, prism(soft([[-0.42, 1.38], [-0.95, 1.38], [-0.95, 1.98], [-0.86, 2.1], [-0.6, 2.2], [-0.42, 2.2]], 0.03), 2.1, 0.02), [0, 0, 0], { tint: '#3c434e' });
  inside.add(room, prism(soft([[-0.4, 2.19], [-0.7, 2.19], [-0.76, 2.36], [-0.4, 2.27]], 0.025), 1.7, 0.015), [0, 0, 0], { tint: '#22262d' });
  for (const [x, c] of [[-0.62, '#4fb8ff'], [-0.24, '#7fe3b0'], [0.42, '#4fb8ff']]) {
    inside.add(room, plaque(roundRect(0.31, 0.2, 0.012), 0.03, 0.006), [x, 2.24, -0.79], { r: [-0.35, Math.PI, 0], tint: '#14161a' });
    inside.add(glow, plaque(roundRect(0.27, 0.16, 0.006), 0.01, 0.002), [x, 2.245, -0.806], { r: [-0.35, Math.PI, 0], tint: c });
  }
  for (let i = 0; i < 4; i++) {
    inside.add(chrome, lathe([[0, 0], [0.048, 0], [0.052, 0.012], [0.046, 0.016]], 24), [0.14 + (i - 1.5) * 0.11, 2.12, -0.84], { r: [-0.4, 0, 0], tint: '#cfd5dc' });
    inside.add(glow, lathe([[0.044, 0], [0, 0.001]], 20), [0.14 + (i - 1.5) * 0.11, 2.128, -0.843], { r: [-0.4, 0, 0], tint: '#f3efe0' });
  }
  inside.add(metal, rod(0.014, 0.2, 10), [0.78, 2.2, -0.8], { r: [-0.3, 0, 0], tint: '#c9ced6' });
  inside.add(room, new THREE.SphereGeometry(0.03, 14, 10), [0.78, 2.3, -0.83], { tint: '#b3202a' });
  // a seat for whoever looks in on it
  inside.add(room, plaque(roundRect(0.46, 0.62, 0.09), 0.1, 0.04), [0.5, 2.18, -1.16], { r: [0.1, 0, 0], tint: '#2d5e96' });
  inside.add(room, plaque(roundRect(0.28, 0.16, 0.06), 0.09, 0.035), [0.5, 2.58, -1.19], { r: [0.1, 0, 0], tint: '#2d5e96' });
  // sun blinds, half drawn
  for (const s of [-1, 1]) {
    inside.add(room, rbox(0.84, 0.17, 0.004, 0.001), [s * 0.47, 3.06, -0.42], { r: [-0.2, 0, 0], tint: '#35507a' });
    inside.add(metal, rod(0.013, 0.86, 10).rotateZ(m), [s * 0.47, 2.972, -0.402], { tint: '#c9ced6' });
  }
  // ---- the partition: two windows and a door with one
  const P = across(-1.29);
  const holes = [frame(-1.1, -0.42, 2.15, 3.1, 0.05), frame(-0.26, 0.3, 2.15, 3.1, 0.05), frame(0.46, 1.1, 2.15, 3.1, 0.05)],
    plate = [[-1.27, FLOOR], [1.27, FLOOR], [1.24, 3.36], [-1.24, 3.36]];
  inside.add(room, sheet(P, plate, { holes, h: 2 }), undefined, { ...own, tint: '#cfd3d2' });
  inside.add(room, sheet(P, plate, { holes, h: 2, off: -0.03, back: 1 }), undefined, { ...own, tint: '#d9d5ca' });
  for (const q of holes) {
    inside.add(metal, rim(P, q, [[0.018, 0], [0.018, 0.006], [0, 0.006], [0, -0.03]]), undefined, { ...own, tint: '#c3cad4' });
    inside.add(glass, sheet(P, q, { off: -0.012, h: 2 }), undefined, { ...own, tint: new THREE.Color(0.9, 0.94, 0.94), worn: 0.6 });
  }
  // ---- lamps in the ceiling
  for (const s of [-1, 1]) {
    inside.add(glow, rbox(0.17, 0.03, LEN - 2.4, 0.012), [s * 0.52, 3.335, -LEN / 2 - 0.65], { tint: '#fff6e2' });
    inside.add(metal, rbox(0.24, 0.022, LEN - 2.3, 0.006), [s * 0.52, 3.345, -LEN / 2 - 0.65], { tint: '#d8dbe0' });
    // the luggage rack: three rails on brackets
    for (let i = 0; i < 3; i++) inside.add(metal, rod(0.009, 4.1, 8).rotateX(m), [s * (1.2 - i * 0.09), 3.19 - i * 0.012, -5.75], { tint: '#d5dae1' });
    // ---- seats in pairs, blue moquette with white covers on the heads
    for (let i = 0; i < 5; i++) {
      const z = -3.95 - i * 0.9;
      for (const x of [0.52, 0.97]) {
        inside.add(room, plaque(roundRect(0.42, 0.72, 0.08), 0.12, 0.045), [s * x, 2.12, z], { r: [-0.16, 0, 0], tint: i % 2 ? '#2f74b8' : '#2c6cae' });
        inside.add(room, plaque(roundRect(0.36, 0.2, 0.06), 0.128, 0.05), [s * x, 2.4, z - 0.046], { r: [-0.16, 0, 0], tint: '#eef0f2' });
        inside.add(room, rbox(0.42, 0.13, 0.44, 0.045), [s * x, 1.78, z + 0.22], { tint: '#2f74b8' });
      }
      inside.add(metal, pipe([[s * 0.3, 1.95, z + 0.4], [s * 0.3, 2.02, z + 0.36], [s * 0.3, 2.02, z + 0.02]], 0.013, 7, 14), undefined, { tint: '#c9ced6' });
      inside.add(metal, pipe([[s * 0.34, 2.38, z - 0.03], [s * 0.3, 2.46, z - 0.05], [s * 0.36, 2.52, z - 0.06]], 0.011, 7, 12), undefined, { tint: '#d5dae1' });
      inside.add(room, rbox(0.8, 0.28, 0.06, 0.01), [s * 0.75, 1.52, z + 0.2], { tint: '#59626e' });
    }
    // ---- poles by the doors, rails overhead, and the straps
    for (const z of DOORS) for (const e of [-0.72, 0.72]) inside.add(metal, rod(0.017, 1.98, 12), [s * 0.95, FLOOR + 0.99, z + e], { tint: '#dfe3e8' });
    inside.add(metal, rod(0.014, LEN - 2.8, 10).rotateX(m), [s * 0.42, 3.22, -LEN / 2 - 0.6], { tint: '#dfe3e8' });
    if (fine)
      for (let i = 0; i < 26; i++) {
        const z = -1.75 - i * 0.345,
          a = 0.05 * Math.sin(i * 2.3);
        inside.add(room, rbox(0.022, 0.17, 0.005, 0.002), [s * 0.42, 3.13, z + a * 0.08], { r: [a, 0, 0], tint: '#e8e4d8' });
        inside.add(room, new THREE.TorusGeometry(0.052, 0.0085, 7, 18), [s * 0.42, 2.99, z + a * 0.2], { r: [a, 0, 0], tint: '#f2f3f4' });
      }
  }
  // the wall at the back
  inside.add(room, sheet(across(end + 0.05), [[-1.27, FLOOR], [1.27, FLOOR], [1.24, 3.36], [-1.24, 3.36]], { holes: [frame(-0.45, 0.45, FLOOR + 0.001, 3.2, 0.04)], h: 2 }), undefined, { ...own, tint: '#d9d5ca' });
}

// ---------------------------------------------------------------- the roof
await breath();
{
  const grey = '#aab2bb',
    m = Math.PI / 2,
    // how high the roof is at x
    topY = (x) => {
      const i = half.findIndex(([a, b]) => b > 3.6 && a <= x),
        [a, b] = half[i - 1],
        [c, d] = half[i];
      return b + ((d - b) * (a - x)) / (a - c);
    };
  // two air conditioners: a hood with louvres along its sides and two fans in its top
  for (const z of [-3.7, -7.8]) {
    shell.add(matt, rbox(1.62, 0.26, 2.1, 0.07), [0, 4.11, z], { tint: '#c9ced4' });
    shell.add(matt, rbox(1.72, 0.05, 2.2, 0.012), [0, 3.99, z], { tint: '#8d959f' });
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) small.add(matt, rbox(0.024, 0.012, 1.6, 0.003), [s * 0.812, 4.04 + i * 0.027, z], { r: [0, 0, s * 0.5], tint: '#7c848e' });
      for (let i = 0; i < 5; i++) small.add(metal, rod(0.009, 0.012, 8).rotateZ(m), [s * 0.814, 4.205, z - 0.92 + i * 0.46], { tint: '#aeb6c1' });
      small.add(matt, new THREE.TorusGeometry(0.33, 0.018, 8, 36), [0, 4.245, z + s * 0.5], { r: [m, 0, 0], tint: grey });
      for (let i = 1; i < 5; i++) small.add(metal, new THREE.TorusGeometry(i * 0.066, 0.004, 5, 30), [0, 4.25, z + s * 0.5], { r: [m, 0, 0], tint: '#9aa2ad' });
      for (let i = 0; i < 4; i++) small.add(metal, rbox(0.64, 0.005, 0.008, 0.002), [0, 4.252, z + s * 0.5], { r: [0, (i * Math.PI) / 4, 0], tint: '#9aa2ad' });
    }
  }
  // the exhaust: two stacks with caps, black at the mouth
  for (const s of [-1, 1]) {
    shell.add(dusty, lathe([[0.075, 0], [0.075, 0.26], [0.082, 0.27], [0.082, 0.29], [0.07, 0.29], [0.066, 0.1]], 22), [s * 0.2, 3.98, -5.75], { tint: '#5a5550' });
    shell.add(dusty, rbox(0.62, 0.05, 0.34, 0.01), [0, 4.03, -5.75], { tint: '#7c7670' });
  }
  // horns, an aerial, a flat antenna for the pilot that is not there, a conduit and the boards to walk on
  for (const s of [-1, 1]) {
    small.add(metal, lathe([[0.012, 0], [0.013, 0.12], [0.022, 0.22], [0.05, 0.28], [0.052, 0.284], [0.046, 0.28], [0.018, 0.21]], 20).rotateX(m), [s * 0.09 + 0.42, 4.075 - s * 0.012, -1.42], { tint: '#d5dae1' });
    // the boards lie on the roof, in three lengths
    for (let i = 0; i < 3; i++) shell.add(matt, rbox(0.26, 0.014, 2.5, 0.004), [s * 0.9, topY(0.9) + 0.012, -3.1 - i * 2.7], { r: [0, 0, -s * Math.atan((topY(0.8) - topY(1.0)) / 0.2)], tint: '#737a84' });
  }
  small.add(matt, rbox(0.34, 0.05, 0.2, 0.01), [0.42, 4.035, -1.36], { tint: grey });
  small.add(matt, plaque(roundRect(0.34, 0.24, 0.09), 0.07, 0.03).rotateX(-m), [-0.38, 4.055, -1.5], { tint: '#eef0f3' });
  small.add(metal, rod(0.005, 0.62, 8), [-0.38, 4.36, -1.98], { r: [-0.22, 0, 0], tint: '#5b626c' });
  small.add(rubber, lathe([[0, 0], [0.035, 0], [0.03, 0.03], [0.012, 0.06], [0, 0.06]], 16), [-0.38, 4.02, -1.92]);
  small.add(matt, pipe([[0.62, 4.0, -1.7], [0.62, 4.0, -4], [0.62, 4.0, -9.6]], 0.016, 7, 20), undefined, { tint: grey });
}

// ---------------------------------------------------------------- below the floor
await breath();
const below = new Bag();
{
  const m = Math.PI / 2,
    iron = '#4a4a4c',
    dark = '#36373a';
  for (const s of [-1, 1]) below.add(dusty, rbox(0.09, 0.22, LEN - 0.9, 0.01), [s * 1.16, 0.97, -LEN / 2 - 0.2], { tint: iron });
  for (let i = 0; i < 9; i++) below.add(dusty, rbox(2.26, 0.14, 0.07, 0.006), [0, 1.02, -0.8 - i * 1.24], { tint: iron });
  below.add(dusty, rbox(2.3, 0.05, LEN - 0.8, 0.004), [0, 1.13, -LEN / 2 - 0.2], { tint: dark });
  // the headstock the coupler hangs from
  below.add(dusty, rbox(2.2, 0.26, 0.1, 0.012), [0, 0.88, -0.42], { tint: iron });
  // the opening in it, framed, and the buffer behind that takes the push
  for (const [x, y, w, h] of [[0, 0.985, 0.62, 0.035], [0, 0.625, 0.62, 0.035], [-0.292, 0.805, 0.035, 0.33], [0.292, 0.805, 0.035, 0.33]]) below.add(dusty, rbox(w, h, 0.05, 0.008), [x, y, -0.36], { tint: '#5a5754' });
  below.add(rubber, rbox(0.55, 0.32, 0.01, 0.002), [0, 0.805, -0.365]);
  below.add(dusty, rbox(0.3, 0.2, 0.1, 0.02), [0, 0.8, -0.33], { tint: '#4c4a48' });
  // ---- The coupler, cast in one piece: a face that meets another one flat, on its right a tapered tongue, on its left the
  // pocket for the other car's tongue with the half-round lock in it. It hangs on a drawbar that can swing on an upright pin.
  {
    const cast = '#5b5753',
      bright = '#a29a90',
      Y = 0.8,
      wedge = (w0, h0, w1, h1, d) => {
        const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]],
          A = c.map(([x, y]) => new V3((x * w0) / 2, (y * h0) / 2, 0)),
          B = c.map(([x, y]) => new V3((x * w1) / 2, (y * h1) / 2, d)),
          P = [],
          N = [],
          I = [];
        for (const q of [...c.map((_, i) => [A[i], A[(i + 1) % 4], B[(i + 1) % 4], B[i]]), B]) {
          const n = q[1].clone().sub(q[0]).cross(q[2].clone().sub(q[0])).normalize(),
            o = P.length / 3;
          for (const p of q) {
            P.push(p.x, p.y, p.z);
            N.push(n.x, n.y, n.z);
          }
          I.push(o, o + 1, o + 2, o, o + 2, o + 3);
        }
        return geo(P, N, I);
      };
    for (const e of [-1, 1]) below.add(dusty, rbox(0.17, 0.034, 0.24, 0.012), [0, Y + e * 0.074, -0.24], { tint: cast });
    below.add(metal, rod(0.03, 0.26, 16), [0, Y, -0.2], { tint: '#8d8780' });
    below.add(metal, lathe([[0, 0], [0.05, 0], [0.05, 0.026], [0.032, 0.036], [0, 0.036]], 6), [0, Y + 0.092, -0.2], { tint: '#77716b' });
    below.add(metal, rod(0.006, 0.09, 8).rotateZ(m), [0, Y + 0.136, -0.2], { tint: '#a9a49c' });
    below.add(dusty, lathe([[0.056, 0], [0.056, 0.16], [0.075, 0.24], [0.095, 0.27]], 20).rotateX(m), [0, Y, -0.25], { tint: cast });
    // the head, stepped the way a casting is, with ribs where the load goes through
    below.add(dusty, plaque(roundRect(0.22, 0.25, 0.04), 0.1, 0.02), [0, Y, 0.0], { tint: cast });
    below.add(dusty, plaque(roundRect(0.28, 0.31, 0.03), 0.15, 0.016), [0, Y, 0.1], { tint: cast });
    for (const e of [-1, 1]) {
      below.add(dusty, rbox(0.014, 0.33, 0.13, 0.005), [e * 0.075, Y, 0.09], { tint: cast });
      below.add(dusty, rbox(0.3, 0.014, 0.13, 0.005), [0, Y + e * 0.085, 0.09], { tint: cast });
    }
    below.add(metal, plaque(roundRect(0.315, 0.345, 0.022), 0.03, 0.006), [0, Y, 0.19], { tint: '#8b847b' });
    // the tongue, its sides rubbed bright, and the notch the lock turns into
    below.add(metal, wedge(0.118, 0.2, 0.084, 0.15, 0.15), [0.074, Y, 0.204], { tint: bright });
    below.add(rubber, rbox(0.05, 0.014, 0.004, 0.001), [0.074, Y, 0.3545]);
    below.add(dusty, rod(0.03, 0.14, 18), [0.024, Y, 0.268], { tint: '#6f6a64' });
    // the pocket: a dark hole in a bevelled frame, half closed by the lock
    below.add(rubber, plaque(roundRect(0.122, 0.206, 0.012), 0.004, 0.001), [-0.074, Y, 0.2065]);
    for (const [x, y, w, h] of [[-0.074, 0.109, 0.142, 0.012], [-0.074, -0.109, 0.142, 0.012], [-0.141, 0, 0.012, 0.23]]) below.add(metal, rbox(w, h, 0.016, 0.004), [x, Y + y, 0.209], { tint: bright });
    below.add(metal, rod(0.034, 0.198, 20), [-0.026, Y, 0.196], { tint: '#8f877d' });
    // the shaft of the lock comes out on top; the lever on it is what a shunter pulls
    below.add(metal, lathe([[0, 0], [0.036, 0], [0.036, 0.02], [0.022, 0.03], [0.022, 0.05], [0, 0.052]], 6), [-0.026, Y + 0.155, 0.1], { tint: '#8d8780' });
    below.add(matt, pipe([[-0.026, Y + 0.195, 0.1], [-0.12, Y + 0.2, 0.11], [-0.26, Y + 0.185, 0.1], [-0.37, Y + 0.12, 0.06], [-0.4, Y + 0.09, 0.05]], 0.0105, 8, 30), undefined, { tint: '#b4472f' });
    below.add(metal, new THREE.SphereGeometry(0.019, 14, 10), [-0.402, Y + 0.086, 0.05], { tint: '#cfc9c0' });
    // air: two valves in the face with a rubber ring each, piped to the back
    for (const e of [-1, 1]) {
      below.add(metal, lathe([[0.03, 0], [0.03, 0.012], [0.022, 0.017], [0.02, 0.006], [0, 0.005]], 24).rotateX(m), [0, Y + e * 0.14, 0.202], { tint: '#c2a05a' });
      below.add(rubber, lathe([[0.021, 0.008], [0.021, 0.018], [0.015, 0.022], [0.011, 0.016], [0.011, 0.006]], 24).rotateX(m), [0, Y + e * 0.14, 0.202]);
    }
    below.add(dusty, pipe([[0.09, Y + 0.13, 0.03], [0.13, Y + 0.2, -0.04], [0.15, Y + 0.2, -0.2], [0.15, Y + 0.12, -0.4]], 0.014, 8, 28), undefined, { tint: '#77736c' });
    // electricity: a flat box under the head with a hinged lid over its contacts, and two cables that hang in a loop
    below.add(dusty, rbox(0.05, 0.1, 0.05, 0.008), [-0.11, Y - 0.19, 0.08], { tint: cast });
    below.add(dusty, rbox(0.05, 0.1, 0.05, 0.008), [0.11, Y - 0.19, 0.08], { tint: cast });
    below.add(matt, plaque(roundRect(0.36, 0.115, 0.014), 0.16, 0.008), [0, Y - 0.262, 0.09], { tint: '#59626d' });
    below.add(metal, plaque(roundRect(0.344, 0.1, 0.01), 0.012, 0.004), [0, Y - 0.264, 0.186], { r: [-0.05, 0, 0], tint: '#8f969f' });
    below.add(metal, rod(0.0085, 0.33, 10).rotateZ(m), [0, Y - 0.208, 0.186], { tint: '#b0b4ba' });
    for (const e of [-1, 1]) {
      below.add(metal, rod(0.012, 0.014, 14).rotateX(m), [e * 0.14, Y - 0.29, 0.194], { tint: '#c9ced6' });
      below.add(rubber, pipe([[e * 0.12, Y - 0.27, 0.02], [e * 0.15, Y - 0.33, -0.05], [e * 0.2, Y - 0.26, -0.2], [e * 0.21, Y - 0.05, -0.42]], 0.017, 8, 30));
    }
  }
  for (const s of [-1, 1]) {
    below.add(rubber, pipe([[s * 0.27, 1.24, 0.05], [s * 0.31, 1.02, 0.12], [s * 0.34, 0.78, 0.12], [s * 0.36, 0.7, 0.0], [s * 0.34, 0.86, -0.3]], 0.019, 8, 40));
    below.add(rubber, pipe([[s * 0.5, 0.92, -0.32], [s * 0.5, 0.84, -0.08], [s * 0.48, 0.62, 0.0], [s * 0.43, 0.5, 0.03]], 0.021, 8, 28));
    below.add(metal, rod(0.027, 0.05, 12), [s * 0.425, 0.49, 0.032], { r: [0.4, 0, s * 0.5], tint: '#a9aeb6' });
    below.add(metal, lathe([[0.024, 0], [0.034, 0.004], [0.034, 0.022], [0.024, 0.026]], 14), [s * 0.5, 0.9, -0.3], { r: [0.5, 0, 0], tint: '#8d8780' });
    below.add(matt, rbox(0.012, 0.085, 0.022, 0.004), [s * 0.535, 0.9, -0.28], { r: [0.3, 0, 0], tint: s > 0 ? '#d3a52a' : '#b4472f' });
  }
  // ---- the plough: one bent plate with a worn lip, stiffeners behind, bolts along the top
  const plough = {
      at: (x, y, o = 0) => [x, y, -0.1 - 0.12 * x * x + 0.17 * ((0.74 - y) / 0.6) ** 2 + o],
      n: (x, y) => {
        const a = 0.24 * x,
          b = (0.34 * (0.74 - y)) / 0.36,
          l = Math.hypot(a, b, 1);
        return [a / l, b / l, 1 / l];
      },
    },
    edge = soft([[-1.02, 0.15], [1.02, 0.15], [1.16, 0.3], [1.16, 0.7], [0.34, 0.7], [0.26, 0.52], [-0.26, 0.52], [-0.34, 0.7], [-1.16, 0.7], [-1.16, 0.3]], 0.04);
  below.add(matt, sheet(plough, edge, { h: 0.1 }), undefined, { ...own, tint: '#454b54' });
  below.add(matt, rim(plough, edge, [[0, 0], [0.006, -0.004], [0.006, -0.012], [0, -0.016]]), undefined, { ...own, tint: '#6d7580' });
  below.add(matt, sheet(plough, edge, { h: 0.2, off: -0.016, back: 1 }), undefined, { ...own, tint: '#3a3f47' });
  below.add(metal, sheet(plough, soft([[-1.0, 0.152], [1.0, 0.152], [1.06, 0.2], [-1.06, 0.2]], 0.02), { h: 0.1, off: 0.004 }), undefined, { ...own, tint: '#b9b4ae' });
  for (const s of [-1, 1])
    for (let i = 0; i < 4; i++) {
      put(below, metal, lathe([[0, 0], [0.018, 0], [0.018, 0.01], [0, 0.012]], 6).rotateX(m), plough, s * (0.44 + i * 0.2), 0.655, 0.002, { tint: '#8d8a86' });
      if (i < 3) put(below, metal, lathe([[0, 0], [0.015, 0], [0.015, 0.008], [0, 0.01]], 6).rotateX(m), plough, s * (0.2 + i * 0.36), 0.177, 0.006, { tint: '#9d9a95' });
    }
  // ---- what the car lives on: engine, tank, batteries, air
  below.add(dusty, rbox(0.95, 0.5, 1.5, 0.03), [-0.35, 0.74, -5.2], { tint: '#5a564f' });
  for (let i = 0; i < 6; i++) below.add(dusty, rbox(1.0, 0.03, 0.05, 0.006), [-0.35, 0.6 + (i % 2) * 0.2, -4.6 - i * 0.24], { tint: dark });
  for (const [x, y, z, w, h, d, c] of [
    [0.82, 0.72, -4.3, 0.6, 0.46, 0.9, '#5d625f'],
    [0.82, 0.74, -5.45, 0.6, 0.42, 1.1, '#6a675f'],
    [0.84, 0.7, -6.75, 0.56, 0.5, 1.0, '#565b62'],
    [-0.84, 0.72, -6.85, 0.56, 0.46, 1.2, '#5f5b55'],
    [-0.98, 0.78, -4.1, 0.34, 0.34, 0.5, '#4e5257'],
  ]) {
    below.add(dusty, rbox(w, h, d, 0.022), [x, y, z], { tint: c });
    const s = Math.sign(x);
    below.add(dusty, rbox(0.012, h - 0.09, d - 0.09, 0.005), [x + s * (w / 2 + 0.004), y, z], { tint: c });
    for (const e of [-1, 1]) {
      below.add(metal, rbox(0.016, 0.07, 0.022, 0.004), [x + s * (w / 2 + 0.014), y + h * 0.3, z + e * d * 0.34], { tint: '#8c8f94' });
      below.add(dusty, rbox(w * 0.9, 0.03, 0.05, 0.006), [x, y + h / 2 + 0.03, z + e * d * 0.35], { tint: iron });
    }
  }
  for (const z of [-3.35, -7.95])
    for (const s of [-1, 1]) {
      below.add(dusty, lathe([[0, -0.36], [0.07, -0.35], [0.13, -0.3], [0.14, -0.26], [0.14, 0.26], [0.13, 0.3], [0.07, 0.35], [0, 0.36]], 22).rotateX(m), [s * 0.82, 0.78, z], { tint: '#64676c' });
      for (const e of [-0.18, 0.18]) below.add(metal, rod(0.143, 0.024, 22).rotateX(m), [s * 0.82, 0.78, z + e], { tint: '#7b7e84' });
    }
  below.add(dusty, pipe([[0.3, 0.72, -5.6], [0.32, 0.55, -6.6], [0.28, 0.55, -8.2], [0.2, 0.8, -8.6]], 0.055, 10, 40), undefined, { tint: '#6b4a35' });
  for (const [x, y] of [[-0.2, 0.93], [-0.12, 0.93], [0.98, 0.9], [-1.02, 0.9]]) below.add(dusty, pipe([[x, y, -0.6], [x, y, -5], [x, y, -11]], 0.015, 6, 30), undefined, { tint: '#6d6a64' });
}

// ---------------------------------------------------------------- doors
await breath();
// A leaf as it hangs on the right side, measured from the middle of the doorway; the other one is its mirror image, and
// turned round they serve the left side.
const leaf = (k) => {
  const b = new Bag(),
    S = side(1),
    Q = { at: (z, y, o = 0) => S.at(z, y, o - 0.036), n: S.n },
    z0 = 0.012,
    z1 = LEAF + 0.03,
    fit2 = (q) => (k > 0 ? q : q.map(([a, y]) => [-a, y]).reverse()),
    body = fit2([[z0, FLOOR - 0.015], [z1, FLOOR - 0.015], [z1, 3.295], [z0, 3.295]]),
    win = fit2(frame(0.115, 0.515, 2.12, 3.1, 0.06)),
    pan = fit2(frame(0.115, 0.515, 1.47, 1.7, 0.03));
  b.add(coat, sheet(Q, body, { holes: [win, pan], h: 0.16, k: [0.3, 1] }), undefined, own);
  b.add(room, sheet(Q, body, { holes: [win], h: 0.3, k: [0.3, 1], off: -0.03, back: 1 }), undefined, { ...own, tint: '#d3d6d8' });
  // the pressed panel: a dished field with a round shoulder
  b.add(coat, rim(Q, pan, [[0, 0], [-0.004, -0.0012], [-0.008, -0.005], [-0.012, -0.008], [-0.018, -0.009]]), undefined, own);
  b.add(coat, sheet(Q, grown(pan, -0.018), { off: -0.009, h: 0.2 }), undefined, own);
  b.add(rubber, rim(Q, win, [[0.016, 0], [0.015, 0.005], [0.006, 0.008], [-0.006, 0.006], [-0.012, 0.001], [-0.013, -0.012]]), undefined, own);
  b.add(glass, sheet(Q, grown(win, -0.01), { off: -0.004, h: 0.5 }), undefined, { ...own, tint: new THREE.Color(...PANE), worn: 1 });
  b.add(rubber, rim(Q, win, [[-0.012, -0.012], [0, -0.031]], { flip: 1 }), undefined, own);
  // the soft edge where the leaves meet, and the edge seen when they stand open
  for (const [y, h] of [[2.33, 1.92]]) {
    const [x] = Q.at(0, y, -0.015);
    b.add(rubber, rbox(0.036, h, 0.024, 0.009), [x - 0.004, y, k * 0.011]);
    b.add(rubber, rbox(0.012, h, 0.03, 0.004), [x + 0.012, y, k * 0.02]);
  }
  // a finger recess with a lip of steel
  const hs = fit2(frame(0.05, 0.085, 1.88, 2.06, 0.014));
  b.add(metal, rim(Q, hs, [[0.006, 0], [0.005, 0.003], [0, 0.003], [-0.003, -0.006]]), undefined, { ...own, tint: '#ccd2da' });
  b.add(rubber, sheet(Q, hs, { off: 0.0006, h: 1 }), undefined, own);
  return b;
};

// ---------------------------------------------------------------- bogies and wheels
await breath();
const bogie = new Bag(),
  wheels = new Bag();
{
  const m = Math.PI / 2,
    iron = '#4d4b49';
  for (const s of [-1, 1]) {
    // the side frame: deep in the middle, lifted over the axle boxes
    const F = [[-1.24, 0.5], [-1.24, 0.6], [-0.62, 0.62], [-0.42, 0.56], [0.42, 0.56], [0.62, 0.62], [1.24, 0.6], [1.24, 0.5], [0.66, 0.46], [0.4, 0.3], [-0.4, 0.3], [-0.66, 0.46]].reverse();
    bogie.add(dusty, prism(soft(F, 0.05), 0.13, 0.014), [s * 0.99, 0, 0], { tint: iron });
    // the air spring the body rides on
    bogie.add(rubber, lathe([[0.1, 0.56], [0.2, 0.585], [0.235, 0.64], [0.235, 0.7], [0.2, 0.755], [0.12, 0.775]], 26), [s * 0.95, 0, 0]);
    bogie.add(metal, rod(0.19, 0.03, 26), [s * 0.95, 0.785, 0], { tint: '#6f7176' });
    // a damper on the slant, and one lying along the car
    bogie.add(dusty, rod(0.032, 0.3, 14), [s * 1.1, 0.62, 0.34], { r: [0.7, 0, 0], tint: '#6e7378' });
    bogie.add(metal, rod(0.018, 0.5, 12), [s * 1.1, 0.64, 0.34], { r: [0.7, 0, 0], tint: '#a9aeb6' });
    for (const e of [-1, 1]) {
      const z = e * AXLE;
      // axle box, its cover with four bolts, and the coils either side of it
      bogie.add(dusty, rbox(0.17, 0.25, 0.27, 0.03), [s * 0.99, WHEEL, z], { tint: '#5a5651' });
      bogie.add(dusty, rod(0.095, 0.05, 22).rotateZ(m), [s * 1.09, WHEEL, z], { tint: '#6b665f' });
      for (let i = 0; i < 4; i++) bogie.add(metal, rod(0.012, 0.02, 6).rotateZ(m), [s * 1.118, WHEEL + 0.066 * Math.sin(m * i + 0.78), z + 0.066 * Math.cos(m * i + 0.78)], { tint: '#8d8a86' });
      if (fine)
        for (const f of [-0.19, 0.19]) {
          const c = Array.from({ length: 41 }, (_, i) => [Math.cos(i * 0.785) * 0.055, 0.31 + (i / 40) * 0.2, Math.sin(i * 0.785) * 0.055]);
          bogie.add(dusty, pipe(c, 0.011, 6, 90), [s * 0.99, 0, z + f], { tint: '#77736c' });
          bogie.add(dusty, rod(0.07, 0.02, 16), [s * 0.99, 0.3, z + f], { tint: iron });
        }
      // brake gear, and the pipe that puts sand under the wheel
      bogie.add(dusty, rbox(0.1, 0.2, 0.09, 0.02), [s * 0.76, 0.42, z - e * 0.46], { tint: '#4c4640' });
      bogie.add(dusty, pipe([[s * 1.02, 0.7, z + e * 0.44], [s * 0.86, 0.4, z + e * 0.5], [s * 0.74, 0.1, z + e * 0.42]], 0.014, 6, 16), undefined, { tint: '#6d6a64' });
    }
  }
  bogie.add(dusty, rbox(2.0, 0.17, 0.34, 0.03), [0, 0.5, 0], { tint: iron });
  for (const e of [-1, 1]) bogie.add(dusty, rod(0.06, 1.9, 14).rotateZ(m), [0, 0.54, e * 0.36], { tint: iron });
  // a pair of wheels: bright where it runs, brown everywhere else, a disc for the brake
  const tyre = [[0.355, -0.068], [0.412, -0.062], [0.414, -0.05], [0.402, -0.038], [WHEEL + 0.004, -0.032]],
    tread = [[WHEEL + 0.004, -0.032], [WHEEL, 0.0], [WHEEL - 0.004, 0.05], [WHEEL - 0.008, 0.062]],
    web = [[WHEEL - 0.008, 0.062], [0.33, 0.064], [0.31, 0.03], [0.15, 0.012], [0.12, 0.05], [0, 0.052]],
    back = [[0, -0.07], [0.12, -0.07], [0.15, -0.03], [0.31, -0.02], [0.33, -0.066], [0.355, -0.068]];
  for (const s of [-1, 1]) {
    const o = { r: [0, 0, -s * m] },
      p = [s * 0.735, 0, 0],
      k = fine ? 48 : 24;
    wheels.add(worn, lathe(tread, k), p, { ...o, tint: '#d8d4ce' });
    wheels.add(dusty, lathe(tyre, k), p, { ...o, tint: '#7b6a5e' });
    wheels.add(dusty, lathe(web, k), p, { ...o, tint: '#6d5545' });
    wheels.add(dusty, lathe(back, k), p, { ...o, tint: '#6d5545' });
    wheels.add(worn, lathe([[0.17, 0], [0.29, 0], [0.29, 0.03], [0.17, 0.03]], k), [s * 0.4, 0, 0], { ...o, tint: '#b7a89c' });
  }
  wheels.add(dusty, rod(0.075, 2.1, 18).rotateZ(m), [0, 0, 0], { tint: '#6d5545' });
}

// ---------------------------------------------------------------- the copies
await breath();
// Two cars, sixteen leaves, four bogies, eight axles, all in one rig. The far car comes first, so that it is seen through
// the glass of the near one.
const rig = new Rig(),
  places = (n) =>
    Array.from({ length: n }, () => {
      const o = new THREE.Object3D();
      o.parent = train;
      return o;
    }),
  copies = (at, ...bags) => {
    for (const [b, o] of bags) rig.copy(b, [...at].reverse(), o);
    return at;
  };
export const sets = {
  car: copies(places(2), [shell], [below], [small, { low: 1, cast: 0 }], [inside, { low: 1, cast: +fine }]),
  fore: copies(places(8), [leaf(1)]),
  aft: copies(places(8), [leaf(-1)]),
  bogie: copies(places(4), [bogie]),
  wheels: copies(places(8), [wheels]),
};
for (const q of rig.done(train).get(glass)) if (q) q.renderOrder = 2;
export const setAll = (set, i, m) => set[i].matrixWorld.copy(m);
