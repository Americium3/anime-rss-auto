// What grows round the station: where the trees stand, the grass and the wild flowers.
import * as M from './main.js';
import { plant, planted } from './trees.js';
import './bough.js';
import './petals.js';
import './meadow.js';
const { scene, LV, IX } = M;
const L2 = LV[2];
plant(0, 6.4, L2, -18.5, 0.4, 1.05);
plant(1, 2.6, L2, -25, 2.1, 1.1);
plant(2, 9.6, L2 - 0.2, -13.6, 1.2, 0.95);
plant(0, 9.5, L2, -29, 3.3, 1.2);
plant(1, 3.6, L2, -39, 4.0, 1.2);
plant(2, -0.6, L2, -47, 0.5, 1.25);
plant(0, 7.5, L2, -52, 5.2, 1.3);
plant(1, 1.5, L2, -64, 1.0, 1.3);
plant(0, 16, L2, -36, 2.4, 1.3);
plant(2, 14, L2 - 0.1, -20, 5, 1.2);
plant(1, IX - 1.6, 0.6, -17.4, 2.7, 0.95);
plant(2, IX + 1.2, 0.6, -20.6, 0.6, 0.8);
planted();

scene.traverse((o) => {
  if (o.isLight) o.layers.enable(1);
});
M.cam.layers.enable(1);
