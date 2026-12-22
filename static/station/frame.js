// The loop, and the one door between the page and the scene.
import * as M from './main.js';
import {
  EffectComposer,
  RenderPass,
  UnrealBloomPass,
  ShaderPass,
  OutputPass,
  WebGLRenderTarget,
  HalfFloatType,
  Vector2,
} from './vendor/three.js';
import './nature.js';
import './town.js';
import { update, printed } from './signs.js';
import { point } from './touch.js';
import { approach } from './arrive.js';
const { scene, cam, renderer, DPR, time, STILL, water, L, Q } = M;

const comp = new EffectComposer(
  renderer,
  new WebGLRenderTarget(L.W * DPR, L.H * DPR, { type: HalfFloatType, samples: 4 }),
);
comp.setPixelRatio(DPR);
comp.setSize(L.W, L.H);
comp.addPass(new RenderPass(scene, cam));
comp.addPass(new UnrealBloomPass(new Vector2(L.W / 2, L.H / 2), 0.2, 0.6, 1.22));
// a little more colour, and a breath of sunlight from the upper left
comp.addPass(
  new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D tDiffuse;varying vec2 u;
      void main(){
        vec3 c=texture2D(tDiffuse,u).rgb;
        float l=dot(c,vec3(.2126,.7152,.0722));
        c=mix(vec3(l),c,1.10);
        c+=vec3(1.,.96,.86)*.05*smoothstep(1.1,.0,distance(u,vec2(.02,1.05)));
        gl_FragColor=vec4(c,1.);
      }`,
  }),
);
comp.addPass(new OutputPass());

let frames = 0;
const ticks = window.__tick;
const draw = () => {
  renderer.shadowMap.needsUpdate = STILL || !(frames++ & 1);
  water.material.uniforms.t.value = time.value;
  for (const f of ticks) f(time.value);
  comp.render();
};
renderer.shadowMap.autoUpdate = false;

// ---------------------------------------------------------------- the page's side of the door
let told = 0;
const Station = {
  // the page describes the signs; the first description also lets the train arrive
  update: async (m) => {
    // a still picture gets eight seconds of the station's own time first, so that every sign is up
    const at = time.value,
      walk = STILL && !told && !Q.has('intro');
    if (walk) time.value = Math.max(0, at - 8);
    update(m);
    if (told++) return;
    const t0 = performance.now();
    while (!printed() && performance.now() - t0 < 2500) await new Promise((r) => setTimeout(r, 40));
    if (walk) window.__draw(at);
    else draw();
    window.__load.done();
    document.body.dataset.ready = 1;
  },
  point,
  approach,
};
// for a bench: with ?t=<seconds> nothing moves by itself, and this walks the station to a moment and draws it
window.__draw = (t) => {
  while (time.value + 0.08 < t) {
    time.value += 0.08;
    for (const f of ticks) f(time.value);
  }
  time.value = t;
  draw();
};
draw();
window.Station = Station;
dispatchEvent(new Event('station'));

// ---------------------------------------------------------------- the loop
let pr = DPR;
if (!STILL) {
  // a machine that cannot keep up gets fewer pixels, not fewer frames
  let slow = 0,
    n0 = 0;
  setInterval(() => {
    const fps = n0 / 2;
    n0 = 0;
    if (document.hidden || time.value < 4) return;
    slow = fps < 40 ? slow + 1 : 0;
    if (slow > 1 && pr > 0.7) {
      pr = Math.max(0.7, pr * 0.8);
      renderer.setPixelRatio(pr);
      comp.setPixelRatio(pr);
      slow = 0;
    }
  }, 2000);
  const LAG = +(Q.get('lag') || 0.05);
  let last = performance.now();
  renderer.setAnimationLoop((n) => {
    time.value += Math.max(0, Math.min(LAG, (n - last) / 1000));
    last = n;
    n0++;
    draw();
  });
}
let wait;
addEventListener('resize', () => {
  clearTimeout(wait);
  wait = setTimeout(() => {
    if (!innerWidth || !innerHeight) return;
    M.measure();
    renderer.setSize(L.W, L.H);
    comp.setSize(L.W, L.H);
    water.getRenderTarget().setSize(Math.round(L.W * pr * 0.75), Math.round(L.H * pr * 0.75));
    for (const f of M.fits) f(L);
    if (STILL) draw();
  }, 60);
});
