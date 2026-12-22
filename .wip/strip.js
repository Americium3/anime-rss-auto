// Takes strips of the station for the ride: some of the things in it, on nothing, seen square from the line.
import * as M from '/static/station/main.js';
import * as T from '/static/station/trees.js';
import { raw, pass, shared } from '/static/station/kit.js';
const { THREE, scene, renderer, cam } = M;
window.__strip = async (name, pick, { w, h, x, y, z, f = 864.44, units, hy = 330, tall = 900, cx = 0.5, yaw = -Math.PI / 2, near = 0.1, gain = 0.6 }) => {
  const seen = new Map();
  scene.traverse((o) => {
    if (!o.isMesh && !o.isPoints && !o.isLine) return;
    seen.set(o, o.visible);
    if (!pick(o)) o.visible = false;
  });
  const c = new THREE.PerspectiveCamera(),
    fog = scene.fog;
  c.layers.mask = cam.layers.mask;
  c.position.set(x, y, z);
  c.rotation.set(0, yaw, 0);
  c.updateMatrixWorld(true);
  const l = (-cx * units) / f * near,
    r = ((1 - cx) * units) / f * near,
    t = (hy / f) * near,
    b = (-(tall - hy) / f) * near;
  c.projectionMatrix.makePerspective(l, r, t, b, near, 4000);
  c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: 4 }),
    out = new THREE.WebGLRenderTarget(w, h);
  scene.updateMatrixWorld();
  const col = new THREE.Color();
  renderer.getClearColor(col);
  const a = renderer.getClearAlpha(), ac = renderer.autoClear;
  renderer.setClearColor(0, 0);
  renderer.autoClear = true;
  // the shade kept for the screen belongs to another view
  const ok = shared.uAOk.value, keep = [ok.z, ok.w];
  ok.z = ok.w = 0;
  renderer.setRenderTarget(rt);
  renderer.render(scene, c);
  [ok.z, ok.w] = keep;
  const m = raw(`precision highp float;uniform sampler2D s;in vec2 u;out vec4 c;void main(){vec4 q=texture(s,u);q.rgb/=max(q.a,.004);c=vec4(pow(clamp(q.rgb*${gain.toFixed(3)},0.,1.),vec3(1./2.2)),q.a);}`, { s: { value: rt.texture } });
  pass(out, m);
  const px = new Uint8Array(w * h * 4);
  renderer.readRenderTargetPixels(out, 0, 0, w, h, px);
  renderer.setRenderTarget(null);
  renderer.setClearColor(col, a);
  renderer.autoClear = ac;
  for (const [o, v] of seen) o.visible = v;
  // through a bitmap, so that the alpha does not eat the colour
  const cv = new OffscreenCanvas(w, h * 2),
    g = cv.getContext('2d'),
    im = g.createImageData(w, h * 2);
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const p = ((h - 1 - j) * w + i) * 4, q = (j * w + i) * 4, k = ((j + h) * w + i) * 4;
      im.data[q] = px[p]; im.data[q + 1] = px[p + 1]; im.data[q + 2] = px[p + 2]; im.data[q + 3] = 255;
      im.data[k] = im.data[k + 1] = im.data[k + 2] = px[p + 3]; im.data[k + 3] = 255;
    }
  g.putImageData(im, 0, 0);
  const bl = await cv.convertToBlob({ type: 'image/png' });
  await fetch('/__shot/' + name + '.png', { method: 'POST', body: bl });
  rt.dispose(); out.dispose();
  return [name, w, h, bl.size].join();
};
window.__trees = (o) => o.material === T.blossom || (o.material.color?.getHexString?.() === 'dccbc6' && o.material.isMeshStandardMaterial);
