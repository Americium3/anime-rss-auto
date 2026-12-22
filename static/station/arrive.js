// Pulling in, doors opening, stepping out through the gate, and every sign standing up as you pass it.
import * as M from './main.js';
import { glide } from './walk.js';
import { overhead, limbs } from './bough.js';
const { THREE, L, cam, eye, time, PX0, LV, Q, STILL, CALM, look, rings } = M;
const $ = document.getElementById('ride'),
  E = {
    io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    out: (x) => 1 - Math.pow(1 - x, 3),
    back: (x) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2),
  },
  seg = (u, a, b) => Math.min(1, Math.max(0, (u - a) / (b - a)));
const PULL = 3.2, // the brake, from 15 metres a second to nothing
  WAY = (15 * PULL) / 2.5,
  OPEN = 3.4,
  STEP = 4.5,
  FLY = 3.6,
  END = STEP + FLY,
  DOORZ = -14.5,
  // the doors stand at the edge of the platform, and the viewer 2.9 metres behind them
  DEEP = 2.9,
  P = [
    new THREE.Vector3(PX0 - 0.06 - DEEP, LV[2] + 1.28, DOORZ),
    new THREE.Vector3(PX0 + 3.4, LV[2] + 1.45, DOORZ - 0.2),
    new THREE.Vector3(0, 4.5, -10.5),
    eye.clone(),
  ];
// `ride` is the page's choice: the whole trip, only the doors (when you were here a moment ago), or none
const RIDE = Q.get('ride') || window.__load.ride,
  SHORT = RIDE === 'short',
  quick = (STILL && !Q.has('intro')) || RIDE === 'off' || CALM;
// The bough over the lens is cut for the place where the station is seen from. From the train you would look at it from
// its side, a twig in empty air, so it waits until it has gone out of the picture on the way.
const reach = limbs.map((q) => {
  const p = q.geometry.attributes.position,
    c = new THREE.Vector3(),
    v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) c.add(v.fromBufferAttribute(p, i));
  c.divideScalar(p.count);
  let r = 0;
  for (let i = 0; i < p.count; i++) r = Math.max(r, v.fromBufferAttribute(p, i).distanceTo(c));
  return { q, c, r: r + 0.1, v };
});
const bough = (f) => {
  if (overhead.visible && f > 0) return;
  cam.updateMatrixWorld();
  const e = cam.projectionMatrix.elements;
  overhead.visible =
    f > 0.05 &&
    reach.every(({ q, c, r, v }) => {
      q.updateWorldMatrix(true, false);
      v.copy(c).applyMatrix4(q.matrixWorld).applyMatrix4(cam.matrixWorldInverse);
      const away = -v.z - r;
      // behind the viewer, or past the left or the right edge
      return away < -2 * r || (away > 0 && Math.abs(v.x * e[0] + v.z * e[8]) - r * e[0] > -v.z);
    });
};
let u0 = null,
  over = 0,
  hurry = 0;
const ups = window.__ups;
ups.forEach((o) => {
  o.p0 = o.g.position.clone();
  o.r0 = o.g.rotation.clone();
});
const stand = (o, k) => {
  const g = o.g;
  if (o.kind === 'flat') {
    g.rotation.x = o.r0.x - (1 - E.back(k)) * 1.45;
    g.visible = k > 0;
  } else if (o.kind === 'rise') {
    g.position.y = o.p0.y - (1 - E.back(k)) * 5.4;
  } else if (o.kind === 'turn') {
    g.rotation.y = o.r0.y + (1 - E.back(k)) * 1.75;
    g.visible = k > 0.02;
  } else if (o.kind === 'drop') {
    g.position.y = o.p0.y + (1 - E.back(k)) * 2.6;
  }
  if (o.ring && k > 0.1 && !o.rung) {
    o.rung = 1;
    const r = rings[8 + (o.ring % 6)];
    r.set(o.p0.x, o.p0.z, time.value, 1.6);
  }
};
// the carriage goes: at once when you have walked out of it, softly when it is skipped or was never to move
const leave = () => {
  const end = () => {
    $.classList.add('gone');
    ride?.end();
  };
  if ($.matches('.gone')) return ride?.end();
  if (STILL) return end();
  $.classList.add('leave');
  setTimeout(end, 520);
};
const finish = () => {
  over = 1;
  overhead.visible = true;
  look(1);
  ups.forEach((o) => {
    stand(o, 1);
    o.g.position.copy(o.p0);
    o.g.rotation.copy(o.r0);
    o.g.visible = o.on();
  });
  window.__ride_sound?.({ end: 1 });
  leave();
  if (window.__train) window.__train.hold = 0;
  window.__arrived = window.__settled = 1;
  document.body.classList.add('arrived');
  dispatchEvent(new Event('arrived'));
};
const ride = window.__ride;
ride?.send({ P: PULL, D: WAY, open: OPEN });
// still under way: nothing of the station can be seen yet
export const away = () => !over && !quick && u0 === null;
// how far the view has stepped towards the big sign: 1 while a panel is open
let near = 0,
  nearTo = 0;
export const approach = (on) => {
  nearTo = on ? 1 : 0;
};
export const pose = () => {
  if ((quick || hurry) && !over && (STILL || window.__load.ready)) finish();
  if (!over) {
    if (quick) return look(1);
    if (u0 === null && (STILL || (window.__load.ready && $.matches('.up') && performance.now() - window.__load.t0 > (SHORT ? 350 : 1700))))
      u0 = time.value - (SHORT ? PULL * 0.6 : 0);
    const u = u0 === null ? -1 : time.value - u0,
      gone = WAY * (1 - Math.pow(1 - seg(u, 0, PULL), 2.5));
    if (u > PULL - 0.5 && !window.__arrived) {
      window.__arrived = 1;
      window.__load.arrived();
    }
    const f = seg(u, STEP, END),
      k = E.io(f),
      w = 1 - k;
    if (u < STEP) {
      cam.position.copy(P[0]);
      cam.position.z -= WAY - gone;
      cam.rotation.set(0, -Math.PI / 2, 0);
      look(0, window.__load.fit(L.W, L.H));
    } else {
      cam.position
        .set(0, 0, 0)
        .addScaledVector(P[0], w * w * w)
        .addScaledVector(P[1], 3 * w * w * k)
        .addScaledVector(P[2], 3 * w * k * k)
        .addScaledVector(P[3], k * k * k);
      const y = E.io(seg(f, 0.06, 0.8));
      cam.rotation.set(0, (-Math.PI / 2) * (1 - y), Math.sin(f * Math.PI) * 0.035);
      look(E.io(seg(f, 0.3, 1)), window.__load.fit(L.W, L.H));
    }
    bough(f);
    // the carriage hears how far the train is and how far you have walked in it
    const deep = cam.position.x - P[0].x;
    // the wheels, the brake, the chime and the doors: read from the same numbers as the picture
    if (!STILL)
      window.__ride_sound?.(
        deep < DEEP ? { u, v: 15 * Math.pow(1 - seg(u, 0, PULL), 1.5), P: PULL, open: OPEN, out: Math.max(0, deep / DEEP) } : { end: 1 },
      );
    if (deep < DEEP) ride?.send(STILL ? { walk: [2.4, u, deep] } : { u, d: deep });
    else if (!$.matches('.gone')) $.classList.add('gone');
    if (window.__train) window.__train.hold = f < 0.34;
    ups.forEach((o) => {
      if (o.on()) stand(o, seg(u, STEP + o.at, STEP + o.at + o.for));
      else o.g.visible = false; // a place with no show in it: no bare board on the platform
    });
    cam.updateMatrixWorld();
    if (u > END + 1.2) finish();
    if (u < END) return;
  }
  near += (nearTo - near) * 0.07;
  glide();
  cam.position.set(eye.x - near * 0.22, eye.y, -near * 0.6);
  cam.rotation.set(0, 0, 0);
  cam.updateMatrixWorld();
};
M.fits.push(() => over && look(1));
if (!quick) {
  const skip = () => {
    if (over) return;
    if (u0 !== null) finish();
    else hurry = 1; // nothing to get out at yet: as soon as there is
  };
  $.addEventListener('pointerdown', skip);
  addEventListener('keydown', skip, { once: true });
}
