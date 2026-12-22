// An upright phone shows a third of the platform at a time. The station keeps its size and a finger pulls the view along
// it; let go, and it glides on and comes to rest in front of the next thing worth standing at.
import * as M from './main.js';
const { L, look, time, ROW, WIDE, STILL, CALM } = M;

// how far left of the stairs the boards on that side are looked at
export const LEFT = 226;
// where to stand, in units of the layout: the big sign, the boards left of the stairs, those right of them, the days
export const stops = {
  show: () => 31 - WIDE * 7 + 190 * (0.86 + WIDE * 0.14) + Math.max(0, L.LW - 1440) * 0.11 + L.IL,
  left: () => L.VX - LEFT * ROW,
  right: () => L.VX + 240 * ROW,
  days: () => L.LW - 90 - L.IR,
};
const NAMES = Object.keys(stops),
  // never so far that the station would end inside the window
  hold = (x) => {
    const v = L.W / L.S / 2;
    return Math.min(L.LW + 150 - v, Math.max(v - 60, x));
  },
  place = (n) => hold(stops[n]());
let x = 0,
  v = 0,
  goal = 'left',
  grip = null;
const set = (u) => {
  x = u;
  L.PAN = L.WALK ? x * L.S - L.W / 2 : 0;
};
set(place(goal));
export const at = () => goal;
export const to = (n) => {
  if (!L.WALK || grip) return;
  goal = n;
  if (CALM || STILL) {
    v = 0;
    set(place(n));
    look(1);
  }
};
// one stop further in either direction
export const step = (d) => to(NAMES[Math.min(3, Math.max(0, NAMES.indexOf(goal) + d))]);
// the stop from which a point of the layout is best seen
export const nearest = (u) => NAMES.reduce((a, b) => (Math.abs(place(b) - u) < Math.abs(place(a) - u) ? b : a));
// Times are the finger's own, not those of the moment the page got round to it: a slow frame must not swallow a flick.
export const grab = (t) => {
  if (L.WALK) grip = { x, last: x, t, v: 0 };
};
// `d` is how far the finger has gone, in pixels
export const pull = (d, now) => {
  if (!grip) return;
  const u = grip.x - d / L.S,
    e = hold(u),
    dt = Math.max(1, now - grip.t) / 1000;
  // past either end it stretches and gives way less and less
  set(e + (u - e) * 0.32);
  grip.v += ((x - grip.last) / dt - grip.v) * Math.min(1, dt / 0.04);
  grip.last = x;
  grip.t = now;
  look(1);
};
export const drop = (now) => {
  if (!grip) return;
  // a finger that has come to rest before it lifts throws nothing
  v = now - grip.t > 90 ? 0 : Math.max(-3200, Math.min(3200, grip.v));
  const from = NAMES.indexOf(nearest(grip.x));
  grip = null;
  let i = NAMES.indexOf(nearest(x + v * 0.24));
  // a short flick is meant too
  if (i === from && Math.abs(v) > 260) i = Math.min(3, Math.max(0, from + Math.sign(v)));
  goal = NAMES[i];
};
let last = time.value;
export const glide = () => {
  const d = Math.min(0.05, Math.max(0, time.value - last));
  last = time.value;
  if (!L.WALK || grip) return;
  const g = place(goal);
  if (Math.abs(g - x) < 0.05 && Math.abs(v) < 0.5) return;
  // a spring without any swing in it
  const w = 7.5,
    e = Math.exp(-w * d),
    q = x - g,
    k = v + w * q;
  v = (v - w * k * d) * e;
  set(g + (q + k * d) * e);
  look(1);
};
M.fits.push(() => {
  v = 0;
  set(place(goal));
});
