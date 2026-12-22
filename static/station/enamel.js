// The signs and the push buttons of the station, and what holds them up. A sign is a sheet of steel with its edge rolled
// back, fired with glass twice or three times; the bolts have cracked a little of it away round their holes. A button is a
// cap of the same enamel in a steel housing, with a gap round it and a few millimetres to go. All sizes are in units of the
// layout, 1/900 of the height of the window; U turns them into metres.
import * as M from './main.js';
import { shared, rbox, rod, lathe, plaque, roundRect } from './kit.js';
import { bar, glaze, trim, tube, enamelled, signed, flat, pillow, mitred, pin, MIRROR, SHADE } from './case.js';
const { THREE, SUN, QL, lam, rr, rnd } = M;
const fine = QL.name !== 'phone',
  HP = Math.PI / 2;

// ---------------------------------------------------------------- small hardware
// a hexagon bolt on its washer, looking at you
export const bolt = (rig, on, x, y, z, r, U, tint = '#c3c8d0') => {
  const R = r * U,
    at = [x * U, y * U, z * U];
  rig.add(trim, lathe([[R * 1.55, 0], [R * 1.55, R * 0.16], [R * 1.45, R * 0.26], [0, R * 0.26]], fine ? 24 : 12), at, { on, r: [HP, 0, 0], tint, worn: 0.95 });
  rig.add(trim, lathe([[R, R * 0.26], [R, R * 0.8], [R * 0.84, R * 0.98], [0, R * 1.04]], 6), at, { on, r: [HP, rr(0, 1), 0], tint: '#d3d7de', worn: 1 });
};
// two half rings bolted round a post; dir: which way their ears look
export const clamp = (rig, on, x, y, z, r, U, dir = 1) => {
  const a = r * U,
    h = 5 * U;
  rig.add(trim, lathe([[a, -h], [a + 1.7 * U, -h], [a + 2.1 * U, -h * 0.8], [a + 2.1 * U, h * 0.8], [a + 1.7 * U, h], [a, h]], fine ? 36 : 18), [x * U, y * U, z * U], { on, tint: '#c6ccd5', worn: 0.9 });
  for (const s of [-1, 1]) {
    rig.add(trim, rbox(6.5 * U, h * 1.9, 1.9 * U, 0.6 * U), [(x + s * (r + 4)) * U, y * U, (z + dir * 1.5) * U], { on, tint: '#c6ccd5', worn: 0.9 });
    bolt(rig, on, x + s * (r + 4.6), y, z + dir * 2.4, 1.7, U);
  }
};
// where two lengths of a post are joined: a pair of flanges and six bolts
export const flange = (rig, on, x, y, z, r, U) => {
  const a = r * U,
    R = a * 2.05;
  rig.add(
    tube,
    lathe([[a, -4.6 * U], [a * 1.12, -4.2 * U], [a * 1.14, -3.4 * U], [R - U * 0.5, -3.2 * U], [R, -2.7 * U], [R, -0.5 * U], [R - U * 0.7, -0.3 * U], [R - U * 0.7, 0.3 * U], [R, 0.5 * U], [R, 2.7 * U], [R - U * 0.5, 3.2 * U], [a * 1.14, 3.4 * U], [a * 1.12, 4.2 * U], [a, 4.6 * U]], fine ? 40 : 20),
    [x * U, y * U, z * U],
    { on, worn: 1 },
  );
  for (let i = 0; i < 6; i++) {
    const q = i * 1.0472 + 0.4;
    rig.add(trim, lathe([[0, 0], [1.9 * U, 0], [1.9 * U, 1.5 * U], [1.5 * U, 2 * U], [0, 2 * U]], 6), [x * U + Math.cos(q) * a * 1.6, (y + 3.2) * U, z * U + Math.sin(q) * a * 1.6], { on, tint: '#bcc2cb', worn: 1 });
  }
};
export const post = (rig, on, x, y0, y1, z, r, U) =>
  rig.add(tube, rod(r * U, (y1 - y0) * U, fine ? 36 : 16, r * 0.12 * U), [x * U, ((y0 + y1) / 2) * U, z * U], { on, worn: 1 });

// ---------------------------------------------------------------- what is printed on enamel
// the four holes of a plate, i in from its corners
export const holes = (w, h, i = 9) => [[i, i], [w - i, i], [i, h - i], [w - i, h - i]];
// Round the bolts the glass has cracked away: a pale broken rim, the dark ground coat under it, and what the rain has
// carried down from there. The same plate always has the same damage.
export const wear = (x, H, r, seed = 1) => {
  let s = Math.floor(seed * 7919) % 2147483647 || 7;
  const q = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const chip = (a, b, R) => {
    const n = 9 + Math.floor(q() * 4),
      P = Array.from({ length: n }, (_, i) => {
        const t = ((i + 0.6 * q()) / n) * 6.2832,
          k = R * (0.68 + 0.5 * q());
        return [Math.cos(t) * k, Math.sin(t) * k];
      });
    for (const [k, c] of [[1.13, '#d9d6ce'], [1, '#2a2e39'], [0.62, 'rgba(104,58,34,.55)']]) {
      x.fillStyle = c;
      x.beginPath();
      P.forEach(([u, v]) => x.lineTo(a + u * k, b + v * k + (k < 1 ? R * 0.18 : 0)));
      x.fill();
    }
  };
  for (const [a, b] of H) {
    const big = q() < 0.45,
      l = r * (3 + 5 * q()),
      g = x.createLinearGradient(0, b, 0, b + l + r);
    g.addColorStop(0, `rgba(126,70,34,${big ? 0.4 : 0.2})`);
    g.addColorStop(1, 'rgba(126,70,34,0)');
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(a - r * 0.9, b);
    x.quadraticCurveTo(a - r * 0.5, b + l * 0.5, a - r * 0.2 + q() * r * 0.3, b + l + r);
    x.quadraticCurveTo(a + r * 0.6, b + l * 0.5, a + r * 0.9, b);
    x.fill();
    chip(a + (q() - 0.5) * r * 0.7, b + (q() - 0.5) * r * 0.7, r * (big ? 1.9 : 1.55));
  }
};
// a coloured band let into the white: a hairline where the two glasses meet
export const band = (x, a, b, w, h, c) => {
  x.fillStyle = 'rgba(26,42,82,.38)';
  x.fillRect(a, b - 0.5, w, h + 1);
  x.fillStyle = c;
  x.fillRect(a, b, w, h);
};

// ---------------------------------------------------------------- plates
// what a finger or the mouse can hit; it is never drawn
export const reach = (g, w, h, r, U, z) => {
  g.face = new THREE.Mesh(flat(roundRect(w * U, h * U, r * U, 4), w * U, h * U), glaze);
  g.face.position.z = z;
  g.face.layers.set(6);
  g.add(g.face);
  g.U = U;
  return g;
};
/* An enamelled sheet on the node `on`, its printed face at z = 0. t: how deep the rolled edge reaches back. */
export const sheetSign = (rig, sheet, on, w, h, r, U, res, { t = 7, roll = 2, glow = 0.12, bolts = [], br = 2.6, edge = '#f7f8f9' } = {}) => {
  rig.add(glaze, plaque(roundRect(w * U, h * U, r * U, fine ? 9 : 5), t * U, roll * U, fine ? 6 : 3, { front: false }), [0, 0, -(t / 2) * U], { on, tint: edge });
  const fw = w - 2 * roll,
    fh = h - 2 * roll;
  on.cell = sheet.cell(w, h, res);
  // the print covers the whole plate; what runs over the rolled edge is left out
  const g = pillow(roundRect(fw * U, fh * U, Math.max(0.5, r - roll) * U, fine ? 9 : 5), w * U, h * U, -0.085);
  rig.add(enamelled, g, [0, 0, 0], { on, cell: on.cell, worn: glow });
  for (const [a, b] of bolts) bolt(rig, on, a - w / 2, h / 2 - b, -0.1, br, U);
  return reach(on, w, h, r, U, 0);
};
/* A push button in its housing. Returns the cap, a node of its own inside `house`. */
export const button = (rig, sheet, house, w, h, r, U, res, { rim = 1.9, gap = 0.8, t = 7, travel = 3.4, glow = 0.12, edge = '#f7f8f9', x = 0, y = 0 } = {}) => {
  const g = new THREE.Group(),
    ow = w + 2 * gap,
    oh = h + 2 * gap,
    roll = Math.min(2, w * 0.05);
  g.position.set(x * U, y * U, 0);
  house.add(g);
  rig.add(
    trim,
    mitred(ow, oh, rim, U, [[1, -9, 1, 0], [1, 0.2, 1, 0], [0.93, 0.75, 0.86, 0.5], [0.76, 1.15, 0.45, 0.9], [0.52, 1.25, 0, 1], [0.28, 1.05, -0.5, 0.86], [0.08, 0.5, -0.9, 0.44], [0, 0, -1, 0], [0, -9, -1, 0]], r + gap),
    [x * U, y * U, 0],
    { on: house, tint: '#cbd1da', worn: 0.95 },
  );
  // down the gap it is dark
  rig.add(trim, rbox((ow + rim) * U, (oh + rim) * U, 1.4 * U, 0.5 * U), [x * U, y * U, -9.2 * U], { on: house, tint: '#14161c', worn: 0 });
  rig.add(glaze, plaque(roundRect(w * U, h * U, r * U, fine ? 9 : 5), t * U, roll * U, fine ? 6 : 3, { back: false, front: false }), [0, 0, (2.4 - t / 2) * U], { on: g, tint: edge });
  g.cell = sheet.cell(w, h, res);
  rig.add(enamelled, pillow(roundRect((w - 2 * roll) * U, (h - 2 * roll) * U, (r - roll) * U, fine ? 9 : 5), w * U, h * U, 0.26), [0, 0, 2.4 * U], { on: g, cell: g.cell, worn: glow });
  g.travel = travel * U;
  return reach(g, w, h, r, U, 2.4 * U);
};
/* A sign made of narrow upright blades. Each has two faces; when the sign has something new to say, the words are printed
   on the faces nobody sees, and the blades go round one after the other. */
export const louvre = (rig, sheet, g, w, h, U, res, n, glow = 0.12) => {
  const c = [sheet.cell(w, h, res), sheet.cell(w, h, res)],
    b = w / n;
  g.sides = c;
  g.side = 0;
  g.blades = Array.from({ length: n }, (_, i) => {
    const q = new THREE.Group();
    q.position.x = ((i + 0.5) * b - w / 2) * U;
    g.add(q);
    rig.add(glaze, rbox((b - 0.2) * U, h * U, 3 * U, 0.3 * U), [0, 0, 0], { on: q, tint: '#eceef1' });
    for (const s of [0, 1]) {
      const f = new THREE.PlaneGeometry((b - 0.4) * U, h * U, 4, 1),
        u = f.attributes.uv,
        N = f.attributes.normal,
        // no two hang quite alike, and each is drawn a little round
        a = rr(-0.03, 0.03);
      for (let k = 0; k < u.count; k++) {
        const v = u.getX(k) - 0.5;
        N.setXYZ(k, a + v * 0.16, 0, 1);
        u.setX(k, (i + 0.5 + v * (1 - 0.4 / b)) / n);
      }
      rig.add(enamelled, f, [0, 0, (s ? -1.56 : 1.56) * U], { on: q, cell: c[s], r: [0, s * Math.PI, 0], worn: glow });
    }
    for (const s of [-1, 1]) rig.add(trim, rod(1.1 * U, 4 * U, 10), [0, s * (h / 2 + 0.6) * U, 0], { on: q, tint: '#aab1bc', worn: 1 });
    q.turns = 0;
    return q;
  });
  // the case they turn in: a channel of steel, mitred at the corners, and a dark back
  rig.add(
    bar,
    mitred(w + 2, h + 3, 7, U, [[1, -14, 1, 0], [1, 2.6, 1, 0], [0.96, 3.6, 0.8, 0.6], [0.88, 4.2, 0.3, 0.95], [0.75, 4.4, 0, 1], [0.3, 4.4, 0, 1], [0.12, 4, -0.5, 0.86], [0, 3, -1, 0], [0, -14, -1, 0]], 1.2),
    [0, 0, 0],
    { on: g, worn: rnd(), still: 1 },
  );
  rig.add(trim, rbox((w + 14) * U, (h + 15) * U, 1.6 * U, 0.5 * U), [0, 0, -14 * U], { on: g, tint: '#5b606b', worn: 0 });
  // a small roof keeps the rain off the bearings
  rig.add(glaze, rbox((w + 22) * U, 2.2 * U, 24 * U, 0.9 * U), [0, (h / 2 + 9.6) * U, -4 * U], { on: g, tint: '#f3f5f7', r: [0.05, 0, 0] });
  return reach(g, w, h, 1, U, 2 * U);
};

// ---------------------------------------------------------------- card
// Card, printed: no gloss at all, its fibre shows from close by, and where the die has cut it the edge is rough and pale.
export const stock = signed(lam('#fff', { emissive: '#fff', roughness: 0.95 }), {
  id: 'stock',
  map: `{float f=(texture2D(uNoise,vLp.xy*vec2(23.,31.)).a-.5)+(texture2D(uNoise,vLp.xy*vec2(71.,53.)).r-.5)*.6;diffuseColor.rgb*=1.+.11*f;totalEmissiveRadiance*=vTint.a;}`,
  normal: `{vec4 a=texture2D(uNoise,vLp.xy*41.);normal=normalize(normal+vec3(a.rg-.5,0.)*.10);}`,
  light: SHADE,
  out: 'reflectedLight.indirectSpecular*=.2;reflectedLight.directSpecular*=.2;',
});
/* A ticket w x h with a half round bite of radius r in both ends, hung from its top edge: the node's origin is where the
   clip holds it. It has been handled, so it is not flat any more. */
export const ticket = (rig, sheet, on, w, h, r, U, res, glow = 0.2) => {
  const nx = fine ? 52 : 26,
    nb = fine ? 12 : 6,
    ny = fine ? 5 : 3,
    t = 1.1,
    a = rr(0, 6),
    // how far a point of the card stands out: a slow wave, and the lower edge curls forward
    bend = (x, y) => 2.2 * Math.sin((x / w) * 4.1 + a) * Math.min(1, y / 24) + 5 * Math.pow(y / h, 2.6) * (0.75 + 0.4 * Math.sin((x / w) * 2.6 + a * 1.7)),
    // the outline at this place: how much of the middle is bitten away
    bite = (x) => {
      const d = w / 2 - Math.abs(x);
      return d < r ? Math.sqrt(r * r - d * d) : 0;
    },
    side = (z0, s, uv) => {
      const P = [],
        N = [],
        V = [],
        I = [];
      for (const up of [1, -1]) {
        const at = P.length / 3;
        for (let i = 0; i <= nx; i++) {
          // a third of the columns follow the round of the bite at either end
          const e = Math.min(i, nx - i),
            x = Math.sign(i - nx / 2) * (e < nb ? w / 2 - r * (1 - Math.cos(((e / nb) * Math.PI) / 2)) : (w / 2 - r) * (1 - (e - nb) / (nx / 2 - nb)));
          for (let j = 0; j <= ny; j++) {
            const y = up * (bite(x) + (h / 2 - bite(x)) * (j / ny)),
              d = h / 2 - y,
              e = 0.5,
              gx = (bend(x + e, d) - bend(x - e, d)) / (2 * e),
              gy = -(bend(x, d + e) - bend(x, d - e)) / (2 * e),
              l = Math.hypot(gx, gy, 1);
            P.push(x * U, -d * U, (bend(x, d) + z0) * U);
            N.push((-gx / l) * s, (-gy / l) * s, s / l);
            V.push(x / w + 0.5, y / h + 0.5);
            if (i && j) {
              const c = at + i * (ny + 1) + j,
                b = c - ny - 1;
              if (up * s > 0) I.push(b - 1, c - 1, c, b - 1, c, b);
              else I.push(b - 1, c, c - 1, b - 1, b, c);
            }
          }
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv ? V : V.map(() => 0.5), 2));
      g.setIndex(I);
      return g;
    };
  on.cell = sheet.cell(w, h, res);
  const blank = sheet.cell(4, 4, 2);
  rig.add(stock, side(0, 1, 1), [0, 0, 0], { on, cell: on.cell, worn: glow });
  rig.add(stock, side(-t, -1, 0), [0, 0, 0], { on, cell: blank, worn: glow });
  // the cut edge, all the way round
  const L = [];
  for (let i = 0; i <= 12; i++) {
    const q = -HP - (i / 12) * Math.PI;
    L.push([w / 2 + Math.cos(q) * r, Math.sin(q) * r]);
  }
  for (let i = 0; i <= nx; i++) L.push([w / 2 - (i / nx) * w, h / 2]);
  for (let i = 0; i <= 12; i++) {
    const q = HP - (i / 12) * Math.PI;
    L.push([-w / 2 + Math.cos(q) * r, Math.sin(q) * r]);
  }
  for (let i = 0; i <= nx; i++) L.push([-w / 2 + (i / nx) * w, -h / 2]);
  const P = [],
    I = [],
    n = L.length;
  L.forEach(([x, y], i) => {
    const d = h / 2 - y,
      // fibre stands out of the cut by a hair
      f = 0.16 * Math.sin(i * 2.7 + a) + 0.1 * Math.sin(i * 7.1);
    for (const z of [0, -t]) P.push(x * U, (-d + (z ? 0 : f * 0.4)) * U, (bend(x, d) + z) * U);
    const c = i * 2,
      e = ((i + 1) % n) * 2;
    I.push(c, c + 1, e + 1, c, e + 1, e);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setIndex(I);
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((P.length / 3) * 2).fill(0.5), 2));
  rig.add(stock, g, [0, 0, 0], { on, cell: blank, worn: glow, tint: '#efe9dd' });
  on.blank = blank;
  reach(on, w, h, r, U, 1 * U);
  on.face.position.y = (-h / 2) * U;
  return on;
};
// A spring clip on its hook: two jaws of bent steel, rolled at the lips. (x, y): where the edge of the card goes in.
export const clip = (rig, on, x, y, z, U, w = 13) => {
  const at = (a, b, c) => [(x + a) * U, (y + b) * U, (z + c) * U],
    o = { on, tint: '#cfd4dc', worn: 1 };
  for (const s of [-1, 1]) {
    rig.add(trim, rbox(w * U, 8.5 * U, 1 * U, 0.4 * U), at(0, -0.6, s * 1.7), { ...o, r: [s * -0.13, 0, 0] });
    rig.add(trim, rod(1.05 * U, w * U, 12), at(0, -5, s * 1.35), { ...o, r: [0, 0, HP] });
  }
  rig.add(trim, rod(2.3 * U, w * U, 18), at(0, 4.2, 0), { ...o, r: [0, 0, HP], tint: '#aeb5c0' });
  // the wire it hangs on
  rig.add(trim, new THREE.TorusGeometry(2.6 * U, 0.55 * U, 8, 22), at(0, 7.4, 0), { on, tint: '#b9c0ca', worn: 1, r: [0, HP * 0.55, 0] });
  rig.add(trim, rod(0.75 * U, 6 * U, 10), at(0, 12.2, 0), { on, tint: '#b9c0ca', worn: 1 });
};

// ---------------------------------------------------------------- the line of the season
/* Studs along a bar: one for every episode. `set(d)` moves them and gives them their colours. */
export const studs = (rig, sheet, on, U, y0, max, petals, c) => {
  const z = 0.3,
    dome = (r, h) => lathe(Array.from({ length: 7 }, (_, i) => [r * Math.cos((i / 6) * HP), h * Math.sin((i / 6) * HP)]), fine ? 28 : 14),
    node = (p) => {
      const g = new THREE.Group();
      p.add(g);
      return g;
    },
    rail = [0, 1].map((k) => {
      const g = node(on);
      g.position.set(0, y0 * U, 0);
      g.tint = new THREE.Color(k ? c.line : c.rest);
      // a flat half round; it is drawn out to its length, so its ends are left open
      rig.add(glaze, new THREE.CylinderGeometry(1, 1, 1, 24, 1, true).rotateZ(HP).translate(0.5, 0, 0).scale(U, (k ? 3.8 : 3.5) * U, (k ? 2.5 : 2.1) * U), [0, 0, 0], { on: g, tint: '#fff' });
      return g;
    }),
    ring = lathe([[8.6, 0], [10.6, 0], [10.6, 2.2], [10.2, 3], [9.5, 3.3], [8.9, 3], [8.6, 2.2]].map(([a, b]) => [a * U, b * U]), fine ? 36 : 18),
    big = dome(8.8 * U, 1.9 * U),
    eye = dome(6.7 * U, 1.3 * U),
    drop = dome(5.6 * U, 1.1 * U);
  let shared;
  const all = Array.from({ length: max }, () => {
    const g = node(on),
      disc = node(g),
      a = node(disc),
      b = node(disc),
      f = node(disc),
      flower = node(g);
    a.tint = new THREE.Color();
    b.tint = new THREE.Color('#fff');
    f.tint = new THREE.Color(c.line);
    const face = { r: [HP, 0, 0], tint: '#fff' };
    rig.add(trim, ring, [0, 0, z * U], { ...face, on: disc, tint: '#e3e7ee', worn: 1 });
    rig.add(glaze, big, [0, 0, (z + 1.9) * U], { ...face, on: a });
    b.position.z = (z + 3.3) * U;
    f.position.z = (z + 4.1) * U;
    rig.add(glaze, eye, [0, 0, 0], { ...face, on: b });
    rig.add(glaze, drop, [0, 0, 0], { ...face, on: f });
    shared = pin(rig, sheet, petals(15.6 * U, fine ? 70 : 35), 15.6, U, flower, 4, { cells: 5, glow: 0.2, cell: shared });
    flower.position.z = (z + 3.2) * U;
    rig.add(glaze, dome(3.7 * U, 2.2 * U), [0, 0, 0.6 * U], { ...face, on: flower, tint: '#ffd55f' });
    return { g, disc, a, b, f, flower };
  });
  return {
    cell: shared,
    set({ at = [], states = [], k = 1, seen = -1, fetch = 0, from = 0 }) {
      const span = (g, a, b) => {
        g.visible = b - a > 0.5;
        g.position.x = a * U;
        g.scale.x = Math.max(0.01, b - a);
      };
      const n = at.length;
      span(rail[0], n ? at[0] : 0, n ? at[n - 1] : 0);
      span(rail[1], n ? at[0] - from : 0, seen >= 0 ? at[seen] : 0);
      all.forEach((s, i) => {
        s.g.visible = i < n;
        if (i >= n) return;
        const q = states[i],
          ready = q === 'downloaded' || q === 'seeding',
          done = q === 'watched';
        s.g.position.set(at[i] * U, y0 * U, 0);
        s.g.scale.set(k, k, 1);
        s.flower.visible = ready;
        s.disc.visible = !ready;
        s.a.tint.set(done || q === 'downloading' ? c.line : q === 'unaired' ? c.dim : c.good);
        s.b.scale.setScalar(done ? 0.5 : 1);
        s.b.position.z = (z + (done ? 3.7 : 3.3)) * U;
        s.f.visible = q === 'downloading';
        s.f.scale.setScalar(Math.max(0.35, fetch));
      });
    },
  };
};

// two arrows that chase each other, cut from sheet and enamelled; a node of their own, so that they can go round
export const chase = (rig, on, U, r) => {
  const arc = (a0, a1, R, n) => Array.from({ length: n + 1 }, (_, i) => [Math.cos(a0 + ((a1 - a0) * i) / n) * R, Math.sin(a0 + ((a1 - a0) * i) / n) * R]);
  for (const s of [0, Math.PI]) {
    const at = (a, R) => [Math.cos(a) * R, Math.sin(a) * R],
      // clockwise is the way they point
      P = [at(s, r * 0.6), at(s - 0.66, r * 1.06), at(s, r * 1.5), ...arc(s, s + 2.05, r * 1.23, 18), ...arc(s + 2.05, s, r * 0.87, 18)];
    rig.add(glaze, plaque(P.map(([a, b]) => [a * U, b * U]), 2.4 * U, 0.7 * U, 3), [0, 0, 1.2 * U], { on, tint: '#fff' });
  }
};

// ---------------------------------------------------------------- the clock
const hands = { value: new THREE.Vector3() };
// The dial knows where its hands are, and draws their shadows itself: too fine a thing for the map of the sun.
export const dial = signed(lam('#fff', { roughness: 0.4 }), {
  id: 'dial',
  own: { hands },
  head: `uniform vec3 hands;float cap(vec2 p,float a,float l,float t,float w,float s){vec2 d=vec2(sin(-a),cos(a));float k=clamp(dot(p,d),-t,l);return 1.-smoothstep(w-s*.5,w+s,length(p-d*k));}`,
  map: '',
  light: `{vec2 p=vLp.xy;const vec2 S=vec2(${(-SUN.x / SUN.z).toFixed(3)},${(-SUN.y / SUN.z).toFixed(3)});
    float s=max(max(cap(p-S*.75,hands.x,24.,6.,2.3,.7),cap(p-S*1.05,hands.y,34.,7.,1.6,.9)),max(cap(p-S*1.4,hands.z,35.,10.,.6,1.),1.-smoothstep(3.6,5.2,length(p-S*1.2))));
    s=max(s,smoothstep(38.6,41.2,length(p-S*1.5)));gSun=.84+.16*gSun;gSun*=1.-.58*s;}`,
  out: 'reflectedLight.indirectDiffuse*=1.-.25*smoothstep(33.,41.,length(vLp.xy));',
});
// The glass over it: only what it throws back is drawn, on top of what is behind.
const crystal = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { env: shared.uRound, uTime: shared.uTime },
    vertexShader: 'varying vec3 vN,vP;void main(){vN=mat3(modelMatrix)*normal;vec4 w=modelMatrix*vec4(position,1.);vP=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}',
    fragmentShader: `varying vec3 vN,vP;uniform float uTime;${MIRROR}void main(){vec3 n=normalize(vN),v=normalize(cameraPosition-vP);float c=max(dot(n,v),0.),f=.07+.55*pow(1.-c,3.);
      vec3 h=normalize(v+vec3(${SUN.toArray().map((q) => q.toFixed(4)).join()}));
      gl_FragColor=vec4(facing(reflect(-v,n),1.6)*f+vec3(1.,.97,.90)*(pow(max(0.,dot(n,h)),1400.)*7.+pow(max(0.,dot(n,h)),60.)*.05),1.);}`,
  });
/* A station clock of radius R on the node c. `set(h, m, s)` takes the angles of the hands. */
export const clock = (rig, sheet, c, R, U, res, col) => {
  const k = fine ? 72 : 32,
    turned = (rows) => lathe(rows.map(([a, b]) => [a * U, b * U]), k),
    face = { on: c, r: [HP, 0, 0] };
  // a drum of steel, enamelled; its rim rolls forward, and a polished ring holds the glass
  rig.add(glaze, turned([[0, -16], [R - 3, -16], [R - 1, -15], [R, -13], [R, -4], [R + 1.2, -3.4], [R + 1.2, -1.6], [R, -1], [R, 2], [R - 0.6, 3.8], [R - 2, 4.9], [R - 3.6, 5], [R - 4.8, 4.2], [R - 5.2, 2.8]]), [0, 0, 0], { ...face, tint: col });
  rig.add(trim, turned([[R - 5.2, 2.6], [R - 5.5, 3.9], [R - 6.3, 4.4], [R - 7.1, 3.8], [R - 7.3, 1.5], [R - 7.3, -1.5]]), [0, 0, 0], { ...face, tint: '#e4e8ee', worn: 1 });
  for (let i = 0; i < 3; i++) {
    const a = i * 2.0944 + 0.5;
    bolt(rig, c, Math.cos(a) * (R - 3), Math.sin(a) * (R - 3), 4.6, 0.9, U);
  }
  const w = (R - 7) * 2;
  c.cell = sheet.cell(w, w, res);
  const d = new THREE.CircleGeometry(w / 2, k);
  // it works in units of the layout, so that the shader can too
  d.setAttribute('lp', d.attributes.position.clone());
  d.setAttribute('ln', d.attributes.normal.clone());
  rig.add(dial, d, [0, 0, -1.2 * U], { on: c, cell: c.cell, s: U, still: 1 });
  const hand = (pts, z, tint) => {
    const h = new THREE.Group();
    c.add(h);
    rig.add(glaze, plaque(pts.map(([a, b]) => [a * U, b * U]), 1.1 * U, 0.45 * U, 3), [0, 0, z * U], { on: h, tint });
    return h;
  };
  const bar_ = (l, t, a, b) => [[-a, -t], [a, -t], [b, l], [0, l + b * 0.7], [-b, l]],
    H = [
      hand(bar_(23, 6, 2.9, 2.1), 0.2, '#17305e'),
      hand(bar_(33.5, 7, 2.1, 1.35), 1.6, '#17305e'),
      hand(bar_(35, 9, 0.75, 0.5), 2.9, '#e8437c'),
    ];
  rig.add(glaze, lathe([[0, -0.5], [2.6, -0.5], [2.8, 0], [2.6, 0.5], [0, 0.5]].map(([a, b]) => [a * U, b * U]), 24), [0, -8.6 * U, 2.9 * U], { on: H[2], r: [HP, 0, 0], tint: '#e8437c' });
  rig.add(trim, lathe([[0, -3], [2.9, -3], [2.9, 0.4], [2.2, 1.1], [0, 1.3]].map(([a, b]) => [a * U, b * U]), 24), [0, 0, 3 * U], { on: c, r: [HP, 0, 0], tint: '#dfe3ea', worn: 1 });
  // the glass, a shallow dome
  const cap = turned(Array.from({ length: 11 }, (_, i) => [(R - 6.2) * Math.cos((i / 10) * HP), 4 + 5.5 * Math.sin((i / 10) * HP)])),
    g = new THREE.Mesh(cap, crystal());
  g.rotation.x = HP;
  g.renderOrder = 4;
  g.layers.set(2);
  c.add(g);
  reach(c, 2 * R, 2 * R, R - 0.01, U, 5 * U);
  return (h, m, s) => {
    H[0].rotation.z = h;
    H[1].rotation.z = m;
    H[2].rotation.z = s;
    hands.value.set(h, m, s);
  };
};
