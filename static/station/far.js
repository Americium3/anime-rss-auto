// What lies too far away to come any nearer: the hills across the bay with every tree on them, and the clouds. Both were
// modelled and lit beforehand (scripts/art/far.py, clouds.cpp) and come as strips that the sky unrolls round the viewer. A strip is a
// cylinder: across it runs the angle (0 straight ahead, to the right positive), up it the slope of the view.
import * as THREE from './vendor/three.js';
import { picture } from './prep.js';

const round = { wrapS: THREE.RepeatWrapping };
// a sharp picture of what lies ahead, and a coarse one that goes all the way round
export const hills = (ql) => {
  const as = { ...round, colorSpace: THREE.SRGBColorSpace },
    most = ql.name === 'phone' ? 4096 : 1e9;
  return [picture('./far/hills', 4, 8192, 1140, { as, most }), picture('./far/behind', 2, 4096, 209, { as, most: most / 2 })];
};
// the bank along the horizon, and the single clouds of a fair day above it
export const clouds = (ql) => {
  const as = { ...round, colorSpace: THREE.SRGBColorSpace },
    most = ql.name === 'phone' ? 4096 : 1e9;
  return [picture('./far/bank', 6, 12288, 1252, { as, most }), picture('./far/fair', 4, 8192, 834, { as, most })];
};
