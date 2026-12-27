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
  // the button that is held down, on which side, and until when at least: a quick tap goes all the way in too
  held = null,
  half = 1,
  until = 0,
  slot = 6,
  down = null,
  // the finger that is on the glass: where it came down and what it turned out to be doing
  drag = null;
ray.layers.set(6);
for (const h of hot) {
  h.lift = h.push = h.pick = 0;
  // a case on its stand: how far it leans, how fast, and how long ago it was touched
  h.lean = h.rate = 0;
  // a card that hangs on its clips swings the same way, only slower
  h.hangs = h.sway !== undefined;
  for (const c of h.caps || []) {
    c.rest = c.position.z;
    c.in = c.v = 0;
  }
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
const nudge = (h, v) => {
  if (h.hangs) h.rate += v * 2.4;
  // the light runs over the pane of a case
  if (h.leaf && !(h.leaf.sheen > 0)) h.leaf.sheen = 0.001;
  if (h.key !== 'show') return;
  h.rate += v;
  if (h.petal && !h.petal.off) h.petal.off = time.value;
};
// a petal that was lying on a case slides off, falls and is gone; much later another one has come down
const slip = (p) => {
  const u = time.value - p.off;
  if (u > 40) {
    p.off = 0;
    p.position.set(...p.at);
    p.rotation.set(0, 0, 0);
    p.scale.setScalar(1);
    return;
  }
  const v = Math.max(0, u - 0.12),
    s = Math.sin(v * 5.2);
  p.position.set(p.at[0] + 0.05 * v + 0.05 * s * Math.min(1, v), p.at[1] - 0.32 * v * v * Math.min(1, 1.4 / (v + 0.4)) - 0.1 * v, p.at[2] + 0.12 * Math.min(1, v * 4) + 0.06 * v);
  p.rotation.set(v * 2.3, v * 1.7, 0.7 * s);
  p.scale.setScalar(Math.max(0.001, Math.min(1, (2.2 - v) * 2)));
};
const ring = (x, z, k) => {
  rings[slot].set(x, z, time.value, k);
  slot = slot < 13 ? slot + 1 : 6;
};
const water = () => ray.ray.intersectPlane(flat, hit) && hit.z > -60 && !M.dry(hit.x, hit.z);
const act = (...a) => window.__act?.(...a),
  TICKETS = new Set(['bangumi', 'mikan']);

el.style.touchAction = 'none';
el.addEventListener('pointermove', (e) => {
  if (drag?.id === e.pointerId) {
    const x = e.clientX - drag.x,
      y = e.clientY - drag.y;
    if (!drag.way && Math.hypot(x, y) > 8) {
      drag.way = Math.abs(x) > Math.abs(y) && M.L.WALK ? 'x' : 'y';
      over = down = null;
      if (drag.way === 'x') walk.grab(e.timeStamp);
      // a fast finger is far along by its first event, and none of that way is lost
      drag.x0 = Math.sign(x) * 8;
    }
    if (drag.way === 'x') walk.pull(x - drag.x0, e.timeStamp);
    // up or down turns the page of the list, once for each sweep
    else if (drag.way === 'y' && !drag.done && e.pointerType !== 'mouse' && Math.abs(y) > 56 && Math.abs(y) > Math.abs(x) * 1.4) {
      drag.done = 1;
      act('page', -Math.sign(y));
    }
    if (drag.way) return;
  }
  const [h] = pick(e);
  if (h && h !== over) {
    window.__sfx?.('tick', { x: (e.clientX / M.L.W - 0.5) * 8 });
    nudge(h, -0.34);
  }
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
  if (drag.way === 'x') walk.drop(e.timeStamp);
  // the click that follows a sweep is not a press
  if (drag.way) down = null;
  if (held?.caps) window.__sfx?.('release', { x: (e.clientX / M.L.W - 0.5) * 8 });
  drag = held = null;
  if (e.pointerType !== 'mouse') over = null;
};
el.addEventListener('pointerup', lift);
el.addEventListener('pointercancel', lift);
el.addEventListener('pointerdown', (e) => {
  if (e.button || drag) return;
  drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
  el.setPointerCapture(e.pointerId);
  const [h, r] = pick(e);
  down = h;
  if (h) {
    held = h;
    half = r.uv.x < 0.5 ? -1 : 1;
    until = time.value + 0.12;
    h.push = 1;
    nudge(h, -0.8);
    // a push button goes in, a ticket is flicked, a board in its frame is knocked
    window.__sfx?.(h.caps ? 'press' : TICKETS.has(h.key) ? 'card' : 'case', { x: (e.clientX / M.L.W - 0.5) * 8 });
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
let was = 0;
tick.push((t) => {
  const dt = Math.min(0.05, Math.max(0, t - was));
  was = t;
  pose();
  for (const h of hot) {
    if (h.leaf?.sheen > 0) h.leaf.sheen = h.leaf.sheen + dt / 0.75 < 1 ? h.leaf.sheen + dt / 0.75 : 0;
    const on = h === over || (named != null && h.key === 'show' && h.show === named);
    h.lift += ((on ? 1 : 0) - h.lift) * M.ease(0.16);
    h.pick += ((h.picked ? 1 : 0) - h.pick) * M.ease(0.1);
    h.push *= 1 - M.ease(0.14);
    if (h.caps) {
      for (const c of h.caps) {
        const own = !c.side || c.side === half,
          to = own && (h === held || (h === down && time.value < until)) ? 1 : c.latched ? 0.5 : on && own ? 0.1 : 0;
        // a stiff spring; it stops hard at the bottom and comes back with a small bounce
        for (let i = 0; i < 4; i++) {
          c.v += ((to - c.in) * 1500 - c.v * 46) * (dt / 4);
          c.in += c.v * (dt / 4);
          if (c.in > 1) {
            c.in = 1;
            c.v *= -0.2;
          }
        }
        c.position.z = c.rest - c.in * c.travel;
      }
      if (h.caps[0] === h) continue;
    }
    if (h.key !== 'show') {
      // a sign gives a little on its bolts, a card swings on its clips
      h.position.z = h.z0 + h.lift * 0.012 - h.push * 0.014;
      if (h.hangs) {
        for (let i = 0; i < 4; i++) {
          h.rate -= (62 * h.lean + 2.4 * h.rate) * (dt / 4);
          h.lean += h.rate * (dt / 4);
        }
        h.rotation.x = Math.abs(h.lean) + Math.abs(h.rate) < 1e-4 ? 0 : h.lean;
      }
      continue;
    }
    h.scale.setScalar(1 + h.lift * 0.045 + h.pick * 0.03 - h.push * 0.06);
    h.position.z = h.z0 + h.lift * 0.05 + h.pick * 0.05;
    {
      // a spring with little to slow it: it comes back past the middle three or four times
      for (let i = 0; i < 4; i++) {
        h.rate -= (210 * h.lean + 4.6 * h.rate) * (dt / 4);
        h.lean += h.rate * (dt / 4);
      }
      if (h.rotation.x !== h.lean) h.rotation.x = Math.abs(h.lean) + Math.abs(h.rate) < 1e-4 ? 0 : h.lean;
      h.position.y = h.y0 + h.pick * 0.05;
      if (h.petal?.off) slip(h.petal);
      h.tint.setRGB(0.92, 0.94, 0.98).lerp(PINK, h.pick);
    }
  }
  const A = window.__anims;
  for (let i = A.length - 1; i >= 0; i--) if (A[i](time.value)) A.splice(i, 1);
});
const PINK = new THREE.Color('#ff7fab');
