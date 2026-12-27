// The causeway and the track on it: squared stone laid course by course, crushed stone, wooden sleepers, steel.
import * as M from './main.js';
import { land } from './land.js';
import { surf, dress, Bag, rbox, lathe, geo } from './kit.js';
const { THREE, scene, rail, beside, TOP, RAIL, rr, rnd, QL } = M;

const fine = QL.name !== 'phone',
  END = 420,
  // where the rails are bolted together; the train clicks over the same places
  JOINT = 10;
export const joints = JOINT;
const turn = new THREE.Quaternion(),
  AX = new THREE.Vector3(0, 1, 0);

// A profile (rows of [sideways, up]) carried along the line. It brings its own unrolled space, so that the texture runs
// along the track; `flat` keeps every face to itself, otherwise gentle corners are smoothed.
export const sweep = (pts, s0, s1, o = {}) => {
  const P = [],
    N = [],
    A = [],
    B = [],
    I = [],
    S = [];
  for (let s = s0; ; ) {
    S.push(s);
    if (s >= s1) break;
    s = Math.min(s1, s + (s < 38 && s1 <= 39 ? 6 : s < 39 ? 1.5 : s < 90 ? o.step || 1 : 5));
  }
  const seg = pts.slice(1).map(([a, b], i) => {
    const [c, d] = pts[i],
      l = Math.hypot(a - c, b - d) || 1;
    // profiles are written from the right foot over the top to the left, so outside is on the right of the way
    return { l, n: [(b - d) / l, (c - a) / l] };
  });
  const soft = (n, q) => {
    if (o.flat || !q || n[0] * q[0] + n[1] * q[1] < 0.72) return n;
    const l = Math.hypot(n[0] + q[0], n[1] + q[1]);
    return [(n[0] + q[0]) / l, (n[1] + q[1]) / l];
  };
  let arc = 0;
  seg.forEach(({ l, n }, k) => {
    const na = soft(n, seg[k - 1]?.n),
      nb = soft(n, seg[k + 1]?.n),
      at = P.length / 3;
    S.forEach((s, i) => {
      const h = rail(s).h,
        c = Math.cos(h),
        q = Math.sin(h);
      for (const e of [0, 1]) {
        const p = beside(s, pts[k + e][0], pts[k + e][1]),
          m = e ? nb : na;
        P.push(p.x, p.y, p.z);
        N.push(m[0] * c, m[1], -m[0] * q);
        A.push(arc + e * l, 0, s);
        B.push(0, 1, 0);
      }
      if (i) {
        const a = at + i * 2;
        I.push(a - 2, a - 1, a, a, a - 1, a + 1);
      }
    });
    arc += l;
  });
  // face outwards whichever way the profile was written
  const v = (i) => new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]),
    f = v(I[1]).sub(v(I[0])).cross(v(I[2]).sub(v(I[0])));
  if (f.x * N[I[0] * 3] + f.y * N[I[0] * 3 + 1] + f.z * N[I[0] * 3 + 2] < 0)
    for (let i = 0; i < I.length; i += 3) [I[i + 1], I[i + 2]] = [I[i + 2], I[i + 1]];
  const g = geo(P, N, I);
  g.setAttribute('lp', new THREE.Float32BufferAttribute(A, 3));
  g.setAttribute('ln', new THREE.Float32BufferAttribute(B, 3));
  return g;
};
// put a part on the line: s along it, l beside it
const lay = (b, mat, g, s, l, y, o = {}) => {
  const p = beside(s, l, y);
  b.add(mat, g, [p.x, p.y, p.z], { ...o, q: turn.setFromAxisAngle(AX, rail(s).h).clone() });
};

const wet = surf('rock', { wet: 1, tint: '#efe6e0', dirt: 0.35, bump: 1.4 }),
  // The wall of the causeway. It turns its back to the sun, so what shows its shape is the sky over the bay and what the
  // sunny platform across the water throws back. bounce.js brings most of that; the rest of it, too fine for the lattice
  // there, is told from which way a face of the stone is turned.
  block = surf(
    'rock',
    { wet: 1, dirt: 0.25, bump: 1.25, scale: 0.72 },
    {
      id: 'block',
      map: `{float dp=vTint.a,n1=texture2D(uNoise,vWp.zy*.9+vWp.x*.8).r,n2=texture2D(uNoise,vWp.zy*4.3+vWp.x*4.).a,n3=texture2D(uNoise,vWp.zy*.31+.4).b;
        // where the rock has split along a vein it is rustier
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.10,.93,.76),smoothstep(.54,.72,n3)*.5);
        // lichen, in grey rounds with a paler rim
        float li=smoothstep(.60,.635,n2*.55+n1*.45)*smoothstep(.55,.8,dp)*smoothstep(.12,.45,vWp.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.44,.46,.40)*(.8+.4*n2),li*.6);
        // soil and moss keep to the joints, thickest where it stays damp
        float jo=1.-smoothstep(.16,.62,dp+(n2-.5)*.35);diffuseColor.rgb*=1.-.55*jo;
        float mo=jo*smoothstep(.34,.56,n1*.7+.3*n3+.16*smoothstep(.75,.1,vWp.y));
        diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.050,.085,.018),vec3(.135,.180,.040),n2),mo*.92);
        // rain has run down from the ledge
        float st=smoothstep(.55,.75,texture2D(uNoise,vec2(vWp.z*1.05,vWp.y*.02)).a)*smoothstep(1.3,.1,.95-vWp.y);diffuseColor.rgb*=1.-.42*st;}`,
      out: `{vec3 Nw=inverseTransformDirection(normal,viewMatrix);float across=max(0.,dot(Nw,vec3(.78,-.12,.61))),sky=max(0.,dot(Nw,vec3(.35,.80,.49)));
        reflectedLight.indirectDiffuse*=.78+.42*sky;
        reflectedLight.indirectDiffuse+=BRDF_Lambert(diffuseColor.rgb)*vec3(1.30,1.16,.94)*across*across*mix(1.,.55,smoothstep(.2,1.,vWp.y))*ao*(1.-gSun*.6)*.4;}`,
    },
  ),
  cap = surf('granite', { wear: 0.8, dirt: 0.3 }),
  turf = land,
  bed = surf('gravel', { tint: '#efe6e2', bump: 1.1, dirt: 0.25 }),
  wood = surf('plank', { tint: '#8a7466', scale: 0.8, rough: 1.15, bump: 2.0, wear: 0.35, dirt: 0.5 }),
  rust = surf('rust', { bump: 1.2, dirt: 0.5 }),
  shine = surf('paint', { metal: 1, tint: '#eef2f6', rough: 0.45, dirt: 0 }),
  bag = new Bag(),
  under = new Bag(),
  small = new Bag();

// ---------------------------------------------------------------- the wall
// Quarry-faced stone. The mason has squared the edges and left the face as it broke: a few large planes, bitten into by
// the hollows where the hammer struck, and here and there a corner is gone. How deep a point lies goes along as the fourth
// part of its tint: 0 in the joint, 1 out on the face.
const stone = (w, h, nx, ny) => {
  const P = [],
    T = [],
    I = [],
    planes = Array.from({ length: 5 }, () => [rr(0.022, 0.036), rr(-0.10, 0.10), rr(-0.16, 0.16)]),
    bowls = Array.from({ length: Math.round(9 * w) + 4 }, () => [rr(-0.5, 0.5) * w, rr(-0.5, 0.5) * h, rr(0.004, 0.019), rr(1.1, 3.2), rr(0.6, 1.5)]),
    // what is missing at the rim
    chips = Array.from({ length: 2 + Math.floor(rnd() * 4) }, () => {
      const t = rnd() < 0.5,
        e = rnd() < 0.5 ? -0.5 : 0.5;
      return [(t ? e : rr(-0.5, 0.5)) * w, (t ? rr(-0.5, 0.5) : e) * h, rr(-0.030, -0.012), rr(5, 14), rr(0.5, 1.8)];
    }),
    a = rnd() * 50,
    b = rnd() * 50,
    n2 = (x, y) => Math.sin(x * 31 + a) * Math.sin(y * 37 + b) + 0.6 * Math.sin(x * 71 + b * 2) * Math.sin(y * 63 + a * 3),
    // the arris: how fast the face falls away, never the same twice
    arris = (d, t, k) => -0.05 + 0.05 * Math.sqrt(1 - Math.pow(1 - Math.min(1, d / (0.017 + 0.007 * Math.sin(t * 17 + a + k) + 0.004 * Math.sin(t * 53 + b * k))), 2)) + Math.max(0, d - 0.008) * 1.15,
    e = (t) => (t < 0.5 ? 0.5 * Math.pow(2 * t, 1.45) : 1 - 0.5 * Math.pow(2 - 2 * t, 1.45));
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      const x = (e(i / nx) - 0.5) * w,
        y = (e(j / ny) - 0.5) * h;
      let z = 1;
      for (const [d, u, v] of planes) z = Math.min(z, d + u * x + v * y);
      for (const [cx, cy, d, k, o] of bowls) z = Math.min(z, d + k * ((x - cx) ** 2 * o + (y - cy) ** 2 / o));
      for (const [cx, cy, d, k, o] of chips) z = Math.min(z, d + k * ((x - cx) ** 2 * o + (y - cy) ** 2 / o));
      z += 0.0011 * n2(x, y);
      z = Math.max(-0.05, Math.min(z, arris(w / 2 - Math.abs(x), y, x < 0 ? 1 : 2), arris(h / 2 - Math.abs(y), x, y < 0 ? 3 : 4)));
      P.push(x + 0.003 * n2(y * 0.4, 3), y + 0.003 * n2(5, x * 0.4), z);
      const s = Math.min(1, Math.max(0, (z + 0.05) / 0.075));
      T.push(1, 1, 1, s);
    }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const k = j * (nx + 1) + i;
      // cut every square along the diagonal that bends less, so that the ridges stay sharp
      if (Math.abs(P[k * 3 + 2] - P[(k + nx + 2) * 3 + 2]) < Math.abs(P[(k + 1) * 3 + 2] - P[(k + nx + 1) * 3 + 2])) I.push(k, k + 1, k + nx + 2, k, k + nx + 2, k + nx + 1);
      else I.push(k, k + 1, k + nx + 1, k + 1, k + nx + 2, k + nx + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('tint', new THREE.Float32BufferAttribute(T, 4));
  g.setIndex(I);
  g.computeVertexNormals();
  return g;
};
{
  const H = 0.4,
    side = new THREE.Quaternion();
  // the wall leans back a little; its outer face looks to the right of the track
  const lean = Math.atan2(0.08, 2.08);
  for (let j = 0; j < 5; j++) {
    const y = TOP - 0.02 - H * (j + 0.5);
    for (let s = 2 + (j % 2) * 0.4; s < 62; ) {
      const w = rr(0.62, 1.02),
        near = s > 4 && s < 34 && fine,
        c = s + w / 2,
        // out of one quarry, but not out of one bed: some warm, some grey
        v = rr(0.86, 1),
        warm = rnd(),
        t = `rgb(${Math.round(255 * v)},${Math.round((241 + 11 * (1 - warm)) * v)},${Math.round((226 + 32 * (1 - warm)) * v)})`,
        p = beside(c, 1.42 + 0.08 * ((TOP - y) / 2.08), y);
      side.setFromEuler(new THREE.Euler(-lean, rail(c).h + Math.PI / 2, 0, 'YXZ'));
      under.add(block, stone(w - 0.022, H - 0.022, near ? (s < 22 ? 34 : 22) : 8, near ? (s < 22 ? 20 : 13) : 6), [p.x, p.y, p.z], { q: side.clone(), tint: t });
      s += w;
    }
  }
  // mortar behind them, and plain wall where nobody can count the stones
  under.add(surf('concrete', { tint: '#6f6b66', wet: 1, bump: 2 }), sweep([[1.45, -1.1], [1.375, TOP - 0.02]], 0, 62, { flat: 1 }));
  under.add(wet, sweep([[1.5, -1.1], [1.42, TOP]], 62, END, { flat: 1 }));
  under.add(wet, sweep([[-4.35, TOP], [-4.6, -1.1]], 0, END, { flat: 1 }));
  for (let s = 0; s < 74; s += 1.06) {
    const w = 1.053,
      t = `hsl(20 6% ${rr(84, 97).toFixed(0)}%)`;
    lay(bag, cap, rbox(0.34, 0.12, w, 0.02), s + w / 2, 1.33, TOP + 0.04, { tint: t });
    if (s > 12) lay(bag, cap, rbox(0.34, 0.12, w, 0.02), s + w / 2, -4.25, TOP + 0.04, { tint: t });
  }
  bag.add(cap, sweep([[1.5, TOP - 0.02], [1.5, TOP + 0.1], [1.16, TOP + 0.1], [1.16, TOP - 0.02]], 74, END, { flat: 1 }));
  bag.add(cap, sweep([[-4.08, TOP - 0.02], [-4.08, TOP + 0.1], [-4.42, TOP + 0.1], [-4.42, TOP - 0.02]], 74, END, { flat: 1 }));
  bag.add(turf, sweep([[-1.72, TOP + 0.02], [-4.1, TOP + 0.02]], 0, END, { flat: 1 }));
}

// ---------------------------------------------------------------- the bed
const Y = RAIL - 0.153, // underside of the rail
  ST = Y - 0.018; // top of the sleepers
bag.add(bed, sweep([[1.17, TOP - 0.03], [1.12, ST - 0.07], [0.9, ST - 0.035], [-1.02, ST - 0.035], [-1.3, ST - 0.07], [-1.76, TOP - 0.03]], 0, END));
{
  // crushed stone, broken not rounded: five shapes, some thousands of them where the eye can tell
  const shapes = Array.from({ length: 5 }, () => {
      const g = new THREE.IcosahedronGeometry(1, 0),
        p = g.attributes.position,
        d = {};
      for (let i = 0; i < p.count; i++) {
        const k = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join();
        d[k] = d[k] || rr(0.72, 1.22);
        p.setXYZ(i, p.getX(i) * d[k], p.getY(i) * d[k] * 0.74, p.getZ(i) * d[k]);
      }
      g.computeVertexNormals();
      return g;
    }),
    n = Math.round((fine ? 21000 : 5000) * (QL.blades + 0.1)),
    mat = surf('granite', { tint: '#e4dbd6', dirt: 0.6, rough: 1.3 }),
    o = new THREE.Object3D(),
    c = new THREE.Color(),
    L = shapes.map((g) => new THREE.InstancedMesh(g, mat, Math.ceil(n / 5)));
  for (let i = 0; i < Math.ceil(n / 5) * 5; i++) {
    const s = 4 + Math.pow(rnd(), 1.5) * 44,
      l = rr(-1.72, 1.15),
      top = ST - 0.03 - 0.07 * M.ss(0.95, 1.16, l) - 0.12 * M.ss(-1.05, -1.72, l),
      f = (((s / 0.62) % 1) + 1) % 1,
      on = (f < 0.24 || f > 0.76) && Math.abs(l + 0.0) < 1.08,
      r = rr(0.018, 0.036),
      p = beside(s, l, top + rr(-0.008, 0.012) - (on ? 0.05 : 0));
    o.position.copy(p);
    o.rotation.set(rr(0, 6.28), rr(0, 6.28), rr(0, 6.28));
    o.scale.set(r * rr(0.8, 1.25), r, r * rr(0.8, 1.25));
    o.updateMatrix();
    L[i % 5].setMatrixAt((i / 5) | 0, o.matrix);
    c.setHSL(rr(0.02, 0.09), rr(0.02, 0.14), rr(0.52, 0.98));
    L[i % 5].setColorAt((i / 5) | 0, c);
  }
  for (const m of L) {
    m.frustumCulled = false;
    m.layers.set(2);
    scene.add(m);
  }
}

// ---------------------------------------------------------------- sleepers, rails and what holds them together
{
  const N = 330,
    sl = new Bag(),
    o = new THREE.Object3D();
  for (let i = 0; i < 74; i++) {
    const s = i * 0.62,
      v = rr(0.78, 1),
      t = `rgb(${Math.round(255 * v)},${Math.round(250 * v)},${Math.round(248 * v)})`,
      p = beside(s, rr(-0.02, 0.02), ST - 0.075);
    sl.add(wood, rbox(rr(2.1, 2.18), 0.15, 0.24, 0.012), [p.x, p.y, p.z], {
      q: turn.setFromAxisAngle(AX, rail(s).h + rr(-0.008, 0.008)).clone(),
      tint: t,
      grain: 'x',
    });
    if (!fine || s < 5) continue;
    for (const k of [-0.72, 0.72]) {
      lay(small, rust, rbox(0.34, 0.016, 0.17, 0.004), s, k, ST + 0.008, { tint: '#c9b8b4' });
      for (const e of [-1, 1]) {
        // a spring clip each side, and the screws that hold the plate
        lay(small, rust, rbox(0.05, 0.022, 0.07, 0.007), s, k + e * 0.088, ST + 0.034, { tint: '#d9c4bd' });
        for (const f of [-1, 1]) {
          const q = beside(s + f * 0.05, k + e * 0.13, ST + 0.016);
          small.add(rust, lathe([[0, 0], [0.017, 0], [0.017, 0.006], [0.011, 0.007], [0.011, 0.022], [0.007, 0.026], [0, 0.026]], 6), [q.x, q.y, q.z], { tint: '#e2d2cb' });
        }
      }
    }
  }
  sl.done(scene);
  const far = new THREE.InstancedMesh(rbox(2.14, 0.15, 0.24, 0.012), dress(new THREE.MeshStandardMaterial({ color: '#8d6a58', roughness: 0.9 })), N - 74);
  for (let i = 74; i < N; i++) {
    const p = rail(i * 0.62);
    o.position.set(p.x, ST - 0.075, p.z);
    o.rotation.y = p.h;
    o.updateMatrix();
    far.setMatrixAt(i - 74, o.matrix);
  }
  far.frustumCulled = false;
  far.layers.enable(3);
  scene.add(far);

  // The section of a real rail: foot, web, head, 153 mm tall. Its running face is bright, everything else has rusted.
  const half = [
    [0.0635, 0],
    [0.0635, 0.011],
    [0.03, 0.021],
    [0.0115, 0.034],
    [0.0082, 0.06],
    [0.0082, 0.085],
    [0.0125, 0.1],
    [0.031, 0.108],
    [0.0325, 0.113],
    [0.0325, 0.139],
  ];
  const crown = [
    [0.0325, 0.139],
    [0.0305, 0.1465],
    [0.024, 0.1512],
    [0.012, 0.153],
    [-0.012, 0.153],
    [-0.024, 0.1512],
    [-0.0305, 0.1465],
    [-0.0325, 0.139],
  ];
  for (const k of [-0.72, 0.72]) {
    bag.add(rust, sweep(half.map(([a, b]) => [k + a, Y + b]), 0, END), undefined, { tint: '#e0cfc8' });
    bag.add(rust, sweep(half.map(([a, b]) => [k - a, Y + b]).reverse(), 0, END), undefined, { tint: '#e0cfc8' });
    bag.add(shine, sweep(crown.map(([a, b]) => [k + a, Y + b]), 0, END));
    for (let s = JOINT; s < 60; s += JOINT) {
      for (const e of [-1, 1]) {
        lay(small, rust, rbox(0.018, 0.062, 0.56, 0.005), s, k + e * 0.019, Y + 0.069, { tint: '#b9a7a3' });
        for (const f of [-0.2, -0.07, 0.07, 0.2]) {
          const q = beside(s + f, k + e * 0.029, Y + 0.069);
          small.add(rust, lathe([[0, 0], [0.013, 0], [0.013, 0.012], [0, 0.014]], 6), [q.x, q.y, q.z], {
            q: new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rail(s).h, (-e * Math.PI) / 2)),
            tint: '#e8dad5',
          });
        }
      }
      // the gap itself
      lay(small, rust, rbox(0.067, 0.02, 0.007, 0.001), s, k, Y + 0.1445, { tint: '#241d22', worn: 0 });
    }
  }
}
bag.done(scene);
under.done(scene, { under: 1 });
small.done(scene, { small: 1 });
