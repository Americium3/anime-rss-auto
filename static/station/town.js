// The stop itself: shelter, poles and wires, the driverless train.
import * as M from './main.js';
const {
  THREE,
  scene,
  tex,
  lam,
  mesh,
  box,
  time,
  rnd,
  rr,
  ss,
  LV,
  RX,
  rail,
  beside,
  TOP,
  RAIL,
  WIDE,
  at,
  F,
  LW,
  VX,
  rep,
  concrete,
  speck,
  rings,
  CALM,
} = M;
const tick = (window.__tick = window.__tick || []),
  P2 = LV[2],
  V = (x, y, z) => new THREE.Vector3(x, y, z);
const metal = lam('#f4f7fb'),
  woodT = tex(512, 512, (x, w, h) => {
    x.fillStyle = '#e9c79b';
    x.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      x.fillStyle = `rgba(${(150 + rnd() * 60) | 0},${(100 + rnd() * 30) | 0},70,.16)`;
      x.fillRect(i * 64, 0, 64, h);
      x.fillStyle = 'rgba(110,66,60,.55)';
      x.fillRect(i * 64, 0, 3, h);
    }
    for (let i = 0; i < 240; i++) {
      x.fillStyle = i % 2 ? 'rgba(130,80,60,.16)' : 'rgba(255,240,210,.2)';
      x.fillRect(rnd() * w, rnd() * h, 1.5, 30 + rnd() * 120);
    }
  }),
  wood = lam('#fff', { map: woodT }),
  post = lam('#c98f66', { map: woodT });
{
  // ---- shelter
  const g = new THREE.Group();
  g.position.set(0.1, P2, -17.6);
  scene.add(g);
  const w = 5.0,
    d = 2.1,
    h = 2.35;
  const roofT = tex(1024, 256, (x, W, H) => {
    x.fillStyle = '#38a6c4';
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 40; i++) {
      const g2 = x.createLinearGradient(i * 25.6, 0, i * 25.6 + 25.6, 0);
      g2.addColorStop(0, 'rgba(14,70,120,.55)');
      g2.addColorStop(0.35, 'rgba(255,255,255,.35)');
      g2.addColorStop(0.7, 'rgba(255,255,255,0)');
      g2.addColorStop(1, 'rgba(14,70,120,.4)');
      x.fillStyle = g2;
      x.fillRect(i * 25.6, 0, 25.6, H);
    }
    speck(x, W, H, 90, ['rgba(255,190,214,.95)', 'rgba(255,226,236,.95)'], 3, 5);
  });
  const roof = box(
    w + 1.0,
    0.1,
    d + 1.3,
    [
      lam('#2c87a8'),
      lam('#2c87a8'),
      lam('#fff', { map: roofT }),
      lam('#e7dccb'),
      lam('#fff', { map: roofT }),
      lam('#2c87a8'),
    ],
    0,
    h + 0.2,
    0.1,
    g,
  );
  roof.rotation.x = -0.13;
  box(w + 1.02, 0.16, 0.07, lam('#fdfdfb'), 0, h + 0.27, d / 2 + 0.74, g).rotation.x = -0.13;
  box(w, h, 0.07, wood, 0, h / 2, -d / 2, g);
  for (const s of [-1, 1]) {
    box(0.07, h, d, wood, (s * w) / 2, h / 2, 0, g);
    box(0.13, h + 0.08, 0.13, post, (s * w) / 2, h / 2, d / 2 + 0.1, g);
    box(0.13, h + 0.08, 0.13, post, (s * w) / 6.2, h / 2, d / 2 + 0.1, g);
  }
  box(w + 0.2, 0.15, 0.12, post, 0, h - 0.05, d / 2 + 0.1, g);
  for (let i = 0; i < 7; i++) box(0.06, 0.1, d + 1.1, post, -w / 2 + (i * w) / 6, h + 0.1, 0.1, g).rotation.x = -0.13;
  const win = tex(256, 192, (x, W, H) => {
    const q = x.createLinearGradient(0, 0, 0, H);
    q.addColorStop(0, '#5bb9f4');
    q.addColorStop(0.6, '#c9efff');
    q.addColorStop(1, '#8fd38a');
    x.fillStyle = q;
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#ffc6da';
    for (let i = 0; i < 34; i++) {
      x.beginPath();
      x.arc(rnd() * W, 40 + rnd() * 70, 8 + rnd() * 16, 0, 7);
      x.fill();
    }
    x.fillStyle = 'rgba(255,255,255,.45)';
    x.beginPath();
    x.moveTo(30, H);
    x.lineTo(110, 0);
    x.lineTo(150, 0);
    x.lineTo(70, H);
    x.fill();
  });
  for (const x of [-1.55, 0, 1.55]) {
    box(1.16, 0.86, 0.04, metal, x, 1.42, -d / 2 + 0.05, g);
    mesh(new THREE.PlaneGeometry(1.04, 0.74), new THREE.MeshBasicMaterial({ map: win }), x, 1.42, -d / 2 + 0.075, g, 0);
    box(0.04, 0.76, 0.03, metal, x, 1.42, -d / 2 + 0.08, g);
  }
  for (let i = 0; i < 5; i++) {
    const s = lam(['#3aa0e8', '#3aa0e8', '#ff8fb6', '#3aa0e8', '#3aa0e8'][i]);
    box(0.46, 0.06, 0.4, s, -1.3 + i * 0.56, 0.46, -d / 2 + 0.45, g);
    box(0.46, 0.42, 0.06, s, -1.3 + i * 0.56, 0.74, -d / 2 + 0.24, g).rotation.x = -0.16;
  }
  box(2.9, 0.05, 0.08, metal, -0.18, 0.4, -d / 2 + 0.42, g);
  for (const x of [-1.4, 1.0]) box(0.06, 0.4, 0.3, metal, x, 0.2, -d / 2 + 0.42, g);
  const vend = tex(384, 768, (x, W, H) => {
    x.fillStyle = '#f7fbff';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#ff7fa9';
    x.fillRect(0, 0, W, 66);
    x.fillStyle = '#cfeefe';
    x.fillRect(28, 92, W - 56, 330);
    const c = ['#ff6b8f', '#ffc83c', '#4bb7f0', '#66c56a', '#f58a3c', '#a78bf0'];
    for (let r = 0; r < 3; r++)
      for (let i = 0; i < 6; i++) {
        const X = 44 + i * 51,
          Y = 110 + r * 106;
        x.fillStyle = c[(i * 5 + r * 2) % 6];
        x.beginPath();
        x.roundRect(X, Y, 36, 72, 7);
        x.fill();
        x.fillStyle = 'rgba(255,255,255,.7)';
        x.fillRect(X + 6, Y + 8, 7, 54);
        x.fillRect(X + 4, Y + 30, 28, 14);
        x.fillStyle = '#ff4d6d';
        x.fillRect(X + 8, Y + 80, 20, 7);
      }
    x.fillStyle = '#31506e';
    x.fillRect(46, 610, 292, 92);
    x.fillStyle = '#dbe6ef';
    x.fillRect(248, 452, 100, 120);
    x.fillStyle = '#31506e';
    x.fillRect(270, 474, 56, 12);
  });
  box(
    0.86,
    1.75,
    0.66,
    [
      metal,
      metal,
      metal,
      metal,
      lam('#fff', { map: vend, emissive: '#fff', emissiveMap: vend, emissiveIntensity: 0.3 }),
      metal,
    ],
    1.85,
    0.88,
    -d / 2 + 0.42,
    g,
  );
}
{
  // fence along the back of the platform
  const n = 22,
    im = new THREE.InstancedMesh(new THREE.BoxGeometry(0.07, 1.0, 0.07), metal, n),
    o = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    o.position.set(4.9, P2 + 0.5, -20.8 - i * 1.8);
    o.updateMatrix();
    im.setMatrixAt(i, o.matrix);
  }
  im.castShadow = true;
  scene.add(im);
  for (const y of [0.55, 0.95]) box(0.05, 0.06, 40, metal, 4.9, P2 + y, -40, scene);
}
// ---- utility poles along the water, and what they carry
const poleM = lam('#cdb9ae', { map: woodT }),
  steel = lam('#8e9bb0'),
  cer = lam('#fff'),
  wires = [];
const pole = (x, y, z, h, ry) => {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.rotation.y = ry;
  scene.add(g);
  mesh(new THREE.CylinderGeometry(0.1, 0.16, h, 12), poleM, 0, h / 2, 0, g);
  const tips = [];
  for (const [dy, w] of [
    [0.35, 2.3],
    [1.15, 1.8],
  ]) {
    box(w, 0.12, 0.12, poleM, 0, h - dy, 0.12, g);
    for (const s of [-1, -0.45, 0.45, 1]) {
      mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.17, 8), cer, s * w * 0.47, h - dy + 0.14, 0.12, g);
      tips.push(V(s * w * 0.47, h - dy + 0.24, 0.12));
    }
  }
  mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 16), steel, 0.36, h - 1.95, 0.05, g);
  g.updateMatrixWorld();
  return tips.map((p) => g.localToWorld(p));
};
{
  const sets = [27.5, 43, 58, 74, 92, 112, 134].map((s) => {
    const p = beside(s, -3.1, TOP - 0.1),
      h = rail(s).h;
    return pole(p.x, p.y, p.z, 7.4, h);
  });
  const seg = (a, b, sag) => {
    const pts = [];
    for (let i = 0; i <= 26; i++) {
      const u = i / 26,
        p = a.clone().lerp(b, u);
      p.y -= sag * 4 * u * (1 - u);
      pts.push(p);
    }
    wires.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.016, 4));
  };
  for (let i = 0; i < sets.length - 1; i++) sets[i].forEach((p, k) => seg(p, sets[i + 1][k], 0.55 + (k % 3) * 0.1));
  sets[0].forEach((p, k) => seg(p, V(p.x - 1.2, p.y + 1.2, 8), 0.5));
  const m = new THREE.Mesh(THREE.mergeGeometries(wires), lam('#3b4a78'));
  m.castShadow = false;
  scene.add(m);
}
// ---- the train
const train = new THREE.Group();
scene.add(train);
{
  const w = 2.7,
    h = 3.0,
    L = 11.5;
  const sh = new THREE.Shape();
  {
    const a = w / 2,
      r = 0.42;
    sh.moveTo(-a + 0.06, 0);
    sh.lineTo(a - 0.06, 0);
    sh.lineTo(a, 0.5);
    sh.lineTo(a - 0.04, h - r);
    sh.quadraticCurveTo(a - 0.06, h, a - r - 0.1, h + 0.06);
    sh.lineTo(-a + r + 0.1, h + 0.06);
    sh.quadraticCurveTo(-a + 0.06, h, -a + 0.04, h - r);
    sh.lineTo(-a, 0.5);
  }
  const side = tex(2048, 512, (x, W, H) => {
    x.fillStyle = '#fbfcff';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#2f9fe6';
    x.fillRect(0, 316, W, 74);
    x.fillStyle = '#ff8db4';
    x.fillRect(0, 396, W, 18);
    x.fillStyle = '#d6dfea';
    x.fillRect(0, 470, W, 42);
    const glass = (a, b, c, d) => {
      x.fillStyle = '#d3dde8';
      x.beginPath();
      x.roundRect(a - 7, b - 7, c + 14, d + 14, 14);
      x.fill();
      const g = x.createLinearGradient(0, b, 0, b + d);
      g.addColorStop(0, '#2f6ea8');
      g.addColorStop(0.55, '#7cc4ee');
      g.addColorStop(1, '#bfe8f8');
      x.fillStyle = g;
      x.beginPath();
      x.roundRect(a, b, c, d, 9);
      x.fill();
      x.save();
      x.clip();
      x.fillStyle = 'rgba(255,255,255,.42)';
      x.beginPath();
      x.moveTo(a + c * 0.15, b + d);
      x.lineTo(a + c * 0.5, b);
      x.lineTo(a + c * 0.72, b);
      x.lineTo(a + c * 0.37, b + d);
      x.fill();
      x.restore();
    };
    for (const d of [190, 1660]) {
      x.strokeStyle = '#a9b8ca';
      x.lineWidth = 6;
      x.strokeRect(d, 96, 200, 380);
      glass(d + 22, 130, 66, 150);
      glass(d + 112, 130, 66, 150);
    }
    for (let i = 0; i < 6; i++) glass(452 + i * 196, 124, 160, 150);
    glass(40, 130, 110, 140);
    glass(1900, 130, 108, 140);
  });
  const front = tex(1024, 1140, (x, W, H) => {
    x.fillStyle = '#fbfcff';
    x.fillRect(0, 0, W, H);
    x.fillStyle = '#2f9fe6';
    x.beginPath();
    x.moveTo(0, 700);
    x.lineTo(W, 700);
    x.lineTo(W, 868);
    x.quadraticCurveTo(W / 2, 960, 0, 868);
    x.fill();
    x.fillStyle = '#ff8db4';
    x.beginPath();
    x.moveTo(0, 884);
    x.quadraticCurveTo(W / 2, 976, W, 884);
    x.lineTo(W, 922);
    x.quadraticCurveTo(W / 2, 1014, 0, 922);
    x.fill();
    x.fillStyle = '#17325c';
    x.beginPath();
    x.roundRect(70, 120, W - 140, 560, 70);
    x.fill();
    const pane = (a, c) => {
      const g = x.createLinearGradient(0, 250, 0, 640);
      g.addColorStop(0, '#3b86c6');
      g.addColorStop(0.6, '#9bdcf6');
      g.addColorStop(1, '#c8f0f6');
      x.fillStyle = g;
      x.beginPath();
      x.roundRect(a, 262, c, 380, 26);
      x.fill();
      x.save();
      x.clip();
      x.fillStyle = 'rgba(255,255,255,.4)';
      x.beginPath();
      x.moveTo(a + c * 0.1, 642);
      x.lineTo(a + c * 0.5, 262);
      x.lineTo(a + c * 0.75, 262);
      x.lineTo(a + c * 0.35, 642);
      x.fill();
      x.restore();
    };
    pane(106, 380);
    pane(538, 380);
    x.fillStyle = '#0c1c38';
    x.beginPath();
    x.roundRect(292, 142, 440, 100, 16);
    x.fill();
    x.fillStyle = '#ffd15a';
    x.font = '78px Wenkai';
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillText('自动驾驶', 512, 194);
    for (const s of [150, W - 150]) {
      x.fillStyle = '#dfe7f0';
      x.beginPath();
      x.roundRect(s - 86, 744, 172, 86, 40);
      x.fill();
      x.fillStyle = '#fffbe2';
      x.beginPath();
      x.arc(s - 30, 787, 32, 0, 7);
      x.fill();
      x.fillStyle = '#ff7f9f';
      x.beginPath();
      x.arc(s + 44, 787, 24, 0, 7);
      x.fill();
    }
    x.save();
    x.translate(512, 790);
    for (let i = 0; i < 5; i++) {
      x.rotate(1.2566);
      x.beginPath();
      x.moveTo(0, 0);
      x.bezierCurveTo(-46, -22, -44, -62, -14, -74);
      x.lineTo(0, -62);
      x.lineTo(14, -74);
      x.bezierCurveTo(44, -62, 46, -22, 0, 0);
      x.fillStyle = '#fff';
      x.fill();
    }
    x.restore();
  });
  const body = lam('#f3f6fb'),
    sideM = lam('#fff', { map: side, emissive: '#fff', emissiveMap: side, emissiveIntensity: 0.12 }),
    frontM = lam('#fff', { map: front, emissive: '#fff', emissiveMap: front, emissiveIntensity: 0.2 });
  const cars = [0, 1].map((k) => {
    const c = new THREE.Group();
    train.add(c);
    const e = new THREE.ExtrudeGeometry(sh, {
      depth: L,
      bevelEnabled: true,
      bevelSize: 0.06,
      bevelThickness: 0.12,
      bevelSegments: 3,
    });
    mesh(e, body, 0, 0.72, -L, c);
    for (const s of [-1, 1]) {
      const p = mesh(new THREE.PlaneGeometry(L - 0.1, 2.5), sideM, s * (w / 2 + 0.075), 0.72 + 1.48, -L / 2, c, 0);
      p.rotation.y = (s * Math.PI) / 2;
    }
    if (!k) {
      const fg = new THREE.ShapeGeometry(sh, 8),
        q = fg.attributes.position,
        u = fg.attributes.uv;
      for (let i = 0; i < q.count; i++) u.setXY(i, q.getX(i) / w + 0.5, (q.getY(i) + 0.05) / (h + 0.12));
      mesh(fg, frontM, 0, 0.72, 0.125, c, 0);
    }
    box(w * 0.82, 0.62, L * 0.9, lam('#59657d'), 0, 0.42, -L / 2, c);
    for (const z of [-2, -L + 2])
      for (const s of [-1, 1])
        for (const q of [-0.7, 0.7]) {
          const m = mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.14, 18), steel, s * 0.72, 0.12, z + q, c);
          m.rotation.z = Math.PI / 2;
        }
    for (const z of [-3, -7.5]) box(1.5, 0.26, 1.9, lam('#dbe3ee'), 0, 3.92, z, c);
    return c;
  });
  // the car stands on its wheels, the floor level with the platform
  const place = (c, s) => {
      const a = rail(s),
        b = rail(s + 9);
      c.position.set(a.x, RAIL + 0.24, a.z);
      c.rotation.y = Math.atan2(a.x - b.x, a.z - b.z);
    },
    STOP = 26.2 - WIDE * 0.2,
    FAR = 250;
  let mode = 'stay',
    t0 = 0,
    back = 1;
  // It comes in along the bend, waits, and leaves the way the line goes on, past the big sign. While a sync is running
  // it stays away: the train at the platform means the work is done.
  const along = (t) => {
    const u = t - t0;
    if (mode === 'come') {
      const k = Math.min(1, u / 13);
      if (k >= 1) {
        mode = 'stay';
        t0 = t;
        window.__sfx?.('brake');
      }
      return STOP + (FAR - STOP) * Math.pow(1 - k, 2.6);
    }
    if (mode === 'go') {
      const s = STOP - 0.9 * u * u;
      if (s >= -34) return s;
      if (!back) return FAR;
      mode = 'come';
      t0 = t;
      return FAR;
    }
    if (u > 70 && !CALM) depart();
    return STOP;
  };
  const depart = () => {
    if (mode !== 'stay') return;
    mode = 'go';
    t0 = time.value;
    window.__sfx?.('depart');
  };
  train.away = (on) => {
    back = !on;
    if (on) depart();
  };
  tick.push((t) => {
    const s = along(t);
    train.visible = s > -33 && !train.hold;
    place(cars[0], s);
    place(cars[1], s + 11.75);
  });
  window.__train = train;
}
