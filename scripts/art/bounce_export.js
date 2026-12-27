// Everything on the station that stands still, as triangles with their mean colour, for bounce.cpp.
//
//     node bounce_export.js <address of the panel> <out.bin> [width] [height]
//
// Needs playwright. Run it twice: 1440 x 900 gives the narrow station (far/bounce-slim.bin), 1720 x 616 the wide one
// (far/bounce-wide.bin); the two differ in how far apart things stand. Signs, train, grass and petals are left out: they
// move, or there are too many of them to matter one by one.
const { chromium } = require('playwright'),
  fs = require('fs');
const [, , address, out, W = 1720, H = 616] = process.argv;

const read = async () => {
  const M = await import('/static/station/main.js'),
    T = M.THREE,
    R = M.renderer;
  // the mean colour of a surface: its smallest picture
  const rt = new T.WebGLRenderTarget(1, 1, { type: T.FloatType }),
    q = new T.Mesh(
      new T.PlaneGeometry(2, 2),
      new T.RawShaderMaterial({
        glslVersion: '300 es',
        uniforms: { m: { value: null } },
        vertexShader: 'in vec3 position;void main(){gl_Position=vec4(position,1.);}',
        fragmentShader: 'precision highp float;uniform sampler2D m;out vec4 o;void main(){vec4 s=vec4(0.);for(int y=0;y<16;y++)for(int x=0;x<16;x++)s+=textureLod(m,(vec2(x,y)+.5)/16.,6.);o=s/256.;}',
      }),
    ),
    cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1),
    known = new Map();
  q.frustumCulled = false;
  const mean = (t) => {
    if (!known.has(t)) {
      q.material.uniforms.m.value = t;
      const was = R.getRenderTarget(),
        p = new Float32Array(4);
      R.setRenderTarget(rt);
      R.render(q, cam);
      R.readRenderTargetPixels(rt, 0, 0, 1, 1, p);
      R.setRenderTarget(was);
      known.set(t, p);
    }
    return known.get(t);
  };
  let buf = [],
    n = 0;
  const flush = async (all) => {
    if (!buf.length || (!all && buf.length < 1.5e6)) return;
    const u = new Uint8Array(new Float32Array(buf).buffer);
    buf = [];
    let s = '';
    for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
    await window.write(btoa(s));
  };
  const V = () => new T.Vector3(),
    [a, b, c, nn, u, v] = [V(), V(), V(), V(), V(), V()],
    m4 = new T.Matrix4(),
    im = new T.Matrix4(),
    list = [];
  M.scene.updateMatrixWorld(true);
  M.scene.traverse((o) => {
    if (!o.isMesh) return;
    for (let p = o; p; p = p.parent) if (!p.visible) return;
    list.push(o);
  });
  for (const o of list) {
    const g = o.geometry,
      A = g.attributes,
      m = [].concat(o.material)[0];
    // rigs, grass, petals, helpers of the shadow of the blossom, stand-ins for small windows
    if (o.layers.mask === 64 || A.pi || A.w || A.col || A.cell) continue;
    if (A.a && A.b && A.n) {
      // blossom: a square across the way its flowers look, with holes, letting light through
      const k = V().setFromMatrixScale(o.matrixWorld).x;
      for (let i = 0; i < g.instanceCount; i++) {
        a.fromBufferAttribute(A.a, i).applyMatrix4(o.matrixWorld);
        nn.fromBufferAttribute(A.n, i).normalize();
        u.set(Math.abs(nn.x) > 0.5 ? 0 : 1, Math.abs(nn.x) > 0.5 ? 1 : 0, 0).cross(nn).normalize();
        v.crossVectors(nn, u);
        const s = A.a.getW(i) * k * 0.47,
          P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => [a.x + (u.x * x + v.x * y) * s, a.y + (u.y * x + v.y * y) * s, a.z + (u.z * x + v.z * y) * s]);
        for (const t of [[0, 1, 2], [0, 2, 3]]) buf.push(...P[t[0]], ...P[t[1]], ...P[t[2]], 0.8, 0.53, 0.63, 0.6, 0.42, 1), n++;
      }
      await flush();
      continue;
    }
    if (!m.isMeshStandardMaterial || m.transparent || Object.keys(A).length < 2) continue;
    const t = R.properties.get(m).uniforms?.tA,
      p = t ? mean(t.value) : [1, 1, 1],
      e = [m.color.r * p[0] * 0.95, m.color.g * p[1] * 0.95, m.color.b * p[2] * 0.95],
      I = g.index?.array,
      many = o.isInstancedMesh ? o.count : 1;
    for (let j = 0; j < many; j++) {
      m4.copy(o.matrixWorld);
      if (o.isInstancedMesh) o.getMatrixAt(j, im), m4.multiply(im);
      for (let i = 0; i < (I ? I.length : A.position.count); i += 3) {
        const [x, y, z] = I ? [I[i], I[i + 1], I[i + 2]] : [i, i + 1, i + 2],
          k = [...e];
        a.fromBufferAttribute(A.position, x).applyMatrix4(m4);
        b.fromBufferAttribute(A.position, y).applyMatrix4(m4);
        c.fromBufferAttribute(A.position, z).applyMatrix4(m4);
        if (A.tint) (k[0] *= A.tint.getX(x)), (k[1] *= A.tint.getY(x)), (k[2] *= A.tint.getZ(x));
        // turf is as green as what grows on it
        if (A.bare) [0.075, 0.135, 0.028].forEach((l, d) => (k[d] += (l - k[d]) * Math.min(1, Math.max(0, 1 - A.bare.getX(x)))));
        buf.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z, ...k, 1, 0, 1);
        n++;
      }
      await flush();
    }
  }
  await flush(true);
  return n;
};

(async () => {
  const b = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }),
    g = await b.newPage({ viewport: { width: +W, height: +H }, deviceScaleFactor: 1 });
  g.setDefaultTimeout(600000);
  fs.writeFileSync(out, '');
  await g.exposeFunction('write', (s) => fs.appendFileSync(out, Buffer.from(s, 'base64')));
  await g.goto(`${address}/?dpr=.3&t=8&q=phone&all&rounds=0`);
  await g.waitForFunction(() => document.body.dataset.ready, null, { polling: 500 });
  console.log(await g.evaluate(read), 'triangles');
  await b.close();
})();
