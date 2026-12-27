// The loop, and the one door between the page and the scene.
import * as M from './main.js';
import { Lens } from './lens.js';
import { tidy } from './kit.js';
import { job, jobs, gate, breath, rehearse } from './prep.js';
import { drawSun, stale } from './light.js';
import { flow, under, spread, size as sizeWater } from './water.js';
import './quay.js';
import './line.js';
import './nature.js';
import './stop.js';
import './train.js';
import { update, printed, sheet, pole } from './signs.js';
import { RIGS, weld } from './rig.js';
import { point } from './touch.js';
import { to } from './walk.js';
import { approach, soften, away, stands } from './arrive.js';
import { survey, watch, use, lost, told as seen, MAIN } from './seen.js';
import { pace } from './pace.js';
const { scene, cam, renderer, DPR, time, STILL, L, Q, QL } = M;

weld();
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
let then = time.value;
const tick = () => {
  M.beat.n = Math.max(0, Math.min(12, (time.value - then) * 100));
  then = time.value;
  M.shared.uVeil.value = time.value;
  for (const f of ticks) f(time.value);
};
// every view of a frame shows the same moment, so where things stand is worked out once
scene.matrixWorldAutoUpdate = false;
const paint = (all = STILL && !window.__one) => {
  scene.updateMatrixWorld();
  sheet.flush(all ? Infinity : 2);
  for (const r of RIGS) r.sync();
  watch(performance.now());
  lens.time('sun', () => drawSun(renderer, scene, all || window.__train.moving, RIGS, use));
  lens.time('sea', flow);
  lens.time('under', () => under(all));
  renderer.autoClear = false;
  use(MAIN);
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
// Nothing is drawn before all of it is ready: until then only the clocks run.
let set = false;
const draw = () => {
  tick();
  if (!set) return;
  // both shades are gathered a little at a time, so a still picture needs a few rounds
  if (STILL && QL.ao && !window.__one) for (let i = 0; i < ROUNDS; i++) paint();
  paint();
};
window.__lens = lens;

// ---------------------------------------------------------------- getting ready
// how far it is, for the line on the display over the door of the train
const tell = (k) => (window.__load.made = k);
const practise = async (part) => {
  // the signs painted by now, one after the other: all of them at once keep the card for a fifth of a second
  while (sheet.todo.length) {
    sheet.flush(1);
    await gate();
  }
  scene.updateMatrixWorld();
  await rehearse(() => {
    paint(true);
    window.__train.reflect.once();
  }, part);
  // what was drawn on the way was no picture
  stale();
  fit();
};
const made = (async () => {
  job('rings', spread);
  await jobs();
  tidy();
  await practise((k) => tell(0.2 + 0.6 * k));
})();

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
    while (!printed() && performance.now() - t0 < 2500) await breath(40);
    await made;
    for (const r of RIGS) r.sync();
    // the first words may have brought something new
    await practise(() => {});
    // the signs are up: what the train's paint and glass reflect is the finished station
    await window.__train.reflect();
    tell(0.95);
    if (!STILL) await survey(1, stands(true));
    set = true;
    if (walk) window.__draw(at);
    else draw();
    if (STILL && !Q.has('intro')) {
      await survey(2, stands(false));
      draw();
    }
    window.__load.done();
    document.body.dataset.ready = 1;
  },
  point,
  walk: to,
  approach,
  soften,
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
    tick();
  }
  time.value = t;
  draw();
};
draw();
window.Station = Station;
dispatchEvent(new Event('station'));

// ---------------------------------------------------------------- the loop
if (!STILL) {
  const LAG = +(Q.get('lag') || 0),
    // a machine that cannot keep up with that gets fewer pixels, and gets them back when it can
    full = pr,
    least = Math.min(full, L.W > 1800 ? 0.5 : 0.7),
    beat = pace(renderer, {
      // behind a panel, out of focus, petals and water need far fewer pictures
      calm: () => M.sight.soft === 1,
      quick: QL.name === 'ultra' || QL.name === 'high',
      sharp(k) {
        const to = Math.max(least, Math.min(full, pr * k));
        if (to === pr) return false;
        pr = to;
        renderer.setPixelRatio(pr);
        fit();
        return true;
      },
    });
  let last = performance.now(),
    turn = 0;
  renderer.setAnimationLoop((n) => {
    if (set && !beat.turn(n)) return;
    M.beat.at = n;
    // the ride keeps to the clock even where the frames are few
    time.value += Math.max(0, Math.min(LAG || (window.__settled ? 0.1 : 0.12), (n - last) / 1000));
    last = n;
    // before the brake nothing of the station can be seen: a picture now and then keeps it warm
    if (set && away() && ++turn % 5) tick();
    else draw();
    if (set) beat.drawn(n);
  });
  // once you stand there, what is hidden from there can go
  addEventListener('arrived', () => set && survey(2, stands(false)), { once: true });
}
let wait, look;
addEventListener('resize', () => {
  clearTimeout(wait);
  wait = setTimeout(() => {
    if (!innerWidth || !innerHeight) return;
    lost();
    M.measure();
    renderer.setSize(L.W, L.H);
    fit();
    for (const f of M.fits) f(L);
    if (STILL) draw();
    else if (window.__settled) {
      clearTimeout(look);
      look = setTimeout(() => survey(2, stands(false)), 500);
    }
  }, 60);
});
