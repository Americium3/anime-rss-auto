// Everything that carries words: the show in focus, the rows, the name board over the stairs, the platform signs, and
// the pole of days. Nothing here knows about the API. The page hands `update` a plain description of what each sign
// should say, and a sign whose words changed turns over and comes round with the new ones.
import * as M from './main.js';
import { text, title, lettersFor, HAND } from './type.js';
import { gust } from './wind.js';
import { surf, Bag, log, lathe, stain, rbox, rod, ball, plaque, roundRect } from './kit.js';
import { wade } from './water.js';
import { LEFT } from './walk.js';
import { Rig, Sheet } from './rig.js';
import { KIND, build, casing, stand, pin, ringOf, petal, flesh, enamelled, glass, paper, trim, tube, glaze, screw } from './case.js';
import { clamp, flange, post, holes, wear, band, reach, sheetSign, button, louvre, stock, ticket, clip, studs, chase, dial, clock } from './enamel.js';
const { THREE, scene, time, rnd, rr, LV, at, F, LW, VX, HY, EYE, S, DPR, WIDE, ROW, STILL } = M;

const tick = (window.__tick = window.__tick || []),
  hot = (window.__hot = []),
  ups = (window.__ups = []),
  anims = (window.__anims = []);
const NAVY = '#17305e',
  SKY = '#2f9fe6',
  PINK = '#ff7fab',
  DEEP = '#e8437c',
  PAPER = '#fdfdfb',
  MUTE = '#7f93b3';
const RES = Math.min(M.ZOOM > 1 ? 6 : 4, Math.max(2, S * DPR * 1.35 * M.ZOOM));
// everything here is made of a few things; what colour a part has goes with the part
const rig = new Rig(),
  sheet = new Sheet(M.renderer, M.QL.name === 'phone' ? 4096 : 8192),
  stone = surf('cast', { tint: '#e9e5e0' }),
  fine = M.QL.name !== 'phone';
const sfx = (name, o) => window.__sfx?.(name, o);
const now = () => time.value;

// ---------------------------------------------------------------- painting
const fill = (x, w, h, c = PAPER) => {
  x.fillStyle = c;
  x.fillRect(0, 0, w, h);
};
const pane = (x, a, b, w, h, r) => {
  x.beginPath();
  x.roundRect(a, b, w, h, r);
};
const small = (x, s, a, b, size, c, o) => text(x, s, a, b, size, c, { f: HAND, ...o });
const sakura = (x, a, b, r, c, rot = 0) => {
  x.save();
  x.translate(a, b);
  x.rotate(rot);
  x.fillStyle = c;
  for (let i = 0; i < 5; i++) {
    x.rotate(1.25664);
    x.beginPath();
    x.moveTo(0, 0);
    x.bezierCurveTo(-r * 0.62, -r * 0.28, -r * 0.6, -r * 0.84, -r * 0.17, -r);
    x.lineTo(0, -r * 0.86);
    x.lineTo(r * 0.17, -r);
    x.bezierCurveTo(r * 0.6, -r * 0.84, r * 0.62, -r * 0.28, 0, 0);
    x.fill();
  }
  x.restore();
};
const arrow = (x, a, b, w, c, dir) => {
  x.fillStyle = c;
  x.beginPath();
  x.moveTo(a + dir * w, b);
  x.lineTo(a, b - w * 0.72);
  x.lineTo(a, b + w * 0.72);
  x.fill();
};
const dot = (x, a, b, r, c) => {
  x.beginPath();
  x.arc(a, b, r, 0, 7);
  x.fillStyle = c;
  x.fill();
};

// ---------------------------------------------------------------- cover art
// Pictures come through the panel's own /cover route, so the browser may read them back into a texture. A show without
// one gets a piece of sky with its own name on it.
const shelf = new Map();
const picture = (src) => {
  if (!src) return Promise.resolve(null);
  let p = shelf.get(src);
  if (!p) {
    p = fetch(src)
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status))))
      .then((b) => createImageBitmap(b))
      .catch(() => {
        shelf.delete(src);
        return null;
      });
    shelf.set(src, p);
    if (shelf.size > 160) shelf.delete(shelf.keys().next().value);
  }
  return p;
};
const soon = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms, undefined))]);
const drawCover = (x, img, d, a, b, w, h, r) => {
  x.save();
  pane(x, a, b, w, h, r);
  x.clip();
  if (img) {
    const k = Math.max(w / img.width, h / img.height),
      iw = img.width * k,
      ih = img.height * k;
    // a cover is taller than the frame more often than not: keep its upper part, where the faces are
    x.drawImage(img, a + (w - iw) / 2, b + (h - ih) * 0.28, iw, ih);
  } else {
    const g = x.createLinearGradient(0, b, 0, b + h);
    g.addColorStop(0, '#2f93ee');
    g.addColorStop(0.62, '#a9e0ff');
    g.addColorStop(1, '#ffe3ee');
    x.fillStyle = g;
    x.fillRect(a, b, w, h);
    x.globalAlpha = 0.9;
    let s = (d.id * 16807) % 2147483647 || 7;
    const q = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 9; i++)
      sakura(x, a + q() * w, b + h * (0.45 + q() * 0.55), w * (0.05 + q() * 0.09), i % 3 ? '#ffb3cd' : '#fff', q() * 6);
    x.globalAlpha = 1;
  }
  x.restore();
};

// ---------------------------------------------------------------- building
const petals = (r, k = 150) => {
  const P = [];
  for (let i = 0; i < 5; i++)
    for (const [a, b] of [
      [-0.62, 0.62],
      [-0.42, 0.93],
      [-0.14, 1],
      [0, 0.87],
      [0.14, 1],
      [0.42, 0.93],
      [0.62, 0.62],
    ]) {
      const q = i * 1.25664,
        c = Math.cos(q),
        n = Math.sin(q);
      P.push(new THREE.Vector2((a * 0.92 * c + b * n) * r, (-a * 0.92 * n + b * c) * r));
    }
  // anticlockwise, as every outline here
  return new THREE.SplineCurve([...P, P[0]])
    .getPoints(k)
    .slice(0, -1)
    .map((p) => [p.x, p.y])
    .reverse();
};
const print = (g, a) => {
  a.forEach((c, i) => sheet.print(g.inks[i].cell, c));
  g.inked = 1;
  g.said?.(g.data);
};
// A board turning over. Only the newest turn of a board counts: an older one still under way is dropped, and the board
// always ends at the angle it was built with. `leaf`: the part of it that turns, where that is not all of it.
const turn = (g, map, delay = 0, axis = 'y') => {
  const q = g.leaf_ || g,
    t0 = now() + delay,
    base = (g.home = g.home || { x: q.rotation.x, y: q.rotation.y })[axis],
    id = (g.turning = (g.turning || 0) + 1);
  let done = 0;
  anims.push((t) => {
    if (g.turning !== id) return 1;
    const u = (t - t0) / 0.62;
    if (u < 0) return 0;
    const e = u < 1 ? 1 - Math.pow(1 - u, 3) : 1;
    if (!done && e > 0.42) {
      done = 1;
      print(g, map);
      sfx(g.voice || 'flip', { x: g.getWorldPosition(new THREE.Vector3()).x, k: g.weight || 1 });
    }
    q.rotation[axis] = base + (e < 0.5 ? e * Math.PI : (e - 1) * Math.PI);
    return u >= 1;
  });
};
// The sign of blades: the new words go on the faces that nobody sees, then the blades go round one after the other.
const roll = (g, map, delay = 0) => {
  const t0 = now() + delay,
    n = (g.turns = (g.turns || 0) + 1),
    from = g.blades.map((b) => b.rotation.y);
  g.inks[0].cell = g.sides[n & 1];
  print(g, map);
  let clicks = 0;
  anims.push((t) => {
    if (g.turns !== n) return 1;
    let still = 1;
    g.blades.forEach((b, i) => {
      const u = Math.min(1, Math.max(0, (t - t0 - i * 0.026) / 0.62)),
        // it is thrown over, and falls against its stop
        e = u < 0.72 ? 0.5 - 0.5 * Math.cos((u / 0.72) * Math.PI) : 1 - 0.035 * Math.sin(((u - 0.72) / 0.28) * Math.PI);
      b.rotation.y = from[i] + (n * Math.PI - from[i]) * e;
      if (u < 1) still = 0;
      if (u > 0.7 && i >= clicks) {
        if (!(i % 3)) sfx('blade', { x: g.position.x });
        clicks = i + 1;
      }
    });
    return still;
  });
};
// Give a board something to say. The first words are printed at once; later ones arrive by a turn, unless only a
// picture came in late. `paint(x, w, h, data, image)` draws them.
const say = async (g, d, o = {}) => {
  const key = JSON.stringify(d);
  if (g.key0 === key) return;
  const first = g.key0 === undefined || o.quiet;
  g.key0 = key;
  g.data = d;
  const art1 = (img) => g.inks.map((k) => sheet.paint(k.cell, (x, w, h) => k.paint(x, w, h, d, img)));
  const words = lettersFor([d.title, d.text, ...(d.words || [])].filter(Boolean).join(''));
  const pic = d.img ? picture(d.img) : null;
  const img = pic ? await soon(pic, STILL ? 6000 : 700) : null;
  if (words) await soon(words, 900);
  if (g.key0 !== key) return;
  if (first) print(g, art1(img));
  else (g.blades ? roll : turn)(g, art1(img), o.delay || 0, o.axis);
  if (img === undefined || (img === null && pic)) {
    const late = await pic;
    if (late && g.key0 === key) {
      const go = () => {
        if (g.key0 === key) print(g, art1(late));
      };
      if (first) go();
      else setTimeout(go, 700 + (o.delay || 0) * 1000);
    }
  }
};
const press = (g, key, arg) => {
  g.key = key;
  g.arg = arg;
  hot.push(g);
  return g;
};
const setup = (g, w, h, paint) => Object.assign(g, { w, h, inks: [{ cell: g.cell, paint }] });
// a place on the picture at distance d; x, y are in screen units
const stead = (px, py, d, on = scene, yaw = 0) => {
  const g = new THREE.Group();
  g.position.copy(at(px, py, d));
  g.rotation.y = yaw;
  on.add(g);
  g.U = d / F;
  return g;
};
const stands = (g, kind, at, dur, o = {}) => {
  const e = { g, kind, at, for: dur, on: () => true, ...o };
  ups.push(e);
  return e;
};
// White letters on coloured glass lie a hair deeper than the ground: dark along their upper edge, light along the lower.
const inlay = (x, s, a, b, size, c, o = {}) => {
  const f = o.hand ? small : text;
  f(x, s, a - 0.4, b - 0.5, size, 'rgba(20,30,70,.38)', o);
  f(x, s, a + 0.35, b + 0.45, size, 'rgba(255,255,255,.4)', o);
  return f(x, s, a, b, size, c, o);
};

// The count of episodes waiting, as a cherry blossom of enamel; anything that is not good news is a plain round pin.
const badge = (d, r, on) => {
  const U = d / F,
    g = new THREE.Group(),
    blossom = new THREE.Group(),
    disc = new THREE.Group();
  on.add(g);
  g.add(blossom, disc);
  blossom.cell = pin(rig, sheet, petals(r * U), r, U, blossom, RES, { cells: 5, glow: 0.2 });
  disc.cell = pin(rig, sheet, ringOf(r * 0.8 * U), r, U, disc, RES, { glow: 0.16 });
  const paint = (x, a, c, s) => {
    const q = x.createRadialGradient(a / 2, a / 2, 0, a / 2, a / 2, a / 2);
    c.forEach((k, i) => q.addColorStop(i / (c.length - 1), k));
    x.fillStyle = q;
    x.fillRect(0, 0, a, a);
    if (c.length > 2) dot(x, a / 2, a / 2, r * 0.55, '#ea4c84');
    // the number is cut into the metal and filled: its upper edge lies in shadow
    const z = r * (s.length > 1 ? 0.92 : 1.08),
      o = { max: r * (c.length > 2 ? 0.98 : 1.3) };
    small(x, s, a / 2 - 0.45, a / 2 - 0.55, z, c.length > 2 ? '#a81e55' : c[0] === '#3aa6ea' ? '#13578f' : '#4b5a74', o);
    small(x, s, a / 2 + 0.3, a / 2 + 0.4, z, 'rgba(255,255,255,.45)', o);
    small(x, s, a / 2, a / 2, z, '#fff', o);
  };
  g.set = (b) => {
    const key = JSON.stringify(b || 0);
    if (g.key0 === key) return;
    g.key0 = key;
    g.visible = !!b;
    if (!b) return;
    const ready = b.kind === 'ready',
      q = ready ? blossom : disc;
    blossom.visible = ready;
    disc.visible = !ready;
    const c = ready
      ? ['#ff6f9f', '#ff7eab', '#ffa9c8']
      : b.kind === 'wait'
        ? ['#3aa6ea', '#2f97dd']
        : ['#8c9db8', '#8293ae'];
    sheet.print(
      q.cell,
      sheet.paint(q.cell, (x, a) => paint(x, a, c, b.text)),
    );
    g.pop = now();
  };
  const ph = rnd() * 6;
  tick.push((t) => {
    if (!g.visible) return;
    // it hangs on one pin and swings a little on it
    g.rotation.z = Math.sin(t * 1.1 + ph) * 0.05;
    const p = t - (g.pop ?? -9);
    g.scale.setScalar(p < 0.5 ? 0.4 + 0.6 * (1 - Math.pow(1 - p / 0.5, 3)) + 0.35 * Math.sin((p / 0.5) * Math.PI) : 1);
  });
  g.visible = false;
  return g;
};

// ---------------------------------------------------------------- the show in focus: one big station sign in the water
const focus = {};
{
  const FS = 0.86 + WIDE * 0.14,
    // where its middle is on the picture, and how far away it stands: in the water, never so far out in a wide window that
    // it would come to stand in the causeway and the wall would hide a part of it
    mid = (L) => 31 - WIDE * 7 + 190 * FS + Math.max(0, L.LW - 1440) * 0.11 + L.IL - (L.VX - VX),
    D = Math.min(4.75, ((M.RX + 1.8) * F) / (mid(M.L) - 186 * FS - VX)),
    U = (D / F) * FS,
    g = new THREE.Group(),
    W0 = 356,
    X = W0 / 2 - 14,
    // the posts stand behind everything
    ZP = -30;
  const place = (L) => at(mid(L), HY, D);
  g.position.copy(place(M.L));
  g.rotation.y = 0.15;
  scene.add(g);
  const Y = (py) => HY - py,
    WATER = -EYE / U,
    node = (py, z = 0) => {
      const q = new THREE.Group();
      q.position.set(0, Y(py) * U, z * U);
      g.add(q);
      return q;
    };
  // two powder-coated posts, each on its own block of concrete, bolted down through a plate with four ribs
  for (const s of [-1, 1]) {
    const x = s * X,
      top = WATER + 25;
    post(rig, g, x, top, Y(74), ZP, 8, U);
    rig.add(stone, lathe([[0, -240], [29, -240], [26.4, -3], [25, 0], [0, 0.4]].map(([a, b]) => [a * U, (b + top - 3) * U]), 48), [x * U, 0, ZP * U], { on: g });
    rig.add(tube, rbox(40 * U, 3 * U, 40 * U, 0.9 * U), [x * U, (top - 1.2) * U, ZP * U], { on: g, worn: 1 });
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      rig.add(trim, lathe([[0, 0], [3.7, 0], [3.7, 0.7], [2.5, 0.8], [2.5, 3.1], [1.4, 3.6], [1.4, 6.6], [1.1, 7], [0, 7]].map(([u, v]) => [u * U, v * U]), 6), [(x + a * 14.6) * U, (top + 0.3) * U, (ZP + b * 14.6) * U], { on: g, tint: '#b9bfc8', worn: 0.95 });
      // the ribs stand between the bolts
      rig.add(tube, plaque([[0, 0], [10, 0], [10, 2.4], [2.4, 17], [0, 17]].map(([u, v]) => [u * U, v * U]), 2 * U, 0.4 * U, 2), [(x + (a === b ? a * 7.6 : 0)) * U, (top + 0.2) * U, (ZP + (a === b ? 0 : b * 7.6)) * U], { on: g, r: [0, a === b ? (a < 0 ? Math.PI : 0) : (b > 0 ? -1 : 1) * Math.PI / 2, 0], worn: 1 });
    }
    for (const y of [Y(484), Y(676)]) flange(rig, g, x, y, ZP, 8, U);
    // each ends in a knob of pink enamel on a steel collar
    rig.add(trim, lathe([[8, -3], [10.6, -2], [11, 0], [10.6, 2], [8.6, 3.4], [7, 4]].map(([a, b]) => [a * U, b * U]), 36), [x * U, Y(74) * U, ZP * U], { on: g, tint: '#dfe4eb', worn: 1 });
    rig.add(glaze, ball(10.6 * U, fine ? 40 : 20), [x * U, Y(62) * U, ZP * U], { on: g, tint: '#f76f9c' });
    wade(g.position.x + x * U * Math.cos(0.15), g.position.z + ZP * U, 0.12);
  }
  // two cross tubes; the case hangs on the upper one and rests on the lower
  for (const y of [Y(88), Y(470)]) rig.add(tube, rod(5 * U, (2 * X - 17) * U, fine ? 28 : 14, 0.4 * U), [0, y * U, ZP * U], { on: g, r: [0, 0, Math.PI / 2], worn: 1 });

  // the picture, in a case like the others, only larger
  const K = KIND[3],
    c = node(292),
    leaf = new THREE.Group();
  c.add(leaf);
  c.leaf = leaf;
  c.tint = new THREE.Color(0.96, 0.97, 1);
  c.cell = casing(rig, sheet, 3, U, c, leaf, RES);
  for (const s of [-1, 1])
    for (const y of [Y(88) - Y(292), Y(470) - Y(292)]) {
      rig.add(trim, rbox(26 * U, 15 * U, 2 * U, 0.6 * U), [s * 96 * U, y * U, -(K.tk + 1.6) * U], { on: c, tint: '#c2c9d3', worn: 0.9 });
      rig.add(trim, rbox(26 * U, 2 * U, 16 * U, 0.6 * U), [s * 96 * U, (y - 6.6) * U, (ZP + 6) * U], { on: c, tint: '#c2c9d3', worn: 0.9 });
    }
  // two locks in the lower bar of the frame
  for (const s of [-1, 1]) rig.add(trim, lathe([[0, -0.6], [3.3, -0.6], [3.3, 0.5], [2.7, 1.1], [1.1, 1.1], [1, 0.2], [0, 0.2]].map(([a, b]) => [a * U, b * U]), 24), [s * 110 * U, (-K.hc / 2 + 4) * U, 0], { on: c, r: [Math.PI / 2, 0, 0], tint: '#dce1e8', worn: 1 });
  setup(c, K.w, K.hc, (x, w, h, d, img) => {
    fill(x, w, h, '#7d838d');
    x.translate(K.gap, K.gap);
    fill(x, w - 2 * K.gap, h - 2 * K.gap, '#fcfcfa');
    drawCover(x, img, d, K.m, K.m, K.cw, K.ch, 0);
    if (!img && d.title) title(x, d.title, K.m + K.cw / 2, K.m + K.ch * 0.34, K.cw - 34, 150, 70, '#fff');
  });
  focus.cover = press(reach(c, K.w, K.hc, 3, U, 0), 'open');

  // the title and the week under it, one large plate; how far you are has a tag of its own on the band
  const T = [380, 166],
    held = (q, w, ys) => {
      // straps from the plate back to the posts
      for (const s of [-1, 1])
        for (const y of ys) {
          rig.add(trim, rbox(17 * U, 9 * U, 1.8 * U, 0.5 * U), [s * X * U, y * U, -8 * U], { on: q, tint: '#c2c9d3', worn: 0.9 });
          rig.add(trim, rbox(3 * U, 9 * U, 14 * U, 0.5 * U), [s * (X + 7) * U, y * U, -14.5 * U], { on: q, tint: '#b7bec9', worn: 0.9 });
          rig.add(trim, rbox(3 * U, 9 * U, 14 * U, 0.5 * U), [s * (X - 7) * U, y * U, -14.5 * U], { on: q, tint: '#b7bec9', worn: 0.9 });
        }
    },
    t = node(577, 2),
    H1 = [...holes(...T, 9), [9, 112.5], [T[0] - 9, 112.5]];
  sheetSign(rig, sheet, t, ...T, 11, U, RES, { t: 9, roll: 2.6, bolts: H1, br: 3 });
  held(t, T[0], [58, -58]);
  const tag = new THREE.Group(),
    TW = 84;
  t.add(tag);
  tag.position.set(0, (T[1] / 2 - 112.5) * U, 2.6 * U);
  sheetSign(rig, sheet, tag, TW, 27, 4, U, RES, { t: 2.6, roll: 1.1, edge: '#f2719c', glow: 0.18 });
  for (const s of [-1, 1]) screw(rig, tag, s * (TW / 2 - 6), 0, 0, 1.7, U);
  setup(t, ...T, (x, w, h, d) => {
    fill(x, w, h);
    title(x, d.title, w / 2, 53, w - 34, 96, 78, NAVY, { sp: 5 });
    band(x, 0, 104, w, 17, SKY);
    const lw = small(x, d.left || '', 24, 145, 21, d.tone === 'good' ? DEEP : NAVY, {
      al: 'left',
      max: d.right ? 150 : w - 48,
    });
    if (d.right) {
      small(x, d.right, w - 36, 145, 21, NAVY, { al: 'right', max: w - 36 - 24 - lw - 18 });
      arrow(x, w - 28, 145, 12, SKY, 1);
    }
    wear(x, H1, 3, 0.37);
  });
  t.inks.push({
    cell: tag.cell,
    paint: (x, w, h, d) => {
      fill(x, w, h, PINK);
      if (d.chip) inlay(x, d.chip, w / 2, h / 2 + 0.2, 18, '#fff', { hand: 1, max: w - 22 });
      wear(x, [[6, h / 2], [w - 6, h / 2]], 1.6, 0.61);
    },
  });
  t.said = (d) => {
    tag.visible = !!d.chip;
  };
  focus.title = press(t, 'open');

  // the season as a line: every stud is an episode
  const l = node(702, 2),
    LN = [380, 54],
    H2 = [[8, 27], [LN[0] - 8, 27]];
  sheetSign(rig, sheet, l, ...LN, 9, U, RES, { t: 8, roll: 2.4, bolts: H2, br: 2.6 });
  held(l, LN[0], [0]);
  const beads = studs(rig, sheet, l, U, 0, 13, petals, { line: SKY, rest: '#b9cfe4', dim: '#a9bfd6', good: PINK });
  // the episodes that are folded away, on one plate at the start of the line
  const early = new THREE.Group();
  l.add(early);
  early.position.set((38 - LN[0] / 2) * U, 0, 2.8 * U);
  sheetSign(rig, sheet, early, 44, 25, 5, U, RES, { t: 2.8, roll: 1.1, edge: '#4fb0ec', glow: 0.18 });
  const lay = (d) => {
    const L = d.stops || [],
      lead = d.from > 1 ? 50 : 0,
      a = 30 + lead,
      st = (LN[0] - 30 - a) / Math.max(1, L.length - 1);
    return { L, lead, a, st, k: Math.min(1, st / 27) };
  };
  setup(l, ...LN, (x, w, h, d) => {
    fill(x, w, h);
    const { L, a, st, k } = lay(d);
    if (!L.length) small(x, d.text || '', w / 2, h / 2, 22, NAVY, { max: w - 44 });
    // what the studs keep the light from
    else
      L.forEach((_, i) => {
        const X = a + i * st + 1.2,
          q = x.createRadialGradient(X, 29.4, 6 * k, X, 29.4, 15 * k);
        q.addColorStop(0, 'rgba(30,46,92,.34)');
        q.addColorStop(1, 'rgba(30,46,92,0)');
        x.fillStyle = q;
        x.fillRect(X - 16, 12, 32, 34);
      });
    wear(x, H2, 2.6, 0.83);
  });
  l.inks.push({
    cell: early.cell,
    paint: (x, w, h, d) => {
      fill(x, w, h, SKY);
      if (d.from > 1) inlay(x, `1–${d.from - 1}`, w / 2, h / 2, 14.5, '#fff', { hand: 1, max: w - 8 });
    },
  });
  l.said = (d) => {
    const { L, lead, a, st, k } = lay(d);
    early.visible = !!lead;
    beads.set({ at: L.map((_, i) => a + i * st - LN[0] / 2), states: L, k, seen: L.lastIndexOf('watched'), fetch: d.fetch || 0.5, from: lead && 20 });
  };
  beads.set({});
  focus.line = press(l, 'open');
  focus.beads = beads;

  // three card tickets on a wire under the sign: open it, and the show's own page on Bangumi and on Mikan
  const WIRE = 737;
  rig.add(trim, rod(1.5 * U, 372 * U, 14), [0, Y(WIRE) * U, 1 * U], { on: g, r: [0, 0, Math.PI / 2], tint: '#878e99', worn: 0.7 });
  for (const s of [-1, 1]) {
    rig.add(trim, rbox(5 * U, 12 * U, 3 * U, 0.8 * U), [s * 182 * U, (Y(WIRE) + 3.4) * U, 1 * U], { on: g, tint: '#b7bec9', worn: 0.9 });
    rig.add(trim, ball(2.9 * U, 18), [s * 187 * U, Y(WIRE) * U, 1 * U], { on: g, tint: '#dfe4eb', worn: 1 });
  }
  const card = (px, w, h, c1, c2, ink, rot) => {
    const q = new THREE.Group(),
      x0 = px - 214,
      top = WIRE + 14;
    q.position.set(x0 * U, Y(top) * U, 2.4 * U);
    g.add(q);
    ticket(rig, sheet, q, w, h, 9, U, RES);
    q.inks = [
      {
        cell: q.cell,
        paint: (x, w, h, d) => {
          fill(x, w, h, c1);
          // the guilloche of a real ticket: many fine waves, two inks
          for (const [n, o, s] of [
            [0, 0.5, 5],
            [2.2, 0.32, 8],
          ]) {
            x.strokeStyle = c2;
            x.lineWidth = 0.75;
            x.globalAlpha = o;
            for (let i = -4; i < h / 4 + 3; i++) {
              x.beginPath();
              for (let k = 0; k <= w; k += 3) x.lineTo(k, i * 4.6 + Math.sin(k * 0.085 + i * 0.62 + n) * s);
              x.stroke();
            }
          }
          x.globalAlpha = 1;
          x.strokeStyle = ink;
          x.lineWidth = 1.6;
          x.strokeRect(14, 9, w - 28, h - 18);
          x.lineWidth = 0.6;
          x.strokeRect(16.4, 11.4, w - 32.8, h - 22.8);
          text(x, d.title, w / 2, d.sub ? h * 0.42 : h / 2, d.sub ? 36 : 29, ink, { sp: d.sub ? 6 : 0, max: w - 42 });
          if (d.sub) small(x, d.sub, w / 2, h * 0.76, 14, ink, { max: w - 40 });
          // letterpress takes the ink unevenly
          x.globalCompositeOperation = 'lighter';
          let r = 11;
          for (let i = 0; i < w * h * 0.03; i++) {
            r = (r * 16807) % 2147483647;
            x.fillStyle = `rgba(255,255,255,${0.05 + (r % 97) / 900})`;
            x.fillRect(r % w, (r >> 9) % h, 0.7, 0.7);
          }
          x.globalCompositeOperation = 'source-over';
        },
      },
      { cell: q.blank, paint: (x, w, h) => fill(x, w, h, c1) },
    ];
    for (const s of w > 120 ? [-0.34, 0.34] : [-0.28, 0.28]) clip(rig, q, s * w, 0.5, -0.5, U);
    const ph = rnd() * 6;
    q.sway = 0;
    tick.push((t) => {
      q.rotation.z = rot + Math.sin(t * 1.3 + ph) * 0.008;
    });
    return q;
  };
  focus.open = press(card(103, 158, 82, '#ffd0e0', '#ff8fb6', '#b3204f', -0.006), 'open');
  focus.bangumi = press(card(244, 106, 70, '#dff3ff', '#86caf2', NAVY, 0.007), 'bangumi');
  focus.mikan = press(card(356, 102, 70, '#fff3d6', '#fbcc6c', '#8a4a12', -0.008), 'mikan');
  focus.badge = badge(D * FS, 41, g);
  focus.badge.position.set((W0 / 2 - 14) * U, Y(470) * U, 13 * U);
  focus.up = stands(g, 'rise', 2.35, 1.3, { ring: 1 });
  M.fits.push((L) => {
    const p = place(L);
    g.position.x = p.x;
    if (focus.up.p0) focus.up.p0.x = p.x;
  });
}

// ---------------------------------------------------------------- the rows: four in the water, two flights of six above
const slots = [];
{
  const far = [5.8, 8.6, 11.6],
    // the lowest row stands on the step under the water
    base = [-0.045, LV[1], LV[2]],
    ground = [-0.1, LV[1], LV[2]],
    dx = [
      [-352, -176, 180, 356],
      [-370, -244, -118, 118, 244, 370],
      [-306, -198, -90, 90, 198, 306],
    ],
    sz = Math.min(1, ROW + 0.02);
  far.forEach((D, r) =>
    dx[r].forEach((q0, i) => {
      const U = (D / F) * sz,
        K = KIND[r],
        by = HY + (EYE - base[r]) / (D / F),
        rise = [23, 15, 26][r],
        // on the narrow platform the upper rows make room for the handrails of the stairs
        q = q0 + Math.sign(q0) * [0, 12, 15][r] * (1 - WIDE),
        g = new THREE.Group(),
        b = new THREE.Group(),
        leaf = new THREE.Group();
      g.position.copy(at(VX + q * ROW, by, D));
      g.position.z += rr(-0.06, 0.06) * r;
      g.rotation.y = (-q / 356) * 0.16;
      scene.add(g);
      g.add(b);
      b.add(leaf);
      const c = build(rig, sheet, r, U, b, leaf, [RES, RES * 1.1, RES * 1.2][r]);
      b.tint = new THREE.Color();
      b.leaf = leaf;
      b.inks = [
        {
          cell: c.paper,
          paint: (x, w, h, d, img) => {
            // the back of the case shows as a dark line round the sheet
            fill(x, w, h, '#7d838d');
            x.translate(K.gap, K.gap);
            fill(x, w - 2 * K.gap, h - 2 * K.gap, '#fcfcfa');
            drawCover(x, img, d, K.m, K.m, K.cw, K.ch, 0);
            if (!img) title(x, d.title, K.m + K.cw / 2, K.m + K.ch * 0.38, K.cw - 16, K.ch * 0.5, K.fs * 1.35, '#fff');
          },
        },
        {
          cell: c.strip,
          paint: (x, w, h, d) => {
            fill(x, w, h, '#fbfbf9');
            const k = K.fs / 27,
              y = 1.4 + 0.5 * k,
              t = 4.2 * k;
            // the band is let into the white: a dark hairline where the two glasses meet
            x.fillStyle = 'rgba(30,48,88,.42)';
            x.fillRect(0, y - 0.35, w, t + 0.7);
            x.fillStyle = d.good ? PINK : SKY;
            x.fillRect(0, y, w, t);
            // the case above keeps the sun from the first few millimetres
            const g = x.createLinearGradient(0, 0, 0, 5 * k);
            g.addColorStop(0, 'rgba(38,52,96,.30)');
            g.addColorStop(1, 'rgba(38,52,96,0)');
            x.fillStyle = g;
            x.fillRect(0, 0, w, 5 * k);
            title(x, d.title, w / 2, (y + t + h) / 2 + 0.6 * k, w - 15 * k - 4, h - y - t - 3.4 * k, K.fs, NAVY, { min: 0.5 });
          },
        },
      ];
      const f = new THREE.Mesh(new THREE.PlaneGeometry(K.w * U, K.h * U), glaze);
      f.layers.set(6);
      b.add(f);
      b.face = f;
      b.position.y = (rise + K.h / 2) * U;
      // nobody hangs a case quite level
      b.rotation.z = rr(-0.007, 0.007);
      b.rotation.y = rr(-0.02, 0.02);
      g.rotation.z = rr(-0.004, 0.004);
      b.weight = [1, 0.7, 0.5][r];
      press(b, 'show');
      stand(rig, r, U, g, rise, ground[r] - base[r]);
      // its two tubes stand in the water, and the waves break round them
      if (!r) for (const s of [-1, 1]) wade(g.position.x + s * (K.w / 2 - 15) * U, g.position.z - 0.12, 0.03);
      // here and there a petal has come down on the upper edge
      if (rnd() < 0.45) {
        const p = new THREE.Group(),
          x = rr(-0.36, 0.2) * K.w;
        p.at = [x * U, (K.h / 2 + 0.4) * U, -K.tk * 0.4 * U];
        p.position.set(...p.at);
        b.add((b.petal = p));
        rig.add(flesh, petal, [0, 0, 0], { on: p, s: 5.2 * U * (1 + r * 0.1), r: [rr(-0.2, 0.1), rr(-1.2, 1.2), rr(-0.15, 0.15)], tint: '#ffc3d6', worn: 0 });
      }
      const e = badge(D * sz, [27, 21, 17][r], b);
      e.position.set((K.w / 2 - 12) * U, (K.h / 2 - 13) * U, 3.2 * U);
      // where the second case has moved up to this one, the pin has to stand clear of its frame
      if (!r && !i) {
        const lift = (L) => (e.position.z = (L.WALK ? 21 : 3.2) * U);
        M.fits.push(lift);
        setTimeout(lift, 0, M.L);
      }
      // on an upright phone the sync sign stands beside the second case, which makes room for it
      if (!r && i === 1) {
        const x0 = g.position.x,
          fit = (L) => {
            g.position.x = x0 - (L.WALK ? 13 * U : 0);
            if (s.up?.p0) s.up.p0.x = g.position.x;
          };
        M.fits.push(fit);
        setTimeout(fit, 0, M.L);
      }
      const s = { g, b, badge: e, r, i, on: false, k: 0 };
      s.up = stands(g, 'flat', [2.15, 2.5, 2.9][2 - r] + Math.abs(i - (dx[r].length - 1) / 2) * 0.075, 0.85, {
        ring: r ? 0 : i + 2,
        on: () => s.on,
      });
      slots.push(s);
    }),
  );
}
// n shows in a row of m places stand together around the stairs
const middle = (n, m) => {
  const a = Math.floor((m - n) / 2);
  return Array.from({ length: n }, (_, i) => i + a);
};
const seat = (n) => {
  const out = [];
  let from = 0;
  for (const m of [4, 6, 6]) {
    const k = Math.min(m, n);
    out.push(...middle(k, m).map((i) => from + i));
    n -= k;
    from += m;
  }
  return out;
};
const lie = (s, k) => {
  // k = 1 stands, 0 lies face down on the ground, out of sight
  const e = 1 + 2.4 * Math.pow(k - 1, 3) + 1.4 * Math.pow(k - 1, 2);
  s.g.rotation.x = -(1 - e) * 1.45;
  s.g.visible = k > 0;
};
const raise = (s, on, delay) => {
  if (s.on === on) return;
  s.on = on;
  if (!window.__settled) return;
  const t0 = now() + delay,
    id = (s.move = (s.move || 0) + 1),
    k0 = s.g.visible ? 1 : 0;
  anims.push((t) => {
    if (s.move !== id) return 1;
    const u = Math.min(1, Math.max(0, (t - t0) / (on ? 0.8 : 0.4)));
    lie(s, on ? Math.max(k0 && u < 0.01 ? 1 : 0, u) : 1 - u);
    if (u > 0 && !s.said) {
      s.said = 1;
      if (on && s.r === 0) M.rings[8 + s.i].set(s.g.position.x, s.g.position.z, t, 1.6);
    }
    if (u >= 1) s.said = 0;
    return u >= 1;
  });
};

// ---------------------------------------------------------------- the name board over the stairs
// On an upright phone the stairs lie between two views. What belongs to the whole station then moves a little to the left,
// so that it is in sight, complete, with the first rows of boards.
const aside = (D, w, small) => {
  const g = new THREE.Group(),
    fit = (L) => {
      const edge = L.VX - LEFT * ROW + L.W / L.S / 2 - 6,
        k = L.WALK ? small : 1;
      g.scale.x = g.scale.y = k;
      g.position.x = ((L.WALK ? Math.min(0, edge - (w / 2) * k - L.VX) : 0) / F) * D;
    };
  scene.add(g);
  M.fits.push(fit);
  fit(M.L);
  return g;
};
const views = (() => {
  const D = 11.75,
    U = D / F,
    w = 330,
    h = 116,
    cy = 128,
    S = aside(D, w, 1),
    g = stead(VX, cy, D, S);
  louvre(rig, sheet, g, w, h, U, RES * 1.15, 22);
  setup(g, w, h, (x, w, h, d) => {
    fill(x, w, h);
    const n = d.count == null ? '' : String(d.count),
      room = n ? w - 110 : w - 40;
    const tw = Math.min(
      room,
      (() => {
        const sp = [...d.title].length <= 4 ? 6 : 0;
        return title(x, d.title, w / 2 - (n ? 18 : 0), 39, room, 66, 60, NAVY, { sp }) || room;
      })(),
    );
    if (n) {
      const cx = Math.min(w - 34, w / 2 - 18 + tw / 2 + 34);
      sakura(x, cx, 40, 25, PINK, 0.2);
      inlay(x, n, cx, 40.5, n.length > 2 ? 17 : 20, '#fff', { hand: 1 });
    }
    band(x, 0, 76, w, 11, SKY);
    band(x, w / 2 - 15, 72, 30, 19, PINK);
    if (d.prev) {
      arrow(x, 24, 101, 9, SKY, -1);
      text(x, d.prev, 32, 101, 19, NAVY, { al: 'left', max: 96 });
    }
    if (d.next) {
      arrow(x, w - 24, 101, 9, SKY, 1);
      text(x, d.next, w - 32, 101, 19, NAVY, { al: 'right', max: 96 });
    }
    if (d.text) small(x, d.text, w / 2, 101, 15, MUTE, { max: 84 });
  });
  g.inks[0].cell = g.sides[0];
  const f = stead(VX, cy, D, S),
    y0 = (LV[2] - f.position.y) / U,
    zp = -21;
  for (const s of [-1, 1]) {
    const x = s * (w / 2 - 22);
    post(rig, f, x, y0 + 3, h / 2 + 16, zp, 6, U);
    rig.add(tube, rbox(30 * U, 3 * U, 30 * U, 0.8 * U), [x * U, (y0 + 1.5) * U, zp * U], { on: f, worn: 1 });
    for (const a of [-1, 1]) for (const b of [-1, 1]) rig.add(trim, lathe([[0, 0], [2.6, 0], [2.6, 2.2], [1.3, 2.4], [1.3, 5], [0, 5]].map(([u, v]) => [u * U, v * U]), 6), [(x + a * 11) * U, (y0 + 3) * U, (zp + b * 11) * U], { on: f, tint: '#b9bfc8', worn: 0.95 });
    rig.add(trim, lathe([[6, -1.6], [7.6, -1], [7.6, 1], [5, 3.4], [0, 4.4]].map(([a, b]) => [a * U, b * U]), 24), [x * U, (h / 2 + 16) * U, zp * U], { on: f, tint: '#dfe4eb', worn: 1 });
    for (const y of [-h / 2 + 12, h / 2 - 12]) clamp(rig, f, x, y, zp, 6, U, 1);
  }
  return press(g, 'views');
})();

// ---------------------------------------------------------------- sync, and the page of the list, on one pair of posts
const sync = {};
{
  const D = 5.35,
    U = D / F,
    py = 768,
    S = aside(D, 156, 0.62),
    g = (sync.board = stead(VX, py, D, S)),
    H = holes(156, 104, 8);
  sheetSign(rig, sheet, g, 156, 104, 10, U, RES, { t: 8, roll: 2.3, bolts: H, br: 2.6 });
  // the upper half is one broad button
  const cap = button(rig, sheet, g, 126, 54, 8, U, RES, { rim: 2.6, gap: 1.1, t: 7, travel: 3.6, edge: '#f58bae', glow: 0.18, y: 17, x: 0 });
  setup(g, 156, 104, (x, w, h, d) => {
    fill(x, w, h);
    small(x, d.text, w / 2, 86, 21, d.tone === 'bad' ? DEEP : NAVY, { max: w - 34 });
    wear(x, H, 2.6, 0.29);
  });
  g.inks.push({
    cell: cap.cell,
    paint: (x, w, h, d) => {
      fill(x, w, h, d.tone === 'bad' ? '#8c9db8' : PINK);
      inlay(x, d.title, 83, h / 2 + 0.5, 40, '#fff', { sp: [...d.title].length < 4 ? 2 : 0, max: 74 });
    },
  });
  g.caps = [cap];
  press(g, 'sync');
  // the two arrows are cut from sheet, a piece of their own, so that they can go round
  const spin = new THREE.Group();
  spin.position.set((23 - 63) * U, 0, 2.5 * U);
  cap.add(spin);
  chase(rig, spin, U, 11.6);
  let v = 0;
  tick.push(() => {
    v += ((sync.busy ? 0.13 : 0) - v) * M.ease(0.05);
    spin.rotation.z -= v * M.beat.n;
  });
  // the number of the page between two buttons
  const pg = (sync.page = stead(VX, 846, D, S));
  sheetSign(rig, sheet, pg, 156, 42, 8, U, RES, { t: 7, roll: 2.2 });
  const back = button(rig, sheet, pg, 36, 28, 6, U, RES, { rim: 1.8, gap: 0.8, t: 6, travel: 3, edge: '#5db7ef', glow: 0.18, x: -53 }),
    on = button(rig, sheet, pg, 36, 28, 6, U, RES, { rim: 1.8, gap: 0.8, t: 6, travel: 3, edge: '#5db7ef', glow: 0.18, x: 53 });
  setup(pg, 156, 42, (x, w, h, d) => {
    fill(x, w, h);
    small(x, `${d.at} / ${d.of}`, w / 2, h / 2, 23, NAVY, { max: 56 });
  });
  const way = (dir, live) => (x, w, h, d) => {
    fill(x, w, h, live(d) ? SKY : '#9fcdee');
    arrow(x, w / 2 - dir * 4.4, h / 2, 10, live(d) ? '#fff' : '#d8edfb', dir);
  };
  pg.inks.push({ cell: back.cell, paint: way(-1, (d) => d.at > 1) }, { cell: on.cell, paint: way(1, (d) => d.at < d.of) });
  back.side = -1;
  on.side = 1;
  pg.caps = [back, on];
  // a finger needs more height than the plate has: the place it can hit goes on below
  press(reach(pg, 156, 74, 8, U, 0), 'page');
  pg.face.position.y = -15 * U;
  pg.visible = false;
  // the posts are not part of either: a board that turns over leaves them where they are
  const f = stead(VX, py, D, S);
  for (const s of [-1, 1]) {
    const x = s * 52,
      foot = (-0.02 - f.position.y) / U;
    post(rig, f, x, foot, 38, -17, 5, U);
    rig.add(trim, lathe([[5, -1.4], [6.2, -0.8], [6.2, 0.8], [4, 2.6], [0, 3.4]].map(([a, b]) => [a * U, b * U]), 24), [x * U, 38 * U, -17 * U], { on: f, tint: '#dfe4eb', worn: 1 });
    rig.add(stone, plaque(roundRect(28 * U, 28 * U, 3 * U, 4), 34 * U, 2 * U, 3), [x * U, (foot - 1) * U, -17 * U], { on: f, r: [-Math.PI / 2, 0, 0] });
    rig.add(tube, rbox(21 * U, 2.4 * U, 21 * U, 0.7 * U), [x * U, (foot + 17) * U, -17 * U], { on: f, worn: 1 });
    for (const y of [26, -30]) clamp(rig, f, x, y, -17, 5, U, 1);
  }
}

// ---------------------------------------------------------------- the pole of days
const pole = { days: [] };
{
  const D = 2.9,
    U = D / F,
    X0 = LW - 74,
    all = new THREE.Group(),
    P = at(X0, 450, D);
  scene.add(all);
  // the page's cabinets hold on to it in the gap between the last day and the timetable
  pole.stands = new THREE.Vector3(P.x, P.y, P.z - 38 * U);
  pole.gap = at(X0, 533, D);
  // a round timber that has been out in the weather for years, held by a steel band behind every sign
  const wood = new Bag(),
    HP = 6.2,
    foot0 = P.y - 3.4,
    ZP = -38;
  wood.base = new THREE.Matrix4().setPosition(P.x, foot0, P.z + ZP * U);
  const RP = 23 * U,
    girth = (y) => RP + (18.5 * U - RP) * ((y - foot0) / HP);
  wood.add(surf('timber', { bump: 1.7, dirt: 0.25, tint: '#b9a08a' }), log(RP, 18.5 * U, HP, { k: 72, rows: 90, wob: 0.03 }), [0, 0, 0], { still: 1 });
  const zinc = surf('zinc', { metal: 1, rough: 0.9, dirt: 0.2 });
  const collar = (y, k) => {
    const r = girth(y) + 0.0015,
      t = 5.5 * U;
    wood.add(zinc, lathe([[r, -t], [r + 0.004, -t], [r + 0.005, -t * 0.8], [r + 0.005, t * 0.8], [r + 0.004, t], [r, t]], 48), [0, y - foot0, 0], { tint: '#9d978f' });
    wood.add(zinc, lathe([[0, 0], [0.008, 0], [0.008, 0.005], [0.005, 0.008], [0, 0.008]], 6), [r * -0.62, y - foot0, r * 0.8], { r: [Math.PI / 2, 0, 0.6], tint: '#b79f88' });
    stain(wood, [0, y - foot0 - 0.075, girth(y) + 0.0012], girth(y) * 2.6, 0.14, { r: girth(y), k });
  };
  // A push button on an arm from its band. dx: how far beside the middle of the pole.
  const hang = (cy, w, h, paint, key, o = {}) => {
    const y = at(0, cy, D).y;
    if (!(o.dx > 0)) collar(y, Math.round(cy));
    const house = stead(X0 + (o.dx || 0), cy, D, all, -0.1),
      cap = button(rig, sheet, house, w, h, o.r || 7, U, RES, { rim: 2.4, gap: 0.9, t: 7, travel: 4, glow: 0.14 });
    // a back plate, a stub of pipe to the band, and the cable gland under it
    rig.add(tube, rbox((w + 4) * U, (h + 3) * U, 3 * U, 1 * U), [0, 0, -10.4 * U], { on: house, worn: 1 });
    rig.add(tube, rbox((o.dx ? Math.abs(o.dx) + 9 : 18) * U, 12 * U, 9 * U, 1.4 * U), [(-(o.dx || 0) / 2) * U, 0, -15 * U], { on: house, worn: 1 });
    stands(house, 'turn', 2.9 + (cy / 900) * 0.9, 0.6, { on: () => !house.off });
    setup(cap, w, h, paint);
    cap.house = house;
    cap.caps = [cap];
    return press(cap, key, o.arg);
  };
  // the ground of a coloured cap, with the thin white line that station plates have
  const lined = (x, w, h, c) => {
    fill(x, w, h, c);
    x.strokeStyle = 'rgba(255,255,255,.92)';
    x.lineWidth = 1.3;
    pane(x, 4.6, 4.6, w - 9.2, h - 9.2, 4.5);
    x.stroke();
  };

  // a clock with real hands; the duty room is behind it
  const R = 47,
    c = stead(X0, 64, D, all, -0.1);
  collar(at(0, 64, D).y, 64);
  rig.add(tube, rbox(18 * U, 14 * U, 10 * U, 1.6 * U), [0, 0, -17 * U], { on: c, worn: 1 });
  const show = clock(rig, sheet, c, R, U, RES, '#2b93d8');
  c.ink = (x, w) => {
    fill(x, w, w, '#fdfdfb');
    x.translate(w / 2, w / 2);
    x.scale(w / 84, w / 84);
    // a ring of minutes, bars for the hours
    for (let i = 0; i < 60; i++) {
      x.save();
      x.rotate((i * Math.PI) / 30);
      const q = i % 15 ? (i % 5 ? 0 : 1) : 2;
      x.fillStyle = q ? NAVY : '#8493ac';
      const [a, b] = [[0.7, 3.2], [2.2, 7], [3.8, 10]][q];
      x.fillRect(-a / 2, -38, a, b);
      x.restore();
    }
    small(x, 'Anime Autopilot', 0, 15, 5.2, '#7f8fa9');
  };
  pole.clock = c;
  press(c, 'desk');
  tick.push((t) => {
    const d = STILL ? new Date(2026, 3, 7, 12, 8, 20 + (t % 30)) : new Date(),
      s = d.getSeconds() + (STILL ? 0 : d.getMilliseconds() / 1000),
      mi = d.getMinutes() + s / 60,
      h = d.getHours() + mi / 60,
      // the second hand jumps and settles, the way a station clock does
      u = s % 1,
      q = Math.floor(s) - Math.exp(-u * 26) * Math.cos(u * 60);
    show((-h / 12) * 6.28319, (-mi / 60) * 6.28319, (-q / 60) * 6.28319);
  });

  for (let i = 0; i < 7; i++) {
    const b = hang(
      148 + i * 57,
      51,
      48,
      (x, w, h, d) => {
        if (d.on || d.today) {
          lined(x, w, h, d.on ? SKY : PINK);
          inlay(x, d.title, w / 2, h / 2, [...d.title].length > 1 ? 23 : 36, '#fff', { max: w - 15 });
        } else {
          fill(x, w, h);
          band(x, 0, h - 7, w, 3.4, SKY);
          text(x, d.title, w / 2, h / 2 - 2, [...d.title].length > 1 ? 23 : 35, NAVY, { max: w - 13 });
        }
      },
      'day',
      { arg: i },
    );
    // the one that is chosen stays in
    b.said = (d) => {
      b.latched = !!d.on;
    };
    pole.days.push(b);
  }
  const wide = (bg, size) => (x, w, h, d) => {
    lined(x, w, h, bg);
    inlay(x, d.title, w / 2, h / 2, size, '#fff', { max: w - 20 });
  };
  pole.timetable = hang(560, 118, 45, wide(SKY, 29), 'panel', { arg: 'board' });
  const icons = {
    search: (x) => {
      x.beginPath();
      x.arc(-3, -3, 9.5, 0, 7);
      x.stroke();
      x.beginPath();
      x.moveTo(4.5, 4.5);
      x.lineTo(12, 12);
      x.stroke();
    },
    sort: (x) => {
      for (const [y, w] of [
        [-9, 12],
        [0, 8],
        [9, 4],
      ]) {
        x.beginPath();
        x.moveTo(-12, y);
        x.lineTo(-12 + w * 1.5, y);
        x.stroke();
      }
      x.beginPath();
      x.moveTo(10, -10);
      x.lineTo(10, 10);
      x.moveTo(5, 5);
      x.lineTo(10, 11);
      x.lineTo(15, 5);
      x.stroke();
    },
    desk: (x) => {
      x.beginPath();
      x.roundRect(-11, -11, 22, 23, 4);
      x.moveTo(-5, -14);
      x.lineTo(5, -14);
      for (const y of [-3, 3]) {
        x.moveTo(-5, y);
        x.lineTo(5, y);
      }
      x.stroke();
    },
    settings: (x) => {
      x.beginPath();
      x.arc(0, 0, 4, 0, 7);
      x.stroke();
      for (let i = 0; i < 8; i++) {
        x.save();
        x.rotate((i * Math.PI) / 4);
        x.beginPath();
        x.moveTo(0, -9.5);
        x.lineTo(0, -13);
        x.stroke();
        x.restore();
      }
      x.beginPath();
      x.arc(0, 0, 9, 0, 7);
      x.stroke();
    },
  };
  Object.keys(icons).forEach((k, i) => {
    pole[k] = hang(
      620 + (i >> 1) * 64,
      56,
      55,
      (x, w, h, d) => {
        fill(x, w, h);
        band(x, 0, h - 19, w, 19, d.on ? PINK : SKY);
        x.save();
        x.translate(w / 2, 18.4);
        x.strokeStyle = NAVY;
        x.lineWidth = 3.2;
        x.lineCap = x.lineJoin = 'round';
        x.scale(0.86, 0.86);
        icons[k](x);
        x.restore();
        inlay(x, d.title, w / 2, h - 10.2, 14.5, '#fff', { hand: 1, max: w - 8 });
      },
      'panel',
      // the page's names for its panels; the search one is called `find` (`search` is the box inside it)
      { arg: k === 'search' ? 'find' : k, dx: i % 2 ? 32 : -32 },
    );
  });
  // subtitles made on this PC: always up, with a number while episodes are waiting or being worked on
  pole.subs = hang(
    748,
    118,
    45,
    (x, w, h, d) => {
      lined(x, w, h, SKY);
      inlay(x, d.title, w / 2 - (d.text ? 17 : 0), h / 2, 29, '#fff', { max: d.text ? 62 : w - 20 });
      if (!d.text) return;
      dot(x, w - 29.4, h / 2 - 0.5, 13.3, 'rgba(12,46,92,.4)');
      dot(x, w - 29, h / 2, 13, '#fff');
      small(x, d.text, w - 29, h / 2, 18, NAVY, { max: 20 });
    },
    'subs',
  );
  // only up when there is something on it
  pole.notice = hang(
    804,
    118,
    48,
    (x, w, h, d) => {
      lined(x, w, h, PINK);
      inlay(x, d.title, w / 2 - 17, h / 2, 28, '#fff', { max: 62 });
      dot(x, w - 29.4, h / 2 - 0.5, 13.8, 'rgba(90,16,50,.4)');
      dot(x, w - 29, h / 2, 13.5, '#fff');
      small(x, d.text, w - 29, h / 2, 19, DEEP, { max: 21 });
    },
    'panel',
    { arg: 'notices' },
  );
  wood.done(all);
  const slip = pole.notice.house;
  slip.off = true;
  slip.visible = false;
  tick.push((t) => {
    if (slip.scale.x < 1) slip.scale.setScalar(Math.min(1, slip.scale.x + (1.01 - slip.scale.x) * M.ease(0.12)));
    if (!slip.off && window.__settled)
      slip.rotation.z = 0.05 * Math.sin(t * 9) * Math.pow(Math.max(0, Math.sin(t * 0.9)), 14);
  });
  M.fits.push((L) => {
    all.position.x = ((L.LW - 74 - L.IR - L.VX - (X0 - VX)) / F) * D;
  });
  all.position.x = (-M.L.IR / F) * D;
}

// ---------------------------------------------------------------- all of it, in a few draws
const ink = sheet.pack();
for (const m of [enamelled, paper, glass, stock, dial]) m.map = m.emissiveMap = ink;
dial.emissiveMap = null;
const parts = rig.done();
// the feet of the lowest row are seen through the water
for (const m of [tube, trim]) parts.get(m)[0].layers.enable(4);
const once = (c, f) => sheet.print(c, sheet.paint(c, f));
once(pole.clock.cell, pole.clock.ink);
once(focus.beads.cell, (x, a) => {
  const q = x.createRadialGradient(a / 2, a / 2, 0, a / 2, a / 2, a / 2);
  ['#ff6f9f', '#ff7eab', '#ffa9c8'].forEach((k, i) => q.addColorStop(i / 2, k));
  x.fillStyle = q;
  x.fillRect(0, 0, a, a);
});

// ---------------------------------------------------------------- what the page says
let shown = '';
export const update = (m) => {
  // rows
  const spots = seat(m.shows.length),
    list = m.shows.map((s) => s.id).join(),
    moved = list !== shown;
  shown = list;
  slots.forEach((s, i) => {
    const n = spots.indexOf(i),
      d = n < 0 ? null : m.shows[n],
      delay = (s.r * 4 + s.i) * 0.035;
    s.d = d;
    s.b.show = d?.id;
    raise(s, !!d, delay);
    if (!d) return s.badge.set(null);
    const fresh = !s.g.visible || !moved;
    say(s.b, { id: d.id, title: d.title, img: d.img, good: d.badge?.kind === 'ready' }, { delay, quiet: fresh });
    s.badge.set(d.badge);
    s.b.picked = d.id === m.focus?.id;
  });
  if (moved && window.__settled) {
    gust(0.8);
    sfx('gust', { gain: 0.7 });
  }
  // focus
  const f = m.focus,
    k = f || { title: m.empty || '', stops: [], text: '' };
  say(focus.cover, { id: k.id || 0, title: k.title, img: k.img });
  say(
    focus.title,
    { title: k.title, chip: k.chip, left: k.left, right: k.right, tone: k.tone, words: [k.left, k.right] },
    { delay: 0.09 },
  );
  say(focus.line, { stops: k.stops, from: k.from, text: k.note, fetch: k.fetch }, { delay: 0.16 });
  for (const q of ['open', 'bangumi', 'mikan']) {
    focus[q].visible = !!f;
    if (f) say(focus[q], f[q], { delay: 0.22 });
  }
  focus.badge.set(k.badge?.kind === 'ready' ? k.badge : null);
  // the rest
  say(views, m.view, { axis: 'x' });
  say(sync.board, m.sync, { axis: 'x' });
  sync.busy = m.sync.busy;
  window.__train?.away(!!m.sync.busy);
  sync.page.visible = m.pages > 1;
  if (m.pages > 1) say(sync.page, { at: m.page + 1, of: m.pages }, { axis: 'x' });
  // a button does not turn over: its glass changes colour where it is
  m.days.forEach((d, i) => say(pole.days[i], d, { quiet: 1 }));
  for (const q of ['timetable', 'search', 'sort', 'desk', 'settings']) say(pole[q], m.pole[q], { quiet: 1 });
  // the copy for a phone has no PC behind it, so it has no subtitles either
  pole.subs.house.visible = !(pole.subs.house.off = !m.pole.subs);
  if (m.pole.subs) say(pole.subs, m.pole.subs, { quiet: 1 });
  const off = !m.notice,
    slip = pole.notice.house;
  if (!off) say(pole.notice, m.notice, { quiet: 1 });
  if (slip.off !== off) {
    slip.off = off;
    slip.visible = !off;
    if (!off && window.__settled) {
      sfx('bell');
      slip.scale.setScalar(0.01);
    }
  }
};
// everything a first look needs has been printed
export const printed = () =>
  focus.cover.inked && views.inked && slots.every((s) => !s.on || s.b.inked);
export { focus, slots, hot, sheet, pole };
