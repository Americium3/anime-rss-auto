// What stands on the platform and beside the line: the wooden shelter, the utility poles and their wires, the fence.
import * as M from './main.js';
import { surf, dress, Bag, rbox, rod, lathe, log, loft, plaque, roundRect, pipe, geo, stain } from './kit.js';
import { MAT } from './quay.js';
const { THREE, scene, rr, rnd, LV, rail, beside, TOP, QL } = M;
const V = (x, y, z) => new THREE.Vector3(x, y, z),
  P2 = LV[2],
  fine = QL.name !== 'phone';

// Timber as it is seen from the camera: at sixteen metres a real grain is far thinner than a pixel, so what is cut for
// the shelter and the poles is coarser than life.
const W = {
  post: surf('plank', { room: 1, scale: 1.1, bump: 1.4, tint: '#e9d3c1', wear: 0.4, dirt: 0.35, env: 1.3 }),
  beam: surf('plank', { room: 1, scale: 1.3, bump: 1.4, tint: '#eed8c5', wear: 0.4, dirt: 0.4, env: 1.5 }),
  board: surf('plank', { room: 1, scale: 1.3, bump: 1.4, tint: '#fae6d1', wear: 0.3, dirt: 0.4, env: 1.7 }),
  pole: surf('timber', { bump: 1.5, dirt: 0.25, silver: 1 }),
  arm: surf('plank', { scale: 1.3, bump: 1.4, tint: '#cfc5bb', wear: 0.4, dirt: 0.3 }),
};
const china = surf('paint', { rough: 0.5, tint: '#f4f1ea', coat: 1, coatRough: 0.08, dirt: 0.15 }),
  steel = MAT.zinc,
  dark = surf('paint', { tint: '#2a2523', rough: 2, dirt: 0 }),
  roofing = surf('paint', { tint: '#2b8fb4', rough: 1.3, bump: 3, wear: 0.5, dirt: 0.6, side: THREE.DoubleSide }),
  white = surf('paint', { tint: '#f7f8f8', rough: 1, wear: 0.3, dirt: 0.3 });

const bag = new Bag(),
  small = new Bag();
bag.parent = scene;
// a bolt head on its square washer, looking along z
const bolt = (b, x, y, z, s = 1, r = [0, 0, 0]) => {
  b.add(steel, rbox(0.055 * s, 0.055 * s, 0.008, 0.002), [x, y, z + 0.004], { r, tint: '#b9a692' });
  b.add(steel, lathe([[0, 0], [0.018 * s, 0], [0.018 * s, 0.012 * s], [0.012 * s, 0.017 * s], [0, 0.018 * s]], 6), [x, y, z + 0.008], { r: [Math.PI / 2 + r[0], r[1], r[2]], tint: '#c3ae98' });
};

// ---------------------------------------------------------------- the shelter
{
  const w = 5,
    d = 2.1,
    h = 2.35,
    ph = 0.2,
    slope = -0.13,
    base = new THREE.Matrix4().setPosition(0.1, P2, -17.6);
  bag.base = small.base = base;
  const front = d / 2 + 0.1,
    back = -d / 2,
    tone = () => {
      // every board is another tree, and some have been replaced
      const v = rr(0.66, 1),
        c = rr(-0.05, 0.05);
      return `rgb(${[v + c * 0.4, v, v - c].map((q) => Math.round(255 * Math.min(1, q))).join()})`;
    };
  // posts on granite feet
  for (const [x, z] of [
    [-w / 2, front],
    [-w / 6.2, front],
    [w / 6.2, front],
    [w / 2, front],
    [-w / 2, back],
    [w / 2, back],
  ]) {
    bag.add(MAT.granite, rbox(0.34, 0.16, 0.34, 0.03), [x, 0.08, z], { tint: '#d8d4d0' });
    bag.add(W.post, rbox(ph, h - 0.1, ph, 0.022), [x, 0.14 + (h - 0.1) / 2, z], { tint: tone() });
    // the foot drinks rain: a dark collar, and a steel shoe with its bolt
    bag.add(W.post, rbox(ph + 0.004, 0.26, ph + 0.004, 0.022), [x, 0.29, z], { tint: '#6b625b', worn: 0.2 });
    bag.add(steel, rbox(ph + 0.02, 0.05, ph + 0.02, 0.006), [x, 0.19, z], { tint: '#a99c90' });
    if (fine) bolt(small, x, 0.5, z + ph / 2, 0.8);
  }
  // the long beam: its ends run past the posts, and wooden pegs hold it
  bag.add(W.beam, rbox(w + 0.7, 0.2, 0.15, 0.016), [0, h - 0.02, front], { grain: 'x', tint: '#d4bfac' });
  bag.add(W.beam, rbox(w + 0.5, 0.16, 0.13, 0.014), [0, h - 0.14, back], { grain: 'x', tint: '#beaa99' });
  for (const x of [-w / 2, -w / 6.2, w / 6.2, w / 2]) {
    for (const k of [-0.05, 0.05]) small.add(W.beam, rod(0.02, 0.05, 10), [x + k, h - 0.02, front + 0.075], { r: [Math.PI / 2, 0, 0], tint: '#7f6c5d' });
    // a tie from each front post to the wall, and a curved brace under the beam
    bag.add(W.beam, rbox(0.12, 0.15, d + 0.1, 0.012), [x, h - 0.2, 0.05], { grain: 'z', tint: '#bca896' });
    for (const s of [-1, 1]) {
      if (Math.abs(x + s * 0.3) > w / 2 + 0.1) continue;
      bag.add(W.beam, rbox(0.52, 0.085, 0.085, 0.01), [x + s * 0.27, h - 0.29, front], { r: [0, 0, s * 0.78], grain: 'x', tint: '#c9b39f' });
    }
  }
  // ---- the back wall, board by board, with the dark of the lining in the gaps
  const wall = (len, place) => {
    let u = -len / 2;
    while (u < len / 2 - 0.02) {
      const bw = Math.min(rr(0.15, 0.23), len / 2 - u);
      place(u + bw / 2, bw - 0.012, rr(-0.006, 0.006), tone());
      u += bw;
    }
  };
  const holes = [-1.55, 0, 1.55],
    hw = 0.58,
    y0 = 0.99,
    y1 = 1.85,
    top = h - 0.12;
  bag.add(dark, rbox(w - 0.1, 0.9, 0.02, 0.002), [0, 0.5, back - 0.025]);
  bag.add(dark, rbox(w - 0.1, top - y1, 0.02, 0.002), [0, (top + y1) / 2, back - 0.025]);
  for (const [a, b] of [
    [-w / 2, holes[0] - hw],
    [holes[0] + hw, holes[1] - hw],
    [holes[1] + hw, holes[2] - hw],
    [holes[2] + hw, w / 2],
  ])
    bag.add(dark, rbox(b - a, 1, 0.02, 0.002), [(a + b) / 2, 1.42, back - 0.025]);
  const nails = [];
  wall(w - 0.16, (x, bw, dz, tint) => {
    const cut = holes.some((c) => Math.abs(x - c) < hw + bw / 2 - 0.02);
    for (const [a, b] of cut ? [[0.06, y0], [y1, top]] : [[0.06, top]]) {
      bag.add(W.board, rbox(bw, b - a, 0.028, 0.005), [x, (a + b) / 2, back + dz], { tint });
      for (const y of [0.22, 0.9, 1.95, top - 0.08]) if (y > a && y < b) for (const s of [-0.32, 0.32]) nails.push([x + s * bw, y, back + dz + 0.015]);
    }
  });
  if (fine) for (const p of nails) small.add(steel, rod(0.008, 0.004, 6, 0.001), p, { r: [Math.PI / 2, 0, 0], tint: '#6b4a38' });
  for (const s of [-1, 1])
    wall(d - 0.1, (z, bw, dx, tint) => bag.add(W.board, rbox(0.028, top - 0.06, bw, 0.005), [(s * w) / 2 + dx, (top + 0.06) / 2, z], { tint }));
  // a skirting board and a rail under the windows tie the boards together
  bag.add(W.beam, rbox(w - 0.2, 0.14, 0.03, 0.006), [0, 0.13, back + 0.03], { grain: 'x', tint: '#857568' });
  bag.add(W.beam, rbox(w - 0.2, 0.09, 0.035, 0.008), [0, y0 - 0.05, back + 0.032], { grain: 'x', tint: '#bea996' });
  // ---- windows: a wooden frame, putty, and glass that shows what is behind it and what is in front of it
  const glass = dress(new THREE.MeshPhysicalMaterial({ color: '#d9f0f2', roughness: 0.03, transparent: true, opacity: 0.16, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 5, depthWrite: false }));
  for (const x of holes) {
    const W2 = hw * 2,
      H2 = y1 - y0;
    for (const s of [-1, 1]) {
      bag.add(W.beam, rbox(W2 + 0.1, 0.075, 0.075, 0.01), [x, 1.42 + (s * H2) / 2, back + 0.03], { grain: 'x', tint: '#e0ccba' });
      bag.add(W.beam, rbox(0.075, H2, 0.075, 0.01), [x + s * hw, 1.42, back + 0.03], { tint: '#d6c3b1' });
      // the casing covers where the boards were cut
      bag.add(W.beam, rbox(0.2, H2 + 0.16, 0.03, 0.006), [x + s * (hw + 0.13), 1.42, back + 0.024], { tint: '#c7b2a0' });
    }
    bag.add(W.beam, rbox(0.045, H2, 0.05, 0.008), [x, 1.42, back + 0.03], { tint: '#d1bdaa' });
    bag.add(W.beam, rbox(W2, 0.04, 0.045, 0.008), [x, 1.56, back + 0.03], { grain: 'x', tint: '#d1bdaa' });
    bag.add(W.beam, rbox(W2 + 0.2, 0.035, 0.13, 0.008), [x, y0 - 0.02, back + 0.07], { grain: 'x', tint: '#e4d3c2' });
    const g = new THREE.Mesh(new THREE.PlaneGeometry(W2, H2), glass);
    g.position.set(0.1 + x, P2 + 1.42, -17.6 + back + 0.03);
    scene.add(g);
  }
  // ---- roof: rafters, battens, corrugated steel over them, a white board along the front
  const R = (x, y, z) => {
      // a point of the roof, measured along its slope
      const c = Math.cos(slope),
        s = Math.sin(slope);
      return [x, h + 0.16 + y * c - (z - 0.1) * s, 0.1 + y * s + (z - 0.1) * c];
    },
    deep = d + 1.3;
  for (let i = 0; i < 9; i++) bag.add(W.beam, rbox(0.075, 0.12, deep - 0.1, 0.01), R(-w / 2 - 0.2 + (i * (w + 0.4)) / 8, 0, 0.1), { r: [slope, 0, 0], grain: 'z', tint: tone() });
  for (let i = 0; i < 7; i++) bag.add(W.beam, rbox(w + 0.9, 0.035, 0.07, 0.006), R(0, 0.078, 0.1 - deep / 2 + 0.1 + (i * (deep - 0.2)) / 6), { r: [slope, 0, 0], grain: 'x', tint: tone() });
  // the sheet has two sides and an edge: seen from the front it is a wavy line of cut steel
  const wave = (() => {
    const n = fine ? 560 : 200,
      P = [],
      N = [],
      I = [],
      L = w + 1,
      A = 0.026,
      K = 6.28318531 / 0.155;
    for (let i = 0; i <= n; i++) {
      const x = (i / n - 0.5) * L,
        y = Math.sin(x * K) * A,
        dy = Math.cos(x * K) * A * K,
        l = Math.hypot(1, dy),
        z = deep / 2,
        t = 0.007;
      P.push(x, y, -z, x, y, z, x, y, z, x, y - t, z, x, y - t, z, x, y - t, -z);
      N.push(-dy / l, 1 / l, 0, -dy / l, 1 / l, 0, 0, 0, 1, 0, 0, 1, dy / l, -1 / l, 0, dy / l, -1 / l, 0);
      if (i)
        for (const k of [0, 2, 4]) {
          const a = i * 6 + k,
            b = a - 6;
          I.push(b, b + 1, a, a, b + 1, a + 1);
        }
    }
    return geo(P, N, I);
  })();
  bag.add(roofing, wave, R(0, 0.122, 0.14), { r: [slope, 0, 0] });
  bag.add(white, rbox(w + 1.0, 0.15, 0.03, 0.006), R(0, 0.0, 0.1 + deep / 2 - 0.02), { r: [slope, 0, 0] });
  for (const s of [-1, 1]) bag.add(white, rbox(0.035, 0.16, deep, 0.006), R((s * (w + 0.98)) / 2, 0.02, 0.1), { r: [slope, 0, 0] });
  // a half-round gutter hangs under the edge on strap brackets and empties into a pipe at the left-hand post
  {
    const [, gy, gz] = R(0, 0.045, 0.1 + deep / 2 + 0.075),
      zincy = surf('zinc', { metal: 1, rough: 1, dirt: 0.25, side: THREE.DoubleSide, tint: '#e9eef2' }),
      half = [];
    for (let i = 0; i <= 14; i++) {
      const a = Math.PI + (i / 14) * Math.PI;
      half.push([Math.cos(a) * 0.066, Math.sin(a) * 0.066]);
    }
    for (let i = 14; i >= 0; i--) half.push([half[i][0] * 0.94, half[i][1] * 0.94 + 0.001]);
    bag.add(zincy, plaque(half, w + 1.06, 0.001, 1), [0, gy, gz], { r: [0, Math.PI / 2, 0], grain: 'x' });
    bag.add(zincy, rod(0.008, w + 1.06, 8), [0, gy + 0.001, gz + 0.066], { r: [0, 0, Math.PI / 2] });
    for (let i = 0; i < 9; i++) {
      const x = -w / 2 - 0.4 + (i * (w + 0.8)) / 8,
        ring = [];
      for (let j = 0; j <= 10; j++) ring.push([x, gy - Math.sin((j / 10) * Math.PI) * 0.071, gz + Math.cos((j / 10) * Math.PI) * 0.071]);
      bag.add(steel, pipe(ring, 0.0085, 6, 16), undefined, { tint: '#b9b3ae' });
      bag.add(steel, rbox(0.03, 0.10, 0.007, 0.002), [x, gy + 0.02, gz - 0.072], { tint: '#b9b3ae' });
    }
    const px = -w / 2 - 0.02,
      f = front + 0.17;
    bag.add(zincy, pipe([[px, gy - 0.05, gz], [px, gy - 0.16, gz], [px, gy - 0.27, gz - 0.10], [px, gy - 0.42, f + 0.04], [px, gy - 0.54, f], [px, gy - 0.9, f], [px, 0.34, f], [px, 0.2, f + 0.02], [px, 0.12, f + 0.1]], 0.036, 14, 60));
    for (const y of [0.5, 1.25, 1.9]) bag.add(steel, lathe([[0.037, -0.016], [0.044, -0.016], [0.044, 0.016], [0.037, 0.016]], 16), [px, y, f], { tint: '#a89f98' });
  }
  // ---- seats of moulded plastic on a steel rail
  const shell = (() => {
    // the line of a seat from its front lip to the top of the back, then the edges turned down
    const prof = new THREE.CatmullRomCurve3([V(0, -0.035, 0.235), V(0, 0.0, 0.215), V(0, -0.012, 0.08), V(0, -0.018, -0.06), V(0, 0.03, -0.165), V(0, 0.16, -0.215), V(0, 0.33, -0.25), V(0, 0.42, -0.262), V(0, 0.43, -0.28)]).getPoints(30),
      k = 16,
      P = [],
      I = [];
    prof.forEach((p, j) => {
      const u = j / 30,
        wide = 0.225 * (1 - 0.18 * Math.pow(Math.max(0, u - 0.55) / 0.45, 2));
      for (let i = 0; i <= k; i++) {
        const e = (i / k) * 2 - 1,
          cup = Math.pow(Math.abs(e), 6) * 0.045,
          dish = (1 - e * e) * 0.014,
          up = u < 0.5;
        P.push(e * wide, p.y - (up ? dish - cup * 0 : 0) - (up ? cup : 0), p.z - (up ? 0 : dish + cup));
        if (i && j) {
          const c = j * (k + 1) + i,
            q = c - k - 1;
          I.push(q - 1, q, c - 1, c - 1, q, c);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setIndex(I);
    g.computeVertexNormals();
    return g;
  })();
  const plastic = surf('paint', { rough: 0.95, bump: 2, wear: 0, dirt: 0.35, side: THREE.DoubleSide });
  for (let i = 0; i < 5; i++) {
    const x = -1.3 + i * 0.56;
    bag.add(plastic, shell, [x, 0.46, back + 0.42], { tint: ['#2f93dc', '#2b8bd2', '#f07fa8', '#3397de', '#2a86cc'][i] });
    for (const s of [-1, 1]) small.add(steel, rod(0.014, 0.012, 8, 0.002), [x + s * 0.07, 0.452, back + 0.44]);
  }
  bag.add(steel, rbox(2.9, 0.05, 0.06, 0.006), [-0.18, 0.41, back + 0.42]);
  for (const x of [-1.4, -0.18, 1.0]) {
    bag.add(steel, rbox(0.05, 0.4, 0.05, 0.006), [x, 0.2, back + 0.42]);
    bag.add(steel, rbox(0.12, 0.012, 0.34, 0.003), [x, 0.01, back + 0.42]);
  }
  // ---- a lamp with an enamel shade
  bag.add(steel, rod(0.008, 0.3, 8), [0.28, h - 0.02, 0.2]);
  bag.add(surf('paint', { tint: '#2f6f63', rough: 0.7, coat: 1, dirt: 0.2, side: THREE.DoubleSide }), lathe([[0.17, 0], [0.165, 0.012], [0.1, 0.07], [0.045, 0.1], [0.035, 0.15], [0, 0.155]], 28), [0.28, h - 0.3, 0.2]);
  bag.add(surf('paint', { tint: '#fff6de', rough: 0.4, emissive: '#ffe9b8', emissiveIntensity: 0.6, dirt: 0 }), lathe([[0, -0.075], [0.03, -0.065], [0.045, -0.035], [0.04, 0], [0.02, 0.04], [0, 0.05]], 16), [0.28, h - 0.25, 0.2]);

  // ---- the vending machine: a steel box, a lit window, bottles standing behind the glass
  const X = 1.85,
    Z = back + 0.42,
    vw = 0.9,
    vh = 1.78,
    vd = 0.66,
    f = Z + vd / 2;
  const shellM = surf('paint', { tint: '#f2f5f6', rough: 0.8, coat: 0.6, wear: 0.2, dirt: 0.25 }),
    pinkM = surf('paint', { tint: '#ff7fa9', rough: 0.8, coat: 0.6, dirt: 0.2 }),
    glow = new THREE.MeshBasicMaterial({ color: '#e8f6ff' });
  bag.add(shellM, rbox(vw, vh, vd - 0.12, 0.02), [X, vh / 2 + 0.05, Z - 0.06]);
  for (const s of [-1, 1]) bag.add(shellM, rbox(0.06, vh, 0.14, 0.02), [X + s * (vw / 2 - 0.03), vh / 2 + 0.05, f - 0.06]);
  bag.add(pinkM, rbox(vw, 0.18, 0.15, 0.02), [X, vh - 0.04, f - 0.055]);
  bag.add(shellM, rbox(vw - 0.1, 0.78, 0.14, 0.014), [X, 0.45, f - 0.06]);
  const lit = new THREE.Mesh(new THREE.PlaneGeometry(vw - 0.12, 0.78), glow);
  lit.position.set(0.1 + X, P2 + 1.25, -17.6 + f - 0.118);
  scene.add(lit);
  const bottle = lathe([[0, 0], [0.026, 0], [0.03, 0.006], [0.03, 0.1], [0.026, 0.13], [0.012, 0.165], [0.012, 0.18]], 14),
    can = lathe([[0, 0], [0.026, 0], [0.031, 0.008], [0.031, 0.115], [0.026, 0.124], [0, 0.122]], 14),
    cap = rod(0.0135, 0.018, 12, 0.002),
    drink = surf('paint', { rough: 0.45, coat: 1, dirt: 0 }),
    tins = ['#ff5f86', '#ffc22e', '#3fb0ee', '#58bd5e', '#f2812f', '#9a7df0', '#f4f4f0'];
  for (let r = 0; r < 3; r++) {
    const y = 0.92 + r * 0.25;
    bag.add(steel, rbox(vw - 0.12, 0.012, 0.09, 0.003), [X, y - 0.006, f - 0.07]);
    for (let i = 0; i < 7; i++) {
      const x = X - 0.33 + i * 0.11;
      small.add(drink, r === 1 ? can : bottle, [x, y, f - 0.075], { tint: tins[(i * 5 + r * 3) % 7] });
      if (r !== 1) small.add(drink, cap, [x, y + 0.185, f - 0.075], { tint: '#ffffff' });
      small.add(drink, rbox(0.05, 0.014, 0.012, 0.003), [x, y - 0.026, f - 0.016], { tint: i % 3 ? '#4aa8f0' : '#ff5a6e' });
    }
  }
  bag.add(dark, rbox(0.56, 0.17, 0.03, 0.01), [X - 0.08, 0.25, f + 0.002]);
  bag.add(steel, rbox(0.13, 0.24, 0.02, 0.006), [X + 0.29, 0.62, f + 0.012]);
  small.add(dark, rbox(0.05, 0.008, 0.006, 0.001), [X + 0.29, 0.68, f + 0.024]);
  small.add(dark, rbox(0.06, 0.05, 0.006, 0.004), [X + 0.29, 0.56, f + 0.024]);
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(vw - 0.12, 0.8), glass);
  pane.position.set(0.1 + X, P2 + 1.25, -17.6 + f + 0.002);
  scene.add(pane);
}

// ---------------------------------------------------------------- the fence along the back of the platform
{
  bag.base = small.base = null;
  for (let i = 0; i < 22; i++) bag.add(white, rod(0.035, 1.02, 10, 0.006), [4.9, P2 + 0.51, -20.8 - i * 1.8]);
  for (const y of [0.55, 0.95]) bag.add(white, rod(0.026, 40, 8), [4.9, P2 + y, -40], { r: [Math.PI / 2, 0, 0] });
}

// ---------------------------------------------------------------- utility poles
const wires = [];
const insulator = lathe(
  [[0, -0.1], [0.014, -0.1], [0.014, 0], [0.045, 0.005], [0.05, 0.02], [0.034, 0.045], [0.034, 0.055], [0.062, 0.062], [0.066, 0.078], [0.04, 0.1], [0.04, 0.112], [0.052, 0.12], [0.052, 0.134], [0.03, 0.142], [0.03, 0.152], [0.045, 0.162], [0.036, 0.19], [0, 0.196]],
  16,
);
const FEET = 0.19,
  HEAD = 0.155;
const pole = (x, y, z, h, ry, k) => {
  const near = k < 2 && fine,
    base = new THREE.Matrix4().makeRotationY(ry).setPosition(x, y, z),
    r = (v) => FEET + (HEAD - FEET) * (v / h);
  bag.base = small.base = base;
  bag.add(W.pole, log(FEET, HEAD, h, { k: near ? 40 : 14, rows: near ? 40 : 6, seed: k + 1 }), [0, 0, 0], { tint: k % 2 ? '#f9f5f0' : '#fff' });
  bag.add(steel, lathe([[HEAD + 0.02, 0], [HEAD + 0.02, 0.03], [0.05, 0.07], [0, 0.075]], 20), [0, h - 0.01, 0]);
  const tips = [],
    band = (v, t = 0.05) => bag.add(steel, lathe([[r(v) + 0.004, -t / 2], [r(v) + 0.014, -t / 2], [r(v) + 0.014, t / 2], [r(v) + 0.004, t / 2]], 24), [0, v, 0], { tint: '#c9bdb0' });
  for (const [dy, w] of [
    [0.35, 2.3],
    [1.15, 1.8],
  ]) {
    const v = h - dy,
      zf = r(v) + 0.07;
    bag.add(W.arm, rbox(w, 0.13, 0.13, 0.014), [0, v, zf], { grain: 'x', tint: '#f9f2e9' });
    if (near) {
      bolt(small, 0, v, zf + 0.065, 1.5);
      band(v);
      // two flat braces from the arm down to the pole
      for (const s of [-1, 1]) {
        const L = 0.62;
        bag.add(steel, rbox(L, 0.045, 0.008, 0.002), [s * 0.24, v - 0.24, zf - 0.02], { r: [0, 0, s * 0.82] });
        bolt(small, s * 0.44, v - 0.02, zf + 0.065, 0.8);
      }
      bolt(small, 0, v - 0.45, r(v) + 0.02, 1);
      stain(bag, [0, v - 0.75, r(v) + 0.006], 0.13, 0.6, { r: r(v), k: 0 });
    }
    for (const s of [-1, -0.45, 0.45, 1]) {
      const px = s * w * 0.47;
      bag.add(china, insulator, [px, v + 0.07, zf], { s: 1.15 });
      tips.push(V(px, v + 0.24, zf));
    }
  }
  // the transformer: a finned tank on two brackets, bushings on its lid
  const T = h - 1.98,
    tx = r(T) + 0.3;
  const tank = surf('paint', { tint: '#9fb0bd', rough: 1.2, bump: 2, wear: 0.4, dirt: 0.5 });
  bag.add(tank, lathe([[0, -0.36], [0.2, -0.36], [0.215, -0.34], [0.215, 0.28], [0.235, 0.285], [0.235, 0.315], [0.2, 0.345], [0, 0.37]], near ? 32 : 14), [tx, T, 0.05]);
  if (near) {
    for (let i = 0; i < 22; i++) {
      const a = (i / 22) * 6.28318531;
      bag.add(tank, rbox(0.05, 0.42, 0.01, 0.003), [tx + Math.cos(a) * 0.235, T - 0.06, 0.05 - Math.sin(a) * 0.235], { r: [0, a, 0] });
    }
    for (const [a, b] of [[-0.1, 0.03], [0.1, 0.03], [0, -0.09]]) bag.add(china, insulator, [tx + a, T + 0.42, 0.05 + b], { s: 0.85 });
    for (const v of [T + 0.2, T - 0.22]) {
      band(v, 0.06);
      bag.add(steel, rbox(0.16, 0.05, 0.12, 0.006), [r(v) + 0.06, v, 0.05]);
    }
    // steps for whoever climbs it, a number plate, a guard in yellow and black at the foot
    for (let i = 0; i < 11; i++) {
      const v = 2.1 + i * 0.4,
        s = i % 2 ? 1 : -1;
      if (v > h - 2.5) break;
      small.add(steel, rod(0.011, 0.17, 8, 0.003), [s * (r(v) + 0.07), v, 0], { r: [0, 0, Math.PI / 2] });
    }
    bag.add(china, plaque(roundRect(0.15, 0.24, 0.012, 3), 0.01, 0.003, 2), [0, 2.35, r(2.35) + 0.012]);
    small.add(surf('paint', { tint: '#2f9fe6', dirt: 0 }), rbox(0.15, 0.04, 0.003, 0.001), [0, 2.43, r(2.35) + 0.0185]);
    for (const s of [-1, 1]) small.add(steel, rod(0.007, 0.006, 6, 0.001), [0, 2.35 + s * 0.1, r(2.35) + 0.019], { r: [Math.PI / 2, 0, 0] });
    stain(bag, [0, 1.98, r(2) + 0.006], 0.12, 0.5, { r: r(2), k: 1 });
    band(2.2, 0.03);
    // a cable down the side in its clips
    bag.add(dark, pipe([[-r(h) - 0.012, h - 1.4, 0.06], [-r(4) - 0.014, 4, 0.06], [-r(0) - 0.016, 0, 0.06]], 0.018, 8, 20));
  }
  return tips.map((p) => p.applyMatrix4(base));
};
{
  const sets = [27.5, 43, 58, 74, 92, 112, 134].map((s, k) => {
    const p = beside(s, -3.1, TOP - 0.1);
    return pole(p.x, p.y, p.z, 7.4, rail(s).h, k);
  });
  // a wire hangs in a catenary: y = a cosh(x / a), with a found from the sag
  const seg = (a, b, sag) => {
    const L = a.distanceTo(b),
      c = (L * L) / (8 * sag),
      e = c * (Math.cosh(L / 2 / c) - 1),
      pts = [];
    for (let i = 0; i <= 30; i++) {
      const u = i / 30,
        p = a.clone().lerp(b, u);
      p.y -= e - c * (Math.cosh(((u - 0.5) * L) / c) - 1);
      pts.push(p);
    }
    wires.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.014, 5));
  };
  for (let i = 0; i < sets.length - 1; i++) sets[i].forEach((p, k) => seg(p, sets[i + 1][k], 0.55 + (k % 3) * 0.1));
  sets[0].forEach((p, k) => seg(p, V(p.x - 1.2, p.y + 1.2, 8), 0.5));
  const m = new THREE.Mesh(THREE.mergeGeometries(wires), surf('paint', { tint: '#2c3350', rough: 1.6, dirt: 0 }));
  scene.add(m);
}
bag.done(scene);
small.done(scene, { small: true, cast: false });
