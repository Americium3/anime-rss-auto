// The ground: the floor of the bay, the shingle that rises out of it, the torn edge of the turf, and the soil the meadow
// grows in. What stands and lies on it is in meadow.js.
import * as M from './main.js';
import { surf, bake } from './kit.js';
const { THREE, scene, ground, turf, PX0, PX1, Q2, QL } = M;

const E = bake('earth');
// Shingle by itself; `bare` = 0 makes soil of it. The attribute is missing on the strip beside the track, and a missing
// attribute reads as 0. Far off, where no blade can be told from the next, the soil takes the colour of the grass.
export const land = surf(
  'pebble',
  { wet: 1, dirt: 0.2, weed: 0, bump: 1.25, side: THREE.DoubleSide },
  {
    id: 'land',
    own: { eA: { value: E.a }, eB: { value: E.b } },
    vars: 'varying float vBare;',
    vhead: 'attribute float bare;',
    vert: 'vBare=bare;',
    head: `uniform sampler2D eA,eB;float gTurf;`,
    map: `{float k=${(2.4 / 1.6).toFixed(3)},dz=1./gl_FragCoord.w;vec4 a=textureGrad(eA,suv*k,sdx*k,sdy*k),b=textureGrad(eB,suv*k,sdx*k,sdy*k);
      gTurf=smoothstep(.36,.64,1.-vBare+(a.a-.5)*.5-(sA.a-.5)*.55);
      vec2 q=vWp.xz;float n1=texture2D(uNoise,q*.043).r,n2=texture2D(uNoise,q*.19+.3).g,n3=texture2D(uNoise,q*1.9).a;
      vec3 far=mix(vec3(.060,.118,.022),vec3(.170,.235,.050),clamp(.5+(n1-.5)*1.5+(n2-.5)*1.1,0.,1.))*(.72+.56*n3);
      // between the tussocks of the far pasture it is not smooth either
      float tuft=.62*texture2D(uNoise,q*vec2(.31,.034)).a+.38*texture2D(uNoise,q*vec2(.83,.071)+.37).a;
      far*=mix(1.,.55+.9*smoothstep(.22,.80,tuft),smoothstep(17.,40.,dz));
      // under standing grass little light reaches the soil
      // and moss and fallen blades cover most of it
      vec3 e=mix(a.rgb*vTint.rgb*mix(1.,.62,smoothstep(.75,1.,1.-vBare)),far*mix(.55,1.,smoothstep(17.,40.,dz)),max(.62*smoothstep(.55,1.,1.-vBare)*smoothstep(.25,.6,n3+n2*.5),smoothstep(17.,40.,dz)));
      diffuseColor.rgb=mix(diffuseColor.rgb,e,gTurf);
      // what lies under the sea has a coat of brown weed on it, and the deeper the thicker
      diffuseColor.rgb*=mix(vec3(1.),vec3(.40,.47,.36)*(.75+.5*n2),smoothstep(-.02,-.42,vWp.y+(n3-.5)*.22));
      sA=mix(sA,a,gTurf);sB=mix(sB,b,gTurf);gCav=sB.a;}`,
  },
);

// ---------------------------------------------------------------- the mesh
// Its lines lie close together where the shore comes near the lens, and far apart where nobody can tell.
const lines = (stops) => {
    const r = [];
    stops.forEach(([a, step], i) => {
      const b = stops[i + 1]?.[0];
      if (b === undefined) return r.push(a);
      const n = Math.max(1, Math.round((b - a) / step));
      for (let k = 0; k < n; k++) r.push(a + ((b - a) * k) / n);
    });
    return r;
  },
  fine = QL.name === 'phone' ? 2 : 1,
  X = lines([[-37, 1], [-22, 0.35 * fine], [-6.2, 0.22 * fine], [-3.5, 0.6], [3.4, 0.09 * fine], [8.2, 0.3], [14, 0.8], [53]]),
  Z = lines([[-112, 2.5], [-40, 0.7], [-22, 0.3 * fine], [-11.6, 0.1 * fine], [-3.2, 0.3], [-2]]),
  // under the quay there is nothing to see
  hid = (x, z) => (x > Q2 + 0.3 && x < PX1 - 0.3 && z < -7.9) || (x > PX0 + 0.3 && x < 9.2 && z < -11.3 && z > -38);
{
  const P = [],
    B = [],
    I = [],
    w = X.length;
  for (const z of Z)
    for (const x of X) {
      P.push(x, ground(x, z), z);
      B.push(1 - turf(x, z));
    }
  for (let j = 1; j < Z.length; j++)
    for (let i = 1; i < w; i++) {
      if (hid(X[i - 1], Z[j - 1]) && hid(X[i], Z[j - 1]) && hid(X[i - 1], Z[j]) && hid(X[i], Z[j])) continue;
      const d = j * w + i,
        a = d - w - 1;
      I.push(a, d - 1, a + 1, a + 1, d - 1, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('bare', new THREE.Float32BufferAttribute(B, 1));
  g.setIndex(I);
  g.computeVertexNormals();
  const q = new THREE.Mesh(g, land);
  q.layers.enable(4);
  q.layers.enable(5);
  scene.add(q);
}
