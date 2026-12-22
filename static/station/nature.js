// What grows round the station: where the trees stand, the grass and the wild flowers.
import * as M from './main.js';
import { WIND, blowing } from './wind.js';
import { quads, plant, planted } from './trees.js';
import './bough.js';
import './petals.js';
const {
  THREE,
  scene,
  tex,
  lam,
  mesh,
  time,
  SUN,
  NOISE,
  rnd,
  rr,
  ss,
  LV,
  at,
  F,
  LW,
  VX,
  W,
  H,
  S,
  ground,
  IX,
  RX,
  PX0,
  WIDE,
  LH,
  OY,
  dry,
  beside,
  TOP,
} = M;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const L2 = LV[2];
plant(0, 6.4, L2, -18.5, 0.4, 1.05);
plant(1, 2.6, L2, -25, 2.1, 1.1);
plant(2, 9.6, L2 - 0.2, -13.6, 1.2, 0.95);
plant(0, 9.5, L2, -29, 3.3, 1.2);
plant(1, 3.6, L2, -39, 4.0, 1.2);
plant(2, -0.6, L2, -47, 0.5, 1.25);
plant(0, 7.5, L2, -52, 5.2, 1.3);
plant(1, 1.5, L2, -64, 1.0, 1.3);
plant(0, 16, L2, -36, 2.4, 1.3);
plant(2, 14, L2 - 0.1, -20, 5, 1.2);
plant(1, IX - 1.6, 0.6, -17.4, 2.7, 0.95);
plant(2, IX + 1.2, 0.6, -20.6, 0.6, 0.8);
planted();

// ---- grass and wild flowers
const verge = (n) =>
  Array.from({ length: n }, () => {
    const s = 2 + Math.pow(rnd(), 1.7) * 74,
      l = -rr(1.75, 4.0),
      p = beside(s, l);
    return [p.x, TOP, p.z];
  }).filter(() => 1);
const spots = (n, x0, x1, z0, z1, lo) => {
  const r = [];
  let g = 0;
  while (r.length < n && g++ < n * 14) {
    const z = z0 - Math.pow(rnd(), 1.5) * (z0 - z1),
      x = rr(x0, x1),
      y = ground(x, z);
    if (y > lo && !(x < 9.6 && x > PX0 && z < -10.9)) r.push([x, y, z]);
  }
  return r;
};
{
  const g = new THREE.BufferGeometry(),
    P = [],
    U = [],
    w = [0.5, 0.46, 0.34, 0.19, 0];
  for (let i = 0; i < 4; i++) {
    const a = [-w[i], i / 4],
      b = [w[i], i / 4],
      c = [-w[i + 1], (i + 1) / 4],
      d = [w[i + 1], (i + 1) / 4];
    for (const q of [a, b, c, b, d, c]) {
      P.push(q[0] * 0.045, q[1], 0);
      U.push(q[0] + 0.5, q[1]);
    }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(
      P.map((_, i) => (i % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  const m = lam('#fff', { side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, blowing);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec2 gu;varying float gn;${WIND}`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal=vec3(0.,1.,0.);')
      .replace(
        '#include <begin_vertex>',
        `vec3 transformed=vec3(position);gu=vec2(uv.x,uv.y);vec3 ip=(instanceMatrix*vec4(0.,0.,0.,1.)).xyz;gn=fract(sin(dot(ip.xz,vec2(12.9,78.2)))*43758.5);float bd=position.y*position.y;transformed.z+=bd*(.15+gn*.35);transformed.x+=bd*(gn-.5)*.35;`,
      )
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition=instanceMatrix*vec4(transformed,1.);mvPosition.xyz+=wind(ip*vec3(1.6),.13)*bd*vec3(1.,0.,.6);mvPosition=modelViewMatrix*mvPosition;gl_Position=projectionMatrix*mvPosition;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 gu;varying float gn;')
      .replace(
        '#include <color_fragment>',
        'vec3 ga=mix(vec3(.10,.34,.13),vec3(.30,.62,.13),gu.y),gb=mix(vec3(.52,.80,.20),vec3(.80,.90,.36),gn);diffuseColor.rgb=mix(ga,gb,smoothstep(.25,1.,gu.y)*(.55+.45*gn));',
      );
  };
  const s = [
      ...spots(12000, IX - 6.4, IX + 6.4, -7, -22, 0.02).filter(([x]) => x < RX - 4.4),
      ...verge(9000),
      ...spots(26000, 5.3, 20, -4.4, -34, 0.02),
    ],
    im = new THREE.InstancedMesh(g, m, s.length),
    o = new THREE.Object3D();
  s.forEach(([x, y, z], i) => {
    o.position.set(x, y - 0.03, z);
    const k = rr(0.7, 1.25) * (1 - 0.3 * ss(0.3, 0, y));
    o.scale.set(k * 1.1 * (1 + ss(-14, -30, z)), k * rr(0.32, 0.62), k);
    o.rotation.y = rr(-1, 1);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  });
  im.frustumCulled = false;
  scene.add(im);
}
{
  const ft = tex(1024, 256, (x) => {
    [
      ['#ffffff', '#fff6d8', '#ffd23c'],
      ['#ffd21e', '#ffb400', '#f08a00'],
      ['#ff8ab5', '#ff5c95', '#ffd34d'],
      ['#8f8dff', '#6a6cf0', '#ffe680'],
    ].forEach((c, k) => {
      x.save();
      x.translate(k * 256 + 128, 128);
      const n = k === 1 ? 6 : 9;
      for (let i = 0; i < n; i++) {
        x.save();
        x.rotate((i * 6.2832) / n);
        x.beginPath();
        x.ellipse(0, -66, k === 1 ? 34 : 24, 50, 0, 0, 7);
        x.fillStyle = i % 2 ? c[0] : c[1];
        x.fill();
        x.restore();
      }
      x.fillStyle = c[2];
      x.beginPath();
      x.arc(0, 0, 27, 0, 7);
      x.fill();
      x.restore();
    });
  });
  const s = [
      ...spots(360, IX - 6, IX + 6, -8, -21, 0.12).filter(([x]) => x < RX - 4.4),
      ...verge(330),
      ...spots(900, 5.6, 17, -5, -30, 0.12),
    ],
    m = new THREE.ShaderMaterial({
      alphaToCoverage: true,
      uniforms: { ...blowing, m: { value: ft } },
      vertexShader: `attribute vec4 a;attribute vec4 b;attribute vec3 n;varying vec2 u;varying float k;${WIND}void main(){vec4 w=modelMatrix*vec4(a.xyz,1.);w.xyz+=wind(a.xyz*1.6,.10)*vec3(1.,0.,.6);vec4 v=viewMatrix*w;float s=sin(b.x*.3),c=cos(b.x*.3);v.xy+=mat2(c,s,-s,c)*(position.xy*vec2(1.,.72))*a.w;u=vec2((uv.x+b.y)*.25,uv.y);k=b.w;gl_Position=projectionMatrix*v;}`,
      fragmentShader:
        'varying vec2 u;varying float k;uniform sampler2D m;void main(){vec4 c=texture2D(m,u);float al=clamp((c.a-.5)/max(fwidth(c.a),.001)+.5,0.,1.);if(al<.02)discard;gl_FragColor=vec4(c.rgb*(.86+.2*k),al);}',
    });
  scene.add(
    quads(
      s.map(([x, y, z]) => ({
        p: V(x, y + rr(0.3, 0.52), z),
        s: rr(0.1, 0.17),
        r: rr(-3, 3),
        k: (rnd() * 4) | 0,
        n: V(0, 1, 0),
        ao: 1,
      })),
      m,
    ),
  );
}

scene.traverse((o) => {
  if (o.isLight) o.layers.enable(1);
});
M.cam.layers.enable(1);
