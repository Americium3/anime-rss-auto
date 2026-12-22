// The loop, and the one door between the page and the scene.
import * as M from './main.js';
import { Lens } from './lens.js';
import { tidy } from './kit.js';
import { drawSun } from './light.js';
import { flow, under, size as sizeWater } from './water.js';
import './quay.js';
import './line.js';
import './nature.js';
import './stop.js';
import './train.js';
import { update, printed, sheet, pole } from './signs.js';
import { RIGS, weld } from './rig.js';
import { point } from './touch.js';
import { to } from './walk.js';
import { approach, away } from './arrive.js';
const { scene, cam, renderer, DPR, time, STILL, L, Q, QL } = M;

weld();
tidy();
let pr = DPR;
const lens = new Lens(renderer, QL),
  fit = () => {
    const w = Math.round(L.W * pr),
      h = Math.round(L.H * pr);
    lens.size(w, h);
    sizeWater(w, h);
  };
fit();
const ticks = window.__tick;
// every view of a frame shows the same moment, so where things stand is worked out once
scene.matrixWorldAutoUpdate = false;
const paint = () => {
  const all = STILL && !window.__one;
  scene.updateMatrixWorld();
  sheet.flush();
  for (const r of RIGS) r.sync();
  lens.time('sun', () => drawSun(renderer, scene, all || window.__train.moving));
  lens.time('sea', flow);
  lens.time('under', () => under(all));
  renderer.autoClear = false;
  lens.moved = window.__train.moving && window.__train.step;
  lens.time('first', () => lens.first(scene, cam));
  lens.time('ao', () => lens.shade());
  lens.time('shadow', () => lens.shadow());
  lens.time('main', () => {
    renderer.setRenderTarget(lens.main);
    if (lens.ao) renderer.clear(true, false, false);
    renderer.render(scene, cam);
    renderer.setRenderTarget(null);
  });
  renderer.autoClear = true;
  lens.time('lens', () => lens.finish());
};
const ROUNDS = +(Q.get('rounds') ?? 24);
const draw = () => {
  for (const f of ticks) f(time.value);
  // both shades are gathered a little at a time, so a still picture needs a few rounds
  if (STILL && QL.ao && !window.__one) for (let i = 0; i < ROUNDS; i++) paint();
  paint();
};
window.__lens = lens;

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
    // the signs are up: what the train's paint and glass reflect is the finished station
    window.__train.reflect();
    if (walk) window.__draw(at);
    else draw();
    window.__load.done();
    document.body.dataset.ready = 1;
  },
  point,
  walk: to,
  approach,
  // where the cabinets are clamped to the pole of days, in pixels: how far its middle is from the right edge, and how
  // far down it is bare
  pole: () => {
    const p = pole.stands.clone().project(cam),
      q = pole.gap.clone().project(cam);
    return { right: (1 - p.x) * 0.5 * innerWidth, bare: (1 - q.y) * 0.5 * innerHeight };
  },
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
if (!STILL) {
  // A machine that cannot keep up gets fewer pixels, not fewer frames. The best time to find out is the ride, while
  // only a little of the station is to be seen; the ride costs something itself, so one step is given back after it. A
  // quick machine that only stumbled while it was loading gets everything back.
  let slow = 0,
    n0 = 0,
    was = 0,
    since = 0;
  // On a wide screen even half the pixels are plenty, and a graphics chip that is built in needs that.
  const full = pr,
    least = Math.min(full, L.W > 1800 ? 0.5 : 0.7),
    sharp = (k) => {
      pr = Math.max(least, Math.min(full, pr * k));
      renderer.setPixelRatio(pr);
      fit();
      slow = 0;
    };
  addEventListener('arrived', () => pr < full && sharp(was > 50 ? full / pr : 1.25), { once: true });
  setInterval(() => {
    const fps = (was = n0);
    n0 = 0;
    // no picture at all in a second is a page that nobody sees, not a slow one
    if (document.hidden || !fps || !told || ++since < 2) return;
    slow = fps < 40 ? slow + 1 : 0;
    if (slow > (window.__settled ? 3 : 1) && pr > least) sharp(fps < 20 ? 0.6 : 0.8);
  }, 1000);
  const LAG = +(Q.get('lag') || 0);
  let last = performance.now(),
    turn = 0;
  renderer.setAnimationLoop((n) => {
    // the ride keeps to the clock even where the frames are few
    time.value += Math.max(0, Math.min(LAG || (window.__settled ? 0.05 : 0.12), (n - last) / 1000));
    last = n;
    n0++;
    // before the brake nothing of the station can be seen: now and then a picture, so that all is warm when it comes
    if (away() && ++turn % 5) for (const f of ticks) f(time.value);
    else draw();
  });
}
let wait;
addEventListener('resize', () => {
  clearTimeout(wait);
  wait = setTimeout(() => {
    if (!innerWidth || !innerHeight) return;
    M.measure();
    renderer.setSize(L.W, L.H);
    fit();
    for (const f of M.fits) f(L);
    if (STILL) draw();
  }, 60);
});
