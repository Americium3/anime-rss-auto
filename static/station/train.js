// How the train comes, waits with its doors open, and leaves.
import * as M from './main.js';
import { train, sets, setAll, lookRound, LEN, BOGIE, AXLE, WHEEL, DOORS } from './coach.js';
const { THREE, time, ss, rail, RAIL, WIDE, CALM } = M;
const tick = (window.__tick = window.__tick || []);

const STOP = 26.2 - WIDE * 0.2,
  FAR = 250,
  GAP = 0.25,
  OPEN = 0.56; // how far a leaf slides
let mode = 'stay',
  t0 = 0,
  back = 1,
  // The switch says "effects" or "effects and ambience". With effects only, a train is heard when you sent it: it leaves
  // for a sync and is back when that is done. The one that comes and goes by itself belongs to the ambience.
  sent = 0,
  said = 'door'; // it stands there with its doors open when the page begins
const heard = () => sent || window.Sound?.mode === 'all',
  // each of these once in every stop
  call = (name, o) => {
    if (said === name) return;
    said = name;
    if (heard()) window.__sfx?.(name, { x: -2.5, ...o });
  };
// It comes in along the bend, waits, and leaves the way the line goes on, past the big sign. While a sync is running it
// stays away: the train at the platform means the work is done.
const along = (t) => {
  const u = t - t0;
  if (mode === 'come') {
    const k = Math.min(1, u / 13);
    // the discs sing for the last second and a half, and stop when the wheels do
    if (u > 11.6) call('brake', { gain: 0.55 });
    if (k >= 1) {
      mode = 'stay';
      t0 = t;
    }
    return STOP + (FAR - STOP) * Math.pow(1 - k, 2.6);
  }
  if (mode === 'shut') {
    if (u < 2.6) return STOP;
    mode = 'go';
    t0 = t;
    call('depart', { gain: 0.6 });
    return STOP;
  }
  if (mode === 'go') {
    const s = STOP - 0.9 * u * u;
    if (s >= -46) return s;
    if (!back) return FAR;
    mode = 'come';
    t0 = t;
    return FAR;
  }
  if (u > 0.5 && u < 2) {
    call('door', { gain: 0.4 });
    sent = 0;
  }
  if (u > 70 && !CALM) depart();
  return STOP;
};
const depart = () => {
  if (mode !== 'stay') return;
  mode = 'shut';
  t0 = time.value;
  call('doorshut', { gain: 0.4 });
};
// how far the doors stand open
const doors = (t) => (mode === 'stay' ? ss(0.9, 2.7, t - t0) : mode === 'shut' ? 1 - ss(0.2, 1.9, t - t0) : 0);
train.away = (on) => {
  if (on && back) sent = 1;
  back = !on;
  if (on) depart();
};
train.reflect = lookRound;
train.step = new THREE.Vector3(); // how far it went since the last frame

// ---- where every copy stands
const m = new THREE.Matrix4(),
  car = new THREE.Matrix4(),
  a = new THREE.Matrix4(),
  X = new THREE.Vector3(),
  Y = new THREE.Vector3(0, 1, 0),
  F = new THREE.Vector3(),
  P = new THREE.Vector3(),
  Q = new THREE.Vector3(),
  at = (s, v) => {
    const p = rail(s);
    return v.set(p.x, RAIL, p.z);
  },
  // a frame that stands on the rails between two places and looks from the second to the first
  between = (s0, s1, out) => {
    at(s0, P);
    F.copy(P).sub(at(s1, Q)).normalize();
    X.crossVectors(Y, F);
    return out.makeBasis(X, Y, F);
  };
let last = null,
  speed = 0,
  lean = 0,
  nod = 0,
  was = 0;
const stand = (s, t, open) => {
  const dt = Math.max(1e-3, t - was),
    v = last === null ? 0 : (last - s) / dt,
    acc = Math.max(-2.5, Math.min(2.5, (v - speed) / dt));
  was = t;
  speed = v;
  if (last !== null) train.step.copy(at(s, P)).sub(at(last, Q));
  last = s;
  // The body rides on air: it nods when the brakes bite, rolls outwards in the bend and shivers a little at speed.
  const k = Math.min(1, dt * 2.4),
    bend = Math.abs(rail(s + 6).h - rail(s).h) > 1e-4 ? 1 : 0,
    fast = Math.min(1, Math.abs(v) / 14);
  nod += (-acc * 0.0022 - nod) * k;
  lean += (bend * Math.min(0.02, (v * v) / 40 / 9.81 / 6) - lean) * k;
  for (let c = 0; c < 2; c++) {
    // the second car is the first one turned round, so there is a cab at either end
    const s0 = c ? s + 2 * LEN + GAP : s,
      d = c ? -1 : 1;
    between(s0 + d * BOGIE[0], s0 + d * BOGIE[1], car);
    at(s0 + d * BOGIE[0], P);
    F.setFromMatrixColumn(car, 2);
    car.setPosition(P.addScaledVector(F, BOGIE[0]));
    for (let b = 0; b < 2; b++) {
      const sb = s0 + d * BOGIE[b];
      between(sb - AXLE, sb + AXLE, m);
      m.setPosition(at(sb, P));
      setAll(sets.bogie, c * 2 + b, m);
      for (let w = 0; w < 2; w++) {
        const sw = sb + (w ? AXLE : -AXLE);
        a.makeRotationX((-sw / WHEEL) % (Math.PI * 2));
        m.setPosition(at(sw, P).setY(RAIL + WHEEL));
        setAll(sets.wheels, (c * 2 + b) * 2 + w, X0.multiplyMatrices(m, a));
      }
    }
    const shake = fast * 0.0016 * Math.sin(t * 7.3 + c * 2) + fast * 0.0011 * Math.sin(t * 11.9 + c),
      heave = fast * 0.004 * Math.sin(t * 8.7 + c * 1.3);
    // turn about a point between the bogies, near the floor
    a.makeRotationFromEuler(E.set(nod * d, 0, lean * d + shake));
    a.setPosition(0, 0.9 + heave, -LEN / 2);
    car.multiply(a);
    car.multiply(a.makeTranslation(0, -0.9, LEN / 2));
    setAll(sets.car, c, car);
    for (let i = 0; i < 2; i++)
      for (let sd = 0; sd < 2; sd++) {
        // the side at the platform: the right one of the first car, the left one of the second
        const o = (sd === c ? open : 0) * OPEN,
          n = (c * 2 + i) * 2 + sd;
        a.makeRotationY(sd ? Math.PI : 0);
        a.setPosition(0, 0, DOORS[i]);
        m.multiplyMatrices(car, a);
        setAll(sets.fore, n, X0.multiplyMatrices(m, a.makeTranslation(0, 0, o)));
        setAll(sets.aft, n, X0.multiplyMatrices(m, a.makeTranslation(0, 0, -o)));
      }
  }
};
const X0 = new THREE.Matrix4(),
  E = new THREE.Euler();
let shown = null;
tick.push((t) => {
  const s = along(t),
    open = doors(t);
  train.visible = s > -45 && s < FAR - 1 && !train.hold;
  // its engine and wheels, from where it is: the middle of the nearer car
  if (train.visible && window.__train_sound && window.Sound?.mode === 'all') {
    at(s + LEN / 2, P).sub(M.cam.position);
    const dist = P.length();
    window.__train_sound({ s, v: train.moving ? speed : 0, dist, pan: P.x / dist, doors: open });
  }
  // while it stands still there is nothing to move
  const now = s + open * 1e4;
  if (now === shown && Math.abs(nod) < 1e-5) {
    was = t;
    train.moving = false;
    return;
  }
  // its shadow has to keep up with it, so the maps of the sun are drawn on every frame meanwhile
  train.moving = train.visible;
  shown = now;
  stand(s, t, open);
});
window.__train = train;
