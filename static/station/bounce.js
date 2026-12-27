// The light that the things on the station throw at each other. scripts/art/bounce.cpp followed it from surface to surface
// for a lattice of places all over the station; here every surface, blade and petal looks up what arrives where it is:
// green from the turf, warmth off the sunny slabs, the blue of the sky as far as the sky can be seen from there.
import * as THREE from './vendor/three.js';
import { shared, glsl } from './kit.js';
import { job, gate } from './prep.js';

// the lattice: so many places across, up and away; the numbers in around() say where they are
const N = [56, 18, 60];
glsl.bounce = `uniform highp sampler3D uGI;vec4 gi0,giX,giY,giZ;
  // look it up for a place
  void around(vec3 p){vec3 q=clamp(vec3((p.x+22.)/36.,pow(clamp((p.y-.03)/9.,0.,1.),.666667),log(max(-p.z,3.)/3.)/3.028522),0.,1.);
    q=(q*vec3(${N.map((n) => (n - 1).toFixed(1)).join()})+.5)/vec3(${N.map((n, i) => (n * (i < 2 ? 1 : 4)).toFixed(1)).join()});
    gi0=textureLod(uGI,q,0.);gi0.rgb*=gi0.rgb*1.86;
    giX=textureLod(uGI,q+vec3(0.,0.,.25),0.)*4.-2.008;giY=textureLod(uGI,q+vec3(0.,0.,.5),0.)*4.-2.008;giZ=textureLod(uGI,q+vec3(0.,0.,.75),0.)*4.-2.008;}
  // what lies on a surface that looks to n, what comes in along r, and whether there is open sky that way
  vec3 falls(vec3 n){return gi0.rgb*max(vec3(.10),1.+.6667*(giX.rgb*n.x+giY.rgb*n.y+giZ.rgb*n.z));}
  vec3 comes(vec3 r){return gi0.rgb*max(vec3(.10),1.+.8*(giX.rgb*r.x+giY.rgb*r.y+giZ.rgb*r.z));}
  float open(vec3 r){return smoothstep(.12,.62,gi0.a*(1.+giX.a*r.x+giY.a*r.y+giZ.a*r.z));}`;
/* wide: 0 for the station as it stands in a narrow window, 1 for a wide one; in between it is mixed */
export const bounce = (wide) => {
  const [w, h, d] = N,
    all = new Uint8Array(w * h * d * 16).fill(128),
    t = new THREE.Data3DTexture(all, w, h, d * 4),
    get = async (n) => new Uint8Array(await (await fetch(new URL(`./far/bounce-${n}.bin`, import.meta.url))).arrayBuffer()),
    both = [wide < 1 && get('slim'), wide > 0 && get('wide')].map((p) => (p && p.catch(() => {}), p));
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  shared.uGI.value = t;
  job('bounce', async () => {
    const [a, b] = await Promise.all(both);
    if (a && b) for (let i = 0; i < all.length; i++) all[i] = a[i] + (b[i] - a[i]) * wide + 0.5;
    else all.set(a || b);
    t.needsUpdate = true;
    await gate();
  });
};
