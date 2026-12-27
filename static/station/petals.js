// Every petal that has let go: in the air, on the water, on the stone, and past the lens.
import * as M from './main.js';
import { GLN, glsl } from './kit.js';
import { WIND, blowing, breeze } from './wind.js';
import { petal, withNormals, merge } from './trees.js';
const { THREE, scene, tex, time, rnd, rr, ss, LV, at, F, LW, VX, LH, OY, PX0, SUN, QL, dry, rings } = M;
const tick = window.__tick,
  phone = QL.name === 'phone';
// they keep off whatever is printed: signs.js has marked those pixels with a 1
const CLEAR = { stencilWrite: true, stencilRef: 1, stencilFunc: GLN.NOTEQUAL };
// a single petal, lying on its back with its middle at the origin, one long
const single = (nu, nv, open) => {
  const g = withNormals(petal(0, open, nu, nv, 1));
  for (let i = 1; i < g.p.length; i += 3) g.p[i] -= 0.52;
  let z = 0;
  for (let i = 2; i < g.p.length; i += 3) z += g.p[i];
  z /= g.p.length / 3;
  for (let i = 2; i < g.p.length; i += 3) g.p[i] -= z;
  return merge([g]);
};
const cloud = (geo, list, mat, order) => {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geo.index;
  for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
  g.setAttribute('a', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((l) => l[0])), 4));
  g.setAttribute('b', new THREE.InstancedBufferAttribute(new Float32Array(list.flatMap((l) => l[1])), 4));
  g.instanceCount = list.length;
  const q = new THREE.Mesh(g, mat);
  q.frustumCulled = false;
  q.renderOrder = order;
  scene.add(q);
  return q;
};
const ROT = `mat3 R(vec3 k,float r){float s=sin(r),c=cos(r),q=1.-c;return mat3(q*k.x*k.x+c,q*k.x*k.y+k.z*s,q*k.z*k.x-k.y*s,q*k.x*k.y-k.z*s,q*k.y*k.y+c,q*k.y*k.z+k.x*s,q*k.z*k.x+k.y*s,q*k.y*k.z-k.x*s,q*k.z*k.z+c);}`,
  // light falls on a petal, and a good part of it comes out on the other side
  LIT = `varying vec3 N,C;varying float sun,fade;varying vec3 gU,gD;const vec3 S=vec3(${SUN.toArray()
    .map((v) => v.toFixed(4))
    .join()});
  vec3 lit(){vec3 n=normalize(N)*(gl_FrontFacing?1.:-1.);float l=dot(n,S);
    // it is thin: even edge on to the sun it glows, and what falls on its back shows on its face
    return C*vec3(1.34,1.20,1.10)*smoothstep(-.35,.9,l)*sun+C*mix(gD,gU,.5+.32*n.y)*vec3(1.,.88,.94)+C*vec3(.86,.50,.62)*smoothstep(.35,-.8,l)*sun;}`,
  SHADE = Object.fromEntries(['shA', 'shB', 'shMA', 'shMB', 'shK', 'uGI', 'uVeil'].map((k) => [k, M.shared[k]]));

// ---------------------------------------------------------------- in the air
{
  const n = phone ? 260 : LW > 1700 ? 620 : 420,
    m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      ...CLEAR,
      uniforms: { ...blowing, ...SHADE, ax: { value: VX / LW }, hk: { value: LH / 900 } },
      vertexShader: `precision highp sampler2DShadow;attribute vec3 col;attribute vec4 a,b;varying vec3 N,C;varying float sun,fade;varying vec3 gU,gD;uniform float ax,hk;${ROT}${WIND}${glsl.look}${glsl.bounce}
        void main(){float d=mix(4.4,36.,pow(a.z,1.2)),wide=d*1.63,life=mix(9.,17.,b.x),ph=fract(t/life+a.w);
          float y=mix(d*.52*hk+3.8,-.02,ph+.05*sin(ph*19.+a.x*6.)),x=mix(-wide*ax*1.55,wide*(1.-ax)*1.9,fract(a.x+ph*.42+t*.004)),z=-d;
          // a falling petal rocks from side to side: it slides along its own slope, stalls, and slides back
          float w=mix(1.5,2.9,b.y),q=t*w+a.y*40.,rock=sin(q)*.95;vec3 at=vec3(x,y,z);
          at+=vec3(sin(q+1.57)*.16,-abs(cos(q))*.05,cos(t*.8+a.y*30.)*.5)+wind(at*.4,.55);
          // some of them spin instead
          vec3 k=normalize(vec3(b.y-.5,b.z-.3,b.w-.5)+.001);float spin=step(.62,b.z);
          mat3 r=mix(1.,0.,spin)*(R(vec3(0.,0.,1.),rock)*R(vec3(1.,0.,0.),-1.2+.5*sin(q*.5))*R(vec3(0.,0.,1.),a.x*40.+t*.3))+spin*(R(k,t*mix(2.2,4.4,b.x)+a.x*40.));
          vec3 v=r*(position*mix(.062,.105,b.w));N=r*normal;C=col*mix(.96,1.04,b.x);sun=sunlit(at+SUND*.05,SUND);around(at);gU=falls(vec3(0.,1.,0.));gD=falls(vec3(0.,-1.,0.));
          // one that drifts right before the eye would be a pink cloud
          v*=smoothstep(.7,2.6,distance(at,cameraPosition));
          gl_Position=projectionMatrix*viewMatrix*vec4(at+v,1.);}`,
      fragmentShader: `${LIT}void main(){gl_FragColor=vec4(lit()*vec3(.72,.62,.67),1.);}`,
    });
  cloud(
    single(4, 5, 0.35),
    Array.from({ length: n }, () => [
      [rnd(), rnd(), rnd(), rnd()],
      [rnd(), rnd(), rnd(), rnd()],
    ]),
    m,
    2,
  );
  M.fits.push((L) => {
    m.uniforms.ax.value = L.VX / L.LW;
    m.uniforms.hk.value = L.LH / 900;
  });
}

// ---------------------------------------------------------------- on the water, and where the wind has swept them on the stone
{
  const list = [],
    n = phone ? 2400 : 5200,
    // they gather in streaks and eddies
    nz = (x, z) => 0.5 + 0.25 * Math.sin(x * 0.8 + Math.sin(z * 0.5) * 2) + 0.25 * Math.sin(z * 0.9 - x * 0.45 + Math.sin(x * 0.6) * 1.7);
  for (let guard = 0; list.length < n && guard < 2e5; guard++) {
    const d = 3.2 + Math.pow(rnd(), 1.9) * 62,
      x = rr(-1, 0.75) * (d * 1.35 + 2) * (LW > 1700 ? 1 : 0.72),
      z = -d;
    if (dry(x, z) || nz(x, z) + rr(-0.22, 0.22) < 0.66) continue;
    list.push([
      [x, 0.012, z, rr(0.062, 0.105)],
      [rnd() * 6.28, rr(-0.12, 0.12), rnd(), 1],
    ]);
  }
  for (let i = 0; i < 2300; i++) {
    const top = rnd() < 0.72,
      z = top ? -11.3 - Math.pow(rnd(), 1.4) * 22 : rr(-7.9, -10.8),
      x = top ? rr(PX0 + 0.3, 9) : rr(M.Q2 + 0.3, 5.4),
      near = top ? ss(-16, -11, z) * 0.3 + ss(1.5, 7, x) * 0.6 : 0.3 + 0.7 * ss(-9.4, -10.8, z);
    if (rnd() < 0.18 + near)
      list.push([
        [x, LV[top ? 2 : 1] + 0.012, z, rr(0.062, 0.105)],
        [rnd() * 6.28, rr(-0.5, 0.5) * rnd(), rnd(), 0],
      ]);
  }
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    uniforms: { t: time, ...SHADE },
    vertexShader: `precision highp sampler2DShadow;attribute vec3 col;attribute vec4 a,b;varying vec3 N,C;varying float sun,fade;varying vec3 gU,gD;uniform float t;${glsl.look}${glsl.bounce}
      void main(){float r=b.x+b.w*sin(t*.25+b.z*9.)*.5,s=sin(r),c=cos(r),k=sin(b.y),j=cos(b.y);
        // on its back, a little askew
        mat3 q=mat3(c,0.,s,-s,0.,c,0.,1.,0.);q=q*mat3(j,0.,-k,0.,1.,0.,k,0.,j);
        vec3 p=a.xyz;p.xz+=b.w*vec2(sin(t*.21+a.z*.7)*.16+sin(t*.5+a.x*1.3+a.z)*.05,cos(t*.17+a.x*.6)*.14);p.y+=b.w*.008*sin(t*1.3+a.x*2.+a.z);
        vec3 v=q*position*a.w;N=q*normal;if(N.y<0.)N=-N;C=col*mix(vec3(.90,.70,.80),vec3(1.,.88,.94),b.z);sun=sunlit(p+vec3(0.,.02,0.),SUND);around(p+vec3(0.,.2,0.));gU=falls(vec3(0.,1.,0.));gD=gU;
        gl_Position=projectionMatrix*viewMatrix*vec4(p+v+vec3(0.,abs(k)*a.w*.4,0.),1.);}`,
    fragmentShader: `${LIT}void main(){gl_FragColor=vec4(lit(),1.);}`,
  });
  // seen from above only: whichever way the triangle is wound, the light is that of its upper side
  m.fragmentShader = m.fragmentShader.replace('(gl_FrontFacing?1.:-1.)', '1.').replace('vec4(lit(),1.)', 'vec4(lit()*vec3(.66,.61,.64),1.)');
  // close to the lens a petal has to have a round rim
  const close = (l) => l[0][2] > (phone ? -7 : -13);
  cloud(single(4, 6, 0.18), list.filter(close), m, 3);
  cloud(single(2, 3, 0.18), list.filter((l) => !close(l)), m, 3);
}

// ---------------------------------------------------------------- the ones you can follow
// Each comes down in sight, touches the water, and the water answers with a ring; then it floats off with the others.
{
  const n = phone ? 3 : 6,
    geo = single(6, 7, 0.4),
    m = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      ...CLEAR,
      uniforms: { ...SHADE },
      vertexShader: `precision highp sampler2DShadow;attribute vec3 col;varying vec3 N,C;varying float sun,fade;varying vec3 gU,gD;${glsl.look}${glsl.bounce}
        void main(){vec4 p=modelMatrix*vec4(position,1.);N=mat3(modelMatrix)*normal;C=col;sun=sunlit(p.xyz+SUND*.04,SUND);around(p.xyz);gU=falls(vec3(0.,1.,0.));gD=falls(vec3(0.,-1.,0.));gl_Position=projectionMatrix*viewMatrix*p;}`,
      fragmentShader: `${LIT}void main(){gl_FragColor=vec4(lit()*vec3(.72,.62,.67),1.);}`,
    }),
    flat = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0)),
    all = Array.from({ length: n }, (_, i) => {
      const q = new THREE.Mesh(geo, m);
      q.frustumCulled = false;
      q.renderOrder = 2;
      q.visible = false;
      scene.add(q);
      return { q, i, wait: 2 + i * 2.7, state: 0, v: new THREE.Vector3(), s: 0.1, w: 2, ph: 0 };
    }),
    set = (o, t) => {
      for (let g = 0; g < 40; g++) {
        const z = rr(-9.5, -4.6),
          x = rr(-1.5, 0.95) * -z * 0.62;
        if (dry(x, z)) continue;
        // it drifts to the right as it falls, so it starts further left
        o.q.position.set(x - 1.3, 3.1 - z * 0.12, z - 0.4);
        o.state = 1;
        o.s = rr(0.075, 0.105);
        o.w = rr(2.1, 3.1);
        o.ph = rnd() * 6;
        o.t0 = t;
        o.q.visible = true;
        return;
      }
      o.wait = t + 2;
    };
  let last = time.value;
  tick.push((t) => {
    const d = Math.max(0, Math.min(0.1, t - last));
    last = t;
    for (const o of all) {
      const p = o.q.position,
        a = breeze.value * o.w + o.ph;
      if (o.state === 0) {
        if (t > o.wait) set(o, t);
      } else if (o.state === 1) {
        // rocking: quick across the middle of each swing, slow and almost level at its ends
        p.x += (0.17 + Math.cos(a) * 0.42) * d;
        p.y -= (0.34 + 0.34 * Math.abs(Math.cos(a))) * d;
        p.z += (0.05 + 0.12 * Math.sin(a * 0.5)) * d;
        o.q.rotation.set(-1.25 + 0.45 * Math.sin(a * 0.5), Math.sin(a) * 0.55, o.ph + t * 0.35, 'YXZ');
        o.q.scale.setScalar(o.s * Math.min(1, (t - o.t0) * 2));
        if (p.y < 0.03) {
          if (dry(p.x, p.z)) {
            o.state = 0;
            o.wait = t + 1;
            o.q.visible = false;
            continue;
          }
          p.y = 0.014;
          o.state = 2;
          o.t0 = t;
          rings[o.i].set(p.x, p.z, t, 0.42);
        }
      } else {
        const u = t - o.t0;
        o.q.quaternion.slerp(flat, Math.min(1, d * 7));
        p.x += 0.035 * d;
        p.z += 0.012 * d;
        p.y = 0.014 + 0.012 * Math.exp(-u * 1.6) * Math.cos(u * 9);
        // when nobody looks any more it is let go
        if (u > 15) o.q.scale.setScalar(o.s * Math.max(0.001, 1 - (u - 15) / 2));
        if (u > 17) {
          o.state = 0;
          o.wait = t + rr(1, 7);
          o.q.visible = false;
        }
      }
    }
  });
}

// ---------------------------------------------------------------- out of focus, right before the lens
{
  const soft = tex(256, 256, (x) => {
    x.filter = 'blur(13px)';
    x.translate(128, 214);
    x.beginPath();
    x.moveTo(0, 0);
    x.bezierCurveTo(-69, -52, -106, -134, -28, -170);
    x.quadraticCurveTo(-9, -169, 0, -154);
    x.quadraticCurveTo(9, -169, 28, -170);
    x.bezierCurveTo(106, -134, 69, -52, 0, 0);
    const g = x.createLinearGradient(0, 0, 0, -172);
    g.addColorStop(0, '#ff9dc2');
    g.addColorStop(1, '#fff0f6');
    x.fillStyle = g;
    x.fill();
  });
  for (let i = 0; i < 2; i++) {
    const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: soft, transparent: true, color: '#f3b9cf', opacity: rr(0.3, 0.42), depthTest: false, depthWrite: false, fog: false, ...CLEAR })),
      a = rnd(),
      sp = rr(0.03, 0.058),
      y0 = rr(-60, 820),
      sz = rr(34, 86),
      w = rr(0.3, 0.9),
      ph = rnd() * 6,
      D = 1.4;
    m.renderOrder = 60;
    m.layers.set(1);
    scene.add(m);
    tick.push((t) => {
      const k = ((a + breeze.value * sp * 0.6) % 1) * 2.2 - 0.6,
        px = -120 + k * (M.L.LW + 240) + (LW - M.L.LW) / 2,
        py = y0 + k * 330 + Math.sin(t * w + ph) * 50,
        f = 0.55 + 0.45 * Math.abs(Math.sin(t * w * 1.4 + ph));
      m.position.copy(at(px, py - OY * 0.6, D));
      m.scale.set(((sz * D) / F) * f, (sz * D) / F, 1);
      m.material.rotation = t * w * 0.9 + ph;
    });
  }
}
