// The quay: a step under water, a landing, the platform, and the stairs between them. Cast panels with open joints,
// granite copings, slabs laid one by one.
import * as M from './main.js';
import { surf, Bag, rbox, lathe, rod, ball, pipe, plaque, stain } from './kit.js';
const { scene, LV, PX0, PX1, Q1, Q2, rr, QL } = M;

const fine = QL.name !== 'phone',
  bag = new Bag(),
  wetBag = new Bag(),
  small = new Bag();
export const MAT = {
  cast: surf('cast', { wear: 0.4, bump: 1.5, dirt: 0.3, run: 1 }),
  wetCast: surf('cast', { wear: 0.35, wet: 1, bump: 1.5, dirt: 0.3, run: 1 }),
  slab: surf('concrete', { tint: '#fff4e6', wear: 0.6, scale: 0.8, dirt: 0.4, bump: 1.3 }),
  granite: surf('granite', { wear: 0.7, dirt: 0.3 }),
  wetGranite: surf('granite', { wear: 0.5, wet: 1, dirt: 0.3 }),
  zinc: surf('zinc', { metal: 1, rough: 0.9, dirt: 0.15 }),
  wetZinc: surf('zinc', { metal: 1, rough: 1, wet: 1, dirt: 0.2 }),
  inox: surf('paint', { metal: 1, rough: 0.55, tint: '#e3e6ea', dirt: 0 }),
  yellow: surf('paint', { tint: '#ffc928', rough: 1.5, wear: 0.5, bump: 2, dirt: 0.35 }),
  paint: surf('paint', { rough: 1.1, wear: 0.3, dirt: 0.2 }),
  iron: surf('paint', { rough: 1.3, bump: 5, metal: 0.35, dirt: 0.3, wear: 0.9 }),
};
const m = MAT,
  hue = () => {
    // no two castings come out of the yard quite the same
    const v = rr(0.8, 1),
      w = rr(-0.03, 0.03);
    return `rgb(${[v + w, v, v - w].map((q) => Math.round(Math.min(1, q) * 255)).join()})`;
  };

// ---------------------------------------------------------------- walls
// a row of cast panels facing the water, with the plugged holes the formwork ties left
const panels = (b, mat, x0, x1, z, y0, y1, o = {}) => {
  const n = Math.max(1, Math.round((x1 - x0) / (o.w || 1.86))),
    w = (x1 - x0) / n,
    h = y1 - y0;
  b.add(mat, rbox(x1 - x0 - 0.05, h, 0.1, 0.004), [(x0 + x1) / 2, (y0 + y1) / 2, z - 0.13], { tint: '#6f6a78', worn: 0 });
  for (let i = 0; i < n; i++) {
    const x = x0 + w * (i + 0.5);
    b.add(mat, rbox(w - 0.014, h, 0.1, 0.014), [x, (y0 + y1) / 2, z - 0.05 + rr(-0.003, 0.003)], { tint: hue() });
    if (!fine) continue;
    if (o.weep && i % 2 === 0) {
      // weep pipe, and the dark tongue under it
      small.add(m.zinc, lathe([[0.024, -0.05], [0.031, -0.05], [0.031, 0.036], [0.024, 0.036], [0.024, -0.05]], 16), [x, o.weep, z], {
        r: [Math.PI / 2, 0, 0],
        tint: '#c9c0bb',
      });
      small.add(mat, lathe([[0, 0], [0.024, 0]], 16), [x, o.weep, z + 0.004], { r: [Math.PI / 2, 0, 0], tint: '#1d1a24', worn: 0 });
    }
  }
};
// coping stones, nose rounded by hands and boots
const coping = (mat, x0, x1, z, y, o = {}) => {
  const L = x1 - x0,
    n = Math.max(1, Math.round(L / 1.12)),
    w = L / n,
    d = o.d || 0.36,
    h = o.h || 0.14;
  for (let i = 0; i < n; i++)
    bag.add(mat, rbox(w - 0.007, h, d, 0.021), [x0 + w * (i + 0.5), y - h / 2 + rr(-0.0015, 0.0015), z - d / 2], {
      tint: hue(),
      r: [0, rr(-0.0012, 0.0012), 0],
    });
};
// slabs in courses, each joint broken by the next course
const paveArea = (b, mat, x0, x1, z0, z1, y, w, d, o = {}) => {
  const nz = Math.round((z0 - z1) / d),
    D = (z0 - z1) / nz,
    t = o.t || 0.07;
  for (let j = 0; j < nz; j++) {
    const off = o.stack ? 0 : (j % 2) * w * 0.5;
    for (let x = x0 - off; x < x1 - 0.02; x += w) {
      const a = Math.max(x0, x),
        c = Math.min(x1, x + w);
      if (c - a < 0.06 || o.skip?.((a + c) / 2, z0 - D * (j + 0.5))) continue;
      b.add(mat, rbox(c - a - 0.009, t, D - 0.009, 0.0075), [(a + c) / 2, y - t / 2 + rr(-0.0022, 0.0012), z0 - D * (j + 0.5)], {
        tint: hue(),
        r: [rr(-0.0015, 0.0015), 0, rr(-0.0015, 0.0015)],
      });
    }
  }
  b.add(mat, rbox(x1 - x0, 0.05, z0 - z1, 0.002), [(x0 + x1) / 2, y - t - 0.004, (z0 + z1) / 2], { tint: '#66703f', worn: 0 });
};

// ---- the step the tide covers: granite setts, mossy in the joints
paveArea(wetBag, m.wetGranite, Q1, PX1 + 0.3, -4.9, -7.62, -0.1, 0.98, 0.68, { t: 0.2 });
wetBag.add(m.wetCast, rbox(PX1 + 0.3 - Q1 - 0.06, 1.1, 2.7, 0.03), [(Q1 + PX1 + 0.3) / 2, -0.87, -6.28]);

// ---- the landing
const Z1 = -7.55,
  Z2 = -10.95;
panels(wetBag, m.wetCast, Q2, PX1, Z1, -1.2, LV[1] - 0.12, { low: 0.02, weep: 0.3 });
wetBag.add(m.wetCast, rbox(0.12, LV[1] + 1.1, Z1 - Z2, 0.014), [Q2 + 0.06, (LV[1] - 1.3) / 2, (Z1 + Z2) / 2], { tint: hue() });
wetBag.add(m.wetCast, rbox(0.12, LV[1] + 1.1, Z1 - Z2, 0.014), [PX1 - 0.06, (LV[1] - 1.3) / 2, (Z1 + Z2) / 2], { tint: hue() });
coping(m.granite, Q2 - 0.05, PX1 + 0.05, Z1 + 0.05, LV[1] + 0.03);
for (let i = 0; i < 3; i++)
  bag.add(m.granite, rbox(0.34, 0.14, 1.0, 0.021), [Q2 + 0.12, LV[1] - 0.04, Z1 - 0.83 - i * 1.007], { tint: hue() });
{
  // a slot drain along the foot of the platform, under a grating
  const z = Z2 + 0.13,
    x0 = Q2 + 0.3,
    x1 = PX1 - 0.02;
  for (const [a, b] of [
    [x0, -0.76],
    [0.76, x1],
  ]) {
    paveArea(bag, m.slab, a, b, Z1 - 0.315, Z2 + 0.24, LV[1], 0.92, 0.47);
    small.add(m.zinc, rbox(b - a, 0.012, 0.012, 0.003), [(a + b) / 2, LV[1] - 0.004, z - 0.085]);
    small.add(m.zinc, rbox(b - a, 0.012, 0.012, 0.003), [(a + b) / 2, LV[1] - 0.004, z + 0.085]);
    if (fine)
      for (let x = a + 0.02; x < b; x += 0.036) small.add(m.zinc, rbox(0.009, 0.02, 0.17, 0.002), [x, LV[1] - 0.009, z], { worn: 0.5 });
    bag.add(m.slab, rbox(b - a, 0.02, 0.21, 0.002), [(a + b) / 2, LV[1] - 0.12, z], { tint: '#3a3642', worn: 0 });
  }
  paveArea(bag, m.slab, -0.76, 0.76, Z1 - 0.315, -8.76, LV[1], 0.76, 0.42);
}

// ---- the platform
panels(wetBag, m.wetCast, PX0, Q2, Z2, -1.2, LV[2] - 0.12, { low: 0.4 });
panels(bag, m.cast, Q2, PX1, Z2, LV[1] - 0.05, LV[2] - 0.12, { low: LV[1] });
panels(wetBag, m.wetCast, PX1, 9.5, Z2, -0.6, LV[2] - 0.12, { low: LV[1] });
wetBag.add(m.wetCast, rbox(0.14, LV[2] + 1.1, 29, 0.014), [PX0 + 0.07, (LV[2] - 1.3) / 2, Z2 - 14.5]);
coping(m.granite, PX0 - 0.04, 9.5, Z2 + 0.06, LV[2] + 0.03, { h: 0.15, d: 0.38 });
{
  const zE = -40,
    near = -26;
  for (let i = 0; i < 26; i++)
    bag.add(m.granite, rbox(0.38, 0.15, 1.093, 0.02), [PX0 + 0.15, LV[2] - 0.045, Z2 - 0.32 - 1.1 * (i + 0.5)], { tint: hue() });
  // white line and the yellow tiles with domes that a foot can read
  for (let i = 0; i < 24; i++) small.add(m.paint, rbox(0.09, 0.006, 1.17, 0.003), [PX0 + 0.44, LV[2] + 0.002, Z2 - 0.42 - 1.19 * (i + 0.5)]);
  const T = 0.42,
    dome = lathe([[0.0165, 0], [0.0155, 0.0032], [0.0115, 0.0056], [0, 0.0062]], 10),
    zt = Z2 - 0.42;
  for (let i = 0; i < 68; i++) {
    const z = zt - T * (i + 0.5),
      y = LV[2] + 0.004;
    bag.add(m.yellow, rbox(T - 0.006, 0.03, T - 0.006, 0.004), [PX0 + 0.78, y - 0.01, z], { tint: hue() });
    if (z > -24 && fine)
      for (let a = 0; a < 6; a++)
        for (let b = 0; b < 6; b++) small.add(m.yellow, dome, [PX0 + 0.78 + (a - 2.5) * 0.066, y + 0.0045, z + (b - 2.5) * 0.066], { s: 1.25, worn: 1 });
  }
  paveArea(bag, m.slab, PX0 + 0.35, PX0 + 0.55, Z2 - 0.33, zE, LV[2], 0.2, 0.6, { stack: 1 });
  paveArea(bag, m.slab, PX0 + 1.0, 9.5, Z2 - 0.33, near, LV[2], 0.8, 0.5);
  paveArea(bag, m.slab, PX0 + 1.0, 9.5, near, zE, LV[2], 1.6, 1.0);
}

// ---------------------------------------------------------------- stairs
// Solid granite treads. A strip of carborundum is let into every nose, and the walls on both sides carry a handrail.
const W = 1.24;
const flight = (n, y0, h, z0, d, b, mat) => {
  for (let i = 0; i < n; i++) {
    const y = y0 + h * (i + 1),
      z = z0 - i * d;
    b.add(mat, rbox(W, h + 0.02, d + 0.06, 0.013), [0, y - h / 2 - 0.01, z - d / 2 - 0.03 + 0.012], { tint: hue() });
    for (const k of [0, 1, 2])
      small.add(m.iron, rbox(W - 0.12, 0.005, 0.011, 0.002), [0, y + 0.0005, z - 0.022 - k * 0.018], { tint: '#5d5a69', worn: 0.2 });
  }
};
flight(5, -0.02, (LV[1] + 0.02) / 5, -6.3, 0.27, wetBag, m.wetGranite);
flight(8, LV[1], (LV[2] - LV[1]) / 8, -8.72, 0.278, bag, m.granite);
const cheek = (b, mat, pts, x, t = 0.13) => b.add(mat, plaque(pts, t, 0.016, 3), [x, 0, 0], { r: [0, Math.PI / 2, 0], tint: hue() });
for (const s of [-1, 1]) {
  const x = s * (W / 2 + 0.068);
  // points run backwards from the lens (first number) and up
  cheek(wetBag, m.wetCast, [[6.12, -1.1], [7.5, -1.1], [7.5, LV[1] - 0.13], [7.44, LV[1] - 0.02], [6.18, 0.12], [6.12, 0.06]], x);
  cheek(bag, m.cast, [[8.56, LV[1] - 0.06], [10.9, LV[1] - 0.06], [10.9, LV[2] - 0.02], [10.72, LV[2] - 0.03], [8.62, LV[1] + 0.15], [8.56, LV[1] + 0.09]], x);
}

// a rail of bright steel: up out of the ground, along the slope, over the top and down again
const handrail = (b, mat, x, z0, y0, z1, y1) => {
  const h = 0.86,
    R = 0.021,
    k = (y1 - y0) / (z0 - z1),
    P = [
      [x, y0 + 0.0, z0 + 0.34],
      [x, y0 + h * 0.5, z0 + 0.34],
      [x, y0 + h - 0.1, z0 + 0.34],
      [x, y0 + h - 0.012, z0 + 0.31],
      [x, y0 + h, z0 + 0.22],
      [x, y0 + h, z0 + 0.06],
      [x, y0 + h + 0.045 * k, z0 - 0.045],
      [x, y0 + h + (y1 - y0) * 0.5, (z0 + z1) / 2],
      [x, y1 + h - 0.045 * k, z1 + 0.045],
      [x, y1 + h, z1 - 0.06],
      [x, y1 + h, z1 - 0.24],
      [x, y1 + h - 0.012, z1 - 0.33],
      [x, y1 + h - 0.1, z1 - 0.36],
      [x, y1 + h * 0.5, z1 - 0.36],
      [x, y1, z1 - 0.36],
    ];
  b.add(mat, pipe(P, R, fine ? 14 : 8, fine ? 90 : 40));
  const flange = lathe([[0, 0], [0.052, 0], [0.052, 0.006], [0.046, 0.009], [0.026, 0.0095], [0.0235, 0.02], [0.021, 0.022]], 20);
  for (const [y, z] of [
    [y0, z0 + 0.34],
    [y1, z1 - 0.36],
  ]) {
    b.add(mat, flange, [x, y, z]);
    for (let i = 0; i < 3; i++) {
      const a = i * 2.094 + 0.5;
      b.add(mat, ball(0.006, 8), [x + Math.cos(a) * 0.039, y + 0.009, z + Math.sin(a) * 0.039]);
    }
  }
  // two posts on the way, each ending in a short arm under the rail
  for (const t of [0.22, 0.78]) {
    const z = z0 + (z1 - z0) * t,
      y = y0 + (y1 - y0) * t;
    b.add(mat, rod(0.015, h - 0.02, 12), [x, y + h / 2 - 0.02, z]);
    b.add(mat, ball(0.019, 10), [x, y + h - 0.036, z]);
    b.add(mat, flange, [x, y - 0.02, z], { s: 0.8 });
  }
};
for (const s of [-1, 1]) handrail(bag, m.inox, s * (W / 2 + 0.068), -8.72, LV[1] + 0.13, -10.9, LV[2] - 0.0);

// ---------------------------------------------------------------- what a working quay has on it
{
  // two mooring posts of cast iron, worn bright where the ropes run
  const post = lathe([[0, 0], [0.17, 0], [0.17, 0.02], [0.155, 0.036], [0.118, 0.05], [0.094, 0.09], [0.088, 0.17], [0.098, 0.225], [0.136, 0.262], [0.152, 0.29], [0.146, 0.322], [0.11, 0.345], [0.05, 0.356], [0, 0.358]], 36);
  for (const x of [Q2 + 0.36, PX1 - 0.34]) {
    bag.add(m.iron, post, [x, LV[1] + 0.03, Z1 - 0.23], { tint: '#33425e' });
    for (let i = 0; i < 4; i++) {
      const a = i * 1.5708 + 0.78;
      bag.add(m.iron, lathe([[0, 0], [0.014, 0], [0.014, 0.009], [0.009, 0.013], [0, 0.0135]], 6), [x + Math.cos(a) * 0.137, LV[1] + 0.052, Z1 - 0.23 + Math.sin(a) * 0.137], { tint: '#8d93a0' });
    }
  }
  // a ladder down into the water, for whoever falls in
  const lx = PX1 - 0.98,
    lz = Z1 + 0.09;
  for (const s of [-1, 1]) {
    wetBag.add(m.wetZinc, pipe([[lx + s * 0.2, -0.9, lz], [lx + s * 0.2, 0.4, lz], [lx + s * 0.2, LV[1] + 0.34, lz], [lx + s * 0.2, LV[1] + 0.5, lz - 0.05], [lx + s * 0.2, LV[1] + 0.54, lz - 0.17], [lx + s * 0.2, LV[1] + 0.46, lz - 0.28], [lx + s * 0.2, LV[1] + 0.28, lz - 0.3], [lx + s * 0.2, LV[1] + 0.03, lz - 0.3]], 0.019, 12, 60));
    wetBag.add(m.wetZinc, rbox(0.07, 0.07, 0.008, 0.003), [lx + s * 0.2, 0.62, Z1 + 0.004]);
    wetBag.add(m.wetZinc, rod(0.012, 0.09, 10), [lx + s * 0.2, 0.62, Z1 + 0.045], { r: [Math.PI / 2, 0, 0] });
  }
  for (let y = -0.62; y < LV[1]; y += 0.27) wetBag.add(m.wetZinc, rod(0.013, 0.4, 10), [lx, y, lz], { r: [0, 0, Math.PI / 2] });
  // rubber fenders where a boat would lie: a D of black rubber, held to the wall by steel strips and their bolts
  const D = [[-0.12, 0], [0.12, 0], [0.12, 0.022], [0.088, 0.026]];
  for (let i = 1; i < 16; i++) D.push([Math.cos((i / 16) * Math.PI) * 0.084, 0.045 + Math.sin((i / 16) * Math.PI) * 0.092]);
  D.push([-0.088, 0.026], [-0.12, 0.022]);
  const g = plaque(D, 1.06, 0.014, 3),
    rubber = surf('paint', { rough: 1.55, bump: 5, wet: 1, dirt: 0.4, tint: '#50525c' });
  for (const x of [Q2 + 0.78, Q2 + 3.55, PX1 - 2.1]) {
    wetBag.add(rubber, g, [x, 0.34, Z1 + 0.004], { r: [Math.PI / 2, 0, 0], worn: 0.5 });
    for (const s of [-1, 1]) {
      wetBag.add(m.wetZinc, rbox(0.034, 1.02, 0.009, 0.003), [x + s * 0.104, 0.34, Z1 + 0.031], { tint: '#b9aca0' });
      for (let k = 0; k < 4; k++)
        small.add(m.zinc, lathe([[0, 0], [0.015, 0], [0.015, 0.01], [0.009, 0.015], [0, 0.0155]], 6), [x + s * 0.104, -0.06 + k * 0.27, Z1 + 0.035], { r: [Math.PI / 2, 0, 0], tint: '#a98f7c' });
    }
  }
  for (const [x, y] of [[lx - 0.2, 0.56], [lx + 0.2, 0.56]]) stain(small, [x, y - 0.12, Z1 + 0.004], 0.12, 0.34, { k: Math.round(x * 9) & 3, parent: scene });
  // barnacles, in patches where the tide turns
  if (fine) {
    const shell = lathe([[0.010, 0], [0.0085, 0.004], [0.0045, 0.009], [0.0035, 0.0085], [0.002, 0.004]], 7);
    for (let c = 0; c < 34; c++) {
      const cx = rr(Q2 + 0.1, PX1 - 0.1),
        cy = rr(-0.06, 0.05);
      for (let i = 0; i < 16; i++) wetBag.add(m.wetCast, shell, [cx + rr(-0.09, 0.09), cy + rr(-0.03, 0.035), Z1 + 0.001], { r: [Math.PI / 2, 0, 0], s: rr(0.7, 1.7), tint: '#fffaf0', worn: 0 });
    }
  }
}

bag.done(scene);
wetBag.done(scene, { under: 1 });
small.done(scene, { cast: false, small: 1 });
