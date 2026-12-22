// One wind for everything that hangs, grows or falls: a slow swell that crosses the bay, and the flutter it stirs up.
import * as M from './main.js';
const { time } = M,
  tick = (window.__tick = window.__tick || []);
// The wind runs on its own clock. A gust is that clock hurrying for a second while everything bends further.
export const breeze = { value: time.value },
  gale = { value: 0 };
export const blowing = { t: breeze, gale };
let push = 0,
  seen = time.value;
export const gust = (k = 1) => (push = Math.min(3, push + k));
tick.push((t) => {
  const d = Math.max(0, Math.min(0.1, t - seen));
  seen = t;
  breeze.value += d * (1 + push * 2.2);
  gale.value += (push - gale.value) * Math.min(1, d * 3);
  push *= Math.exp(-d * 1.1);
});
export const WIND = `uniform float t,gale;
  float swell(vec3 p){return .45+.55*sin(t*.37+p.x*.12+p.z*.05)*sin(t*.23+p.z*.09+1.);}
  vec3 wind(vec3 p,float k){float g=swell(p);return (vec3(sin(t*1.25+p.x*.55+p.y*.4)*.6+sin(t*2.9+p.z*.9+p.x)*.25,sin(t*1.7+p.x*.8)*.25,cos(t*1.1+p.z*.6)*.35)+vec3(.55,-.12,.1)*gale*(.7+.3*sin(t*1.6-p.x*.7)))*k*(.35+.9*g+.5*gale);}`;
