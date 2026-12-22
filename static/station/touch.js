// What the pointer does: it lifts boards, rings the water, and presses signs. The view itself never follows it.
import * as M from './main.js';
import { pose } from './arrive.js';
import * as walk from './walk.js';
const { THREE, cam, time, rings, renderer } = M,
  hot = window.__hot,
  tick = window.__tick,
  el = renderer.domElement;
const ray = new THREE.Raycaster(),
  P = new THREE.Vector2(),
  last = new THREE.Vector2(),
  flat = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0),
  hit = new THREE.Vector3();
let over = null,
  slot = 6,
  down = null,
  // the finger that is on the glass: where it came down and what it turned out to be doing
  drag = null;
ray.layers.enable(1);
for (const h of hot) {
  h.lift = h.push = h.pick = 0;
  h.z0 = h.position.z;
  h.y0 = h.position.y;
}
const shown = (g) => {
  for (; g; g = g.parent) if (!g.visible) return false;
  return true;
};
const pick = (e) => {
  P.set((e.clientX / M.L.W) * 2 - 1, 1 - (e.clientY / M.L.H) * 2);
  ray.setFromCamera(P, cam);
  const r = ray.intersectObjects(
    hot.filter(shown).map((h) => h.face),
    false,
  )[0];
  return r ? [hot.find((h) => h.face === r.object), r] : [null];
};
const ring = (x, z, k) => {
  rings[slot].set(x, z, time.value, k);
  slot = slot < 13 ? slot + 1 : 6;
};
const water = () => ray.ray.intersectPlane(flat, hit) && hit.z > -60 && !M.dry(hit.x, hit.z);
const act = (...a) => window.__act?.(...a);

el.style.touchAction = 'none';
el.addEventListener('pointermove', (e) => {
  if (drag?.id === e.pointerId) {
    const x = e.clientX - drag.x,
      y = e.clientY - drag.y;
    if (!drag.way && Math.hypot(x, y) > 8) {
      drag.way = Math.abs(x) > Math.abs(y) && M.L.WALK ? 'x' : 'y';
      over = down = null;
      if (drag.way === 'x') walk.grab();
      drag.x0 = x;
    }
    if (drag.way === 'x') walk.pull(x - drag.x0);
    // up or down turns the page of the list, once for each sweep
    else if (drag.way === 'y' && !drag.done && e.pointerType !== 'mouse' && Math.abs(y) > 56 && Math.abs(y) > Math.abs(x) * 1.4) {
      drag.done = 1;
      act('page', -Math.sign(y));
    }
    if (drag.way) return;
  }
  const [h] = pick(e);
  if (h && h !== over) window.__sfx?.('tick', { x: (e.clientX / M.L.W - 0.5) * 8 });
  over = h;
  el.style.cursor = h ? 'pointer' : 'default';
  if (!h && last.distanceTo(P) > 0.05) {
    last.copy(P);
    if (water()) ring(hit.x, hit.z, 0.7);
  }
});
el.addEventListener('pointerleave', () => {
  over = null;
});
const lift = (e) => {
  if (drag?.id !== e.pointerId) return;
  if (drag.way === 'x') walk.drop();
  // the click that follows a sweep is not a press
  if (drag.way) down = null;
  drag = null;
  if (e.pointerType !== 'mouse') over = null;
};
el.addEventListener('pointerup', lift);
el.addEventListener('pointercancel', lift);
el.addEventListener('pointerdown', (e) => {
  if (e.button || drag) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  el.setPointerCapture(e.pointerId);
  const [h] = pick(e);
  down = h;
  if (h) {
    h.push = 1;
    return;
  }
  if (!water()) return;
  const { x, z } = hit;
  ring(x, z, 2.2);
  setTimeout(() => ring(x, z, 1.2), 260);
  window.__sfx?.('drop', { x: (e.clientX / M.L.W - 0.5) * 8 });
});
// Acting on `click` rather than on the press: a link opened from here has to count as the user's own click.
el.addEventListener('click', (e) => {
  const [h, r] = pick(e);
  if (!h || h !== down) return;
  const side = r.uv.x < 0.5 ? -1 : 1;
  if (h.key === 'show') {
    act('pick', h.show);
    walk.to('show');
  }
  else if (h.key === 'views') act('view', side);
  else if (h.key === 'page') act('page', side);
  else if (h.key === 'desk') act('panel', 'desk');
  else act(h.key, h.arg);
});
let spent = 0,
  quiet = 0;
el.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const t = performance.now();
    if (t - quiet > 220) spent = 0;
    quiet = t;
    if (M.L.WALK && Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      spent += e.deltaX;
      if (Math.abs(spent) < 60) return;
      walk.step(Math.sign(spent));
      spent = 0;
      quiet = t + 420;
      return;
    }
    spent += e.deltaY || e.deltaX;
    if (Math.abs(spent) < 60) return;
    act('page', Math.sign(spent));
    spent = 0;
    quiet = t + 420;
  },
  { passive: false },
);

// the keyboard and screen readers walk the page's own list; the board that goes with it lifts here
let named = null;
export const point = (id) => {
  named = id;
  const h = id != null && M.L.WALK && hot.find((q) => q.key === 'show' && q.show === id);
  if (h) walk.to(h.parent.position.x < 0 ? 'left' : 'right');
};
tick.push(() => {
  pose();
  for (const h of hot) {
    const on = h === over || (named != null && h.key === 'show' && h.show === named);
    h.lift += ((on ? 1 : 0) - h.lift) * 0.16;
    h.pick += ((h.picked ? 1 : 0) - h.pick) * 0.1;
    h.push *= 0.86;
    if (!h.turning || h.key !== 'panel' || h.scale.x > 0.5)
      h.scale.setScalar(1 + h.lift * 0.045 + h.pick * 0.03 - h.push * 0.06);
    else h.scale.setScalar(h.scale.x + (1 - h.scale.x) * 0.12);
    h.position.z = h.z0 + h.lift * 0.05 + h.pick * 0.05;
    if (h.key === 'show') {
      h.position.y = h.y0 + h.pick * 0.05;
      h.rim.color.setRGB(0.92, 0.94, 0.98).lerp(PINK, h.pick);
    }
  }
  const A = window.__anims;
  for (let i = A.length - 1; i >= 0; i--) if (A[i](time.value)) A.splice(i, 1);
});
const PINK = new THREE.Color('#ff7fab');
