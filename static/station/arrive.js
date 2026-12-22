// Pulling in, doors opening, stepping out through the gate, and every sign standing up as you pass it.
import * as M from './main.js';
import { glide } from './walk.js';
const { THREE, cam, eye, time, RX, Q, STILL, CALM, look, rings } = M;
const $ = document.getElementById('ride'),
  q = (s) => $.querySelector(s),
  E = {
    io: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    out: (x) => 1 - Math.pow(1 - x, 3),
    back: (x) => 1 + 2.4 * Math.pow(x - 1, 3) + 1.4 * Math.pow(x - 1, 2),
  },
  seg = (u, a, b) => Math.min(1, Math.max(0, (u - a) / (b - a)));
const PULL = 2.3,
  OPEN = 2.65,
  STEP = 3.25,
  FLY = 3.7,
  END = STEP + FLY,
  DOORZ = -14.5,
  P = [
    new THREE.Vector3(RX + 0.75, 4.15, DOORZ),
    new THREE.Vector3(RX + 5.2, 4.35, DOORZ - 0.2),
    new THREE.Vector3(0, 4.5, -10.5),
    eye.clone(),
  ];
// `ride` is the page's choice: the whole trip, only the doors (when you were here a moment ago), or none
const RIDE = Q.get('ride') || window.__load.ride,
  SHORT = RIDE === 'short',
  quick = (STILL && !Q.has('intro')) || RIDE === 'off' || CALM;
let u0 = null,
  over = 0,
  opened = 0;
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
const finish = () => {
  over = 1;
  look(1);
  ups.forEach((o) => {
    stand(o, 1);
    o.g.position.copy(o.p0);
    o.g.rotation.copy(o.r0);
    o.g.visible = o.on();
  });
  $.classList.add('gone');
  if (window.__train) window.__train.hold = 0;
  window.__arrived = window.__settled = 1;
  document.body.classList.add('arrived');
  dispatchEvent(new Event('arrived'));
};
const drive = quick ? [] : $.getAnimations({ subtree: true }).filter((a) => ['pass', 'beam'].includes(a.animationName));
// how far the view has stepped towards the big sign: 1 while a panel is open
let near = 0,
  nearTo = 0;
export const approach = (on) => {
  nearTo = on ? 1 : 0;
};
export const pose = () => {
  if (quick && !over && (STILL || window.__load.ready)) finish();
  if (!over) {
    if (quick) return look(1);
    if (u0 === null && (STILL || (window.__load.ready && performance.now() - window.__load.t0 > (SHORT ? 350 : 1900))))
      u0 = time.value - (SHORT ? PULL * 0.55 : 0);
    const u = u0 === null ? 0 : time.value - u0,
      a = E.out(seg(u, 0, PULL));
    // braking: the last cherry trees sweep across the glass, and behind them is the platform
    const vw = innerWidth,
      mw = (2000 * innerHeight) / 900 + vw,
      m = seg(u, 0, PULL * 0.74),
      mx = vw * 1.05 - (vw * 1.05 + mw) * (1 - Math.pow(1 - m, 1.7));
    q('.mass').style.transform = `translate3d(${mx}px,0,0)`;
    const cut = Math.max(0, Math.min(vw, vw - (mx + mw * 0.5)));
    q('.out').style.clipPath = `inset(0 ${cut}px 0 0)`;
    drive.forEach((d) => {
      d.playbackRate = Math.max(0.0001, 1 - seg(u, 0, PULL));
    });
    if (u > PULL - 0.5 && !window.__arrived) {
      window.__arrived = 1;
      window.__load.arrived();
      window.__sfx?.('chime');
    }
    if (u > PULL)
      $.querySelectorAll('.strap').forEach((s) => {
        s.style.animationDuration = '2.6s';
      });
    if (u > OPEN && !opened) {
      opened = 1;
      window.__sfx?.('door');
    }
    const o = (E.io(seg(u, OPEN, OPEN + 0.95)) * 258 * q('.dl').clientHeight) / 900;
    q('.dl').style.transform = `translate3d(${-o}px,0,0)`;
    q('.dr').style.transform = `translate3d(${o}px,0,0)`;
    const g = seg(u, STEP, STEP + 1.25);
    q('.car').style.transform = `scale(${1 + Math.pow(g, 2.3) * 3.4})`;
    q('.car').style.opacity = 1 - seg(g, 0.62, 1);
    if (g >= 1) $.classList.add('gone');
    const f = seg(u, STEP, END),
      k = E.io(f),
      w = 1 - k;
    if (u < STEP) {
      cam.position.copy(P[0]);
      cam.position.z += -(1 - a) * 17;
      cam.rotation.set(0, -Math.PI / 2, 0);
      look(0);
    } else {
      cam.position
        .set(0, 0, 0)
        .addScaledVector(P[0], w * w * w)
        .addScaledVector(P[1], 3 * w * w * k)
        .addScaledVector(P[2], 3 * w * k * k)
        .addScaledVector(P[3], k * k * k);
      const y = E.io(seg(f, 0.06, 0.8));
      cam.rotation.set(0, (-Math.PI / 2) * (1 - y), Math.sin(f * Math.PI) * 0.035);
      look(E.io(seg(f, 0.3, 1)));
    }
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
    if (!over && u0 !== null) finish();
  };
  $.addEventListener('pointerdown', skip);
  addEventListener('keydown', skip, { once: true });
}
