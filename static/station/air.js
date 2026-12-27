// The air of the place. Whatever stands in it, near or far, loses light on its way to the eye and gets the blue of the
// sky in return: the poles on the line, the woods across the bay (scripts/art/far.py has the same numbers), the clouds.
import * as THREE from './vendor/three.js';

// how much of red, green and blue is lost in a metre, and what comes in its place
const LOSS = [0.000165, 0.00022, 0.000295],
  SKYLIGHT = [0.48, 0.71, 0.93],
  v = (a) => `vec3(${a.map((x) => x.toFixed(6)).join()})`;
export const haze = new THREE.Color().setRGB(...SKYLIGHT, THREE.LinearSRGBColorSpace);
// a: how much of the pixel the thing covers, where its colour is multiplied with that already
export const AIR = `const vec3 HAZE=${v(SKYLIGHT)};
  vec3 air(vec3 c,float d,float a){vec3 t=exp(-d*${v(LOSS)});return c*t+HAZE*(1.-t)*a;}
  vec3 air(vec3 c,float d){return air(c,d,1.);}
  // where the far shore meets the sea it is thicker, and the two run into each other. y: the slope of the view
  float mist(float y){return .32*exp(-abs(y+.0106)*150.);}`;
// three's own materials ask here
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  varying float vFogDepth;
  ${AIR}
  #endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  gl_FragColor.rgb=air(gl_FragColor.rgb,vFogDepth);
  #endif`;
