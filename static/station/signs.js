// Everything that carries words: the show in focus, the rows, the name board over the stairs, the platform signs, and
// the pole of days. Nothing here knows about the API. The page hands `update` a plain description of what each sign
// should say, and a sign whose words changed turns over and comes round with the new ones.
import * as M from './main.js';
import { text, title, lettersFor, HAND } from './type.js';
import { gust } from './wind.js';
import { surf, Bag, log, lathe, stain } from './kit.js';
import { wade } from './water.js';
import { Rig, Sheet } from './rig.js';
import { KIND, build, stand, pin, ringOf, petal, flesh, signed, enamelled as printed1, glass, paper, trim, tube } from './case.js';
const { THREE, scene, lam, time, rnd, rr, LV, at, F, LW, VX, HY, EYE, S, DPR, WIDE, ROW, STILL } = M;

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
// everything here is made of four things; what colour a part has goes with the part
const rig = new Rig(),
  sheet = new Sheet(M.renderer, M.QL.name === 'phone' ? 4096 : 8192),
  metal = lam('#fff', { roughness: 0.55 }),
  stone = surf('cast', { tint: '#e9e5e0' });
const mesh = (g, m, col, x, y, z, on = scene, r) => rig.add(m, g, [x, y, z], { on, tint: col, r }),
  box = (w, h, d, m, col, x, y, z, on) => mesh(new THREE.BoxGeometry(w, h, d), m, col, x, y, z, on);
const STEEL = '#e3e9f2',
  GREY = '#aab6c8',
  FOOT = '#fff';
const sfx = (name, o) => window.__sfx?.(name, o);
const now = () => time.value;

// ---------------------------------------------------------------- painting
const art = (w, h, f, r = RES) => {
  const c = document.createElement('canvas');
  c.width = Math.round(w * r);
  c.height = Math.round(h * r);
  const x = c.getContext('2d');
  x.scale(c.width / w, c.height / h);
  x.imageSmoothingQuality = 'high';
  f(x, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
};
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
const round = (w, h, r) => {
  const s = new THREE.Shape(),
    a = w / 2,
    b = h / 2;
  s.moveTo(-a + r, -b);
  s.lineTo(a - r, -b);
  s.absarc(a - r, -b + r, r, -Math.PI / 2, 0);
  s.lineTo(a, b - r);
  s.absarc(a - r, b - r, r, 0, Math.PI / 2);
  s.lineTo(-a + r, b);
  s.absarc(-a + r, b - r, r, Math.PI / 2, Math.PI);
  s.lineTo(-a, -b + r);
  s.absarc(-a + r, -b + r, r, Math.PI, Math.PI * 1.5);
  return s;
};
const petals = (r) => {
  const s = new THREE.Shape(),
    P = [];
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
  s.setFromPoints(new THREE.SplineCurve([...P, P[0]]).getPoints(150));
  return s;
};
const ticketShape = (w, h, r) => {
  const s = new THREE.Shape(),
    a = w / 2,
    b = h / 2;
  s.moveTo(-a, -b);
  s.lineTo(a, -b);
  s.lineTo(a, -r);
  s.absarc(a, 0, r, -Math.PI / 2, Math.PI / 2, true);
  s.lineTo(a, b);
  s.lineTo(-a, b);
  s.lineTo(-a, r);
  s.absarc(-a, 0, r, Math.PI / 2, -Math.PI / 2, true);
  s.lineTo(-a, -b);
  return s;
};
const CURVE = M.QL.name === 'phone' ? 10 : 24;
const enamel = signed(lam('#fff'), { id: 'sign', light: 'gSun=.84+.16*gSun;' });
// An enamelled board: a bevelled edge, and a printed face that can be reprinted.
const board = (shape, w, h, t, pw, ph, res = RES, rim = '#f6f8fc', glow = 0.1) => {
  const g = new THREE.Group();
  mesh(
    new THREE.ExtrudeGeometry(shape, {
      depth: t,
      bevelEnabled: true,
      bevelSize: t * 0.16,
      bevelThickness: t * 0.16,
      bevelSegments: 5,
      curveSegments: CURVE,
    }),
    enamel,
    rim,
    0,
    0,
    -t,
    g,
  );
  const fg = new THREE.ShapeGeometry(shape, CURVE),
    p = fg.attributes.position,
    u = fg.attributes.uv,
    z = t * 0.16 + 0.002;
  for (let i = 0; i < p.count; i++) u.setXY(i, p.getX(i) / w + 0.5, p.getY(i) / h + 0.5);
  g.cell = sheet.cell(pw, ph, res);
  rig.add(printed1, fg, [0, 0, z], { on: g, cell: g.cell, worn: glow });
  // what a finger or the mouse can hit; it is never drawn
  g.face = new THREE.Mesh(fg, enamel);
  g.face.position.z = z;
  g.face.layers.set(6);
  g.add(g.face);
  return g;
};
const print = (g, a) => {
  a.forEach((c, i) => sheet.print(g.inks[i].cell, c));
  g.inked = 1;
};
// A board turning over. Only the newest turn of a board counts: an older one still under way is dropped, and the board
// always ends at the angle it was built with.
const turn = (g, map, delay = 0, axis = 'y') => {
  const t0 = now() + delay,
    base = (g.home = g.home || { x: g.rotation.x, y: g.rotation.y })[axis],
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
      sfx('flip', { x: g.getWorldPosition(new THREE.Vector3()).x, k: g.weight || 1 });
    }
    g.rotation[axis] = base + (e < 0.5 ? e * Math.PI : (e - 1) * Math.PI);
    return u >= 1;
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
  else turn(g, art1(img), o.delay || 0, o.axis);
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
// a plate given in screen units at distance d; x, y are its centre
const plate = (px, py, d, w, h, paint, o = {}) => {
  const U = d / F,
    g = board(round(w * U, h * U, (o.r ?? 10) * U), w * U, h * U, (o.t ?? 7) * U, w, h, o.res, o.rim, o.glow);
  g.position.copy(at(px, py, d));
  g.rotation.y = o.yaw || 0;
  (o.on || scene).add(g);
  g.U = U;
  return setup(g, w, h, paint);
};
const leg = (x, y0, y1, z, r, on = scene) =>
  mesh(new THREE.CylinderGeometry(r, r, y1 - y0, 28), metal, STEEL, x, (y0 + y1) / 2, z, on);
const stands = (g, kind, at, dur, o = {}) => {
  const e = { g, kind, at, for: dur, on: () => true, ...o };
  ups.push(e);
  return e;
};

// The count of episodes waiting, as a cherry blossom of enamel; anything that is not good news is a plain round pin.
const badge = (d, r, on) => {
  const U = d / F,
    g = new THREE.Group(),
    blossom = new THREE.Group(),
    disc = new THREE.Group();
  on.add(g);
  g.add(blossom, disc);
  blossom.cell = pin(rig, sheet, petals(r * U).getPoints().slice(0, -1).map((p) => [p.x, p.y]).reverse(), r, U, blossom, RES, { cells: 5, glow: 0.2 });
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
  const D = 4.75,
    FS = 0.86 + WIDE * 0.14,
    U = (D / F) * FS,
    g = new THREE.Group(),
    W0 = 356;
  const place = (L) => at(31 - WIDE * 7 + 190 * FS + Math.max(0, L.LW - 1440) * 0.11 + L.IL - (L.VX - VX), HY, D);
  g.position.copy(place(M.L));
  g.rotation.y = 0.15;
  scene.add(g);
  const Y = (py) => (HY - py) * U;
  for (const s of [-1, 1]) {
    const x = s * (W0 / 2 - 10) * U;
    leg(x, -EYE - 0.5, Y(70), -0.07, 8.5 * U, g);
    mesh(new THREE.CylinderGeometry(24 * U, 27 * U, 1.4, 36), stone, FOOT, x, -EYE - 0.57, -0.07, g);
    mesh(new THREE.SphereGeometry(10 * U, 28, 20), metal, PINK, x, Y(66), -0.07, g);
  }
  box((W0 - 18) * U, 9 * U, 9 * U, metal, STEEL, 0, Y(82), -0.07, g);
  const put = (py, w, h, paint, o = {}) => {
    const q = board(round(w * U, h * U, 12 * U), w * U, h * U, 9 * U, w, h);
    q.position.set(0, Y(py), o.z || 0);
    g.add(q);
    return setup(q, w, h, paint);
  };

  focus.cover = press(
    put(292, 336, 384, (x, w, h, d, img) => {
      fill(x, w, h);
      drawCover(x, img, d, 12, 12, w - 24, h - 24, 6);
      if (!img && d.title) title(x, d.title, w / 2, h * 0.36, w - 60, 150, 70, '#fff');
    }),
    'open',
  );
  focus.title = press(
    put(
      577,
      380,
      166,
      (x, w, h, d) => {
        fill(x, w, h);
        title(x, d.title, w / 2, 53, w - 34, 96, 78, NAVY, { sp: 5 });
        x.fillStyle = SKY;
        x.fillRect(0, 104, w, 17);
        if (d.chip) {
          x.font = `17px ${HAND}`;
          const cw = Math.max(46, x.measureText(d.chip).width + 16);
          x.fillStyle = PINK;
          x.fillRect(w / 2 - cw / 2, 100, cw, 25);
          small(x, d.chip, w / 2, 113, 17, '#fff');
        }
        const lw = small(x, d.left || '', 22, 144, 21, d.tone === 'good' ? DEEP : NAVY, {
          al: 'left',
          max: d.right ? 150 : w - 44,
        });
        if (d.right) {
          small(x, d.right, w - 34, 144, 21, NAVY, { al: 'right', max: w - 34 - 22 - lw - 18 });
          arrow(x, w - 26, 144, 12, SKY, 1);
        }
      },
      { z: 0.03 },
    ),
    'open',
  );
  // the season as a line: every stop is an episode
  focus.line = press(
    put(
      702,
      380,
      54,
      (x, w, h, d) => {
        fill(x, w, h);
        if (!d.stops?.length) return void small(x, d.text || '', w / 2, h / 2, 22, NAVY, { max: w - 40 });
        const L = d.stops,
          lead = d.from > 1 ? 46 : 0,
          a = 27 + lead,
          st = (w - 27 - a) / Math.max(1, L.length - 1),
          y = 27,
          k = Math.min(1, st / 27),
          seen = L.lastIndexOf('watched');
        if (lead) {
          x.fillStyle = SKY;
          pane(x, 12, y - 13, 46, 26, 13);
          x.fill();
          small(x, `1–${d.from - 1}`, 35, y, 14, '#fff', { max: 38 });
          x.fillStyle = seen >= 0 ? SKY : '#c9d9ea';
          x.fillRect(58, y - 4, a - 58, 8);
        }
        x.fillStyle = '#c9d9ea';
        x.fillRect(a, y - 4, st * (L.length - 1), 8);
        x.fillStyle = SKY;
        if (seen > 0) x.fillRect(a, y - 4, st * seen, 8);
        L.forEach((s, i) => {
          const X = a + i * st;
          if (s === 'watched') {
            dot(x, X, y, 9 * k, SKY);
            dot(x, X, y, 3.6 * k, '#fff');
          } else if (s === 'downloaded' || s === 'seeding') {
            sakura(x, X, y, 17 * k, '#fff');
            sakura(x, X, y, 15 * k, PINK);
            dot(x, X, y, 3.4 * k, '#ffe07a');
          } else {
            dot(x, X, y, 10 * k, s === 'unaired' ? '#a9bfd6' : s === 'downloading' ? SKY : PINK);
            dot(x, X, y, 7 * k, '#fff');
            if (s === 'downloading') {
              x.beginPath();
              x.moveTo(X, y);
              x.arc(X, y, 6 * k, -1.57, -1.57 + 6.283 * Math.max(0.12, d.fetch || 0.5));
              x.fillStyle = SKY;
              x.fill();
            }
          }
        });
      },
      { z: 0.02 },
    ),
    'open',
  );

  // three card tickets clipped under the sign: open it, and the show's own page on Bangumi and on Mikan
  const ticket = (px, w, h, c1, c2, ink, rot) => {
    const q = board(ticketShape(w * U, h * U, 9 * U), w * U, h * U, 4 * U, w, h, RES, '#fff', 0.3);
    setup(q, w, h, (x, w, h, d) => {
      fill(x, w, h, c1);
      x.strokeStyle = c2;
      x.lineWidth = 1.2;
      x.globalAlpha = 0.55;
      for (let i = -3; i < 26; i++) {
        x.beginPath();
        for (let k = 0; k <= w; k += 6) x.lineTo(k, i * 7 + Math.sin(k * 0.09 + i * 0.7) * 5);
        x.stroke();
      }
      x.globalAlpha = 1;
      x.strokeStyle = ink;
      x.lineWidth = 2;
      x.strokeRect(13, 7, w - 26, h - 14);
      text(x, d.title, w / 2, d.sub ? h * 0.42 : h / 2, d.sub ? 36 : 29, ink, { sp: d.sub ? 6 : 0, max: w - 38 });
      if (d.sub) small(x, d.sub, w / 2, h * 0.78, 14, ink, { max: w - 34 });
    });
    q.position.set((px - 214) * U, Y(784), 0.06);
    g.add(q);
    const ph = rnd() * 6;
    tick.push((t) => {
      q.rotation.z = rot + Math.sin(t * 1.3 + ph) * 0.012;
    });
    for (const s of [-1, 1])
      box(4 * U, 20 * U, 4 * U, metal, GREY, (px - 214 + s * w * 0.32) * U, Y(784 - h / 2 - 5), 0.055, g);
    return q;
  };
  focus.open = press(ticket(103, 158, 82, '#ffd0e0', '#ff9dc0', '#b3204f', -0.012), 'open');
  focus.bangumi = press(ticket(244, 106, 70, '#dff3ff', '#9ad4f6', NAVY, 0.014), 'bangumi');
  focus.mikan = press(ticket(356, 102, 70, '#fff3d6', '#ffd98a', '#8a4a12', -0.016), 'mikan');
  focus.badge = badge(D * FS, 41, g);
  focus.badge.position.set((W0 / 2 - 12) * U, Y(462), 0.13);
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
      const f = new THREE.Mesh(new THREE.PlaneGeometry(K.w * U, K.h * U), enamel);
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
      const edge = L.VX - 208 * ROW + L.W / L.S / 2 - 7,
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
    S = aside(D, w, 1);
  const g = plate(
    VX,
    cy,
    D,
    w,
    h,
    (x, w, h, d) => {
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
        small(x, n, cx, 40.5, n.length > 2 ? 17 : 20, '#fff');
      }
      x.fillStyle = SKY;
      x.fillRect(0, 76, w, 11);
      x.fillStyle = PINK;
      x.fillRect(w / 2 - 15, 72, 30, 19);
      if (d.prev) {
        arrow(x, 24, 101, 9, SKY, -1);
        text(x, d.prev, 32, 101, 19, NAVY, { al: 'left', max: 96 });
      }
      if (d.next) {
        arrow(x, w - 24, 101, 9, SKY, 1);
        text(x, d.next, w - 32, 101, 19, NAVY, { al: 'right', max: 96 });
      }
      if (d.text) small(x, d.text, w / 2, 101, 15, MUTE, { max: 84 });
    },
    { r: 9, t: 8, res: RES * 1.15, on: S },
  );
  for (const s of [-1, 1]) {
    const q = at(VX + s * (w / 2 - 22), 0, D);
    leg(q.x, LV[2], EYE + (HY - cy + h / 2 + 10) * U, q.z - 8 * U, 6 * U, S);
  }
  return press(g, 'views');
})();

// ---------------------------------------------------------------- sync, and the page of the list, on one pair of posts
const sync = {};
{
  const D = 5.35,
    U = D / F,
    py = 768,
    S = aside(D, 156, 0.78);
  const g = (sync.board = press(
    plate(
      VX,
      py,
      D,
      156,
      104,
      (x, w, h, d) => {
        fill(x, w, h);
        x.fillStyle = d.tone === 'bad' ? '#8c9db8' : PINK;
        x.fillRect(0, 0, w, 66);
        text(x, d.title, 101, 34, 43, '#fff', { sp: [...d.title].length < 4 ? 2 : 0, max: 88 });
        small(x, d.text, w / 2, 85, 22, d.tone === 'bad' ? DEEP : NAVY, { max: w - 16 });
      },
      { r: 11, t: 8, on: S },
    ),
    'sync',
  ));
  // the two arrows are a piece of their own, so they can go round
  const spin = new THREE.Mesh(
    new THREE.CircleGeometry(23 * U, 32),
    new THREE.MeshBasicMaterial({
      transparent: true,
      map: art(46, 46, (x) => {
        x.strokeStyle = '#fff';
        x.lineWidth = 5;
        x.lineCap = 'round';
        x.translate(23, 23);
        for (const s of [0, Math.PI]) {
          x.beginPath();
          x.arc(0, 0, 15, s + 0.35, s + 2.65);
          x.stroke();
          x.save();
          x.translate(Math.cos(s + 2.75) * 15, Math.sin(s + 2.75) * 15);
          x.rotate(s + 2.75 + Math.PI / 2);
          x.fillStyle = '#fff';
          x.beginPath();
          x.moveTo(9, 0);
          x.lineTo(-3, -8);
          x.lineTo(-3, 8);
          x.fill();
          x.restore();
        }
      }),
    }),
  );
  spin.position.set((38 - 78) * U, (52 - 33) * U, 0.012);
  g.add(spin);
  let v = 0;
  tick.push(() => {
    v += ((sync.busy ? 0.13 : 0) - v) * 0.05;
    spin.rotation.z -= v;
  });
  for (const s of [-1, 1]) {
    const q = at(VX + s * 52, 0, D);
    leg(q.x, -0.4, EYE + (HY - py) * U, q.z - 9 * U, 5 * U, S);
    box(0.17, 0.2, 0.17, stone, FOOT, q.x, -0.02, q.z - 9 * U, S);
  }
  const pg = (sync.page = press(
    plate(
      VX,
      846,
      D,
      156,
      40,
      (x, w, h, d) => {
        fill(x, w, h, SKY);
        arrow(x, 24, h / 2, 10, d.at > 1 ? '#fff' : '#8fcbf3', -1);
        arrow(x, w - 24, h / 2, 10, d.at < d.of ? '#fff' : '#8fcbf3', 1);
        small(x, `${d.at} / ${d.of}`, w / 2, h / 2, 23, '#fff');
      },
      { r: 9, t: 7, on: S },
    ),
    'page',
  ));
  pg.visible = false;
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
  // a round timber that has been out in the weather for years, held by a steel band behind every sign
  const wood = new Bag(),
    HP = 6.2,
    foot0 = P.y - 3.4;
  wood.base = new THREE.Matrix4().setPosition(P.x, foot0, P.z - 24 * U);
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
  const hang = (cy, w, h, paint, key, o = {}) => {
    collar(at(0, cy, D).y, Math.round(cy));
    const g = plate(X0 + (o.dx || 0), cy, D, w, h, paint, { r: 12, t: 5, yaw: -0.1, on: all });
    stands(g, 'turn', 2.9 + (cy / 900) * 0.9, 0.6, { on: () => !g.off });
    return press(g, key, o.arg);
  };
  const edge = (x, w, h, c) => {
    x.strokeStyle = c;
    x.lineWidth = 2.6;
    pane(x, 4.5, 4.5, w - 9, h - 9, 8);
    x.stroke();
  };

  // a clock with real hands; the duty room is behind it
  const R = 47,
    c = new THREE.Group();
  c.position.copy(at(X0, 64, D));
  c.rotation.y = -0.1;
  all.add(c);
  mesh(new THREE.CylinderGeometry(R * U, R * U, 12 * U, 48), metal, SKY, 0, 0, -4 * U, c, [Math.PI / 2, 0, 0]);
  const dial = new THREE.CircleGeometry(R * 0.88 * U, 48);
  c.cell = sheet.cell(84, 84, RES);
  c.ink = (x, w) => {
    fill(x, w, w);
    x.translate(42, 42);
    for (let i = 0; i < 12; i++) {
      x.save();
      x.rotate((i * Math.PI) / 6);
      x.fillStyle = i % 3 ? MUTE : NAVY;
      pane(x, i % 3 ? -1.2 : -2, -37, i % 3 ? 2.4 : 4, i % 3 ? 6 : 10, 1);
      x.fill();
      x.restore();
    }
  };
  pole.clock = c;
  rig.add(printed1, dial, [0, 0, 3 * U], { on: c, cell: c.cell, worn: 0.12 });
  c.face = new THREE.Mesh(dial, enamel);
  c.face.position.z = 3 * U;
  c.face.layers.set(6);
  c.add(c.face);
  press(c, 'desk');
  const hand = (l, w, col, z) => {
      const h = new THREE.Group();
      box(w * U, l * U, 2 * U, metal, col, 0, l * U * 0.42, z * U, h);
      c.add(h);
      return h;
    },
    hh = hand(24, 5.5, NAVY, 6),
    mh = hand(35, 4, NAVY, 8),
    sh = hand(36, 1.8, DEEP, 10);
  mesh(new THREE.CylinderGeometry(4 * U, 4 * U, 5 * U, 28), metal, DEEP, 0, 0, 9 * U, c, [Math.PI / 2, 0, 0]);
  tick.push((t) => {
    const d = STILL ? new Date(2026, 3, 7, 12, 8, 20 + (t % 30)) : new Date(),
      s = d.getSeconds() + (STILL ? 0 : d.getMilliseconds() / 1000),
      mi = d.getMinutes() + s / 60,
      h = d.getHours() + mi / 60;
    // the second hand jumps and settles, the way a station clock does
    const q = Math.floor(s) + Math.min(1, (s % 1) * 7) - 1;
    sh.rotation.z = (-q / 60) * 6.28319;
    mh.rotation.z = (-mi / 60) * 6.28319;
    hh.rotation.z = (-h / 12) * 6.28319;
  });

  for (let i = 0; i < 7; i++)
    pole.days.push(
      hang(
        148 + i * 57,
        54,
        51,
        (x, w, h, d) => {
          const bg = d.on ? SKY : d.today ? PINK : PAPER,
            ink = d.on || d.today ? '#fff' : NAVY;
          fill(x, w, h, bg);
          edge(x, w, h, d.on || d.today ? '#fff' : SKY);
          text(x, d.title, w / 2, h / 2, [...d.title].length > 1 ? 24 : 37, ink, { max: w - 16 });
        },
        'day',
        { arg: i },
      ),
    );
  const wide = (bg, size) => (x, w, h, d) => {
    fill(x, w, h, bg);
    edge(x, w, h, '#fff');
    text(x, d.title, w / 2, h / 2, size, '#fff', { max: w - 20 });
  };
  pole.timetable = hang(560, 124, 48, wide(SKY, 29), 'panel', { arg: 'board' });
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
      622 + (i >> 1) * 65,
      60,
      59,
      (x, w, h, d) => {
        fill(x, w, h);
        x.fillStyle = d.on ? PINK : SKY;
        x.fillRect(0, h - 21, w, 21);
        x.save();
        x.translate(w / 2, 19.5);
        x.strokeStyle = NAVY;
        x.lineWidth = 3.2;
        x.lineCap = x.lineJoin = 'round';
        x.scale(0.9, 0.9);
        icons[k](x);
        x.restore();
        small(x, d.title, w / 2, h - 10, 15, '#fff', { max: w - 8 });
      },
      'panel',
      // the page's names for its panels; the search one is called `find` (`search` is the box inside it)
      { arg: k === 'search' ? 'find' : k, dx: i % 2 ? 32 : -32 },
    );
  });
  // only up when there is something on it
  pole.notice = hang(
    757,
    124,
    52,
    (x, w, h, d) => {
      fill(x, w, h, PINK);
      edge(x, w, h, '#fff');
      text(x, d.title, w / 2 - 17, h / 2, 29, '#fff', { max: 66 });
      dot(x, w - 29, h / 2, 14.5, '#fff');
      small(x, d.text, w - 29, h / 2, 20, DEEP, { max: 22 });
    },
    'panel',
    { arg: 'notices' },
  );
  wood.done(all);
  pole.notice.off = true;
  pole.notice.visible = false;
  tick.push((t) => {
    if (!pole.notice.off && window.__settled)
      pole.notice.rotation.z = 0.05 * Math.sin(t * 9) * Math.pow(Math.max(0, Math.sin(t * 0.9)), 14);
  });
  M.fits.push((L) => {
    all.position.x = ((L.LW - 74 - L.IR - L.VX - (X0 - VX)) / F) * D;
  });
  all.position.x = (-M.L.IR / F) * D;
}

// ---------------------------------------------------------------- all of it, in four draws
const ink = sheet.pack();
for (const m of [printed1, paper, glass]) m.map = m.emissiveMap = ink;
const parts = rig.done();
// the feet of the lowest row are seen through the water
for (const m of [tube, trim]) parts.get(m)[0].layers.enable(4);
sheet.print(pole.clock.cell, sheet.paint(pole.clock.cell, pole.clock.ink));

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
  if (moved && window.__settled) gust(0.8);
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
  m.days.forEach((d, i) => say(pole.days[i], d));
  for (const q of ['timetable', 'search', 'sort', 'desk', 'settings']) say(pole[q], m.pole[q]);
  const off = !m.notice;
  if (!off) say(pole.notice, m.notice);
  if (pole.notice.off !== off) {
    pole.notice.off = off;
    pole.notice.visible = !off;
    if (!off && window.__settled) {
      sfx('bell');
      pole.notice.scale.setScalar(0.01);
    }
  }
};
// everything a first look needs has been printed
export const printed = () =>
  focus.cover.inked && views.inked && slots.every((s) => !s.on || s.b.inked);
export { focus, slots, hot, sheet };
