// The station's sounds, made sample by sample out of what happens when things touch. Nothing here is a recording.
//
// Four things make a sound.
//   A touch has a length. Steel meets steel for a tenth of a millisecond and a fingertip for three. The shorter it
//   is the brighter it rings what it hits, and hardly anything touches only once.
//   A body answers. It has dozens of ways to ring, close together and unrelated, and the high ones die first.
//   Rubbing is thousands of small touches, uneven in time and in size.
//   Air and water are noise whose edge never holds still, and a bubble is a small bell made of water.
//
// No DOM and no Web Audio: sound.js runs this in a worker and Node runs it for the bench.
//   VOICES  [{ name, takes, render(sampleRate, take, params) -> Float32Array[], loop, gain, about }]
// The loudness of a one-shot is in its samples, so they all play at gain 1 and stand right beside each other. A loop
// is kept at -26 to -22 LUFS and `gain` says how far to turn it down beside the one-shots.

let SR = 48000;
const TAU = Math.PI * 2;

// ---- chance -------------------------------------------------------------------------------------------------------
let seed = 1;
const sow = (n) => {
  seed = n >>> 0;
};
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const hash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
const near = (x, by) => x * (1 + (rnd() * 2 - 1) * by);
const from = (a, b) => a + (b - a) * rnd();
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(TAU * rnd());
// Mean 1 with a long tail: most touches are small and a few are not.
const heavy = (s) => Math.min(6, Math.exp(s * gauss() - (s * s) / 2));
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const mix = (a, b, u) => a + (b - a) * u;
const ease = (u) => {
  u = clamp(u, 0, 1);
  return u * u * (3 - 2 * u);
};
// 0 to 1 and back to 0, highest at `peak`
const hill = (u, peak) => {
  if (u <= 0 || u >= 1) return 0;
  return u < peak
    ? 0.5 - 0.5 * Math.cos((Math.PI * u) / peak)
    : 0.5 + 0.5 * Math.cos((Math.PI * (u - peak)) / (1 - peak));
};
// A value that strolls: about `hz` changes of mind a second, mean 0, about one wide. With `round` it comes back to
// where it began after `secs`, for the loops.
const stroll = (secs, hz, round) => {
  const n = round ? Math.max(3, Math.round(secs * hz)) : Math.ceil(secs * hz) + 3,
    v = [],
    k = round ? n / secs : hz;
  for (let i = 0; i < n; i++) v.push(gauss() * 0.8);
  return (t) => {
    let x = t * k;
    if (round) x = ((x % n) + n) % n;
    else x = clamp(x, 0, n - 2);
    const i = Math.floor(x);
    let u = x - i;
    u = u * u * (3 - 2 * u);
    const a = v[i],
      b = v[round ? (i + 1) % n : i + 1];
    return a + (b - a) * u;
  };
};
// White noise by the yard, cheaper than gauss() and the same to a filter.
const hiss = (n) => {
  const x = new Float32Array(n);
  let s = (rnd() * 4294967296) >>> 0 || 1;
  for (let i = 0; i < n; i++) {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    x[i] = (s | 0) * 8.0654e-10;
  }
  return x;
};

// ---- tape ---------------------------------------------------------------------------------------------------------
const tape = (secs) => new Float32Array(Math.ceil(secs * SR));
// With `round` the tape is a ring: what runs off the end comes in again at the start.
const lay = (out, x, at, a = 1, round = false) => {
  const o = Math.round(at * SR),
    len = out.length;
  if (round) {
    for (let i = 0; i < x.length; i++) out[(((o + i) % len) + len) % len] += x[i] * a;
    return;
  }
  const n = Math.min(x.length, len - o);
  for (let i = Math.max(0, -o); i < n; i++) out[o + i] += x[i] * a;
};
// Two channels and a place for each thing in them: louder in the near ear and there first. x runs from -1 to 1, or is
// a path over the seconds of the piece.
const stage = (secs, round) => {
  const st = [tape(secs), tape(secs)];
  st.round = !!round;
  return st;
};
const put = (st, x, at, pan, a = 1) => {
  const o = Math.round((at || 0) * SR),
    n = x.length,
    len = st[0].length,
    moving = typeof pan === 'function';
  let p = moving ? 0 : pan,
    gl = 0,
    gr = 0,
    late = 0;
  for (let i = 0; i < n; i++) {
    if (!(i & 63)) {
      if (moving) p = pan(i / SR);
      gl = a * Math.cos(((p + 1) * Math.PI) / 4) * Math.SQRT2;
      gr = a * Math.sin(((p + 1) * Math.PI) / 4) * Math.SQRT2;
      late = Math.round(p * 0.0003 * SR);
    }
    let l = o + i + Math.max(0, late),
      r = o + i + Math.max(0, -late);
    if (st.round) {
      l = ((l % len) + len) % len;
      r = ((r % len) + len) % len;
    }
    if (l >= 0 && l < len) st[0][l] += x[i] * gl;
    if (r >= 0 && r < len) st[1][r] += x[i] * gr;
  }
};

// ---- touches ------------------------------------------------------------------------------------------------------
// How hard the hand was this time, about 1. A harder blow is a shorter one, so it is brighter as well as louder.
let hand = 1;
// No two blows find a thing quite the same: warmer, held another way, struck a finger's breadth along.
let strain = 1;
// One contact: a push that rises and falls over `ms`, as two rounded things pressed together do. Its area is what it
// gives the body, so a short one and a long one of the same weight move the low modes alike and only the short one
// reaches the high ones.
const touch = (F, at, ms, a, grit) => {
  ms /= Math.sqrt(hand);
  const o = at * SR,
    n = Math.max(1.6, (ms * SR) / 1000),
    i0 = Math.max(0, Math.ceil(o)),
    i1 = Math.min(F.length - 1, Math.floor(o + n));
  if (i1 < i0) {
    if (i0 < F.length) F[i0] += a;
    return;
  }
  let sum = 0;
  for (let i = i0; i <= i1; i++) sum += Math.pow(Math.sin((Math.PI * (i - o + 0.02)) / (n + 0.04)), 1.5) || 0;
  if (!(sum > 0)) {
    F[i0] += a;
    return;
  }
  const k = a / sum;
  for (let i = i0; i <= i1; i++) {
    const w = Math.pow(Math.sin((Math.PI * (i - o + 0.02)) / (n + 0.04)), 1.5) || 0;
    // Two real surfaces meet at their high spots, and those give way unevenly.
    F[i] += k * w * (grit ? Math.max(0, 1 + grit * gauss()) : 1);
  }
};
// It comes back, sooner and weaker each time, and never by the same amount.
const bounce = (F, at, ms, a, o = {}) => {
  let gap = o.gap || 0.004,
    t = at;
  for (let k = 0; k < (o.n || 3); k++) {
    touch(F, t, ms * from(0.8, 1.3), a, o.grit === undefined ? 0.5 : o.grit);
    t += gap * from(0.6, 1.4);
    gap *= o.close || 0.62;
    a *= (o.loss || 0.45) * from(0.6, 1.4);
  }
  return t;
};
// Rubbing. rate, size and ms are functions of how far along it is (0 to 1).
const rub = (F, at, secs, o) => {
  const end = Math.min(at + secs, F.length / SR),
    folds = stroll(secs, o.folds || 16, o.round),
    depth = o.depth === undefined ? 0.8 : o.depth;
  let t = at;
  for (;;) {
    t += -Math.log(1 - rnd()) / Math.max(30, o.rate((t - at) / secs));
    if (t >= end) return;
    const u = (t - at) / secs,
      fold = Math.exp(depth * folds(t - at));
    touch(
      F,
      t,
      (typeof o.ms === 'function' ? o.ms(u) : o.ms) * heavy(0.5),
      o.size(u) * fold * heavy(o.tail || 1) * (rnd() < 0.5 ? -1 : 1),
    );
  }
};
// Dry friction: it holds, lets go, and holds again. The body hears a row of small jerks whose spacing wanders.
const creak = (F, at, secs, o) => {
  const w = stroll(secs, 11),
    hold = stroll(secs, 6);
  let t = at;
  while (t < at + secs) {
    const u = (t - at) / secs,
      hz = mix(o.from, o.to, u) * Math.exp(0.35 * w(t - at)),
      a = o.size(u) * clamp(0.75 + 0.7 * hold(t - at), 0, 2);
    if (a > 0.02) bounce(F, t, o.ms, a, { n: 2, gap: 0.0011, loss: 0.5, grit: 0.8 });
    t += clamp(heavy(0.55), 0.35, 3) / hz;
  }
};

// ---- bodies -------------------------------------------------------------------------------------------------------
// What an object can ring at. Cast once from its own name, so it is the same object in every take. `even` spaces the
// modes by hertz, as a plate does; without it they crowd toward the bottom, as in a box of parts. t is the seconds a
// 1 kHz mode takes to fall 60 dB and s says how much sooner the high ones go. tone is its colour: the decibels of
// energy it gives back in each octave from 63 Hz to 16 kHz, whatever the number of modes there.
const colour = (tone, f) => {
  const x = clamp(Math.log(f / 63) / Math.LN2, 0, 7.999),
    k = Math.floor(x);
  return mix(tone[k], tone[k + 1], x - k);
};
let cast = {};
const body = (name, o) => {
  if (cast[name]) return cast[name];
  const keep = seed,
    m = [];
  sow(hash(name));
  for (let i = 0; i < o.n; i++) {
    const u = (i + rnd()) / o.n,
      f = o.even ? o.lo + (o.hi - o.lo) * u : o.lo * Math.pow(o.hi / o.lo, u),
      t = o.t * Math.pow(f / 1000, -(o.s || 0.5)) * from(0.65, 1.45),
      crowd = o.even ? f : 1;
    // what the thing hardly gives back at all is not worth the sums
    if (colour(o.tone, f) < -44) continue;
    m.push({
      f,
      t,
      g:
        ((rnd() < 0.5 ? -1 : 1) * (0.35 + 0.75 * Math.abs(gauss())) * Math.pow(10, colour(o.tone, f) / 20)) /
        Math.sqrt(t * crowd),
    });
    // Nothing is quite even, so many a mode has a twin a few hertz off, and the two beat as they die.
    if (o.twin && rnd() < o.twin) {
      const p = m[m.length - 1];
      m.push({ f: f + from(2, 9), t: t * from(0.7, 1.1), g: p.g * from(0.4, 0.9) });
    }
  }
  // Every body gives back the same energy for the same blow.
  let e = 0;
  for (const x of m) e += x.g * x.g * x.t;
  e = Math.sqrt((4 * 6.908) / (SR * e));
  for (const x of m) x.g *= e;
  seed = keep;
  return (cast[name] = m);
};
// Things that ring on purpose: a table of [ratio, dB, seconds], every partial a close pair, because nothing cast or
// turned is quite round.
const ringing = (name, f, table, o = {}) => {
  if (cast[name]) return cast[name];
  const keep = seed,
    m = [];
  sow(hash(name));
  for (const p of table) {
    const at = f * p[0] * near(1, o.out === undefined ? 0.004 : o.out),
      g = Math.pow(10, p[1] / 20),
      split = o.apart ? from(o.apart[0], o.apart[1]) / at : from(0.0012, 0.006);
    m.push({ f: at, g: g * from(0.6, 0.8), t: p[2] * from(0.85, 1.15) });
    m.push({ f: at * (1 + split), g: -g * from(o.beat || 0.15, o.beat ? 0.8 : 0.45), t: p[2] * from(0.75, 1.1) });
  }
  let e = 0;
  for (const x of m) e += x.g * x.g;
  for (const x of m) x.g /= Math.sqrt(e);
  seed = keep;
  return (cast[name] = m);
};
// A push F, at `at`, through a body. `point` is how much the place it was struck changes from take to take, `tune`
// moves the whole body up or down, and on a `round` tape the ringing runs over the end and in again at the start.
const ring = (out, at, F, modes, a, point = 0.6, tune = 1, round = false) => {
  const o = Math.round(at * SR),
    nF = F.length,
    len = out.length,
    room = round ? Infinity : len - o;
  let first = 0,
    last = nF;
  while (first < nF && !F[first]) first++;
  while (last > first && !F[last - 1]) last--;
  tune *= strain;
  for (const m of modes) {
    const f = m.f * tune;
    if (f > SR * 0.45) continue;
    const w = (TAU * f) / SR,
      r = Math.exp(-6.908 / (m.t * SR)),
      b1 = 2 * r * Math.cos(w),
      b2 = r * r,
      g = a * m.g * r * Math.sin(w) * (1 + point * (rnd() * 2 - 1)) * (rnd() < 0.18 ? -1 : 1),
      stop = Math.min(room, last + Math.ceil(m.t * SR * 0.92));
    let y1 = 0,
      y2 = 0,
      x1 = 0;
    if (round) {
      for (let i = first; i < stop; i++) {
        const y = b1 * y1 - b2 * y2 + g * x1;
        x1 = i < nF ? F[i] : 0;
        y2 = y1;
        y1 = y;
        out[(o + i) % len] += y;
      }
    } else {
      for (let i = first; i < stop; i++) {
        const y = b1 * y1 - b2 * y2 + g * x1;
        x1 = i < nF ? F[i] : 0;
        y2 = y1;
        y1 = y;
        out[o + i] += y;
      }
    }
  }
};
// The air the contact itself pushes: no pitch, all edge.
const edge = (out, at, F, a) => {
  const o = Math.round(at * SR),
    n = Math.min(F.length, out.length - o);
  for (let i = 1; i < n; i++) out[o + i] += a * (F[i] - F[i - 1]);
};

// ---- filters, air and water ---------------------------------------------------------------------------------------
// One pole; hz may be a function of seconds. The 1e-24 keeps a filter that is left alone with silence from creeping
// toward zero for ever, which a processor does very slowly.
const low = (x, hz) => {
  const moving = typeof hz === 'function';
  let y = 0,
    k = moving ? 0 : 1 - Math.exp((-TAU * hz) / SR);
  for (let i = 0; i < x.length; i++) {
    if (moving && !(i & 31)) k = 1 - Math.exp((-TAU * hz(i / SR)) / SR);
    y += k * (x[i] - y) + 1e-24;
    x[i] = y;
  }
  return x;
};
const high = (x, hz) => {
  const k = 1 - Math.exp((-TAU * hz) / SR);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    y += k * (x[i] - y) + 1e-24;
    x[i] -= y;
  }
  return x;
};
// A hump or a hollow in the response `q` wide, as a horn or a pipe puts one there.
const hump = (x, hz, q, dB) => {
  const A = Math.pow(10, dB / 40),
    w = (TAU * hz) / SR,
    al = Math.sin(w) / (2 * q),
    a0 = 1 + al / A,
    b0 = (1 + al * A) / a0,
    b1 = (-2 * Math.cos(w)) / a0,
    b2 = (1 - al * A) / a0,
    a2 = (1 - al / A) / a0;
  let x1 = 0,
    x2 = 0,
    y1 = 0,
    y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const y = b0 * x[i] + b1 * x1 + b2 * x2 - b1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = y;
    x[i] = y;
  }
  return x;
};
// What was written past the end of a ring comes in again at its start.
const folded = (x, n) => {
  for (let i = n; i < x.length; i++) x[i - n] += x[i];
  return x.slice(0, n);
};
// A loop has no first sample, so its filters must already be running when it starts: let them hear the end first.
const lapped = (x, f) => {
  const p = Math.min(x.length, Math.floor(0.4 * SR)),
    y = new Float32Array(x.length + p);
  y.set(x.subarray(x.length - p), 0);
  y.set(x, p);
  f(y);
  x.set(y.subarray(p));
  return x;
};
// Turbulence. `amp` and `top` are functions of 0 to 1; both wander besides, the edge with the force, because harder
// air is brighter air.
const blow = (out, at, secs, o) => {
  const n = Math.floor(secs * SR),
    x = new Float32Array(n),
    g1 = stroll(secs, o.gust || 9),
    g2 = stroll(secs, (o.gust || 9) * 3.7),
    e = stroll(secs, 23),
    kh = 1 - Math.exp((-TAU * (o.bottom || 60)) / SR),
    dep = o.depth === undefined ? 0.45 : o.depth;
  let a = 0,
    k = 0,
    y1 = 0,
    y2 = 0,
    y3 = 0,
    hp = 0,
    s = (rnd() * 4294967296) >>> 0 || 1;
  for (let i = 0; i < n; i++) {
    if (!(i & 31)) {
      const t = i / SR,
        u = i / n,
        g = dep * g1(t) + 0.5 * dep * g2(t);
      a = o.amp(u) * Math.exp(g);
      k = 1 - Math.exp((-TAU * clamp(o.top(u) * Math.exp(0.5 * g + 0.12 * e(t)), 30, 18000)) / SR);
    }
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    y1 += k * ((s | 0) * 8.0654e-10 - y1);
    y2 += k * (y1 - y2);
    y3 += Math.min(1, k * 2.6) * (y2 - y3);
    hp += kh * (y3 - hp);
    x[i] = (y3 - hp) * a;
  }
  if (o.through) o.through(x);
  if (out) lay(out, x, at, 1);
  return x;
};
// A bubble is a spring of air in a weight of water, and its note is set by its size alone: 3.26 m/s over the radius.
// It is kicked once as it closes, sings higher as it nears the surface, and is jostled by the water all the while.
const bubble = (out, at, mm, a, o = {}) => {
  const f = 3260 / mm,
    // heat and sound carry its energy off: the smaller it is the sooner it has done
    t60 = (o.life || 0.55) * (6.908 / (Math.PI * f * (0.014 + 1.1e-5 * f))),
    n = Math.ceil(t60 * 1.15 * SR),
    r = Math.exp(-6.908 / (t60 * SR)),
    rise = o.rise === undefined ? from(0.05, 0.16) : o.rise,
    kick = Math.max(3, Math.round(((o.soft || 0.3) * SR) / f)),
    stir = (o.stir === undefined ? 0.06 : o.stir) * Math.sqrt(1 - r * r),
    start = Math.round(at * SR),
    len = out.length;
  let y1 = 0,
    y2 = 0,
    b1 = 0,
    sn = 0,
    s = (rnd() * 4294967296) >>> 0 || 1;
  for (let i = 0; i < n; i++) {
    if (!(i & 15)) {
      const w = (TAU * f * (1 + rise * Math.pow(i / n, 0.7))) / SR;
      b1 = 2 * r * Math.cos(w);
      sn = Math.sin(w);
    }
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    const x = (i < kick ? Math.sin((Math.PI * i) / kick) / kick : 0) + stir * (s | 0) * 4.6566e-10 * (1 - i / n),
      y = b1 * y1 - r * r * y2 + x * sn * 2;
    y2 = y1;
    y1 = y;
    let j = start + i;
    if (o.round) j = ((j % len) + len) % len;
    else if (j >= len) break;
    out[j] += a * y * (o.slow && i < o.slow ? i / o.slow : 1);
  }
};
// A whistle from a throat: one line that wanders, with the overtones a reed gives it and breath beside it.
const whistle = (out, at, secs, o) => {
  const n = Math.floor(secs * SR),
    x = new Float32Array(n),
    wob = stroll(secs, 70),
    tr = stroll(secs, 28),
    h = o.h || [1, 0.12, 0.05];
  let ph = rnd() * TAU,
    f = 0,
    a = 0;
  for (let i = 0; i < n; i++) {
    if (!(i & 7)) {
      const u = i / n,
        t = i / SR;
      f = o.f(u) * (1 + (o.shake || 0.006) * wob(t));
      a = o.a(u) * Math.max(0, 1 + (o.rough || 0.2) * tr(t));
    }
    ph += (TAU * f) / SR;
    let y = 0;
    for (let k = 0; k < h.length; k++) if ((k + 1) * f < SR * 0.45) y += h[k] * Math.sin((k + 1) * ph + k * 0.7);
    x[i] = a * y;
  }
  if (o.through) o.through(x);
  if (out) lay(out, x, at, 1, o.round);
  return x;
};

// ---- what the station is made of ----------------------------------------------------------------------------------
const STUFF = {
  //                                                                63  125  250  500   1k   2k   4k   8k  16k
  // enamelled steel: the glass coat takes the sing out of the plate and leaves a clean, short clank
  enamel: {
    lo: 170,
    hi: 15000,
    n: 72,
    even: true,
    twin: 0.3,
    t: 0.13,
    s: 0.5,
    tone: [-44, -26, -13, -6, -3, -3, -6, -11, -20],
  },
  blade: {
    lo: 1100,
    hi: 17500,
    n: 60,
    even: true,
    twin: 0.3,
    t: 0.075,
    s: 0.4,
    tone: [-60, -60, -50, -30, -16, -8, -3, -2, -8],
  },
  brass: {
    lo: 300,
    hi: 16000,
    n: 72,
    even: true,
    twin: 0.4,
    t: 0.42,
    s: 0.6,
    tone: [-50, -34, -18, -9, -5, -3, -4, -8, -16],
  },
  // small steel: springs, pawls and contacts
  contact: {
    lo: 900,
    hi: 17000,
    n: 66,
    even: true,
    t: 0.034,
    s: 0.4,
    tone: [-60, -60, -50, -34, -22, -10, -2, -4, -12],
  },
  latch: { lo: 500, hi: 17000, n: 72, even: true, t: 0.09, s: 0.45, tone: [-60, -60, -40, -24, -15, -10, -4, -3, -10] },
  click: { lo: 1300, hi: 17500, n: 60, even: true, t: 0.04, s: 0.4, tone: [-60, -60, -60, -40, -26, -10, -3, -2, -9] },
  spring: {
    lo: 700,
    hi: 14000,
    n: 60,
    even: true,
    twin: 0.5,
    t: 0.11,
    s: 0.5,
    tone: [-60, -50, -34, -20, -10, -5, -4, -8, -16],
  },
  iron: { lo: 260, hi: 13000, n: 96, even: true, t: 0.075, s: 0.4, tone: [-50, -36, -24, -14, -8, -6, -7, -11, -20] },
  // boxes and frames that small parts are screwed into
  housing: { lo: 150, hi: 10000, n: 80, t: 0.07, s: 0.45, tone: [-36, -18, -8, -5, -4, -6, -10, -16, -28] },
  bezel: { lo: 300, hi: 12000, n: 78, t: 0.036, s: 0.5, tone: [-50, -40, -24, -13, -7, -2, -8, -15, -28] },
  bakelite: { lo: 700, hi: 15000, n: 66, t: 0.017, s: 0.3, tone: [-60, -50, -32, -16, -7, -3, -4, -9, -18] },
  cap: { lo: 900, hi: 13000, n: 60, t: 0.02, s: 0.35, tone: [-60, -50, -32, -15, -6, -3, -6, -12, -22] },
  cabinet: { lo: 62, hi: 9500, n: 90, twin: 0.2, t: 0.15, s: 0.45, tone: [-9, -4, -3, -5, -8, -10, -14, -20, -30] },
  frame: { lo: 480, hi: 15000, n: 66, even: true, t: 0.055, s: 0.5, tone: [-60, -44, -26, -13, -6, -4, -5, -9, -17] },
  tube: {
    lo: 260,
    hi: 9000,
    n: 60,
    even: true,
    twin: 0.5,
    t: 0.26,
    s: 0.6,
    tone: [-60, -32, -15, -8, -6, -8, -12, -18, -28],
  },
  // glazing: acrylic is dull where glass would sing
  acrylic: { lo: 100, hi: 5500, n: 60, t: 0.045, s: 0.35, tone: [-18, -8, -3, -3, -7, -13, -22, -32, -44] },
  pane: { lo: 400, hi: 12000, n: 60, even: true, t: 0.05, s: 0.4, tone: [-50, -34, -20, -10, -6, -4, -7, -12, -22] },
  // timber, cork and paper
  desk: { lo: 58, hi: 6500, n: 72, t: 0.19, s: 0.25, tone: [-6, -3, -5, -10, -14, -20, -26, -34, -44] },
  wood: { lo: 90, hi: 9000, n: 72, t: 0.12, s: 0.3, tone: [-14, -7, -4, -5, -8, -12, -18, -25, -34] },
  pencil: { lo: 900, hi: 14000, n: 60, t: 0.012, s: 0.3, tone: [-60, -50, -30, -16, -8, -4, -4, -8, -16] },
  cork: { lo: 70, hi: 2800, n: 50, t: 0.024, s: 0.4, tone: [-7, -3, -5, -11, -19, -30, -42, -52, -60] },
  card: { lo: 260, hi: 16000, n: 72, t: 0.028, s: 0.3, tone: [-40, -26, -16, -11, -8, -7, -7, -7, -12] },
  paper: { lo: 120, hi: 9500, n: 120, t: 0.034, s: 0.3, tone: [-24, -12, -5, -4, -6, -9, -14, -20, -30] },
  // soft things
  skin: { lo: 70, hi: 2600, n: 40, t: 0.02, s: 0.4, tone: [-8, -3, -4, -9, -16, -26, -40, -50, -60] },
  rubber: { lo: 60, hi: 3000, n: 50, t: 0.03, s: 0.5, tone: [-6, -3, -5, -10, -18, -28, -40, -50, -60] },
  strap: { lo: 900, hi: 9000, n: 50, even: true, t: 0.03, s: 0.4, tone: [-60, -60, -50, -30, -6, -2, -4, -12, -24] },
  // enamel as it is heard: the quick bright partials of the plate, gone in a fifth of a second
  plate: {
    lo: 1300,
    hi: 9500,
    n: 56,
    even: true,
    twin: 0.3,
    t: 0.2,
    s: 0.5,
    tone: [-60, -60, -50, -30, -11, -3, -3, -6, -14],
  },
  // a fingertip: all it has is a soft patch between one and two and a half kilohertz
  pad: { lo: 800, hi: 3000, n: 40, t: 0.009, s: 0.2, tone: [-60, -60, -40, -16, -3, -2, -12, -30, -50] },
  // the railcar and what it runs on
  runner: { lo: 600, hi: 6500, n: 60, even: true, t: 0.028, s: 0.3, tone: [-60, -60, -44, -14, -5, -3, -5, -13, -26] },
  buffer: { lo: 80, hi: 210, n: 12, t: 0.02, s: 0.5, tone: [-2, 0, -3, -30, -60, -60, -60, -60, -60] },
  clatter: { lo: 900, hi: 5200, n: 44, even: true, t: 0.014, s: 0.3, tone: [-60, -60, -60, -30, -8, -2, -2, -10, -24] },
  leaf: { lo: 68, hi: 6000, n: 72, twin: 0.2, t: 0.085, s: 0.4, tone: [-8, -3, -3, -6, -10, -15, -22, -30, -40] },
  track: { lo: 200, hi: 9000, n: 60, even: true, t: 0.05, s: 0.4, tone: [-50, -28, -12, -6, -4, -6, -10, -16, -26] },
  rail: {
    lo: 330,
    hi: 6500,
    n: 60,
    even: true,
    twin: 0.4,
    t: 0.24,
    s: 0.6,
    tone: [-60, -34, -14, -6, -3, -6, -12, -20, -30],
  },
  wheel: {
    lo: 420,
    hi: 8000,
    n: 40,
    even: true,
    twin: 0.6,
    t: 0.3,
    s: 0.5,
    tone: [-60, -50, -22, -9, -4, -5, -9, -16, -26],
  },
  ground: { lo: 46, hi: 520, n: 40, t: 0.11, s: 0.3, tone: [-5, 0, -5, -15, -36, -60, -60, -60, -60] },
  carbody: { lo: 28, hi: 1400, n: 60, t: 0.1, s: 0.35, tone: [-9, -2, -2, -7, -14, -24, -38, -60, -60] },
  disc: { lo: 600, hi: 9000, n: 50, even: true, t: 0.12, s: 0.5, tone: [-60, -60, -30, -14, -7, -4, -6, -12, -22] },
  clockcase: { lo: 420, hi: 14000, n: 70, t: 0.075, s: 0.45, tone: [-50, -40, -30, -20, -8, -4, -3, -5, -11] },
};
// The same kind of thing, another one of it: there are sixteen signs and no two plates are alike.
const B = (name, i) => (i === undefined ? body(name, STUFF[name]) : body(name + '#' + i, STUFF[name]));
// Every other way it can ring, and each a little louder: enough for what is heard under something else.
const thin = (name, k = 2) => {
  const id = (typeof name === 'string' ? name : 'x') + '%' + k,
    m = typeof name === 'string' ? B(name) : name;
  if (typeof name !== 'string')
    return m.filter((x, i) => i % k === 0).map((x) => ({ f: x.f, g: x.g * Math.sqrt(k), t: x.t }));
  return (
    cast[id] || (cast[id] = m.filter((x, i) => i % k === 0).map((x) => ({ f: x.f, g: x.g * Math.sqrt(k), t: x.t })))
  );
};
// The same thing with a hand on it, or bedded in rubber: it gives back as much and holds none of it.
const damped = (name, k) => {
  const id = name + '/' + k;
  return cast[id] || (cast[id] = B(name).map((m) => ({ f: m.f, g: m.g / Math.sqrt(k), t: m.t * k })));
};

// One small mechanical event: a row of touches through a few bodies.
const clack = (out, at, a, o) => {
  const span = 0.012 + (o.n || 3) * (o.gap || 0.003) * 2.2,
    F = tape(span + (o.ms || 0.1) / 1000 + 0.002);
  bounce(F, 0.0006, o.ms || 0.1, 1, o);
  for (const b of o.in) ring(out, at, F, typeof b[0] === 'string' ? B(b[0]) : b[0], a * b[1], o.point, o.tune);
  if (o.edge) edge(out, at, F, a * o.edge);
};
// Weight arriving: a long soft contact, into something big.
const thump = (out, at, a, ms, name, grit, tune) => {
  const F = tape(ms / 1000 + 0.03);
  ms *= from(0.78, 1.28);
  a *= from(0.75, 1.25);
  touch(F, 0.0004, ms, 1, grit === undefined ? 0.25 : grit);
  touch(F, 0.0004 + (ms / 1000) * from(0.5, 0.9), ms * from(0.5, 0.8), from(0.15, 0.4), 0.4);
  ring(out, at, F, typeof name === 'string' ? B(name) : name, a, 0.8, tune);
};
// A blow is never the last of it: a moment later something small and loose answers, a part settles, the hand comes
// away. Quiet, and never on time.
const after = (out, at, a, lo, hi, things) => {
  for (let k = 0, n = 2 + Math.floor(rnd() * 3); k < n; k++) {
    const t = at + lo + (hi - lo) * Math.pow(rnd(), 1.4);
    clack(out, t, a * Math.pow(10, from(-34, -23) / 20) * 1.6, {
      ms: from(0.1, 0.5),
      n: 1 + Math.floor(rnd() * 4),
      gap: from(0.004, 0.016),
      loss: 0.6,
      grit: 0.8,
      in: [[thin(things[Math.floor(rnd() * things.length)]), 1]],
      edge: 0.15,
    });
  }
};
// Leaves do not hiss. Each one that turns over ticks against its neighbour, and a gust is thousands of them.
// dens(t) is how many a second, on a ring if `round`.
const leaves = (secs, dens, o = {}) => {
  const F = tape(secs),
    big = stroll(secs, 31, o.round),
    w0 = o.w0 || 0.1,
    w1 = o.w1 || 0.5;
  let t = 0;
  for (;;) {
    const d = Math.max(4, dens(t));
    t += -Math.log(1 - rnd()) / d;
    if (t >= secs - 0.002) break;
    // a tap, not a tick: it has a little length, and the same weight whatever its length
    const w = Math.max(2, Math.round(from(w0, w1) * 0.001 * SR)),
      a = (heavy(0.3) * Math.exp(0.25 * big(t)) * (rnd() < 0.5 ? -1 : 1) * Math.pow(d, -0.5) * 3) / Math.sqrt(w),
      i0 = Math.floor(t * SR);
    for (let i = 0; i <= w && i0 + i < F.length; i++) F[i0 + i] += (a * 4 * i * (w - i)) / (w * w);
  }
  const f = (x) => {
    high(x, o.bottom || 350);
    low(x, o.top || 800);
    low(x, o.top2 || 7000);
  };
  if (o.round) lapped(F, f);
  else f(F);
  return F;
};

// Wind in a few boughs. Every bough has its own leaves, gets the wind at its own moment, and flutters: leaves on one
// twig knock together a dozen times a second, which is what tells them from rain. `g` is the wind, about 0 to 1.
const rustle = (st, secs, g, o = {}) => {
  const n = st[0].length,
    m = o.boughs || 7,
    round = !!o.round;
  for (let b = 0; b < m; b++) {
    const pan = -0.9 + (1.8 * b) / (m - 1),
      late = from(0, o.late === undefined ? 1.4 : o.late),
      own = stroll(secs, 0.8, round),
      flap = stroll(secs, from(7, 14), round),
      w = (t) => g(t - late) * Math.exp(0.5 * own(t) + (o.flap || 1.8) * flap(t) - 0.3),
      L = leaves(secs, (t) => 60 + (o.dens || 12000) * w(t), {
        bottom: o.bottom || 1500,
        top: o.top || 3500,
        top2: o.top2 || 9000,
        w0: 0.1,
        w1: 0.5,
        round,
      }),
      l = Math.cos(((pan + 1) * Math.PI) / 4),
      r = Math.sin(((pan + 1) * Math.PI) / 4);
    let v = 0;
    for (let i = 0; i < n; i++) {
      if (!(i & 31)) v = w(i / SR);
      st[0][i] += L[i] * v * l;
      st[1][i] += L[i] * v * r;
    }
  }
  return st;
};

// ---- the place ----------------------------------------------------------------------------------------------------
// A platform in the open has no hall. What comes back is the platform under the thing, the quay wall, the water, the
// shelter behind, each a little duller than the last and each from its own side, and then a faint scatter from stones
// and trees that is gone in a third of a second.
let place = null;
const outdoors = (chs, send) => {
  const n = chs[0].length,
    mono = new Float32Array(n);
  for (const c of chs) for (let i = 0; i < n; i++) mono[i] += c[i] / chs.length;
  const L = chs[0],
    R = chs.length > 1 ? chs[1] : chs[0].slice(),
    clear = low(mono.slice(), 5200),
    dull = low(low(mono.slice(), 1700), 2600);
  if (!place) {
    const keep = seed;
    sow(hash('the platform by the water'));
    place = { early: [], late: [[], []] };
    // [ms, level, how dull, side]: platform, post, quay wall, water, shelter, far wall, cutting
    for (const [ms, g, d, side] of [
      [3.1, 0.55, 0.1, 0.1],
      [6.3, -0.34, 0.3, -0.5],
      [11.7, 0.4, 0.5, 0.7],
      [16.9, -0.36, 0.8, -0.6],
      [23.4, 0.3, 0.6, 0.4],
      [31.2, 0.22, 0.9, -0.8],
      [38.6, -0.18, 1, 0.6],
    ])
      place.early.push({ ms, g, d, side, skew: from(0.2, 0.7) });
    for (let c = 0; c < 2; c++)
      for (let k = 0; k < 30; k++) {
        const t = 0.04 + 0.33 * Math.pow((k + rnd()) / 30, 1.3);
        place.late[c].push([t, (rnd() < 0.5 ? -1 : 1) * Math.pow(10, (-60 * (t - 0.04)) / 0.34 / 20) * from(0.5, 1)]);
      }
    seed = keep;
  }
  for (const e of place.early) {
    for (let c = 0; c < 2; c++) {
      const out = c ? R : L,
        o = Math.round(((e.ms + (c ? e.skew : 0) * Math.sign(e.side || 1)) * SR) / 1000),
        g = send * e.g * (1 + (c ? 1 : -1) * e.side * 0.6);
      for (let i = o; i < n; i++) out[i] += g * (clear[i - o] * (1 - e.d) + dull[i - o] * e.d);
    }
  }
  // The scatter is dull, so a sixth of the samples carry all of it.
  const q = 6,
    m = Math.floor(n / q),
    small = new Float32Array(m);
  for (let i = 0; i < m; i++)
    small[i] =
      (dull[i * q] + dull[i * q + 1] + dull[i * q + 2] + dull[i * q + 3] + dull[i * q + 4] + dull[i * q + 5]) / 6;
  for (let c = 0; c < 2; c++) {
    const wet = new Float32Array(m + 1),
      out = c ? R : L;
    for (const [t, g] of place.late[c]) {
      const o = Math.round((t * SR) / q);
      for (let i = o; i < m; i++) wet[i] += g * small[i - o];
    }
    const a = send * 0.3;
    for (let i = 0; i < m * q; i++) {
      const k = Math.floor(i / q),
        u = (i - k * q) / q;
      out[i] += a * (wet[k] + (wet[k + 1] - wet[k]) * u);
    }
  }
  return [L, R];
};

// ---- the level ----------------------------------------------------------------------------------------------------
// How loud a take is to an ear: the loudest 400 ms of it, weighted as BS.1770 weights it, or all of it for a loop.
// The weighting is written for 48 kHz and near enough at 44.1.
const loudness = (chs, whole) => {
  const n = chs[0].length,
    win = whole ? n : Math.min(n, Math.floor(0.4 * SR)),
    sum = new Float64Array(n + 1);
  for (const x of chs) {
    let x1 = 0,
      x2 = 0,
      y1 = 0,
      y2 = 0,
      u1 = 0,
      u2 = 0,
      v1 = 0,
      v2 = 0,
      acc = 0;
    for (let i = 0; i < n; i++) {
      const y =
        1.53512485958697 * x[i] -
        2.69169618940638 * x1 +
        1.19839281085285 * x2 +
        1.69065929318241 * y1 -
        0.73248077421585 * y2;
      x2 = x1;
      x1 = x[i];
      y2 = y1;
      y1 = y;
      const v = y - 2 * u1 + u2 + 1.99004745483398 * v1 - 0.99007225036621 * v2;
      u2 = u1;
      u1 = y;
      v2 = v1;
      v1 = v;
      acc += v * v;
      sum[i + 1] += acc;
    }
  }
  let most = 0;
  for (let i = win; ; i += 480) {
    if (i > n) i = n;
    most = Math.max(most, sum[i] - sum[i - win]);
    if (i === n) break;
  }
  return (
    -0.691 + (10 * Math.log(most / Math.floor(0.4 * SR) / (whole ? n / Math.floor(0.4 * SR) : 1) + 1e-20)) / Math.LN10
  );
};
const CEILING = 0.89;
const finish = (chs, lufs, loop) => {
  if (!loop) for (const x of chs) high(x, 24);
  else
    for (const x of chs) {
      // a ring cannot be filtered from its start, so what it has of a standing push is simply taken off
      let mean = 0;
      for (let i = 0; i < x.length; i++) mean += x[i];
      mean /= x.length;
      for (let i = 0; i < x.length; i++) x[i] -= mean;
    }
  let g = Math.pow(10, (lufs - loudness(chs, loop)) / 20),
    most = 0;
  for (const x of chs) for (let i = 0; i < x.length; i++) most = Math.max(most, Math.abs(x[i]));
  // One stray grain does not turn the whole thing down: it leans over, as tape does, and no further than twice.
  const over = g * most > CEILING;
  g = Math.min(g, (2 * CEILING) / (most || 1));
  for (const x of chs) {
    const n = x.length,
      tail = loop ? 0 : Math.min(n, Math.floor(0.012 * SR));
    for (let i = 0; i < n; i++) x[i] = over ? CEILING * Math.tanh((x[i] * g) / CEILING) : x[i] * g;
    for (let i = 0; i < tail; i++) x[n - 1 - i] *= i / tail;
  }
  return chs;
};
const fade = (x, secs) => {
  const n = Math.min(x.length, Math.floor(secs * SR)),
    o = x.length - n;
  for (let i = 0; i < n; i++) x[o + i] *= 0.5 + 0.5 * Math.cos((Math.PI * i) / n);
  return x;
};
// The end of a loop laid over its beginning, so that it has neither.
const joined = (x, over) => {
  const m = Math.floor(over * SR),
    n = x.length - m,
    out = x.slice(0, n);
  for (let i = 0; i < m; i++) out[i] = x[i] * Math.sqrt(i / m) + x[n + i] * Math.sqrt(1 - i / m);
  return out;
};
// A bed of noise for a loop: made a little too long and joined.
const bed = (secs, o) => joined(blow(null, 0, secs + 0.6, o), 0.6);

// ---- things that ring on purpose ----------------------------------------------------------------------------------
// The hand bell on the counter. A cup rings in fours, sixes and eights round its lip, and each of those again with a
// still line below the lip. What is heard is the second note and the ones above it, bright and gone in half a second,
// over a low first note that is quiet and stays.
const BELL_HZ = 1245;
const bellModes = () => {
  if (cast.bell) return cast.bell;
  const keep = seed,
    t = [];
  sow(40931);
  const flare = from(2.36, 2.5),
    depth = from(1.5, 1.72),
    life = 2.5;
  // the low note stays two seconds and more; everything above it has half a second, the highest less
  const add = (f, db) =>
    t.push([f * near(1, 0.015), db + 1.5 * gauss(), (f < 1.5 ? life : 0.95 * Math.pow(f / 2.7, -0.6)) * near(1, 0.2)]);
  for (let m = 2; m < 7; m++) add(Math.pow(m / 2, flare), [-13, -1, 0, -6, -12][m - 2]);
  for (let m = 2; m < 6; m++) add(Math.pow((m + depth) / 2, flare), [-6, -8, -13, -18][m - 2]);
  // the note between the first two, where the cup bends along its length as well
  add(from(1.62, 1.9), -9);
  // the crown and the loop it hangs by
  add(from(3.1, 4.6), -9);
  add(from(5.6, 8.2), -9);
  seed = keep;
  return ringing('bell', BELL_HZ, t, { apart: [1, 4] });
};
// The clapper on the lip: iron on bronze, a tenth of a millisecond, and it comes back or does not.
const peal = (out, at, a, ms, tick) => {
  const F = tape(0.04);
  bounce(F, 0.0005, ms, 1, { n: 1 + Math.floor(rnd() * 3), gap: from(0.002, 0.008), loss: from(0.2, 0.55), grit: 0.4 });
  ring(out, at, F, bellModes(), a, 0.5, near(1, 0.0015));
  ring(out, at, F, B('iron'), a * tick, 0.5);
};
// A bar of the announcement chime: a free steel bar over a wooden pipe. Its overtones stand at 2.76 and 5.4 times the
// note and further up, and they are gone before the note has properly begun.
const barModes = (i, f) =>
  ringing(
    'bar' + i,
    f,
    [
      [1, 0, 2.3 * Math.pow(f / 700, -0.5)],
      [2.756, -4, 1.1],
      [5.404, -10, 0.4],
      [8.933, -22, 0.09],
      [13.34, -28, 0.05],
      [18.64, -33, 0.03],
    ],
    { apart: [0.4, 1.6], out: 0.003 },
  );
// A wire with a clip on it: nearly a string, a little stiff.
const wireModes = (i) => {
  const t = [],
    f = 880 + 90 * i;
  for (let n = 1; n < 15; n++)
    t.push([n * Math.sqrt(1 + 0.0009 * n * n), -1.6 * (n - 1) - (n % 3 ? 0 : 6), 0.28 * Math.pow(n, -0.7)]);
  return ringing('wire' + i, f, t, { apart: [0.5, 3] });
};

// ---- the pieces of the bigger sounds ------------------------------------------------------------------------------
// A plate that turns on a pivot and falls against its stop. w is its weight: a heavier one is lower, later and louder.
const landing = (x, at, w, plate, o = {}) => {
  const F = tape(0.2);
  bounce(F, 0.0006, (o.ms || 0.2) * Math.sqrt(w), 1, {
    n: o.n || 2 + Math.floor(rnd() * 3),
    gap: (o.gap || 0.022) * Math.sqrt(w) * from(0.7, 1.3),
    close: 0.5,
    loss: o.loss || 0.3,
    grit: 0.5,
  });
  ring(x, at, F, plate, 1, 0.6, near(Math.pow(w, -0.45), 0.02));
  // the stop it meets is a small thing bolted to a post
  ring(x, at, F, B(o.stop || 'housing'), o.post === undefined ? 0.4 : o.post, 0.6);
  edge(x, at, F, 0.2);
};
// A hinge or a pivot under load.
const hinge = (x, at, secs, a, name, lo, hi) => {
  const F = tape(secs + 0.02);
  creak(F, 0, secs, { from: lo * 0.5, to: hi * 0.5, ms: 0.45, size: (u) => hill(u, 0.4) });
  low(F, 2200);
  ring(x, at, F, damped('latch', 0.5), a * 0.5, 0.5);
  ring(x, at, F, typeof name === 'string' ? B(name) : name, a * 0.4, 0.5);
};
// The six things that swing in the pages of the site: what they are made of, how hard they land, what is loose on them.
const SWING = [
  // poster case: acrylic in an aluminium frame
  {
    main: 'frame',
    hard: [
      ['acrylic', 0.3],
      ['pane', 0.5],
    ],
    ms: 0.2,
    loose: ['frame', 'pane'],
    n: 3,
    lufs: 0,
  },
  // enamel board
  {
    main: 'plate',
    hard: [
      ['enamel', 0.22],
      ['housing', 0.12],
    ],
    ms: 0.14,
    loose: ['plate', 'latch'],
    n: 3,
    lufs: 0,
  },
  // wooden counter flap
  { main: 'desk', hard: [['wood', 0.8]], ms: 1.6, loose: ['wood', 'latch'], n: 2, lufs: 1 },
  // brass plate
  { main: 'brass', hard: [['housing', 0.2]], ms: 0.16, loose: ['brass', 'contact'], n: 3, lufs: -1 },
  // steel cabinet door
  { main: 'cabinet', hard: [['iron', 0.7]], ms: 0.5, loose: ['iron', 'latch'], n: 2, lufs: 1 },
  // cork board in a wooden frame
  { main: 'cork', hard: [['wood', 0.45]], ms: 4.5, loose: ['wood', 'pencil'], n: 2, lufs: -2 },
];
const swing = (kind, back) => {
  const K = SWING[clamp(Math.round(kind === undefined ? 1 : kind), 0, 5)],
    x = tape(0.8),
    land = back ? from(0.21, 0.25) : from(0.24, 0.28);
  // on the way back it first comes off whatever held it
  if (back)
    clack(x, 0.003, 0.3, {
      ms: 0.4,
      n: 2,
      gap: 0.006,
      in: [
        [K.loose[1], 1],
        [K.main, 0.5],
      ],
      edge: 0.1,
    });
  hinge(x, back ? 0.02 : 0.004, land - 0.05, 0.1, K.main, from(160, 240), from(300, 460));
  // the air it pushes ahead of itself
  blow(x, 0.02, land, {
    amp: (u) => 0.07 * Math.pow(hill(u, 0.7), 1.5),
    top: (u) => 260 + 700 * hill(u, 0.7),
    gust: 14,
  });
  const a = back ? 0.5 : 1,
    F = tape(0.2);
  bounce(F, 0.0006, K.ms * (back ? 1.5 : 1), 1, {
    n: K.n,
    gap: from(0.028, 0.045),
    close: 0.5,
    loss: back ? 0.22 : 0.32,
    grit: 0.4,
  });
  ring(x, land, F, B(K.main), a, 0.6);
  for (const h of K.hard) ring(x, land, F, B(h[0]), a * h[1], 0.6);
  edge(x, land, F, 0.12 * a);
  after(x, land, a, 0.05, 0.36, K.loose);
  return [x];
};
// The leaves of a railcar door. Opening, it cracks first, rests a tenth of a second, and then runs; shutting is
// one run. What is heard is air, small steel rollers on a steel rail, rubber, and the latch: nothing in it growls.
const slide = (shutting) => {
  const st = stage(2.3),
    x = tape(2.3),
    go = shutting
      ? [[0.08, 1.08, 1]]
      : [
          [0.02, 0.32, 0.6],
          [0.42, 1.42, 1],
        ],
    start = go[0][0],
    end = go[go.length - 1][1],
    v = (u) => ease(u / 0.12) * (1 - 0.45 * ease((u - 0.55) / 0.45)) * ease((1 - u) / 0.03);
  // the valve: a dry click, and the air it lets go, bright and falling
  clack(x, 0.004, 0.2, {
    ms: 0.12,
    n: 2,
    gap: 0.003,
    in: [
      [damped('contact', 0.6), 1],
      [damped('iron', 0.4), 0.6],
    ],
    edge: 0.2,
  });
  blow(x, 0.006, 0.6, {
    amp: (u) => 0.1 * ease(u / 0.2) * Math.pow(1 - u, 1.4),
    top: (u) => 9000 - 5500 * u,
    bottom: 2600,
    gust: 30,
    depth: 0.35,
  });
  for (let l = 0; l < 2; l++) {
    // each leaf on its own rollers, a little out of step with the other
    const lag = l * from(0.006, 0.02),
      y = tape(1.8),
      F = tape(1.7),
      side = l ? 1 : -1,
      p0 = shutting ? 0.55 * side : 0.08 * side,
      p1 = shutting ? 0.08 * side : 0.55 * side;
    for (const [a, b, s] of go) {
      const d = b - a;
      // two smooth surfaces rolling: a soft roar whose brightness goes with the speed
      blow(y, a + lag, d, {
        amp: (u) => 0.35 * s * Math.pow(v(u), 1.3),
        top: (u) => 300 + 1500 * v(u),
        bottom: 130,
        gust: 18,
        depth: 0.8,
      });
      blow(y, a + lag, d, {
        amp: (u) => 0.06 * s * Math.pow(v(u), 1.6),
        top: (u) => 2500 + 4500 * v(u),
        bottom: 1500,
        gust: 40,
        depth: 0.5,
      });
      // the rollers are not round and the rail is not clean: small knocks, closer together the faster it runs
      for (let q = 0.004; q < d - 0.03; ) {
        const u = q / d;
        bounce(F, a + lag + q, from(0.18, 0.5), 0.6 * s * v(u) * heavy(0.6), {
          n: 1 + Math.floor(rnd() * 2),
          gap: 0.004,
          loss: 0.5,
          grit: 0.4,
        });
        q += (from(0.5, 1.6) * 0.02) / Math.max(0.25, v(u));
      }
    }
    ring(y, 0, F, damped('iron', 0.5), 1.2, 0.5);
    ring(y, 0, F, damped('leaf', 0.5), 1.2, 0.5);
    put(st, y, 0, (t) => mix(p0, p1, ease((t - start) / (end - start))), 1);
    // the end of the way: rubber, soft and low, and the pane shivering once in its frame
    const z = tape(0.4);
    thump(z, 0.002, 2.4, from(10, 14), 'buffer', 0.2);
    thump(z, 0.004, 1.6, from(3, 5), 'leaf', 0.3);
    clack(z, 0.022, 0.03, { ms: 0.5, n: 2, gap: 0.012, in: [[damped('pane', 0.5), 1]] });
    put(st, z, end + lag, p1, 1);
    // where the crack ends the leaf only leans on its cushion
    if (!shutting) {
      const c = tape(0.3);
      thump(c, 0.002, 0.7, from(12, 16), 'buffer', 0.2);
      put(st, c, go[0][1] + lag, p0, 1);
    }
  }
  // the latch, last of all
  clack(x, end + from(0.07, 0.11), 0.5, {
    ms: 0.15,
    n: 2,
    gap: 0.005,
    in: [
      ['latch', 1],
      [damped('iron', 0.5), 0.5],
    ],
    edge: 0.15,
  });
  // what is left in the cylinder
  blow(x, end + 0.02, 0.5, {
    amp: (u) => 0.02 * ease(u / 0.25) * Math.pow(1 - u, 2),
    top: (u) => 5500 - 3000 * u,
    bottom: 1800,
    gust: 12,
    depth: 0.5,
  });
  put(st, x, 0, 0, 1);
  return st;
};
// One bogie over a rail joint: each wheel drops into the gap and is caught by the next rail. `far` thins it out for
// a train that is some way off.
const bogie = (speed, level = 1, far = false) => {
  const gap = 2.1 / clamp(speed || 10, 1.5, 40),
    x = tape(gap + 0.6);
  for (let k = 0; k < 2; k++) {
    const t = 0.003 + k * gap * near(1, 0.03),
      a = level * (k ? from(0.7, 1) : from(0.85, 1.15));
    // the weight of it is short: the ballast takes it at once
    thump(x, t, a * 0.5, from(3.2, 4.4), damped('ground', 0.3), 0.3);
    thump(x, t + 0.002, a * 0.3, from(2, 3), damped('carbody', 0.45), 0.3);
    // what is heard is steel on steel, and the rail only says a word after it
    clack(x, t, a * 0.8, {
      ms: from(0.22, 0.36),
      n: 3,
      gap: 0.005,
      loss: 0.4,
      in: [
        [damped('iron', 0.6), 1],
        [damped('track', 0.8), 0.8],
        [damped('rail', 0.6), 0.16],
        [thin(B('wheel', k)), 0.07],
      ],
      edge: 0.08,
    });
    // the fishplate and its bolts
    if (!far) after(x, t, a * 0.5, 0.01, 0.1, ['iron', 'track']);
  }
  return x;
};
// What a horn loudspeaker on a pole does to anything played through it.
const tannoy = (x, drive) => {
  high(x, 300);
  high(x, 300);
  hump(x, 950, 2.2, 5);
  hump(x, 2600, 3, 4);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * drive) / drive;
  low(x, 5000);
  low(x, 5000);
  return x;
};

// ---- the engine ---------------------------------------------------------------------------------------------------
// A six in line under the floor. Each cylinder fires once in two turns, none of them quite like the others and none
// twice the same. The pipe makes a murmur of it, the block ticks, and the panels round it buzz when it leans on them.
const engine = (secs, rpm, load) => {
  const turns = Math.round((secs * rpm) / 120),
    n = Math.round(secs * SR),
    st = stage(n / SR, true),
    pad = Math.ceil(0.06 * SR),
    cyl = [],
    hunt = stroll(secs, 0.7, true),
    lean = stroll(secs, 0.3, true),
    loose = stroll(secs, 0.45, true);
  for (let c = 0; c < 6; c++) cyl.push({ a: near(1, 0.22), late: from(-0.0018, 0.0018), tick: from(0.4, 1.6) });
  // one of the six never pulls its weight, and that is what makes an engine lope
  cyl[Math.floor(rnd() * 6)].a *= 0.55;
  // the governor hunts, so the turns are not quite even; fit them to the ring afterwards
  const when = [];
  let t = 0,
    P = new Float32Array(n + pad),
    T = new Float32Array(n + pad),
    Rt = new Float32Array(n + pad);
  for (let k = 0; k < turns * 6; k++) {
    when.push(t);
    t += 1 + 0.03 * hunt((k / (turns * 6)) * secs);
  }
  const fit = secs / t,
    wide = load ? 0.0052 : 0.0075;
  for (let k = 0; k < when.length; k++) {
    const c = cyl[k % 6],
      at = (((when[k] * fit + c.late + (load ? 0.0007 : 0.0016) * gauss()) % secs) + secs) % secs,
      a = c.a * Math.exp(0.18 * gauss() + 0.25 * lean(at)),
      slack = loose(at);
    // the charge burning: a fast rise and a slower fall
    touch(P, at, wide * 1000 * 0.45, a, 0.2);
    touch(P, at + wide * 0.3, wide * 1000, a * 0.7, 0.2);
    // the injector raps, and the valve gear after it, each cylinder in its own voice
    bounce(T, at + from(0.0003, 0.0012), 0.09, c.tick * heavy(0.25), {
      n: 2 + Math.floor(rnd() * 2),
      gap: 0.0012,
      loss: 0.55,
      grit: 0.8,
    });
    bounce(T, at + wide * from(0.5, 0.9), 0.14, 0.4 * c.tick * heavy(0.4), { n: 2, gap: 0.0016, loss: 0.5, grit: 0.7 });
    // a panel that is loose rattles for a stretch and then lies still
    if (slack > -0.3 && rnd() < 0.8)
      bounce(Rt, at + from(0.002, 0.012), from(0.15, 0.4), heavy(0.5) * a * clamp(0.5 + slack, 0, 1.6), {
        n: 2 + Math.floor(rnd() * 3),
        gap: from(0.002, 0.006),
        loss: 0.6,
        grit: 0.7,
      });
  }
  P = folded(P, n);
  T = folded(T, n);
  Rt = folded(Rt, n);
  const pipe = body(load ? 'pipe/load' : 'pipe', {
      lo: load ? 84 : 66,
      hi: load ? 1500 : 1200,
      n: 34,
      t: load ? 0.09 : 0.112,
      s: 0.42,
      tone: load ? [-28, -10, -2, 0, -4, -10, -18, -32, -60] : [-26, -9, -2, -1, -5, -11, -20, -36, -60],
    }),
    mono = new Float32Array(n);
  ring(mono, 0, P, pipe, 1, 0.3, 1, true);
  // the pushes themselves are no part of the sound
  lapped(mono, (y) => high(high(y, 80), 80));
  // the gas itself, rushing at each stroke
  const gas = hiss(n),
    env = low(low(P.slice(), 70), 70);
  let top = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, env[i]);
  for (let i = 0; i < n; i++) gas[i] *= load ? 0.4 + (0.6 * env[i]) / top : 0.6 + (0.4 * env[i]) / top;
  lapped(gas, (y) => {
    low(y, load ? 1700 : 1200);
    low(y, load ? 2600 : 1800);
    high(y, 120);
  });
  const block = new Float32Array(n),
    rattle = new Float32Array(n);
  ring(block, 0, T, B('clatter'), 1, 0.4, 1, true);
  ring(rattle, 0, Rt, thin(B('cabinet'), 3), 1, 0.4, 1, true);
  ring(rattle, 0, Rt, thin(B('pane'), 3), 0.5, 0.4, 1, true);
  lapped(rattle, (y) => high(y, 180));
  const g = load ? 0.055 : 0.06,
    tk = load ? 0.15 : 0.25,
    rt = load ? 0.05 : 0.07;
  for (let i = 0; i < n; i++) {
    const l = (i + n - Math.round(0.0004 * SR)) % n,
      far = (i + n - Math.round(0.0011 * SR)) % n;
    st[0][i] = mono[i] + g * gas[i] + tk * block[i] + rt * rattle[far];
    st[1][i] = 0.85 * mono[l] + g * gas[(i + 7919) % n] + tk * 0.7 * block[far] + rt * rattle[i];
  }
  return st;
};

// ---- the takes ----------------------------------------------------------------------------------------------------
// lufs is the loudest 400 ms of the finished one-shot, or the whole of a loop. `send` is how much of the place it
// gets. `sure` is for what falls by its own weight or is driven: a hand varies, a spring hardly does. The moments
// inside are those of the movement on the page.
const TAKES = {
  tick: {
    takes: 6,
    lufs: -45,
    send: 0.06,
    sure: true,
    about: 'A fingertip coming down on an enamelled steel plate.',
    make() {
      const x = tape(0.09),
        F = tape(0.05),
        G = tape(0.05);
      // The pad of a finger is soft and lands over some milliseconds, the ridges of its skin one after another, so
      // there is no note in it: a small dull pat, and a breath of the glaze above it.
      touch(F, 0.002, from(1.2, 2), 1, 0.5);
      rub(F, 0.002, from(0.012, 0.02), { ms: 0.5, folds: 60, rate: () => 2400, size: (u) => 0.3 * (1 - u) });
      ring(x, 0, F, B('skin'), 0.3, 0.4);
      ring(x, 0, F, damped('card', 0.6), 0.25, 0.4);
      rub(G, 0.002, 0.014, { ms: 0.16, folds: 60, rate: () => 3200, size: (u) => 0.2 * (1 - u) });
      ring(x, 0, G, damped('enamel', 0.12), 1.2, 0.4);
      return [x];
    },
  },
  press: {
    takes: 6,
    lufs: -34,
    send: 0.14,
    about: 'A big sprung push button in a steel housing going in to its stop.',
    make() {
      const x = tape(0.3),
        S = tape(0.08),
        down = from(0.036, 0.05);
      thump(x, 0.002, 0.3, from(2, 3), 'skin', 0.3);
      // the cap slides in its sleeve and the spring closes up
      rub(S, 0.004, down, { ms: 0.25, folds: 40, rate: (u) => 500 + 1500 * u, size: (u) => 0.1 * hill(u, 0.6) });
      ring(x, 0, S, B('spring'), 0.5, 0.5);
      ring(x, 0, S, B('cap'), 0.7, 0.5);
      // the bottom of its travel: the cap on the steel, and the housing behind it
      clack(x, down, 1, {
        ms: 0.3,
        n: 2,
        gap: 0.005,
        loss: 0.3,
        in: [
          ['cap', 0.8],
          ['housing', 1],
          ['spring', 0.25],
        ],
        edge: 0.2,
      });
      thump(x, down + 0.0005, 1.1, 1.8, 'housing', 0.3);
      after(x, down, 0.8, 0.03, 0.2, ['spring', 'housing']);
      return [x];
    },
  },
  release: {
    takes: 6,
    lufs: -37,
    send: 0.14,
    about: 'The push button coming back up on its spring and tapping its rim.',
    make() {
      const x = tape(0.28),
        S = tape(0.06),
        up = from(0.022, 0.032);
      rub(S, 0.002, up, { ms: 0.22, folds: 40, rate: (u) => 1800 - 900 * u, size: (u) => 0.1 * hill(u, 0.3) });
      ring(x, 0, S, damped('spring', 0.4), 0.7, 0.5);
      ring(x, 0, S, B('cap'), 0.5, 0.5);
      // lighter than the way in: only the cap and its collar meet
      clack(x, up, 1, {
        ms: 0.2,
        n: 3,
        gap: 0.004,
        loss: 0.4,
        in: [
          [damped('cap', 0.7), 1],
          [damped('housing', 0.5), 0.5],
          [damped('spring', 0.35), 0.4],
        ],
        edge: 0.25,
      });
      after(x, up, 0.5, 0.02, 0.12, [damped('spring', 0.35), 'cap']);
      return [x];
    },
  },
  flip: {
    takes: 6,
    lufs: -30,
    send: 0.17,
    about: 'An enamelled steel sign turning over on its pivot and falling against its stop.',
    make(take, p) {
      const w = clamp(p.k === undefined ? 1 : p.k, 0.3, 1.5),
        x = tape(0.75),
        // the page calls when the plate is half way round; a light one is as good as there already
        land = 0.012 + 0.2 * Math.max(0, w - 0.4) * near(1, 0.1);
      if (land > 0.05) {
        hinge(x, 0.002, land - 0.012, 0.09 * w, 'housing', from(170, 260), from(330, 520));
        blow(x, 0, land + 0.02, {
          amp: (u) => 0.05 * w * Math.pow(hill(u, 0.75), 1.5),
          top: (u) => 300 + 900 * hill(u, 0.75),
          gust: 16,
        });
      }
      landing(x, land, w, B('enamel', take % 5));
      after(x, land, 0.8, 0.04, 0.3, ['latch', B('enamel', take % 5)]);
      this.level = 9 * Math.log10(w);
      return [x];
    },
  },
  blade: {
    takes: 6,
    lufs: -39,
    send: 0.15,
    sure: true,
    about: 'One narrow steel blade of a louvre sign falling against its stop.',
    make(take) {
      const x = tape(0.3);
      clack(x, 0.002, 1, {
        ms: from(0.06, 0.1),
        n: 2 + Math.floor(rnd() * 3),
        gap: from(0.004, 0.009),
        loss: 0.36,
        in: [
          [B('blade', take), 1],
          ['housing', 0.2],
        ],
        edge: 0.2,
        tune: near(1, 0.04),
      });
      return [x];
    },
  },
  case: {
    takes: 6,
    lufs: -31,
    send: 0.16,
    about: 'A poster case of aluminium and acrylic touched by a hand and rocking on its two steel tubes.',
    make() {
      const x = tape(0.95),
        rock = from(0.055, 0.085);
      thump(x, 0.002, 1, from(2.6, 3.8), 'acrylic', 0.3);
      thump(x, 0.003, 0.25, 3, 'skin', 0.3);
      thump(x, 0.004, 0.16, 1.4, 'tube', 0.3);
      // the frame is loose on its tubes: it answers the hand, and again each time the case rocks back
      let a = 0.5;
      for (let t = from(0.008, 0.02), k = 0; k < 3; k++) {
        clack(x, t, a, {
          ms: from(0.25, 0.5),
          n: 2 + Math.floor(rnd() * 3),
          gap: from(0.005, 0.012),
          loss: 0.5,
          in: [
            ['frame', 1],
            ['acrylic', 0.6],
            ['tube', 0.25],
          ],
          edge: 0.1,
        });
        t += rock * near(1, 0.3) * (k ? 1 : 0.6);
        a *= from(0.25, 0.45);
      }
      after(x, 0.05, 0.6, 0.1, 0.5, ['frame', 'pane']);
      return [x];
    },
  },
  card: {
    takes: 6,
    lufs: -36,
    send: 0.14,
    about: 'A card ticket flicked with a finger on its metal clip and wire.',
    make(take) {
      const x = tape(0.6),
        F = tape(0.05),
        snap = from(0.022, 0.034);
      // the finger drags over the edge of the card, and lets it go
      rub(F, 0.002, snap, { ms: 0.2, folds: 50, rate: (u) => 700 + 2500 * u, size: (u) => 0.12 * u * u });
      ring(x, 0, F, B('card'), 1, 0.5);
      clack(x, snap, 1, {
        ms: 0.16,
        n: 3,
        gap: 0.007,
        loss: 0.5,
        in: [
          ['card', 1],
          ['contact', 0.15],
        ],
        edge: 0.4,
        tune: 1.5,
      });
      // the card shivers against the clip
      let a = 0.35;
      for (let t = snap + from(0.012, 0.02), k = 0; k < 7; k++) {
        clack(x, t, a, {
          ms: from(0.2, 0.4),
          n: 1,
          in: [
            ['card', 1],
            ['contact', 0.1],
          ],
          edge: 0.3,
          tune: 1.5,
        });
        t += from(0.011, 0.02) * (1 + 0.25 * k);
        a *= from(0.55, 0.8);
      }
      // and the wire it hangs on takes a little of it
      const W = tape(0.01);
      touch(W, 0.0005, 0.6, 1, 0.3);
      ring(x, snap, W, wireModes(take % 3), 0.035, 0.6);
      return [x];
    },
  },
  paper: {
    takes: 5,
    lufs: -38,
    send: 0.13,
    about: 'A sheet of stiff paper lifted by its edge and laid down again.',
    make() {
      const x = tape(0.75),
        F = tape(0.7),
        down = from(0.3, 0.36);
      // lifted: it bends, and every fibre along the bend says so
      rub(F, 0.004, 0.17, {
        ms: (u) => 0.07 + 0.14 * u,
        folds: 40,
        depth: 1,
        tail: 1.1,
        rate: (u) => 400 + 2600 * hill(u, 0.35),
        size: (u) => 0.5 * Math.pow(hill(u, 0.3), 1.5),
      });
      // laid down: the air under it has to get out, then it is flat
      rub(F, down, 0.16, {
        ms: (u) => 0.08 + 0.3 * u,
        folds: 30,
        depth: 0.9,
        tail: 1.1,
        rate: (u) => 2200 * Math.pow(1 - u, 1.5) + 200,
        size: (u) => 0.6 * ease(u / 0.08) * Math.pow(1 - u, 2),
      });
      ring(x, 0, F, B('paper'), 0.2, 0.5);
      ring(x, 0, F, B('card'), 1, 0.5, 1.4);
      edge(x, 0, F, 0.6);
      blow(x, down - 0.03, 0.12, { amp: (u) => 0.012 * hill(u, 0.5), top: () => 700, gust: 20 });
      thump(x, down + 0.012, 0.1, from(5, 8), 'desk', 0.5);
      return [x];
    },
  },
  drop: {
    takes: 6,
    lufs: -30,
    send: 0.16,
    about: 'A drop or a small stone falling into calm sea water.',
    make(take, p) {
      const size = clamp(p.size === undefined ? 1 : p.size, 0.4, 2.5),
        x = tape(0.75),
        mm = 3.1 * Math.pow(size, 0.8) * near(1, 0.18);
      // the skin of the water breaks: a slap with no note in it
      blow(x, 0.001, 0.012 + 0.006 * size, {
        amp: (u) => 0.5 * size * Math.pow(1 - u, 2),
        top: (u) => 6500 - 3000 * u,
        bottom: 900,
        gust: 90,
        depth: 0.5,
      });
      // the crown goes up round the hole
      blow(x, 0.006, 0.05 + 0.03 * size, {
        amp: (u) => 0.09 * size * hill(u, 0.25),
        top: (u) => 5000 - 2500 * u,
        bottom: 1400,
        gust: 40,
        depth: 0.7,
      });
      // the hole closes over a pocket of air, which sings as it rises
      const shut = from(0.022, 0.04) * Math.sqrt(size);
      bubble(x, shut, mm, 1);
      if (rnd() < 0.6) bubble(x, shut + from(0.012, 0.03), mm * from(0.45, 0.7), from(0.25, 0.5));
      // what the crown threw up comes down again as drops of its own
      for (let k = 0, n = 2 + Math.floor(rnd() * 4 * size); k < n; k++) {
        const t = shut + from(0.07, 0.34) * Math.sqrt(size),
          a = from(0.03, 0.14);
        blow(x, t, 0.008, { amp: (u) => a * 0.2 * hill(u, 0.3), top: () => 4500, bottom: 1500, gust: 90 });
        bubble(x, t + from(0.003, 0.012), from(0.7, 1.7), a);
      }
      this.level = 6 * Math.log10(size);
      return [x];
    },
  },
  bell: {
    takes: 3,
    lufs: -20,
    send: 0.2,
    fade: 0.5,
    about: 'The small bronze hand bell on the counter, struck once.',
    make() {
      const x = tape(1.85);
      peal(x, 0.002, 1, 0.085, 0.35);
      return [x];
    },
  },
  chime: {
    takes: 1,
    lufs: -20,
    send: 0.14,
    sure: true,
    fade: 0.6,
    about:
      'The arrival chime of a small station: four struck steel bars over wooden pipes, heard from the horn loudspeaker on its pole.',
    make() {
      const dry = tape(3.3),
        st = stage(4.1);
      [659.26, 783.99, 880, 1174.66].forEach((f, i) => {
        const at = 0.03 + i * 0.4 + from(-0.012, 0.012),
          F = tape(0.01),
          y = tape(2.6),
          a = near(1, 0.12) * (i === 3 ? 1.1 : 1);
        // a hard rubber head: half a millisecond on the steel
        touch(F, 0.0005, from(0.2, 0.28), 1, 0.2);
        ring(y, 0, F, barModes(i, f), 1, 0.3);
        // the pipe under the bar is tuned to it and swells a moment after the blow
        const pipe = y.slice(),
          r = Math.exp((-Math.PI * f) / 18 / SR),
          b1 = 2 * r * Math.cos((TAU * f * 0.996) / SR);
        for (let k = 0, y1 = 0, y2 = 0; k < pipe.length; k++) {
          const v = b1 * y1 - r * r * y2 + pipe[k] * (1 - r) * 2 * Math.sin((TAU * f) / SR);
          y2 = y1;
          y1 = v;
          pipe[k] = v;
        }
        lay(dry, y, at, a * 0.7);
        lay(dry, pipe, at, a * 0.7);
        // the frame the bars lie on
        thump(dry, at, a * 0.05, 1.2, 'wood', 0.3);
      });
      // the amplifier has been on since before the first bar, and hums a little
      const air = blow(null, 0, 3.3, {
        amp: (u) => 0.0012 * ease(u / 0.01) * ease((1 - u) / 0.2),
        top: () => 4000,
        bottom: 200,
        gust: 3,
        depth: 0.1,
      });
      lay(dry, air, 0, 1);
      let most = 0;
      for (let i = 0; i < dry.length; i++) most = Math.max(most, Math.abs(dry[i]));
      for (let i = 0; i < dry.length; i++) dry[i] /= most;
      tannoy(dry, 0.9);
      put(st, dry, 0, 0.15, 1);
      // the hill behind the station says it again, dull and late
      const far = low(low(dry.slice(), 1500), 2200);
      put(st, far, 0.31, -0.5, 0.11);
      put(st, far, 0.52, 0.6, 0.06);
      return st;
    },
  },
  door: {
    takes: 2,
    lufs: -26,
    send: 0.15,
    sure: true,
    about: 'The two leaves of a railcar door sliding open on air: valve, latch, rollers, rubber on the stop.',
    make: () => slide(false),
  },
  doorshut: {
    takes: 2,
    lufs: -26,
    send: 0.15,
    sure: true,
    about: 'The two leaves of a railcar door sliding shut, their rubber edges meeting and the lock dropping.',
    make: () => slide(true),
  },
  panel: {
    takes: 4,
    lufs: -28,
    send: 0.17,
    about:
      'Something heavy swinging in on its hinges and coming to rest; kind 0 to 5 is poster case, enamel board, wooden counter, brass plate, steel cabinet, cork board.',
    make(take, p) {
      this.level = SWING[clamp(Math.round(p.kind === undefined ? 1 : p.kind), 0, 5)].lufs;
      return swing(p.kind, false);
    },
  },
  shut: {
    takes: 4,
    lufs: -31,
    send: 0.17,
    about: 'The same thing coming off its catch and swinging back out of the way.',
    make(take, p) {
      this.level = SWING[clamp(Math.round(p.kind === undefined ? 1 : p.kind), 0, 5)].lufs;
      return swing(p.kind, true);
    },
  },
  toggle: {
    takes: 6,
    lufs: -33,
    send: 0.13,
    about: 'A toggle switch with a bakelite lever thrown over.',
    make() {
      const x = tape(0.22),
        over = from(0.009, 0.014);
      // the lever leans on the spring, the spring goes over centre, the contact snaps and the lever meets its stop
      clack(x, 0.002, 0.12, { ms: 0.4, n: 1, in: [['bakelite', 1]] });
      clack(x, over, 1, {
        ms: 0.1,
        n: 2,
        gap: 0.0024,
        in: [
          ['contact', 1.3],
          ['bakelite', 0.6],
          ['bezel', 0.35],
        ],
        edge: 0.3,
      });
      clack(x, over + from(0.004, 0.008), 0.5, {
        ms: 0.22,
        n: 2,
        gap: 0.004,
        in: [
          ['bakelite', 1],
          ['bezel', 0.5],
        ],
        edge: 0.15,
      });
      after(x, over, 0.7, 0.02, 0.12, ['contact', 'spring']);
      return [x];
    },
  },
  knob: {
    takes: 6,
    lufs: -38,
    send: 0.13,
    about: 'One detent of a rotary knob: the ball rides up and drops into the next notch.',
    make() {
      const x = tape(0.18),
        F = tape(0.03),
        drop = from(0.012, 0.02);
      rub(F, 0.002, drop, { ms: 0.3, folds: 60, rate: () => 1500, size: (u) => 0.012 * u });
      ring(x, 0, F, B('bakelite'), 1, 0.5);
      clack(x, drop, 1, {
        ms: from(0.16, 0.24),
        n: 1 + Math.floor(rnd() * 2),
        gap: 0.003,
        in: [
          ['click', 0.25],
          ['bakelite', 0.8],
          ['bezel', 1],
        ],
        edge: 0.2,
      });
      return [x];
    },
  },
  stamp: {
    takes: 4,
    lufs: -33,
    send: 0.15,
    about: 'A rubber stamp brought down on a slip of paper on a wooden desk, and lifted.',
    make() {
      const x = tape(0.6),
        lift = from(0.15, 0.21),
        F = tape(0.06);
      thump(x, 0.003, 0.06, from(4, 6), damped('desk', 0.5), 0.3);
      thump(x, 0.003, 0.04, from(4, 6), 'rubber', 0.4);
      // the face of the stamp meets the paper: rubber is soft, but it lands all at once
      clack(x, 0.004, 1.3, {
        ms: from(0.35, 0.5),
        n: 2,
        gap: 0.004,
        loss: 0.3,
        in: [
          [damped('cap', 0.8), 1],
          ['card', 0.9],
        ],
        edge: 0.2,
        point: 0.3,
      });
      // the wooden grip knocks on its own mount
      clack(x, 0.005, 0.18, {
        ms: 0.6,
        n: 2,
        gap: 0.005,
        in: [
          ['wood', 1],
          ['card', 0.5],
        ],
      });
      // the inked face comes away from the paper a corner at a time
      rub(F, 0, 0.035, {
        ms: 0.25,
        folds: 50,
        rate: (u) => 2500 * (1 - u) + 300,
        size: (u) => 0.2 * Math.pow(1 - u, 1.5),
      });
      ring(x, lift, F, B('card'), 0.22, 0.5);
      ring(x, lift, F, B('rubber'), 0.08, 0.5);
      after(x, 0.003, 0.4, 0.05, 0.3, ['card', 'pencil']);
      return [x];
    },
  },
  type: {
    takes: 8,
    lufs: -44,
    send: 0.08,
    sure: true,
    about: 'The point of a pencil set down on a slip of paper to write.',
    make() {
      const x = tape(0.12),
        F = tape(0.07),
        d = from(0.022, 0.036),
        rise = from(0.1, 0.16);
      // graphite gives way as it lands: three milliseconds of landing, all of it grain, and the paper says the rest
      rub(F, 0.002, d, { ms: 0.16, folds: 70, rate: () => 3600, size: (u) => 0.22 * Math.pow(hill(u, rise), 1.2) });
      touch(F, 0.003, from(2.2, 3.6), 0.5, 0.5);
      ring(x, 0, F, B('card'), 1, 0.5, 1.3);
      ring(x, 0, F, damped('pencil', 0.6), 0.45, 0.5);
      ring(x, 0, F, damped('desk', 0.3), 0.12, 0.5);
      return [x];
    },
  },
  brake: {
    takes: 2,
    lufs: -25,
    send: 0.16,
    about:
      'The last metre of a railcar stopping: the discs sing and fall, the body settles on its springs, the air sighs.',
    make() {
      const st = stage(2.75),
        x = tape(2.75),
        stop = from(1.32, 1.42),
        n = Math.floor(stop * SR),
        q = new Float32Array(n),
        base = from(1900, 2300),
        wob = stroll(stop, 23),
        w = hiss(n),
        // three ways the disc can ring, none a multiple of another, each taking hold and letting go on its own
        sing = [1, from(1.38, 1.56), from(2.15, 2.5)].map((ratio, j) => ({
          ratio,
          level: [1, 0.55, 0.3][j],
          grip: stroll(stop, 3.5 + 2 * j),
          drift: stroll(stop, 5),
          shy: j ? from(0.2, 0.7) : -0.3,
          y1: 0,
          y2: 0,
          b1: 0,
          g: 0,
        }));
      // The pad holds the disc and lets it go some thousands of times a second. Nothing keeps time for it but the
      // disc itself, so each note is rough noise held in a narrow slot that wanders, comes and goes, and drops as
      // the wheel stops.
      let r = 0;
      for (let i = 0; i < n; i++) {
        if (!(i & 15)) {
          const u = i / n,
            t = i / SR,
            bw = 9 + 50 * Math.pow(u, 3);
          r = Math.exp((-Math.PI * bw) / SR);
          for (const v of sing) {
            const f =
                base * v.ratio * (1 - 0.05 * u - 0.3 * Math.pow(u, 7)) * Math.exp(0.022 * v.drift(t) + 0.005 * wob(t)),
              on = clamp(1.3 * v.grip(t) - v.shy, 0, 1.6);
            v.b1 = 2 * r * Math.cos((TAU * f) / SR);
            v.g =
              Math.sqrt(1 - r * r) *
              v.level *
              on *
              on *
              ease(u / 0.1) *
              Math.pow(1 - u, 0.7) *
              (1 + 0.6 * Math.pow(u, 4) * Math.sin(TAU * t * (70 - 45 * u)));
          }
        }
        let sum = 0;
        for (const v of sing) {
          const y = v.b1 * v.y1 - r * r * v.y2 + v.g * w[i];
          v.y2 = v.y1;
          v.y1 = y;
          sum += y;
        }
        q[i] = Math.tanh(0.9 * sum) / 0.9;
      }
      // the disc and the wheel carry it
      const D = q.slice();
      for (let i = 0; i < n; i++) D[i] *= 0.02;
      ring(
        x,
        0,
        D,
        B('disc').filter((m, i) => i % 2 === 0),
        0.3,
        0.4,
      );
      lay(x, q, 0, 0.05);
      // pads on iron, and the wheels still turning under the weight
      blow(x, 0, stop, {
        amp: (u) => 0.1 * ease(u / 0.1) * Math.pow(1 - u, 0.8),
        top: (u) => 4200 - 2000 * u,
        bottom: 900,
        gust: 18,
        depth: 0.2,
      });
      blow(x, 0, stop, {
        amp: (u) => 0.25 * ease(u / 0.12) * Math.pow(1 - u, 1.2),
        top: (u) => 420 - 300 * u,
        bottom: 40,
        gust: 11,
        depth: 0.25,
      });
      // it stops, and what was leaning forward comes back
      // nothing knocks: the springs take it over a thirtieth of a second, all of it low
      thump(x, stop - 0.01, 0.9, from(26, 34), 'buffer', 0.15);
      thump(x, stop + from(0.2, 0.28), 0.4, from(30, 40), 'buffer', 0.15);
      blow(x, stop - 0.03, 0.4, { amp: (u) => 0.12 * hill(u, 0.25), top: () => 150, bottom: 40, gust: 8 });
      // the driver lets the brake pipe go
      blow(x, stop + 0.2, 1.15, {
        amp: (u) => 0.05 * ease(u / 0.35) * Math.pow(1 - u, 1.8),
        top: (u) => 5200 - 3400 * u,
        bottom: 1400,
        gust: 14,
        depth: 0.25,
      });
      put(st, x, 0, 0, 1);
      return st;
    },
  },
  joint: {
    takes: 6,
    lufs: -30,
    send: 0.14,
    sure: true,
    about: 'One bogie going over a rail joint: two wheels dropping into the gap one after the other.',
    make(take, p) {
      return [bogie(p.speed, 1)];
    },
  },
  strap: {
    takes: 4,
    lufs: -39,
    send: 0.08,
    about: 'Hard plastic strap rings on their steel bar in the carriage, swinging into one another.',
    make() {
      const x = tape(0.6);
      // they do not knock in time: a flurry of light clacks, some almost together, each lighter than the last
      let t = 0.004,
        a = 1;
      for (let k = 0, n = 3 + Math.floor(rnd() * 3); k < n; k++) {
        clack(x, t, a, {
          ms: from(0.2, 0.4),
          n: 1 + Math.floor(rnd() * 2),
          gap: 0.006,
          loss: 0.35,
          in: [
            ['strap', 1],
            [thin('tube'), 0.1],
          ],
          edge: 0.15,
          tune: near(1, 0.08),
        });
        t += rnd() < 0.5 ? from(0.012, 0.035) : from(0.05, 0.11);
        a *= from(0.4, 0.9);
      }
      return [x];
    },
  },
  caseopen: {
    takes: 4,
    lufs: -29,
    send: 0.16,
    about: 'A poster case unlocked and swung open on its hinges.',
    make() {
      const x = tape(0.95),
        open = from(0.13, 0.17);
      // the key turns the cam and the bolt draws
      clack(x, 0.003, 0.5, {
        ms: 0.15,
        n: 2,
        gap: 0.004,
        in: [
          ['latch', 1],
          ['frame', 0.6],
        ],
        edge: 0.2,
      });
      clack(x, from(0.06, 0.085), 0.9, {
        ms: 0.2,
        n: 3,
        gap: 0.006,
        in: [
          ['latch', 1],
          ['frame', 0.8],
          ['contact', 0.4],
        ],
        edge: 0.2,
      });
      // the frame comes off its gasket, and the pane wobbles in it
      thump(x, open, 0.5, 3, 'acrylic', 0.3);
      clack(x, open + 0.004, 0.3, {
        ms: 0.4,
        n: 3,
        gap: 0.01,
        in: [
          ['frame', 1],
          ['pane', 0.5],
        ],
      });
      hinge(x, open + 0.02, 0.3, 0.06, 'tube', 140, 260);
      blow(x, open, 0.4, { amp: (u) => 0.04 * hill(u, 0.4), top: (u) => 300 + 500 * hill(u, 0.4), gust: 12 });
      after(x, open, 0.7, 0.2, 0.55, ['frame', 'pane', 'latch']);
      return [x];
    },
  },
  caseshut: {
    takes: 4,
    lufs: -28,
    send: 0.16,
    about: 'A poster case swung shut on its gasket and locked.',
    make() {
      const x = tape(0.95),
        home = from(0.24, 0.3),
        F = tape(0.2);
      hinge(x, 0.004, home - 0.04, 0.06, 'tube', 240, 150);
      blow(x, 0, home + 0.03, {
        amp: (u) => 0.05 * Math.pow(hill(u, 0.75), 1.5),
        top: (u) => 280 + 600 * hill(u, 0.75),
        gust: 12,
      });
      // the frame meets its rubber and the pane booms once
      bounce(F, 0.0006, 2.2, 1, { n: 2, gap: 0.03, loss: 0.25, grit: 0.4 });
      ring(x, home, F, B('acrylic'), 1, 0.6);
      ring(x, home, F, B('rubber'), 0.6, 0.6);
      ring(x, home, F, B('frame'), 0.4, 0.6);
      thump(x, home + 0.002, 0.15, 1.4, 'tube', 0.3);
      // and the bolt is thrown
      clack(x, home + from(0.14, 0.2), 0.75, {
        ms: 0.18,
        n: 3,
        gap: 0.005,
        in: [
          ['latch', 1],
          ['frame', 0.8],
          ['contact', 0.4],
        ],
        edge: 0.2,
      });
      after(x, home, 0.7, 0.04, 0.4, ['frame', 'pane']);
      return [x];
    },
  },
  page: {
    takes: 4,
    lufs: -29,
    send: 0.17,
    about: 'An enamel page plate turned over on its rings and laid on the one below.',
    make(take) {
      const x = tape(0.95),
        land = from(0.24, 0.3),
        plate = B('plate', 7 + (take % 3));
      // it leaves the plate it lay on
      clack(x, 0.003, 0.2, {
        ms: 0.2,
        n: 2,
        gap: 0.006,
        in: [
          [plate, 1],
          ['latch', 0.5],
        ],
      });
      hinge(x, 0.01, land - 0.03, 0.12, 'spring', from(150, 220), from(260, 380));
      blow(x, 0.02, land, {
        amp: (u) => 0.07 * Math.pow(hill(u, 0.7), 1.5),
        top: (u) => 300 + 800 * hill(u, 0.7),
        gust: 14,
      });
      // plate on plate: the one below takes half of it, so neither rings for long
      const F = tape(0.2);
      bounce(F, 0.0006, 0.13, 1, { n: 4, gap: from(0.02, 0.03), close: 0.55, loss: 0.4, grit: 0.6 });
      ring(x, land, F, plate, 1, 0.6);
      ring(x, land, F, B('plate', 3 + (take % 3)), 0.5, 0.6, 0.9);
      ring(x, land, F, damped('enamel', 0.5), 0.2, 0.6, 0.8);
      edge(x, land, F, 0.2);
      after(x, land, 0.8, 0.05, 0.4, ['spring', 'latch', plate]);
      return [x];
    },
  },
  check: {
    takes: 6,
    lufs: -37,
    send: 0.13,
    about: 'A small sprung check button pushed home with a fingertip, and its catch taking it.',
    make() {
      const x = tape(0.2),
        home = from(0.014, 0.022);
      thump(x, 0.002, 0.2, 2, 'skin', 0.3);
      clack(x, home, 1, {
        ms: 0.16,
        n: 2,
        gap: 0.003,
        in: [
          [damped('cap', 0.6), 1],
          [damped('contact', 0.5), 0.4],
          [damped('bezel', 0.5), 0.6],
        ],
        edge: 0.2,
      });
      // the catch behind it drops a moment later
      clack(x, home + from(0.016, 0.03), 0.4, {
        ms: 0.12,
        n: 1 + Math.floor(rnd() * 2),
        gap: 0.002,
        in: [
          [damped('click', 0.5), 0.5],
          [damped('bezel', 0.5), 0.7],
        ],
        edge: 0.2,
      });
      return [x];
    },
  },
  success: {
    takes: 3,
    lufs: -24,
    send: 0.18,
    fade: 0.5,
    about: 'A ticket punched at the counter, and the hand bell touched once after it.',
    make() {
      const x = tape(1.9),
        bite = from(0.03, 0.04),
        F = tape(0.05);
      // the jaws close: lever, then the punch through the card and into its die
      clack(x, 0.003, 0.25, {
        ms: 0.25,
        n: 2,
        gap: 0.004,
        in: [
          ['latch', 1],
          ['iron', 0.5],
        ],
      });
      rub(F, 0, 0.006, { ms: 0.15, folds: 200, rate: () => 5000, size: (u) => 0.25 * (1 - u) });
      ring(x, bite - 0.004, F, B('card'), 1.3, 0.5);
      clack(x, bite, 0.6, {
        ms: 0.12,
        n: 2,
        gap: 0.003,
        in: [
          ['iron', 1],
          ['latch', 0.8],
          ['card', 0.8],
        ],
        edge: 0.25,
      });
      clack(x, bite + from(0.07, 0.1), 0.25, {
        ms: 0.2,
        n: 2,
        gap: 0.005,
        in: [
          ['latch', 1],
          ['spring', 0.6],
        ],
      });
      // a light blow: the clapper stays longer on the lip, so the bell is rounder
      peal(x, from(0.2, 0.25), 0.8, 0.2, 0.06);
      return [x];
    },
  },
  failure: {
    takes: 3,
    lufs: -32,
    send: 0.15,
    about: 'A dull latch that is pushed and does not catch, twice.',
    make() {
      const x = tape(0.75);
      let t = 0.004;
      for (let k = 0; k < 2; k++) {
        const a = k ? from(0.6, 0.8) : 1;
        // the bolt rides up the plate, slips off and falls back on wood
        clack(x, t, a * 0.5, {
          ms: 0.9,
          n: 2,
          gap: 0.009,
          loss: 0.5,
          in: [
            [damped('latch', 0.35), 1],
            [damped('housing', 0.6), 1],
          ],
        });
        thump(x, t + from(0.018, 0.03), a, from(2.5, 3.5), 'wood', 0.4);
        thump(x, t + 0.03, a * 0.5, 4, 'cabinet', 0.4);
        t += from(0.19, 0.25);
      }
      after(x, t - 0.2, 0.5, 0.05, 0.3, ['wood', damped('latch', 0.35)]);
      return [x];
    },
  },
  stale: {
    takes: 2,
    lufs: -34,
    send: 0.16,
    about: 'A loose enamel notice plate swinging on one screw and settling against the board.',
    make(take) {
      const x = tape(0.95),
        F = tape(0.6);
      // each swing is shorter than the last, until it only chatters and is still
      let t = 0.004,
        gap = from(0.075, 0.1),
        a = 1;
      for (let k = 0; k < 9 && gap > 0.006; k++) {
        bounce(F, t, 0.13, a, { n: 2, gap: 0.004, loss: 0.4, grit: 0.6 });
        t += gap * near(1, 0.12);
        gap *= from(0.52, 0.66);
        a *= from(0.5, 0.7);
      }
      ring(x, 0, F, B('plate', take), 1, 0.6);
      ring(x, 0, F, damped('enamel', 0.5), 0.2, 0.6);
      ring(x, 0, F, damped('wood', 0.5), 0.1, 0.6);
      ring(x, 0, F, B('latch'), 0.15, 0.6);
      hinge(x, 0.01, 0.14, 0.05, 'latch', 220, 380);
      return [x];
    },
  },
  gust: {
    takes: 4,
    lufs: -31,
    send: 0,
    about: 'A gust going through the cherry trees and the grass, taking petals with it.',
    make() {
      const secs = from(2.1, 3),
        st = stage(secs),
        peak = from(0.3, 0.42),
        g = (t) => Math.pow(hill(t / secs, peak), 1.3);
      // the rustle carries it, one tree after the other
      rustle(st, secs, g, { late: 0.3, dens: 14000, flap: 2 });
      for (let c = 0; c < 2; c++) {
        const soft = blow(null, 0, secs, {
            amp: (u) => 0.25 * g(u * secs),
            top: (u) => 350 + 500 * g(u * secs),
            bottom: 150,
            gust: 6,
            depth: 0.7,
          }),
          // and the petals it took come down last, a thin patter
          petals = leaves(secs, (t) => 20 + 160 * hill((t / secs - 0.5) / 0.5, 0.35), {
            bottom: 1800,
            top: 4500,
            w0: 0.15,
            w1: 0.5,
          });
        for (let i = 0; i < soft.length; i++)
          st[c][i] += soft[i] + (petals[i] || 0) * 0.25 * ease((i / SR / secs - 0.45) / 0.2);
      }
      return st;
    },
  },
  // ---- the loops --------------------------------------------------------------------------------------------------
  engine_idle: {
    loop: true,
    lufs: -23,
    gain: 0.5,
    about: 'The diesel under the floor of the railcar, idling: firing, exhaust, a panel that buzzes.',
    make: () => engine(12, 700, false),
  },
  engine_load: {
    loop: true,
    lufs: -22,
    gain: 0.6,
    about: 'The same engine pulling at about 1200 turns a minute; the page changes its speed and level with the train.',
    make: () => engine(10, 1200, true),
  },
  roll: {
    loop: true,
    lufs: -23,
    gain: 0.5,
    about: 'Steel wheels rolling on welded rail at 10 m/s, with no joints.',
    make() {
      const secs = 12,
        st = stage(secs, true),
        n = st[0].length;
      for (let c = 0; c < 2; c++) {
        // the roar: the two surfaces are rough at every scale, and the wheel finds all of it
        const roar = bed(secs, { amp: () => 1, top: () => 1500, bottom: 260, gust: 9, depth: 0.22 }),
          rumble = bed(secs, { amp: () => 2.2, top: () => 110, bottom: 28, gust: 4, depth: 0.3 }),
          // grit and small flats on the tread ring the rail and the wheel
          F = new Float32Array(n),
          y = new Float32Array(n);
        rub(F, 0, secs, { ms: 0.25, folds: 6, depth: 0.5, tail: 0.4, rate: () => 520, size: () => 1, round: true });
        ring(
          y,
          0,
          F,
          damped('rail', 0.22).filter((m, i) => i % 3 === c),
          1,
          0.4,
          1,
          true,
        );
        ring(
          y,
          0,
          F,
          B('wheel', c)
            .filter((m, i) => i % 2 === 0)
            .map((m) => ({ f: m.f, g: m.g, t: m.t * 0.12 })),
          0.3,
          0.4,
          1,
          true,
        );
        // the sleepers go by under each wheel, 0.6 m apart
        for (let i = 0; i < n; i++) {
          const sl = 1 + 0.1 * Math.sin((TAU * 16.6667 * i) / SR + c);
          st[c][i] = roar[i] * 0.5 + rumble[i] * sl + y[i] * 2.2;
        }
      }
      return st;
    },
  },
  wind_in: {
    loop: true,
    lufs: -24,
    gain: 0.4,
    about: 'Inside the carriage in motion: the low rumble of the floor and the air along the windows.',
    make() {
      const secs = 14,
        st = stage(secs, true),
        n = st[0].length;
      for (let c = 0; c < 2; c++) {
        const lowest = bed(secs, { amp: () => 1.4, top: () => 120, bottom: 30, gust: 2.5, depth: 0.35 }),
          mid = bed(secs, { amp: () => 0.8, top: () => 480, bottom: 110, gust: 5, depth: 0.35 }),
          air = bed(secs, { amp: () => 0.07, top: () => 2600, bottom: 700, gust: 3, depth: 0.5 }),
          // the floor and the walls hum along with whatever shakes them
          F = hiss(n),
          y = new Float32Array(n);
        lapped(F, (z) => low(low(z, 300), 300));
        ring(
          y,
          0,
          F,
          B('carbody').filter((m, i) => i % 4 === c),
          1,
          0.4,
          1,
          true,
        );
        for (let i = 0; i < n; i++) st[c][i] = lowest[i] + mid[i] + air[i] + y[i] * 0.35;
      }
      return st;
    },
  },
  air: {
    loop: true,
    lufs: -30,
    gain: 0.25,
    about: 'The railcar standing: a motor turning slowly somewhere under the floor.',
    make() {
      const secs = 10,
        st = stage(secs, true),
        n = st[0].length;
      // A motor and its fan hold a few narrow bands and nothing else. Each band is noise in a slot a few hertz
      // wide, so it swells and sinks by itself, and the whole of it comes round thirteen times in the ten seconds.
      for (let c = 0; c < 2; c++) {
        for (const [hz, bw, a] of [
          [146, 26, 1],
          [292, 34, 0.7],
          [438, 44, 0.4],
          [731, 70, 0.25],
        ]) {
          const y = hiss(n),
            r = Math.exp((-Math.PI * bw) / SR),
            b1 = 2 * r * Math.cos((TAU * hz * (c ? 1.002 : 1)) / SR);
          lapped(y, (z) => {
            for (let i = 0, y1 = 0, y2 = 0; i < z.length; i++) {
              const v = b1 * y1 - r * r * y2 + z[i] * Math.sqrt(1 - r * r);
              y2 = y1;
              y1 = v;
              z[i] = v;
            }
          });
          for (let i = 0; i < n; i++) st[c][i] += a * y[i] * (1 + 0.22 * Math.sin((TAU * 13 * i) / n + c * 0.8 + hz));
        }
        const breath = bed(secs, { amp: () => 1, top: () => 1500, bottom: 200, gust: 2, depth: 0.15 });
        let e = 0;
        for (let i = 0; i < n; i++) e += st[c][i] * st[c][i];
        e = Math.sqrt(e / n);
        for (let i = 0; i < n; i++) st[c][i] += breath[i] * e * 1.6;
      }
      return st;
    },
  },
  sea: {
    loop: true,
    lufs: -31,
    gain: 0.55,
    quiet: 0.25,
    about: 'Small waves lapping a quay wall and the stones at its foot.',
    make() {
      const secs = 20,
        st = stage(secs, true),
        n = st[0].length;
      // the bay itself, a long way out and all round
      for (let c = 0; c < 2; c++)
        st[c].set(bed(secs, { amp: () => 0.012, top: () => 900, bottom: 160, gust: 0.6, depth: 0.7 }));
      // Water is never silent among stones: here and there a little runs back, and every drop of it shuts a bubble in.
      const busy = stroll(secs, 0.7, true),
        pour = [new Float32Array(n), new Float32Array(n)],
        drop = (at, mm, a, pan) => {
          const l = Math.cos(((pan + 1) * Math.PI) / 4),
            o = {
              stir: 0.12,
              life: from(0.35, 0.7),
              soft: from(0.6, 2.5),
              slow: Math.round(0.002 * SR),
              round: true,
              rise: from(0, 0.35),
            };
          bubble(pour[l > 0.7 ? 0 : 1], at, mm, a, o);
        };
      for (let t = 0; ; ) {
        const k = Math.exp(1.1 * busy(t));
        t += -Math.log(1 - rnd()) / (110 * k);
        if (t >= secs) break;
        const mm = clamp(1.5 * Math.exp(0.5 * gauss()), 0.5, 5);
        drop(t, mm, 0.028 * Math.pow(mm / 1.3, 0.8) * heavy(0.7), from(-1, 1));
      }
      let t = from(0.3, 1.2);
      while (t < secs - 0.3) {
        const s = clamp(heavy(0.4), 0.45, 1.8),
          push = from(0.25, 0.6),
          pan = from(-0.8, 0.8),
          drift = from(-0.25, 0.25),
          run = from(0.9, 1.8),
          // The water leans on the stone: a soft low push with a round front, a quarter of a second and more. Water
          // has no edge, so nothing here begins in less than some hundredths of a second.
          lap = blow(null, 0, push + 0.25, {
            amp: (u) => 0.05 * s * Math.pow(hill(u, 0.45), 1.5),
            top: (u) => 300 + 900 * hill(u, 0.5),
            bottom: 120,
            gust: 12,
            depth: 0.6,
          }),
          // then it runs off again, thinner and brighter as it goes: foam, thousands of bubbles too small to tell apart
          off = blow(null, 0, run, {
            amp: (u) => 0.05 * s * ease(u / 0.3) * Math.pow(1 - u, 1.6),
            top: (u) => 1500 + 4000 * hill(u, 0.35),
            bottom: 700,
            gust: 21,
            depth: 0.8,
          });
        put(st, lap, t, pan, 1);
        put(st, off, t + push * 0.4, (q) => pan + (drift * q) / run, 1);
        // and trickles: air folded under and let go
        for (let k = 0, m = Math.round(230 * s); k < m; k++) {
          const at = push * 0.4 + run * Math.pow(rnd(), 1.3),
            mm = clamp(1.5 * Math.exp(0.55 * gauss()), 0.5, 6);
          drop(
            t + at,
            mm,
            0.048 * s * Math.pow(mm / 1.3, 0.8) * heavy(0.6) * (1 - (0.7 * (at - push * 0.4)) / run),
            clamp(pan + from(-0.3, 0.3), -1, 1),
          );
        }
        // the next one comes when it likes: a second and a half, or six
        t += push + (rnd() < 0.3 ? from(1.2, 2.2) : from(2.4, 5));
      }
      for (let c = 0; c < 2; c++)
        for (let i = 0; i < n; i++) st[c][i] += pour[c][i] + 0.35 * pour[1 - c][(i + n - 31) % n];
      return st;
    },
  },
  breeze: {
    loop: true,
    lufs: -28,
    gain: 0.28,
    about: 'A light wind in the blossom and the grass above the platform.',
    make() {
      const secs = 20,
        st = stage(secs, true),
        n = st[0].length,
        // it comes in swells of some seconds, with smaller ones riding on them, and never dies away altogether
        g1 = stroll(secs, 0.2, true),
        g2 = stroll(secs, 0.55, true),
        g = (t) => clamp(0.5 + 0.3 * g1(t) + 0.16 * g2(t), 0.14, 1.4);
      rustle(st, secs, g, { round: true });
      // and the air itself, low and soft, which is what carries it
      for (let c = 0; c < 2; c++) {
        const soft = bed(secs, { amp: () => 1, top: () => 600, bottom: 150, gust: 1.5, depth: 0.6 });
        for (let i = 0; i < n; i++) st[c][i] += soft[i] * 0.16 * g(i / SR);
      }
      return st;
    },
  },
  clock: {
    loop: true,
    lufs: -40,
    gain: 0.5,
    about: 'The station clock: its second hand stepping once a second for eight seconds.',
    make(take) {
      const secs = 8,
        x = new Float32Array(Math.round(secs * SR)),
        y = tape(0.4),
        R = tape(0.04);
      for (let k = 0; k < 8; k++) {
        const t = 0.3 + k + 0.004 * gauss(),
          a = near(1, 0.14) * (k % 2 ? 0.85 : 1);
        y.fill(0);
        // the magnet pulls the pawl, the wheel goes on one tooth and is caught; the case and its glass say the rest
        clack(y, 0.001, 0.35, {
          ms: 0.2,
          n: 1,
          in: [
            ['contact', 1],
            ['clockcase', 0.6],
          ],
        });
        clack(y, from(0.012, 0.019), 1, {
          ms: 0.14,
          n: 2 + Math.floor(rnd() * 2),
          gap: 0.004,
          loss: 0.4,
          in: [
            ['click', 1.1],
            ['clockcase', 1],
            ['pane', k % 2 ? 0.25 : 0.4],
          ],
          edge: 0.15,
          tune: k % 2 ? 0.94 : 1,
        });
        // the train of wheels takes up its slack, tooth by tooth
        rub(R, 0.002, 0.036, {
          ms: 0.12,
          folds: 90,
          rate: (u) => 3000 * (1 - u) + 400,
          size: (u) => 0.3 * Math.pow(1 - u, 1.2),
        });
        ring(y, 0.012, R, B('clockcase'), 1, 0.5);
        R.fill(0);
        // the hand quivers on its arbor
        clack(y, from(0.04, 0.07), 0.1, { ms: 0.3, n: 3, gap: 0.008, in: [['clockcase', 1]] });
        lay(x, y, t, a, true);
      }
      return outdoors([x], 0.1);
    },
  },
  birds: {
    loop: true,
    lufs: -36,
    gain: 0.4,
    about: 'A few small birds some way off in the trees, and one gull far out over the bay.',
    make() {
      const secs = 20,
        st = stage(secs, true);
      // Each song is sung into a tape of its own and set in the distance: the leaves between take the top off and
      // hand it on a few times over.
      const far = (x, at, pan, a, top) => {
        low(x, top);
        const y = new Float32Array(x.length + Math.ceil(0.25 * SR));
        y.set(x);
        for (let k = 0; k < 5; k++) lay(y, x, from(0.012, 0.19), from(0.1, 0.3) * (rnd() < 0.5 ? -1 : 1));
        put(st, y, at, pan, a);
      };
      // a sparrow sort of bird: short chirps that fall and turn up, in loose runs
      const chirps = (at, pan, a, hz) => {
        for (let k = 0, t = at, m = 2 + Math.floor(rnd() * 5); k < m; k++) {
          const d = from(0.045, 0.085),
            f0 = hz * near(1, 0.08),
            bend = from(0.25, 0.5),
            x = whistle(null, 0, d, {
              f: (u) => f0 * (1 + bend * Math.pow(1 - u, 2) - 0.12 * Math.sin(Math.PI * u)),
              a: (u) => Math.pow(hill(u, 0.3), 0.7),
              h: [1, 0.2, 0.07],
              rough: 0.3,
              shake: 0.012,
            });
          far(x, t, pan, a * near(1, 0.3), 6500);
          t += d + from(0.07, 0.22);
        }
      };
      // a tit sort of bird: two notes, the second lower, said three or four times
      const twoNote = (at, pan, a, hz) => {
        for (let k = 0, t = at, m = 2 + Math.floor(rnd() * 3); k < m; k++) {
          for (let j = 0; j < 2; j++) {
            const d = from(0.1, 0.14),
              f0 = hz * (j ? 0.79 : 1) * near(1, 0.01),
              x = whistle(null, 0, d, {
                f: (u) => f0 * (1 + 0.03 * Math.pow(1 - u, 3) - 0.02 * u),
                a: (u) => Math.pow(hill(u, 0.25), 0.6),
                h: [1, 0.08, 0.03],
                rough: 0.15,
              });
            far(x, t, pan, a * (j ? 0.8 : 1), 6000);
            t += d + from(0.03, 0.06);
          }
          t += from(0.1, 0.18);
        }
      };
      // a warbler sort: a quick run of notes all over the place
      const run = (at, pan, a) => {
        for (let k = 0, t = at, m = 6 + Math.floor(rnd() * 7); k < m; k++) {
          const d = from(0.03, 0.07),
            f0 = from(3000, 5600),
            up = from(-0.3, 0.3),
            x = whistle(null, 0, d, {
              f: (u) => f0 * (1 + up * (u - 0.5)),
              a: (u) => Math.pow(hill(u, 0.4), 0.8),
              h: [1, 0.15, 0.05],
              rough: 0.3,
              shake: 0.01,
            });
          far(x, t, pan, a * near(1, 0.4), 6000);
          t += d + from(0.015, 0.06);
        }
      };
      // the gull: a reedy cry that climbs and breaks, a few times over, a long way out
      const gull = (at, pan, a) => {
        for (let k = 0, t = at, m = 3 + Math.floor(rnd() * 3); k < m; k++) {
          const d = from(0.22, 0.4) * (k ? 1 : 1.4),
            f0 = from(820, 980),
            h = [];
          for (let q = 1; q < 9; q++) h.push(Math.pow(q, -0.4) * (q === 3 || q === 4 ? 1.6 : 1));
          const x = whistle(null, 0, d, {
            f: (u) => f0 * (1 + 0.42 * hill(u, 0.3) - 0.1 * u),
            a: (u) => Math.pow(hill(u, 0.3), 0.8) * (1 + 0.3 * Math.sin(TAU * 38 * u * d)),
            h,
            rough: 0.5,
            shake: 0.02,
          });
          far(x, t, pan, a * near(1, 0.25) * Math.pow(0.85, k), 2600);
          t += d + from(0.08, 0.2);
        }
      };
      // a quiet stretch at the start and end, so the join is in silence
      chirps(from(0.8, 1.6), -0.5, 1, 3500);
      twoNote(from(3.6, 4.6), 0.6, 0.7, 4100);
      chirps(from(6.4, 7.2), -0.35, 0.6, 3100);
      gull(from(8.6, 9.6), 0.15, 0.5);
      run(from(11.8, 12.6), -0.75, 0.6);
      chirps(from(13.6, 14.2), 0.4, 0.8, 3800);
      twoNote(from(15.6, 16.4), 0.65, 0.5, 3900);
      chirps(from(17.8, 18.3), -0.5, 0.45, 3400);
      // and the air they all sing in is never quite still
      for (let c = 0; c < 2; c++)
        lay(st[c], bed(secs, { amp: () => 0.002, top: () => 3000, bottom: 400, gust: 1, depth: 0.4 }), 0, 1);
      return st;
    },
  },
  // ---- built from the loops, so it comes after them ----------------------------------------------------------------
  pass: {
    takes: 1,
    lufs: -21,
    send: 0,
    sure: true,
    about:
      'The railcar pulling out past the listener and away down the line; only a stand-in for the live one made from the loops.',
    make() {
      const secs = 9,
        st = stage(secs),
        n = st[0].length,
        idle = loopOf('engine_idle'),
        load = loopOf('engine_load'),
        roll = loopOf('roll'),
        // it starts beside the listener and gains 1.8 m/s every second, as train.js has it
        pos = (t) => 0.9 * t * t,
        dist = (t) => Math.hypot(5, pos(t)),
        side = (t) => clamp((pos(t) / dist(t)) * 0.85, -1, 1);
      let pl = 0,
        pr = 0,
        ll = 0,
        lr = 0,
        gi = 0,
        gp = 0,
        gw = 0,
        gl = 0,
        gr = 0,
        k = 0,
        rl = 0,
        rr = 0;
      for (let i = 0; i < n; i++) {
        if (!(i & 63)) {
          const t = i / SR,
            v = 1.8 * t,
            close = 5 / dist(t),
            pan = side(t),
            pull = ease(t / 1.2);
          gi = close * (1 - pull) * 0.5;
          gp = close * pull;
          gw = close * 0.9 * Math.min(1, Math.pow(v / 10, 1.4));
          gl = Math.cos(((pan + 1) * Math.PI) / 4);
          gr = Math.sin(((pan + 1) * Math.PI) / 4);
          // the engine climbs with the speed, the wheels turn with it
          rl = 0.72 + 0.045 * v;
          rr = Math.max(0.05, v / 10);
          // distance takes the top off as well as the level
          k = 1 - Math.exp((-TAU * (600 + 9000 * close)) / SR);
        }
        pl += rl;
        pr += rr;
        const a = Math.floor(pl),
          b = Math.floor(pr),
          s =
            gi * idle[i % idle.length] +
            gp * (load[a % load.length] * (1 - pl + a) + load[(a + 1) % load.length] * (pl - a)) +
            gw * (roll[b % roll.length] * (1 - pr + b) + roll[(b + 1) % roll.length] * (pr - b));
        ll += k * (s * gl - ll);
        lr += k * (s * gr - lr);
        st[0][i] = ll;
        st[1][i] = lr;
      }
      // four bogies, and a joint every ten metres of rail
      for (const off of [1.5, 13.5, 17.5, 29.5])
        for (let j = 8; j < 80; j += 10) {
          if (j + off > pos(secs - 0.9)) break;
          const t = Math.sqrt((j + off) / 0.9),
            d = 5 / dist(t),
            x = bogie(1.8 * t, 1, true);
          low(x, 500 + 8000 * d);
          put(st, x, t, side(t), 0.9 * d);
        }
      for (let c = 0; c < 2; c++) {
        for (let i = 0, m = Math.floor(0.6 * SR); i < m; i++) st[c][n - 1 - i] *= i / m;
        for (let i = 0, m = Math.floor(0.03 * SR); i < m; i++) st[c][i] *= i / m;
      }
      return st;
    },
  },
};

// The loops that another take is built from are kept, as one channel, when they are first made.
let kept = {};
const KEEP = { engine_idle: 1, engine_load: 1, roll: 1 };
const loopOf = (name) => {
  if (!kept[name]) {
    const s = seed,
      h = hand,
      st = strain;
    make(name, 0, {});
    seed = s;
    hand = h;
    strain = st;
  }
  return kept[name];
};

const make = (name, take, params) => {
  const T = TAKES[name];
  sow(hash(name) ^ Math.imul((take | 0) + 1, 0x9e3779b1));
  // What a hand or a loose thing does varies; what is driven or falls by its own weight hardly does.
  hand = T.loop ? 1 : Math.exp(clamp(gauss(), -1.6, 1.6) * (T.sure ? 0.06 : 0.15));
  strain = T.loop ? 1 : near(1, 0.03);
  T.level = 0;
  let chs = T.make(take | 0, params || {});
  if (T.loop) {
    finish(chs, T.lufs, true);
    if (T.quiet) {
      // nothing in it may stand out of the bed further than this
      let most = 0;
      for (const x of chs) for (let i = 0; i < x.length; i++) most = Math.max(most, Math.abs(x[i]));
      if (most > T.quiet) for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= T.quiet / most;
    }
    if (KEEP[name] && !take) {
      const m = (kept[name] = new Float32Array(chs[0].length));
      for (let i = 0; i < m.length; i++) m[i] = (chs[0][i] + chs[1][i]) * 0.5;
    }
    return chs;
  }
  // no more tape than there is sound on it
  let end = 0;
  for (const x of chs) for (let i = x.length - 1; i > end; i--) if (x[i] > 1e-6 || x[i] < -1e-6) end = i;
  end = Math.min(chs[0].length, end + Math.ceil(0.02 * SR));
  chs = chs.map((x) => fade(x.slice(0, end), T.fade || 0.03));
  if (T.send) {
    // room for what the place sends back
    const n = chs[0].length + Math.ceil(0.36 * SR);
    chs = chs.map((x) => {
      const y = new Float32Array(n);
      y.set(x);
      return y;
    });
    chs = outdoors(chs, T.send);
  } else if (chs.length < 2) chs = [chs[0], chs[0].slice()];
  return finish(chs, T.lufs + T.level + (14 * Math.log(hand)) / Math.LN10, false);
};

export const VOICES = Object.keys(TAKES).map((name) => {
  const T = TAKES[name];
  return {
    name,
    takes: T.takes || 1,
    loop: T.loop || undefined,
    gain: T.gain || 1,
    about: T.about,
    render(sampleRate, take, params) {
      if (sampleRate && sampleRate !== SR) {
        // every body is cast for one rate
        SR = sampleRate;
        cast = {};
        kept = {};
        place = null;
      }
      return make(name, take, params);
    },
  };
});
